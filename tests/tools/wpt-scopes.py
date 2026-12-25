#!/usr/bin/env python3
"""Lists the test scopes of one WPT directory as a JSON array for CI.

Usage: tests/tools/wpt-scopes.py ZONE [--json]

A scope is a direct subfolder that holds a test file, such as html/canvas, and
ZONE/ when the directory holds test files directly. The list matches
`zip-wpt-harness --list ZONE`, without a Rust build.
"""

import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
WPT = os.path.join(ROOT, "tests/wpt")
EXTENSIONS = (".html", ".htm", ".xhtml", ".xht", ".svg", ".xml", ".js")


def has_test(path, top):
    for current, dirs, files in os.walk(path):
        # `resources` and `tools` hold support files, as the harness skips them.
        dirs[:] = [
            d
            for d in dirs
            if d not in ("resources", "tools") and not (top and d == "resources")
        ]
        for name in files:
            if name.endswith(EXTENSIONS):
                return True
    return False


def scopes_of(zone):
    root = os.path.join(WPT, zone)
    if not os.path.isdir(root):
        print(f"no such directory: {zone}", file=sys.stderr)
        return None
    scopes = []
    for name in sorted(os.listdir(root)):
        path = os.path.join(root, name)
        if os.path.isdir(path) and name not in ("resources", "tools"):
            if has_test(path, name):
                scopes.append(f"{zone}/{name}")
    direct = any(
        os.path.isfile(os.path.join(root, name))
        and name.endswith(EXTENSIONS)
        and not name.endswith(("-ref.html", "-ref.htm", "-ref.xhtml"))
        for name in os.listdir(root)
    )
    if direct:
        scopes.insert(0, f"{zone}/")
    return scopes


def main():
    args = [arg for arg in sys.argv[1:] if arg != "--json"]
    if not args:
        print("usage: wpt-scopes.py ZONE... [--json]", file=sys.stderr)
        return 2
    scopes = []
    for zone in args:
        found = scopes_of(zone.strip("/"))
        if found is None:
            return 1
        scopes.extend(found)
    if "--json" in sys.argv[1:]:
        print(json.dumps(scopes))
    else:
        for scope in scopes:
            print(scope)
    return 0


if __name__ == "__main__":
    sys.exit(main())
