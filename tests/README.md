# Conformance tests

This directory holds the pinned conformance suites and the infrastructure that
runs and tracks them.

```text
tests/
  README.md                     This policy
  wpt/                          Pinned WPT submodule
  zip-expectations/             Versioned expectations, one file per suite
  tools/zip-conformance/        Expectation checker (workspace crate)
  tools/wpt-html-parser/        Native runner for the html5lib parser cases
  tools/wpt-url/                Native runner for the url/ cases
  tools/wpt-validator/          Native runner for the conformance-checkers documents
  tools/wpt-harness/            Browser harness for the dom, html and fetch testharness.js cases
  tools/wpt-reftest/            Native runner for the css reftests
  tools/run-subdir.sh           Runs one WPT subfolder scope and compares it alone
  tools/wpt-scopes.py           Lists the scopes of one zone as JSON for CI
  tools/ci-scopes.py            Plans the CI scope matrix from scopes, auto or all scopes
  tools/affected-scopes.py      Maps changed files to WPT scopes through scope-map.json
  tools/scope-map.json          The file -> scope rules used by affected-scopes.py
  tools/pre-push.sh             Local check before a push: fmt, clippy, then scopes
  tools/conformance-pages.py    Generates the stats pages (--refresh, --check)
  tools/conformance-record.tsv  The recorded totals of every WPT root directory
  tools/conformance-subfolders.json  The per-subfolder tables of the pages
  tools/conformance-prose/       The prose notes that the generated pages embed
```

[`../docs/conformance/README.md`](../docs/conformance/README.md) is the
conformance index, and each root WPT directory has its own stats page
`../docs/conformance/<area>.md`, with its totals, subfolder table, gaps and
reproduce commands.

## One subfolder at a time

Run and test one WPT subfolder scope. A scope is a subfolder such as
`html/canvas`, or `ZONE/` with a trailing slash for the files directly in one
WPT directory.

```sh
# List the scopes of a zone, then run one scope and compare it alone.
tests/tools/run-subdir.sh --list html
tests/tools/run-subdir.sh html/canvas

# A scope gives one harness result file, and the comparison covers the scope.
cargo run -p zip-wpt-harness -- html/canvas --out target/wpt.html.canvas.harness.results
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.html.expectations \
  --results target/wpt.html.canvas.harness.results \
  --scope html/canvas --complete
```

`run-subdir.sh` runs the validator and the url cases when they own cases in
the scope, and it skips the reftest locally: reftests run only in CI. Each
scope compares its own result alone; there is no whole-area merge. In CI,
`tests/tools/ci-scopes.py` plans the matrix: a push on `main` selects every
scope, a push on another branch uses `auto`, a manual run takes a space- or
comma-separated list of scopes in its `scopes` input, and `scopes=auto` maps
the changed files through `tests/tools/affected-scopes.py` and
`tests/tools/scope-map.json`. Pull requests use `auto` against their base
branch. For an expectation file, `auto`
selects the scopes of the changed test paths in its diff. An unknown source file
fails the plan; add its rule to `scope-map.json`. A small selection keeps one job
per scope. A complete run keeps large scopes alone and groups small scopes
into balanced batch jobs; every scope still runs `run-subdir.sh SCOPE` and
compares its own scope with `--scope --complete`.

Before a push, run `tests/tools/pre-push.sh --auto` (or
`tests/tools/pre-push.sh SCOPE...`): it runs format, clippy, then each
affected scope. Reftests stay skipped locally.

The WPT suite is a shallow submodule pinned to one commit. There is no WebDriver
harness yet. `zip-wpt-harness` runs the `testharness.js` document cases of
`dom/` and part of `fetch/` over loopback HTTP.

## Pins

| Suite | Path | Revision | What runs today |
|---|---|---|---|
| WPT | `tests/wpt` | `3d7a5a5ccb0373abe7072dab20be08072ac99753` | `html/syntax/parsing/resources/*.dat`; `url/`; `dom/`, `domparsing/`, `mathml/`, `html/`, part of `fetch/` and every other top-level area through `zip-wpt-harness` (`tests/tools/longtail-areas.txt`); the `conformance-checkers/` documents through `zip-wpt-validator`; the `css/` reftests through `zip-wpt-reftest` |

A pin changes in three places together: the submodule checkout, the `revision`
lines of the expectation files, and this table. `zip-conformance
compare` rejects a run whose revision differs from the expectation file.

