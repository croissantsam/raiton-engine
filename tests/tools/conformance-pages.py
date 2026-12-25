#!/usr/bin/env python3
"""Generates every page of docs/conformance from versioned sources.

Usage:
  tests/tools/conformance-pages.py             # regenerate pages from the sources
  tests/tools/conformance-pages.py --refresh   # refresh the tables from target/ first
  tests/tools/conformance-pages.py --check     # fail when a page is stale

The generated docs are only output. Never edit them by hand. The inputs are:

- `tests/tools/conformance-record.tsv`: the area totals of the recorded run
  and the whole-suite totals. Update a row from a new run, never from memory.
- `tests/tools/conformance-prose/<area>.md`: the prose notes of an area.
- `tests/tools/conformance-subfolders.json`: the per-subfolder tables of the
  recorded run. `--refresh` rebuilds it from the results files in `target/`; a
  normal run and `--check` only read it, so they need no `target/` (for example
  in CI).

The checker `--check` regenerates the pages in memory from the committed
sources and compares them with the files on disk. Run it before a commit;
the `conformance` CI job runs it too.
"""

import difflib
import json
import os
import sys
from collections import defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
WPT = os.path.join(ROOT, "tests/wpt")
EXPECT = os.path.join(ROOT, "tests/zip-expectations")
OUT = os.path.join(ROOT, "docs/conformance")
TOOLS = os.path.join(ROOT, "tests/tools")
RECORD_FILE = os.path.join(TOOLS, "conformance-record.tsv")
PROSE_DIR = os.path.join(TOOLS, "conformance-prose")
SNAPSHOT_FILE = os.path.join(TOOLS, "conformance-subfolders.json")

PIN = "3d7a5a5"


def load_record():
    """Reads the record: the global row and one row per area."""
    global_row = None
    record = {}
    with open(RECORD_FILE, encoding="utf-8") as f:
        for line in f:
            line = line.rstrip("\n")
            if not line or line.startswith("#"):
                continue
            fields = line.split("\t")
            if fields[0] == "global":
                global_row = [int(value) for value in fields[1:6]]
            else:
                area, files, passed, failed, skipped, notrun, date = fields
                record[area] = (
                    int(files),
                    int(passed),
                    int(failed),
                    int(skipped),
                    int(notrun),
                    date,
                )
    if global_row is None:
        raise SystemExit(f"{RECORD_FILE}: no global row")
    total, passed, failed, skipped, notrun = global_row
    for area, (files, p, f, s, n, _date) in record.items():
        if files != p + f + s + n:
            raise SystemExit(
                f"{RECORD_FILE}: {area}: {files} files but {p} + {f} + {s} + {n} states"
            )
    if sum(row[0] for row in record.values()) != total:
        raise SystemExit(
            f"{RECORD_FILE}: the area files sum to "
            f"{sum(row[0] for row in record.values())}, not {total}"
        )
    global_record = {
        "Total": total,
        "Pass whole": passed,
        "Fail": failed,
        "Skip": skipped,
        "Not run": notrun,
    }
    return record, global_record


RECORD, GLOBAL = load_record()

# Results files that hold the recorded area run, per area. An area may have
# several (the harness and the reftest runner own different files).
SOURCES = {
    "apng": [
        ("testharness", "wpt.apng.harness.results"),
        ("reftests", "wpt.apng.reftest.results"),
    ],
    "avif": [("reftests", "wpt.avif.reftest.results")],
    "css": [("reftests", "wpt.reftest.results"), ("testharness", "wpt.css.results")],
    "gif": [("reftests", "wpt.gif.reftest.results")],
    "html": [("testharness", "wpt.html.results")],
    "dom": [("testharness", "wpt.dom.results")],
    "domparsing": [("testharness", "wpt.domparsing.results")],
    "fetch": [("testharness", "wpt.fetch.results")],
    "png": [
        ("testharness", "wpt.png.harness.results"),
        ("reftests", "wpt.png.reftest.results"),
    ],
    "mathml": [
        ("testharness", "wpt.mathml.results"),
        ("reftests", "wpt.mathml-reftest.results"),
    ],
    "svg": [
        ("testharness", "wpt.svg.results"),
        ("reftests", "wpt.svg-reftest.results"),
    ],
    "webvtt": [
        ("testharness", "wpt.webvtt.results"),
        ("reftests", "wpt.webvtt-reftest.results"),
    ],
    "url": [("cases", "wpt.url.results"), ("documents", "wpt.url-harness.results")],
    "conformance-checkers": [("documents", "wpt.conformance-checkers.results")],
}

