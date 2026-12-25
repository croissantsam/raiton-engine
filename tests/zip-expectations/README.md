# Conformance expectations

Versioned expectation files for the pinned WPT suite. The main file
is named `<suite>.expectations`; WPT also has `wpt.dom.expectations` for the
browser harness subset. A suite runner writes one results file per run.

| File | Suite pin | Contents |
|---|---|---|
| `wpt.expectations` | WPT `3d7a5a5` | No known failure, none not run |
| `wpt.dom.expectations` | WPT `3d7a5a5` | Known failures and skips of the `dom/` cases |
| `wpt.domparsing.expectations` | WPT `3d7a5a5` | Known failures and skips of the `domparsing/` cases |
| `wpt.html.expectations` | WPT `3d7a5a5` | Known failures and skips of the `html/` cases |
| `wpt.mathml.expectations` | WPT `3d7a5a5` | Known failures and skips of the 217 MathML `testharness.js` cases |
| `wpt.mathml-reftest.expectations` | WPT `3d7a5a5` | Known failures and skips of the 283 MathML reftests, each with a reason |
| `wpt.apng-reftest.expectations` | WPT `3d7a5a5` | Known failures and skips of the `apng/` reftest, each with a reason |
| `wpt.png.expectations` | WPT `3d7a5a5` | Known failures and skips of the `png/` testharness cases and its out-of-scope documents |
| `wpt.png-reftest.expectations` | WPT `3d7a5a5` | Known failures and skips of the 61 `png/` reftests, each with a reason |
| `wpt.conformance-checkers.expectations` | WPT `3d7a5a5` | Known failures and skips of the `conformance-checkers/` files, run by `zip-wpt-validator` against the `markup-validator` brick |
| `wpt.svg.expectations` | WPT `3d7a5a5` | Known failures and skips of the `svg/` cases |
| `wpt.referrer-policy.expectations` | WPT `3d7a5a5` | Known failures and skips of the `referrer-policy/` cases |
| `wpt.content-security-policy.expectations` | WPT `3d7a5a5` | Known failures and skips of the `content-security-policy/` cases |
| `wpt.mixed-content.expectations` | WPT `3d7a5a5` | Known failures and skips of the `mixed-content/` cases |
| `wpt.service-workers.expectations` | WPT `3d7a5a5` | Known failures and skips of the `service-workers/` cases |
| `wpt.shadow-dom.expectations` | WPT `3d7a5a5` | Known failures and skips of the `shadow-dom/` cases |
| `wpt.navigation-api.expectations` | WPT `3d7a5a5` | Known failures and skips of the `navigation-api/` cases |
| `wpt.webvtt.expectations` | WPT `3d7a5a5` | Known failures and skips of the `webvtt/` testharness cases and its out-of-scope documents |
| `wpt.webvtt-reftest.expectations` | WPT `3d7a5a5` | Known failures and skips of the 254 `webvtt/` rendering reftests, each with a reason |
| `wpt.fetch.expectations` | WPT `3d7a5a5` | Known failures and skips of the `fetch/` cases |
| `wpt.cookies.expectations` | WPT `3d7a5a5` | Known failures and skips of the `cookies/` cases |
| `wpt.xhr.expectations` | WPT `3d7a5a5` | Known failures and skips of the `xhr/` cases |
| `wpt.url.expectations` | WPT `3d7a5a5` | Known failures and skips of the `url/` JSON cases |
| `wpt.url-harness.expectations` | WPT `3d7a5a5` | Known failures and skips of the `url/` documents and script tests |
| `wpt.css.expectations` | WPT `3d7a5a5` | Known failures and skips of the `css/` testharness cases |
| `wpt.reftest.expectations` | WPT `3d7a5a5` | Known failures and skips of the `css/` reftests, each with a reason |

The counts of the last run are in
[`docs/conformance/README.md`](../../docs/conformance/README.md).

