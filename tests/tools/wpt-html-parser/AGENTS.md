# zip-wpt-html-parser

## Responsibility

Runs the html5lib tree construction cases of the pinned WPT checkout. WPT drives
`html/syntax/parsing/resources/*.dat` through a browser and a JavaScript
harness; Zip has no JavaScript, so this crate reads the same files, parses each
case with `html5lib-parser` and compares the tree dump. It never writes to the WPT
checkout and never changes an upstream file.

It runs no other part of WPT. Browser APIs, layout, rendering and the WebDriver
harness arrive with their milestones.

## Public API

- `parse_dat`, `Case`, `Scripting`: the `.dat` file reader.
- `serialize_document`: the `.dat` tree dump of a `zip-dom::Document`.
- `run_suite`, `RunSummary`, `FileOutcome`, `RunError`: one suite run and its
  results file.
- `CaseFailure`, `Difference`: every failing case, its input and its first
  differing dump line. `--failures` prints them; `--details` prints the case
  counts of every file.

## Invariants

- The `.dat` reader follows `html/syntax/parsing/resources/test.js` and the
  format in `resources/README.md`: cases end at a blank line, section text keeps
  its lines, and one newline is removed at a case boundary.
- The dump follows the same harness: `#document` on the first line, one space of
  padding per level after the `|`, attributes on their own lines sorted by name,
  text in quotes, comments as `<!-- data -->`.
- A case that needs fragment parsing or the scripting flag is not run. A file
  passes only when every case in it passes, and it is skipped when no case can
  run.
- One result per `.dat` file, in the `zip-conformance` results format. Failures
  are data, not errors: the binary exits `0` when the run finished, and
  `zip-conformance compare` decides pass or fail.
- The crate reads its input through `html5lib-parser`'s public API only. It forbids
  `unsafe` and does not belong to the engine.

## Dependencies

`html5lib-parser`, `zip-dom` and `zip-conformance` (for the results status
type). Never
depend on the shell, on `zip-ffi`, or on network and JavaScript crates.
`html5lib-parser` is a brick of the project: a case that fails because of the
parser is fixed in the brick, suite first, and committed there. Run the brick's
own tests in `third-party/html5lib-parser`.

## Tests

```sh
cargo test -p zip-wpt-html-parser
cargo clippy -p zip-wpt-html-parser --all-targets -- -D warnings
cargo run -p zip-wpt-html-parser -- --out target/wpt.results
```

Tests cover the `.dat` reader, the dump format and a suite run over a small
temporary case directory. They do not need the WPT submodule. The real corpus is
run by the command above and by CI. Run the case that covers the change, before and after it.

`tests/expectations.rs` joins the runner with the checker: a matching
expectation passes, a missing one fails the check, and a stale one is reported
as an unexpected pass. Keep it current when either file format changes.

Use `--details` to print the case counts of every file; the expectation entries
name those counts. Use `--filter NAME --failures` to see the causes of one small
case file before changing the parser.

## Testing discipline

- Run one failing case with `--filter NAME --failures` before the change and
  again after it.
- Treat the html5lib cases as the regression suite. Run the related directory
  subset before a commit, and the full suite in CI or nightly.
- Track passed, failed, skipped and timed-out cases separately; never count a
  skipped case as passed.
- Measure run time and memory when the reader or dumper changes.
- Do not add a time limit without measuring the current baseline.