LONGTAIL = set()
longtail_path = os.path.join(TOOLS, "longtail-areas.txt")
if os.path.exists(longtail_path):
    LONGTAIL = {
        line.strip() for line in open(longtail_path, encoding="utf-8") if line.strip()
    }


def slug(area):
    return area.lower()


def result_files(area):
    entries = SOURCES.get(area)
    if entries is None:
        entries = [("testharness", f"wpt.{slug(area)}.results")]
    return entries


def read_results(path, area):
    counts = defaultdict(lambda: [0, 0, 0])
    prefix = area + "/"
    for line in open(path, encoding="utf-8", errors="replace"):
        parts = line.split(None, 2)
        if len(parts) < 2 or parts[0] not in ("pass", "fail", "skip"):
            continue
        test = parts[1]
        if not test.startswith(prefix):
            continue
        name = test.rsplit("/", 1)[-1]
        if not name.endswith((".html", ".htm", ".xhtml", ".xht", ".svg")):
            continue
        if any(part in name for part in ("-ref.", "-notref.", "-expected.")):
            continue
        if any(part in test.split("/")[1:] for part in ("resources", "support", "reference")):
            continue
        rest = test[len(prefix):]
        if "/" in rest:
            scope = prefix + rest.split("/", 1)[0]
        else:
            scope = prefix
        index = {"pass": 0, "fail": 1, "skip": 2}[parts[0]]
        counts[scope][index] += 1
    return counts


def read_tables(area):
    """Reads the per-subfolder tables of an area from target/, if a results
    file is present. Returns None when no results file exists."""
    entries = []
    for label, filename in result_files(area):
        path = os.path.join(ROOT, "target", filename)
        if not os.path.exists(path):
            continue
        counts = read_results(path, area)
        if not counts:
            continue
        rows = [
            [scope, counts[scope][0], counts[scope][1], counts[scope][2]]
            for scope in sorted(counts)
        ]
        entries.append({"label": label, "filename": filename, "rows": rows})
    return entries or None


def load_snapshot():
    if not os.path.exists(SNAPSHOT_FILE):
        return {}
    with open(SNAPSHOT_FILE, encoding="utf-8") as f:
        return json.load(f)


def write_if_changed(path, text):
    """Write `text` to `path` only when it differs, atomically."""
    try:
        with open(path, encoding="utf-8") as f:
            if f.read() == text:
                return False
    except OSError:
        pass
    tmp = f"{path}.tmp{os.getpid()}"
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(text)
    os.replace(tmp, path)
    return True


def number(value):
    return f"{value:,}"


def scope_table(area, entries, out):
    if not entries:
        return False
    out.append("## By subfolder")
    out.append("")
    if len(entries) == 1:
        count = len(entries[0]["rows"])
    else:
        count = len({row[0] for entry in entries for row in entry["rows"]})
    folded = count > 11
    if folded:
        out.append("<details>")
        out.append(f"<summary>{count} scopes (from the last area run)</summary>")
        out.append("")
    out.append(
        "From the recorded area results. Each scope runs alone with "
        "`tests/tools/run-subdir.sh SCOPE`. The results credit every file the "
        "runner saw, support files included, so the total can differ from the "
        "score above."
    )
    out.append("")
    if len(entries) == 1:
        out.append("| Scope | Test files | Pass | Fail | Skip |")
        out.append("|---|---:|---:|---:|---:|")
        total = [0, 0, 0]
        for scope, p, f, s in entries[0]["rows"]:
            total[0] += p
            total[1] += f
            total[2] += s
            out.append(f"| `{scope}` | {p + f + s} | {p} | {f} | {s} |")
        out.append(
            f"| **Total** | **{sum(total)}** | **{total[0]}** | **{total[1]}** | **{total[2]}** |"
        )
    else:
        labels = [entry["label"] for entry in entries]
        scopes = sorted({row[0] for entry in entries for row in entry["rows"]})
        tables = [
            {row[0]: tuple(row[1:]) for row in entry["rows"]} for entry in entries
        ]
        out.append(
            "| Scope | "
            + " | ".join(f"{label.capitalize()} (pass / fail / skip)" for label in labels)
            + " |"
        )
        out.append("|---|" + "---:|" * len(labels))
        totals = [[0, 0, 0] for _ in labels]
        for scope in scopes:
            cells = []
            for index, table in enumerate(tables):
                if scope not in table:
                    cells.append("—")
                    continue
                p, f, s = table[scope]
                totals[index][0] += p
                totals[index][1] += f
                totals[index][2] += s
                cells.append(f"{p} / {f} / {s}")
            out.append(f"| `{scope}` | " + " | ".join(cells) + " |")
        out.append(
            "| **Total** | "
            + " | ".join(
                f"**{p} / {f} / {s}**" for p, f, s in totals
            )
            + " |"
        )
    out.append("")
    if folded:
        out.append("</details>")
        out.append("")
    return True