The `wpt.expectations` entries cover `html/syntax/parsing/resources/*.dat`, run
by `zip-wpt-html-parser`. The `wpt.dom.expectations` entries cover `dom/`, run by
`zip-wpt-harness` through `testharness.js`. The `wpt.domparsing.expectations`
entries cover `domparsing/`, through the same harness. The `mathml/` area is
split by owning runner: `wpt.mathml.expectations` covers the 217
`testharness.js` files run by `zip-wpt-harness`, and
`wpt.mathml-reftest.expectations` covers the 283 reftests run by
`zip-wpt-reftest --filter mathml`. The harness records a skip for each MathML
reftest, but that skip is not the file's final state; the record merges by path
and uses the reftest runner's outcome for those 283 files. The `apng/` area
and the `png/` area are split the same way: `wpt.apng.expectations` and
`wpt.png.expectations` cover the harness files, and
`wpt.apng-reftest.expectations` and `wpt.png-reftest.expectations` cover the
reftests run by `zip-wpt-reftest --filter apng` and `--filter png`. The harness
skip lines for those reftest files are not their final state; the record
merges by path and uses the reftest runner's outcome. The `wpt.html.expectations` entries cover `html/`, through the
same harness. The `wpt.svg.expectations`, `wpt.referrer-policy.expectations`,
`wpt.content-security-policy.expectations`, `wpt.mixed-content.expectations`,
`wpt.service-workers.expectations`, `wpt.shadow-dom.expectations`,
`wpt.navigation-api.expectations` and `wpt.webvtt.expectations` entries cover
their areas, through the same harness. For `webvtt/`, `zip-wpt-reftest --filter
webvtt` owns the 254 rendering reftests in `wpt.webvtt-reftest.expectations`;
the harness's skip lines for those files are not their final state, and the
record merges by path. The `wpt.conformance-checkers.expectations` entries cover
`conformance-checkers/`, run by `zip-wpt-validator` against the
`markup-validator` brick. The `wpt.fetch.expectations` entries cover `fetch/`, through the same harness. The `wpt.cookies.expectations` and
`wpt.xhr.expectations` entries cover `cookies/` and `xhr/` the same way. The `wpt.css.expectations` entries cover the `css/` testharness cases, run by
`zip-wpt-harness`; reftests and support files without a testharness script are
not recorded there. `zip-wpt-reftest` also accepts an `svg/` filter and renders
root `.svg` documents, but the full `svg/` reftest set stays in
`wpt.svg.expectations` as harness skips until a full reftest baseline moves
that ownership. The `wpt.url.expectations` entries cover the JSON cases of `url/`, run by
`zip-wpt-url` against the `whatwg-url-parser` brick. The
`wpt.url-harness.expectations` entries cover the `.html` and `.xhtml` documents
and the script tests of `url/`, run by `zip-wpt-harness`.

Every other top-level WPT area has its own `wpt.<area>.expectations` file,
with the lowercase area name as slug (for example `wpt.wai-aria.expectations`,
`wpt.scroll-animations.expectations` and `wpt.fileapi.expectations`). The
areas are listed in `tests/tools/longtail-areas.txt` and run through
`zip-wpt-harness` by `tests/tools/run-subdir.sh` one subfolder scope at a time
with a 20 second per-file limit. Some of their files need hardware, a worker
runtime, a network service or WebDriver; the harness records them as a failure
or skip with a reason.

## Why these files exist

The test policy (`docs/07-testing.md` §16, `tests/README.md`) says:

- Never change an upstream test to make Zip pass.
- Record every known failure with a reason and an owner.
- An unexpected failure fails CI. An unexpected pass is reported.
- Pull requests run the affected scopes from `scopes=auto`; the full suite
  runs on `main` and nightly.

An expectation file is the record. `zip-conformance` compares it with a run and
enforces the rule. A failing test is never skipped silently.

## Expectation file format

`tests/zip-expectations/wpt.expectations`:

```text
# zip-conformance expectations v1
suite wpt
revision 1b2c3d4e5f60718293a4b5c6d7e8f90123456789
fail html/syntax/parsing/template.html @html templates are not parsed yet
skip css/selectors/has.html @css selectors are not parsed yet
```

Rules:

- `#` starts a comment. Blank lines are ignored.
- `suite NAME` is required, once. Use `wpt`.
- `revision PIN` is required, once. It is the lowercase forty character commit
  hash that the suite submodule is checked out at.
