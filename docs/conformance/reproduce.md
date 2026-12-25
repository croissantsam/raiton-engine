# Reproduce every number

[Back to README.md](README.md)

Reftests run only in CI. The `zip-wpt-reftest` commands below run only in CI
jobs; the binary refuses to run outside CI, and `run-subdir.sh` skips reftest
branches locally. Never run them on a local machine.

## One subfolder at a time

All WPT harness testing runs one subfolder scope at a time, locally and in CI.
There is no whole-area run and no merge of scope results into a large area
results file.

```sh
# List the scopes of a zone, then run one scope with every runner that owns
# it and compare that scope alone with --scope --complete.
tests/tools/run-subdir.sh --list html
tests/tools/run-subdir.sh html/semantics

# A scope gives one harness result file, and a scoped comparison.
cargo run -p zip-wpt-harness -- html/semantics --out target/wpt.html.semantics.harness.results
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.html.expectations \
  --results target/wpt.html.semantics.harness.results \
  --scope html/semantics --complete
```

CI runs WPT by subfolder scope. `tests/tools/ci-scopes.py` plans the matrix:
on `main` it selects every scope (dedicated areas plus
`tests/tools/longtail-areas.txt`), pull requests use `scopes=auto`, and a
manual run takes a list or `auto` in its `scopes` input. `auto` maps changed
files through `tests/tools/affected-scopes.py` and
`tests/tools/scope-map.json`; an unknown source file fails the plan. A small
selection keeps one job per scope. A complete run keeps large scopes alone
and groups small scopes into balanced batch jobs. Every scope still runs
`tests/tools/run-subdir.sh SCOPE`, which compares its own scope alone with
`--scope --complete`.

```sh
# Let the diff with main choose the scopes in CI.
gh workflow run ci.yml --ref <branch> -f scopes=auto

# Or run chosen scopes on a branch in CI.
gh workflow run ci.yml --ref <branch> -f scopes="html/semantics css/css-grid"

# Small local control before a push: format, clippy, then each affected scope.
tests/tools/pre-push.sh --auto

# Or run explicit local scopes.
tests/tools/pre-push.sh html/semantics css/css-grid
```

## Fast suites and scope checks

```sh
# Validate the expectation files. Needs no suite checkout.
cargo run -p zip-conformance -- check

# The html5lib parser cases, then compare.
cargo run -p zip-wpt-html-parser -- --out target/wpt.results --details
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.expectations \
  --results target/wpt.results --complete

# The url/ cases and documents, one scope at a time.
tests/tools/run-subdir.sh url/

# The conformance-checkers documents, one scope at a time.
tests/tools/run-subdir.sh conformance-checkers/

# The url brick cases, then compare.
cargo run -p zip-wpt-url -- --out target/wpt.url.results --details
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.url.expectations \
  --results target/wpt.url.results --complete
```

Reftests run only in CI and also use a focused subfolder filter:

```sh
# CI only (never locally):
cargo run -p zip-wpt-reftest -- --filter css/css-backgrounds \
  --out target/wpt.reftest.css-backgrounds.results --details
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.reftest.expectations \
  --results target/wpt.reftest.css-backgrounds.results \
  --scope css/css-backgrounds --complete

# The same scope against a real browser: it names the color and the geometry
# that Zip paints differently. CI only (never locally):
cargo run -p zip-wpt-reftest -- --filter css/css-backgrounds --chromium auto \
  --references target/reftest-references \
  --out target/wpt.reftest.chromium.results --details
```

## Scope count

The whole-suite scope is 64,648 test files, as defined in "The record". This
counts files; it does not run them.

```sh
python3 - <<'PY'
import os, re
files = []
for dp, dirs, names in os.walk("tests/wpt"):
    if dp == "tests/wpt/tools":
        dirs[:] = []
        continue
    for n in names:
        if not n.endswith((".html", ".htm", ".xhtml", ".xht", ".svg")):
            continue
        path = os.path.join(dp, n)
        f = os.path.relpath(path, "tests/wpt")
        if any(x in n for x in ("-ref.", "-notref.", "-expected.")):
            continue
        if any(x in f for x in ("/resources/", "/support/", "/reference/")):
            continue
        with open(path, "rb") as fh:
            data = fh.read()
        if (f.startswith("conformance-checkers/") or b"testharness" in data
                or re.search(rb"rel\s*=\s*[\"']?(match|mismatch)", data, re.I)):
            files.append(f)
print(len(files))
from collections import Counter
print(Counter(f.split("/")[0] for f in files).most_common())
PY
```

`--details` prints the file and test counts of every file. `--failures` prints
the first failure of each failed file, which names the missing API. Use
`--filter NAME` on the parser runner to work on one small case file.

The other checks of the project:

```sh
tests/tools/conformance-pages.py --check
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
clang -fsyntax-only -I zip-ffi/include zip-ffi/tests/header_smoke.c
```