def read_prose(area):
    path = os.path.join(PROSE_DIR, f"{slug(area)}.md")
    if not os.path.exists(path):
        return ""
    with open(path, encoding="utf-8") as f:
        return f.read().strip()


def render_area(area, tables):
    out = []
    out.append(f"# `{area}/` conformance")
    out.append("")
    out.append("[Back to the conformance index](README.md)")
    out.append("")
    record = RECORD.get(area)
    if record is not None:
        files, passed, failed, skipped, notrun, date = record
        remaining = files - passed
        total_remaining = GLOBAL["Fail"] + GLOBAL["Skip"] + GLOBAL["Not run"]
        share = f"{100.0 * remaining / total_remaining:.1f} %" if total_remaining else "0.0 %"
        out.append(
            f"{number(files)} test files: {number(passed)} pass, "
            f"{number(failed)} fail, {number(skipped)} skip, "
            f"{number(notrun)} not run. Remaining: {number(remaining)} ({share} of all remaining)."
        )
        out.append("")
        out.append(
            f"Run of {date} at WPT `{PIN}`. The scope and rules are in the "
            "[conformance index](README.md)."
        )
        out.append("")
        if area == "css":
            out.append(
                "The `css/` area has two runners: `zip-wpt-harness` runs the "
                "testharness files and `zip-wpt-reftest` renders the reftests."
            )
            out.append("")
        if area == "html":
            out.append(
                "The html5lib parser cases (`html/syntax/parsing/resources/*.dat`) "
                "run through `zip-wpt-html-parser`, not the harness; they are "
                "outside the test-file score. See [parser.md](parser.md). The "
                "work plan to 100 % is [`html-plan.md`](../plan/html-plan.md)."
            )
            out.append("")
    else:
        out.append(
            "This directory has no test-file record yet. It may hold support "
            "content or an area without in-scope test files."
        )
        out.append("")

    if not scope_table(area, tables, out):
        out.append("## By subfolder")
        out.append("")
        out.append(
            "No results file in `target/` for this area yet. List its scopes "
            f"with `tests/tools/run-subdir.sh --list {area}` and run one with "
            "`tests/tools/run-subdir.sh SCOPE`."
        )
        out.append("")

    prose = read_prose(area)
    if prose:
        out.append(prose)
        out.append("")

    out.append("## Commands")
    out.append("")
    out.append("```sh")
    out.append(f"tests/tools/run-subdir.sh --list {area}")
    out.append(f"tests/tools/run-subdir.sh {area}/SCOPE")
    out.append("```")
    out.append("")
    out.append(
        "Expectation file: "
        + ", ".join(
            f"`tests/zip-expectations/{name}`" for name in expectation_files(area)
        )
        + "."
    )
    out.append("")
    return "\n".join(out)


def expectation_files(area):
    names = sorted(
        name
        for name in os.listdir(EXPECT)
        if name.endswith(".expectations")
        and (
            name == f"wpt.{slug(area)}.expectations"
            or (area == "apng" and name == "wpt.apng-reftest.expectations")
            or (area == "css" and name == "wpt.reftest.expectations")
            or (area == "avif" and name == "wpt.avif-reftest.expectations")
            or (area == "gif" and name == "wpt.gif-reftest.expectations")
            or (area == "url" and name == "wpt.url-harness.expectations")
            or (area == "mathml" and name == "wpt.mathml-reftest.expectations")
            or (area == "png" and name == "wpt.png-reftest.expectations")
            or (area == "svg" and name == "wpt.svg-reftest.expectations")
            or (area == "webvtt" and name == "wpt.webvtt-reftest.expectations")
        )
    )
    return names