- `fail PATH OWNER REASON` records a test that runs and fails.
- `skip PATH OWNER REASON` records a test that is not run yet.
- `PATH` is relative to the suite root. It has no leading `/`, no `\`, no empty
  or dot segment and no whitespace.
- `OWNER` is a handle that starts with `@`, such as `@html` or `@css.layout`.
- `REASON` is free text and must not be empty. Name the failing or skipped
  case count of the file, so the entry says how far the file is from passing.

A path appears once per file. Add an entry only with the suite revision that
reproduces it.

One WPT subfolder is checked alone with `compare --scope DIR`: both the
expectations and the results are restricted to paths under `DIR`, and
`--complete` then requires a result for every expectation of that subfolder
only. `--scope DIR/` keeps only the files directly in `DIR`. The harness
writes a scope run with `zip-wpt-harness -- DIRECTORY/SUB`, and
`tests/tools/run-subdir.sh SCOPE` runs every runner that owns the scope and
compares it that way.

## Results file format

A suite runner writes it after one run:

```text
# zip-conformance results v1
suite wpt
revision 1b2c3d4e5f60718293a4b5c6d7e8f90123456789
pass html/syntax/parsing/basic.html 300ms
fail html/syntax/parsing/template.html 1200ms
skip css/selectors/has.html 0ms
```

`suite` and `revision` are required and must match the expectation file. Every
result names `pass`, `fail` or `skip` and a path. A `pass` or `fail` line may
carry the duration of the test file in milliseconds before the end of the line,
such as `300ms`. A `skip` line may carry the duration right after the path,
followed by an optional reason. The duration is optional, so a runner that does
not measure a file writes the line without it. The harness records the duration
of every file, passing ones included. `zip-conformance merge` keeps the
duration of every outcome.

## Baseline a new area

A new area starts from one real run, never from a hand-written list. The
runner writes a results file and a log of the per-file counts, and `baseline`
turns them into an expectation file:

```sh
cargo run -p zip-wpt-harness -- AREA --out target/wpt.area.results \
  --details 2>target/wpt.area.log
cargo run -p zip-conformance -- baseline \
  --results target/wpt.area.results \
  --expectations tests/zip-expectations/wpt.area.expectations \
  --owner @wpt.area --log target/wpt.area.log
```

A passing file gets no entry. Every failing file becomes `fail` and every
skipped file becomes `skip`, with the counts from the log. `--force` replaces
an existing file. The entries are a baseline, not a verdict: triage them and
move a fixed case out of the file.

## Commands

```sh
# Validate every expectation file and list its entries.
cargo run -p zip-conformance -- check

# Run the pinned WPT parser cases, then compare the run with its expectations.
cargo run -p zip-wpt-html-parser -- --out target/wpt.results
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.expectations \
  --results target/wpt.results

# Complete scope run: every recorded expectation of the scope must have a result.
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.expectations \
  --results target/wpt.results \
  --complete

# Run one dom testharness.js scope, then compare it alone with --scope --complete.
cargo run -p zip-wpt-harness -- dom/nodes --out target/wpt.dom.nodes.harness.results
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.dom.expectations \
  --results target/wpt.dom.nodes.harness.results \
  --scope dom/nodes --complete
```

Exit codes: `0` success, `1` unexpected failure, missing result in a complete
run, or an unreadable file, `2` a command line usage error.

A recorded failure that the runner skipped is counted as `skipped_by_runner`,
and a recorded skip that the runner executed is counted as a stale skip. Both
are reported and neither fails the run. Remove a stale skip once the test runs
for real.

## Pinning a suite

The suite is already added as a shallow submodule pinned to one commit. The
steps below show how, and how to change a pin:

```sh
git submodule add --depth 1 https://github.com/web-platform-tests/wpt tests/wpt
git -C tests/wpt rev-parse HEAD    # the value for the revision line
```

To move a pin, check out the new commit in the submodule, update the `revision`
line of the `<suite>.expectations` files and `tests/README.md`, then run the
suite again and adjust the entries. `zip-conformance compare` rejects a run whose pin
differs.
