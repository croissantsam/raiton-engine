# 16. Test Infrastructure

### Test levels

Zip runs one level of tests: level 3, the conformance suites. Level 1 is a unit
test and level 2 is an integration test; Zip has neither.

- The suite is WPT, run by the runners in `tests/tools`. It decides what
  correct behavior is.
- When a suite case covers the behavior, that case is the test to pass. Run it
  before the change and again after it.
- Do not write a test of your own. A behavior with no case is a gap, and
  `docs/conformance/README.md` records it.
- Never edit an upstream case. Record a known failure in
  `tests/zip-expectations/` instead.
- Reftests run only in CI. Never run `zip-wpt-reftest` locally, not even a
  filtered subset or `smoke.txt`, and never run a reftest scope of
  `tests/tools/run-subdir.sh` locally. The binary refuses to run outside CI,
  and the script skips reftest branches locally.

### WPT

Validates browser APIs and web platform behavior.

- Use a pinned WPT submodule.
- Never modify upstream tests to make Zip pass.
- The html5lib tree construction cases run natively through
  `zip-wpt-html-parser`, and the `testharness.js` cases of `dom/`, `domparsing/`,
  `mathml/`, `html/`, the eight area harnesses and part of `fetch/` run through
  `zip-wpt-harness` over loopback HTTP.
- Track known failures in versioned expectations.
- Unexpected failures must fail CI.
- Pull requests run the fast checks, then the affected scopes from
  `scopes=auto` based on the diff with the base branch.
- Run every subfolder scope on `main` and in nightly CI. Complete runs happen
  only on `main`.

### Expectations

Versioned expectation files live in `tests/zip-expectations/` and follow the
policy above.

- Each file pins the exact upstream suite revision and records known failures
  and tests that are not run yet, each with a reason and an owner.
- A suite run writes a results file that pins the same revision.
- `zip-conformance` compares both and exits non-zero on an unexpected failure,
  and on a missing result in a complete run.
- Unexpected passes are reported without failing the run.

The format is documented in `tests/zip-expectations/README.md`.

### Test by subfolder

Zip tests one WPT subfolder at a time. A scope is a subfolder such as
`html/canvas`, or `ZONE/` with a trailing slash for the files directly in one
WPT directory.

- `tests/tools/run-subdir.sh --list ZONE` lists the scopes of one zone.
- `tests/tools/run-subdir.sh SCOPE` runs the scope with every runner that owns
  it and compares it alone with `zip-conformance compare --scope SCOPE
  --complete`.
- `zip-wpt-harness --list ZONE` prints the same scopes and `--direct` runs the
  files directly in a directory.
- CI runs WPT by subfolder scope. `tests/tools/ci-scopes.py` plans the
  matrix from the `scopes` input of a manual run, from `scopes=auto` on pull
  requests and on pushes to a branch other than `main`, or from every scope
  on a push to `main` (dedicated areas plus `tests/tools/longtail-areas.txt`).
  With `auto`,
  `tests/tools/affected-scopes.py` maps changed files through
  `tests/tools/scope-map.json`; an unknown source file fails the plan. A small
  selection keeps one job per scope. A complete run keeps large scopes alone
  and groups small scopes into balanced batch jobs; every scope in a batch
  still runs `run-subdir.sh SCOPE` and compares its own scope alone with
  `--scope --complete`. CI does not merge scopes or compare a whole area.
- Before a push, `tests/tools/pre-push.sh --auto` (or
  `tests/tools/pre-push.sh SCOPE...`) runs `fmt`, `clippy` and each affected
  scope. Reftests stay skipped locally.

### Conformance status

`docs/conformance/` is the record: `README.md` holds the global whole-suite
score and the index, and one page per root WPT directory,
`docs/conformance/<area>.md`, holds that area's totals, its per-subfolder table
and its notes. `README.md` at the repository root keeps none.

- Report the scope of the whole suite at the pin. WPT completion is the number
  of WPT test files that pass whole divided by all WPT test files. A test file
  carries a `testharness` script or a reftest link; support and reference files
  do not count. A file passes only when every test it declares passes.
- Take the counts from a real suite run, never from memory.
- Keep the global state table in "The record" at the top of
  `docs/conformance/README.md`. Every area count lives on its own area page.
- Update the area page in the same change that moves its numbers. An advance
  is not done until the page matches a real run. The pages are generated
  output and never edited by hand: update `tests/tools/conformance-record.tsv`
  from the run, then run `tests/tools/conformance-pages.py --refresh`. A note
  lives with its prose under `tests/tools/conformance-prose/`.
  `tests/tools/conformance-pages.py --check` must pass; CI runs it.
- Completion is the passing test files divided by all test files, rounded to
  one decimal place. The test-file counts stay next to the percentage.
- A suite with no harness, or with no passing check yet, reports 0% and says
  why.

### Bricks

A part of the engine that one suite can test whole is a brick under
`third-party/`, in a repository of its own (§4). The brick runs its own suite and
its own `cargo test`, because the Raiton workspace excludes `third-party/`. A failing case
that belongs to the brick is fixed in the brick, suite first, and committed
there.