def render_index(areas):
    out = []
    out.append("# Conformance status")
    out.append("")
    out.append(
        "Everything about Zip's tests: the suites, the runners, the result, and "
        "what does not run yet."
    )
    out.append("")
    out.append(
        "Counts live in one page per root WPT directory under this folder, and "
        "the global score lives here. Update a page in the same change that "
        "moves its numbers. The rules are in "
        "[`../07-testing.md`](../07-testing.md) (§16) and "
        "[`../../tests/README.md`](../../tests/README.md)."
    )
    out.append("")
    out.append(
        "These pages are generated by `tests/tools/conformance-pages.py` from "
        "`tests/tools/conformance-record.tsv`, the prose files under "
        "`tests/tools/conformance-prose/` and the subfolder tables in "
        "`tests/tools/conformance-subfolders.json`. Never edit them by hand; "
        "`--check` fails when a page differs from the generated output."
    )
    out.append("")
    out.append("## The record")
    out.append("")
    out.append(
        f"Counts from runs up to {max(row[5] for row in RECORD.values())} at pin "
        f"`{PIN}`. Take new counts from a new run, never from this page."
    )
    out.append("")
    total = GLOBAL["Total"]
    remaining = GLOBAL["Fail"] + GLOBAL["Skip"] + GLOBAL["Not run"]
    progress = 100.0 * GLOBAL["Pass whole"] / total if total else 0.0
    out.append(
        f"**WPT progress: {GLOBAL['Pass whole']:,} of {total:,} test files pass "
        f"whole = {progress:.1f} %.**"
    )
    out.append("")
    out.append(
        "The scope is every `.html`, `.htm`, `.xhtml`, `.xht` or `.svg` file "
        "under `tests/wpt` except `tools/`, excluding support and reference "
        "files (`-ref.`, `-notref.`, `-expected.`, paths under `resources/`, "
        "`support/` or `reference/`, `.mjs`) and files that carry neither a "
        "`testharness` script nor a `match` or `mismatch` reftest link. A file "
        "passes only when every test it declares passes."
    )
    out.append("")
    out.append("| State | Test files | Share of all | Share of remaining |")
    out.append("|---|---:|---:|---:|")

    def share_of(value, base):
        return f"{100.0 * value / base:.1f} %" if base else "0.0 %"

    out.append(
        f"| Pass whole | {GLOBAL['Pass whole']:,} | "
        f"{share_of(GLOBAL['Pass whole'], total)} | — |"
    )
    for label in ("Fail", "Skip", "Not run"):
        value = GLOBAL[label]
        out.append(
            f"| {label} | {value:,} | {share_of(value, total)} | "
            f"{share_of(value, remaining)} |"
        )
    out.append(f"| **Total** | **{total:,}** | **100 %** | **100 %** |")
    out.append("")
    out.append(
        "A skipped file ran in a runner that could not test it. A file that is "
        "not run has no runner yet."
    )
    out.append("")
    out.append("## Area pages")
    out.append("")
    out.append(
        "One page per root WPT directory, with its totals and its per-subfolder "
        "table:"
    )
    out.append("")
    dedicated = [a for a in areas if a in RECORD and a not in LONGTAIL]
    longtail = [a for a in areas if a in RECORD and a in LONGTAIL]
    other = [a for a in areas if a not in RECORD]
    out.append("### Dedicated and large areas")
    out.append("")
    out.append(" · ".join(f"[`{a}/`]({slug(a)}.md)" for a in dedicated))
    out.append("")
    out.append("### Long-tail areas")
    out.append("")
    out.append(" · ".join(f"[`{a}/`]({slug(a)}.md)" for a in longtail))
    out.append("")
    out.append("### Other root directories")
    out.append("")
    out.append(" · ".join(f"[`{a}/`]({slug(a)}.md)" for a in other))
    out.append("")
    out.append("## The suites and tools")
    out.append("")
    out.append("| Tool | Job |")
    out.append("|---|---|")
    out.append("| `zip-conformance` | Validates expectation files and compares a run with them; `--scope DIR` compares one subfolder |")
    out.append("| `zip-wpt-html-parser` | Runs the html5lib tree construction cases natively |")
    out.append("| `zip-wpt-url` | Runs the `url/` cases against the URL brick |")
    out.append("| `zip-wpt-validator` | Runs the `conformance-checkers/` documents against the `markup-validator` brick |")
    out.append("| `zip-wpt-harness` | Runs the `testharness.js` cases over loopback HTTP and HTTPS; `--list` lists the scopes of one zone |")
    out.append("| `zip-wpt-reftest` | Renders and compares the reftests, and records the reason of every skip |")
    out.append("| `tests/tools/run-subdir.sh` | Runs one scope with every runner that owns it, then compares with `--scope --complete` |")
    out.append("")
    out.append("## The suite parts")
    out.append("")
    out.append("- Parser cases: [`parser.md`](parser.md).")
    out.append("- `dom/` cases: [`dom.md`](dom.md).")
    out.append("- `url/` cases: [`url.md`](url.md).")
    out.append("- What does not run yet: [`gaps.md`](gaps.md).")
    out.append("- Commands that reproduce every number: [`reproduce.md`](reproduce.md).")
    out.append("")
    out.append("## The expectation files")
    out.append("")
    out.append(
        "`tests/zip-expectations/` holds one file per suite runner (for example "
        "`wpt.html.expectations`, `wpt.css.expectations`, "
        "`wpt.reftest.expectations` and `wpt.<area>.expectations`). A scope run "
        "compares against the file owned by its runner with `--scope SCOPE "
        "--complete`. CI runs each subfolder scope as its own comparison, in "
        "its own job or in a small batch job, and never merges them into a "
        "full area run. The format is "
        "in [`../../tests/zip-expectations/README.md`](../../tests/zip-expectations/README.md)."
    )
    out.append("")
    return "\n".join(out)