## Policy

- Zip runs level 3 tests only: the suites. When a case covers a behavior,
  that case is the test to pass. See `docs/07-testing.md` (§16).
- Pin every suite to an exact upstream commit as a submodule.
- Never modify upstream test files to make Zip pass.
- Track known failures in versioned expectations under `zip-expectations/`.
  Unexpected failures must fail CI. Unexpected passes must also be reported.
- Run the fast checks and `scopes=auto` on pull requests. Run chosen or
  `auto` scopes with `workflow_dispatch`; run every scope on `main` and in
  nightly CI.
- Do not skip a failing test silently. Record it with a reason and an owner.

## Expectation files

One file per suite, `zip-expectations/<suite>.expectations`. It pins the upstream
revision and records known failures and tests that are not run. The format, the
results format and the steps to pin a suite are in
[`zip-expectations/README.md`](zip-expectations/README.md).

## What runs today

```sh
# Validate the expectation files. Needs no suite checkout.
cargo run -p zip-conformance -- check

# Run every HTML parser case of the pinned WPT checkout.
# --details prints the case counts of every file to stderr.
# --failures prints each failing case with its input and first differing line.
cargo run -p zip-wpt-html-parser -- --out target/wpt.results --details --failures

# Compare the run with the recorded expectations.
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.expectations \
  --results target/wpt.results --complete

# Run one scope of any harness area and compare it alone.
tests/tools/run-subdir.sh --list html
tests/tools/run-subdir.sh dom/nodes

# The conformance-checkers documents and the url cases, one scope at a time.
tests/tools/run-subdir.sh conformance-checkers/
tests/tools/run-subdir.sh url/

# Run the url cases and compare them with their expectations.
cargo run -p zip-wpt-url -- --out target/wpt.url.results
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.url.expectations \
  --results target/wpt.url.results --complete
```

Reftests run only in CI (`zip-wpt-reftest` refuses to run outside CI, and
`run-subdir.sh` skips reftest branches locally). Run a selected scope in CI
to render its reftests, for example:

```sh
gh workflow run ci.yml --ref <branch> -f scopes="css/css-backgrounds"
```

The browser harness serves `tests/wpt` over loopback HTTP and runs
`testharness.js` through `zip-engine`. Every failure and skip of `dom/` is
recorded in `wpt.dom.expectations`, the `html/` run has
`wpt.html.expectations`, and the `fetch/` run has its own file. The counts of the last run are in
[`../docs/conformance/README.md`](../docs/conformance/README.md).

The runner reads `html/syntax/parsing/resources/*.dat`, which is the html5lib
tree construction corpus that WPT itself drives through a browser and a
JavaScript harness. The runner parses each case with `html5lib-parser` and compares the
tree dump. A case marked `#script-on` runs its `script` elements through a small
V8 runtime in the runner, so `document.write` output and script-made DOM changes
behave as they do in a browser. WPT is never modified. The whole workspace uses
one V8 version, `158.1.0`, from the root `Cargo.toml`.

`html5lib-parser` is the first brick of `third-party/`: a repository of its own,
used by path, with its own suite and its own `cargo test`. A brick is Zip's own
code. It is editable and pushable, and it is not vendor code. The pinned suites
and the case files they supply stay read-only. A parser case that fails is
fixed in the brick, suite first. The rules are in [`../third-party/AGENTS.md`](../third-party/AGENTS.md)
and §4.

One record is written per `.dat` file, which is the granularity WPT uses for its
own variants. A file passes only when every case in it passes.

Current state at the pinned WPT revision: every case file passes, with every
case in them. No case is skipped: fragment parsing, the scripting flag and
parse-time scripts exist. The expectation list is empty, so a failure in any
case is reported. The counts are in
[`../docs/conformance/README.md`](../docs/conformance/README.md).

The first run writes the results file; the expectation list starts from that
output and is then edited by hand. Remove an entry when Zip starts to pass it:
an unexpected pass is reported, and CI stays green.

## Current automated checks

```sh
cargo test --workspace
cargo clippy --workspace --all-targets -- -D warnings
cargo run -p zip-conformance -- check
```

On `main`, CI also runs the WPT parser cases and the comparison. The C ABI
check lives in `zip-ffi/tests/header_smoke.c`. CI links it against the static
library and runs it in stage 1.
