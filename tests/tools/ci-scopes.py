#!/usr/bin/env python3
"""Plans the WPT subfolder scopes for CI.

Usage:
  tests/tools/ci-scopes.py [--input SCOPES] [--base REF] [--ref REF]

Prints one `include=JSON` line for the GitHub Actions matrix, ready for
`$GITHUB_OUTPUT`, plus `count`, `jobs` and `parser` outputs.

With `--input` empty, the run is complete and only allowed on main
(`refs/heads/main`). With `--input auto`, the scopes come from the files
changed since main through tests/tools/affected-scopes.py and its
scope-map.json. With `--input`, the value is a space- or comma-separated list
of WPT scopes; `parser` adds the html5lib parser suite.

A small selection keeps one job per scope. A large selection groups small
scopes into balanced jobs to cut the number of runner starts and builds; every
scope still runs `run-subdir.sh SCOPE` alone and compares alone.
"""

import argparse
import json
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
WPT = os.path.join(ROOT, "tests/wpt")
TOOLS = os.path.join(ROOT, "tests/tools")
AFFECTED_SCRIPT = os.path.join(TOOLS, "affected-scopes.py")
LONGTAIL_FILE = os.path.join(TOOLS, "longtail-areas.txt")
SCOPES_SCRIPT = os.path.join(TOOLS, "wpt-scopes.py")
EXTENSIONS = (".html", ".htm", ".xhtml", ".xht", ".svg", ".xml", ".js")

# Keep a manual selection up to this size as one parallel job per scope.
SINGLE_SCOPE_LIMIT = 16
# A scope with more files than this keeps its own job.
SMALL_SCOPE_FILES = 100
# Small scopes are packed into at most this many batches.
MAX_SMALL_BATCHES = 40
# The complete run must fit one matrix (GitHub limit is 256 jobs).
MAX_MATRIX_JOBS = 240

# Areas with a dedicated runner or expectation file. The rest of the top-level
# areas are listed in longtail-areas.txt.
DEDICATED = [
    "apng",
    "avif",
    "conformance-checkers",
    "content-security-policy",
    "cookies",
    "css",
    "dom",
    "domparsing",
    "fetch",
    "gif",
    "html",
    "mathml",
    "mixed-content",
    "navigation-api",
    "png",
    "referrer-policy",
    "service-workers",
    "shadow-dom",
    "svg",
    "url",
    "wasm",
    "webaudio",
    "webvtt",
    "xhr",
]


def all_scopes():
    zones = list(DEDICATED)
    with open(LONGTAIL_FILE, encoding="utf-8") as f:
        for line in f:
            zone = line.strip()
            if zone and zone not in zones:
                zones.append(zone)
    result = subprocess.run(
        [sys.executable, SCOPES_SCRIPT, *zones, "--json"],
        check=True,
        capture_output=True,
        text=True,
    )
    return json.loads(result.stdout)


def selected_scopes(text):
    scopes = []
    parser_needed = False
    for token in re.split(r"[\s,]+", text.strip()):
        if not token:
            continue
        if token == "parser":
            parser_needed = True
            continue
        if token == "auto":
            raise SystemExit("ci-scopes: use auto alone, without other scopes")
        if not token.endswith("/"):
            token = token.rstrip("/")
        path = os.path.join(WPT, token.rstrip("/"))
        if token.startswith("/") or ".." in token.split("/") or not os.path.isdir(path):
            raise SystemExit(f"ci-scopes: not a WPT subfolder scope: {token}")
        if "/" not in token:
            raise SystemExit(f"ci-scopes: name a subfolder scope, not the top-level area: {token}")
        if token not in scopes:
            scopes.append(token)
    if not scopes and not parser_needed:
        raise SystemExit("ci-scopes: no scope given")
    return scopes, parser_needed


def auto_scopes(base):
    command = [sys.executable, AFFECTED_SCRIPT, "--json"]
    if base:
        command += ["--base", base]
    result = subprocess.run(command, cwd=ROOT, capture_output=True, text=True)
    if result.stderr:
        sys.stderr.write(result.stderr)
    if result.returncode != 0:
        raise SystemExit(result.returncode)
    data = json.loads(result.stdout)
    return data["scopes"], data["parser"]


def scope_weight(scope):
    root = os.path.join(WPT, scope.rstrip("/"))
    total = 0
    for current, dirs, files in os.walk(root):
        dirs[:] = [d for d in dirs if d not in ("resources", "tools")]
        total += sum(1 for name in files if name.endswith(EXTENSIONS))
    return total


def make_units(scopes):
    """Returns a list of scope lists; each list is one CI job."""
    if len(scopes) <= SINGLE_SCOPE_LIMIT:
        return [[scope] for scope in scopes]

    weighted = sorted(
        ((scope_weight(scope), scope) for scope in scopes),
        key=lambda item: (-item[0], item[1]),
    )
    large = [[scope] for weight, scope in weighted if weight > SMALL_SCOPE_FILES]
    small = [(weight, scope) for weight, scope in weighted if weight <= SMALL_SCOPE_FILES]

    slots = max(1, min(MAX_SMALL_BATCHES, MAX_MATRIX_JOBS - len(large)))
    batches = [[] for _ in range(min(slots, len(small)))] if small else []
    loads = [0] * len(batches)
    for weight, scope in small:
        index = min(range(len(batches)), key=lambda i: (loads[i], i))
        batches[index].append(scope)
        loads[index] += weight

    units = large + [batch for batch in batches if batch]
    units.sort(key=lambda unit: -sum(scope_weight(scope) for scope in unit))
    if len(units) > MAX_MATRIX_JOBS:
        raise SystemExit(
            f"ci-scopes: {len(units)} jobs exceed one matrix; lower SMALL_SCOPE_FILES"
        )
    return units


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", default="")
    parser.add_argument("--base", default="")
    parser.add_argument("--ref", default=os.environ.get("GITHUB_REF", ""))
    args = parser.parse_args()
    input_text = args.input.strip()
    parser_needed = False
    if input_text == "auto":
        scopes, parser_needed = auto_scopes(args.base)
    elif input_text:
        scopes, parser_needed = selected_scopes(input_text)
    else:
        if args.ref and args.ref != "refs/heads/main":
            raise SystemExit(
                "ci-scopes: a complete WPT run is allowed only on main; "
                "pass a space- or comma-separated list of scopes or auto"
            )
        scopes = all_scopes()
        parser_needed = True

    units = make_units(scopes) if scopes else []
    include = []
    for index, unit in enumerate(units, start=1):
        label = unit[0] if len(unit) == 1 else f"batch {index} ({len(unit)} scopes)"
        include.append(
            {
                "index": index,
                "label": label,
                "count": len(unit),
                "batch": " ".join(unit),
            }
        )
    print(f"include={json.dumps(include)}")
    print(f"count={len(scopes)}")
    print(f"jobs={len(include)}")
    print(f"parser={str(parser_needed).lower()}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