def main():
    args = sys.argv[1:]
    check = "--check" in args
    refresh = "--refresh" in args
    if not args or args == ["--check"] or args == ["--refresh"] or args == ["--refresh", "--check"]:
        pass
    else:
        raise SystemExit(f"usage: {sys.argv[0]} [--refresh | --check]")
    areas = sorted(
        name for name in os.listdir(WPT) if os.path.isdir(os.path.join(WPT, name))
    )
    snapshot = load_snapshot()
    if refresh and not check:
        for area in areas:
            tables = read_tables(area)
            if tables is not None:
                snapshot[area] = tables
        snapshot_text = json.dumps(snapshot, indent=1, sort_keys=True) + "\n"
        write_if_changed(SNAPSHOT_FILE, snapshot_text)

    stale = []
    expected = {}
    for area in areas:
        expected[f"{slug(area)}.md"] = render_area(area, snapshot.get(area, []))
    expected["README.md"] = render_index(areas)

    for name, text in expected.items():
        path = os.path.join(OUT, name)
        if check:
            try:
                current = open(path, encoding="utf-8").read()
            except OSError:
                current = None
            if current != text:
                stale.append((name, current, text))
        else:
            write_if_changed(path, text)

    if check:
        if stale:
            for name, current, text in stale:
                print(f"docs/conformance/{name} is not generated output", file=sys.stderr)
                if current is not None:
                    for line in list(
                        difflib.unified_diff(
                            current.splitlines(),
                            text.splitlines(),
                            fromfile=f"docs/conformance/{name}",
                            tofile="generated",
                            lineterm="",
                        )
                    )[:20]:
                        print(line, file=sys.stderr)
            raise SystemExit(1)
        print(f"checked {len(expected)} generated pages")
        return

    os.makedirs(OUT, exist_ok=True)
    # The links in the prose pages that stay.
    for name in ("parser.md", "gaps.md", "reproduce.md"):
        path = os.path.join(OUT, name)
        if not os.path.exists(path):
            continue
        text = open(path, encoding="utf-8").read()
        text = text.replace("../conformance-status.md", "README.md")
        text = text.replace("conformance-status.md", "README.md")
        write_if_changed(path, text)
    print(f"wrote {len(areas)} area pages to docs/conformance/")


if __name__ == "__main__":
    main()
