# zip-wpt-validator

## Responsibility

Runs the WPT `conformance-checkers/` documents with the `markup-validator`
brick. It checks the markup directly: no server, no V8, no engine code. It
writes one record per file in the `zip-conformance` results format.

## Inputs

- `--suite DIR`: a WPT checkout (default `tests/wpt`). The runner reads the
  four markup extensions under `conformance-checkers/` and `messages.json`.
  The checkout is read-only.
- `--revision PIN`: written to the results file (default: `git rev-parse HEAD`
  in the checkout).
- `--filter PART`: keeps only the suite-relative paths that contain `PART`.
- `--out FILE`: writes the results file to `FILE` instead of stdout.
- `--details` / `--failures`: prints the detail of every file, or of every
  failed file, to stderr.

## Rules

The pass rules follow the reference conformance-checker runner:

- A path with `novalid` must report an error, and the first error must match
  `messages.json` after every Unicode category C character becomes `?`.
- A path with `haswarn` must report no error and its first warning must match
  `messages.json`.
- A path with `hasinfo` must report no error and an info message that matches
  `messages.json`.
- Any other path must report no error and no warning.

The rule family of a file is its directory, or the sibling directory named
after it without the `-isvalid`, `-novalid`, `-haswarn` or `-hasinfo` suffix.
A file outside `ENABLED_FAMILIES` is skipped with "rule family not implemented",
so a checker that runs no rule cannot pass the valid files. A checked file
that reports zero elements fails, and a file that reports zero checked
attributes fails unless it also reports a diagnostic.

`index.html` at the area root is skipped (the reference runner checks only
directories), and `html-its/` is skipped (the reference runner ignores it).

## Output

Each file goes to stderr as `runner: STATUS PATH: detail`, which
`zip-conformance baseline --log` reads as the reason of a skip or a failure. The
results file holds `pass PATH`, `fail PATH` and `skip PATH REASON`.

## Layout

- `src/lib.rs`: crate docs, module declarations, re-exports.
- `src/json.rs`: minimal JSON reader for `messages.json`.
- `src/runner.rs`: discovery, classification, comparison and results file.
- `src/main.rs`: command line.

## Testing discipline

- Run one small filtered subset first, then the affected rule family before a
  commit; the full `conformance-checkers/` suite runs in CI or nightly.
- Track passed, failed, skipped and timed-out files separately; never count a
  skipped file as passed.
- Investigate every unexpected failure and new skip; never edit an upstream
  case or `messages.json`.
- Preserve reproducible results by recording the filter, revision and results
  path.
- Measure run time and memory when the checker changes.

## Checks

```sh
cargo fmt --check
cargo clippy -p zip-wpt-validator --all-targets -- -D warnings
cargo test -p zip-wpt-validator
cargo run -p zip-wpt-validator -- --out target/wpt.conformance-checkers.results --details
cargo run -p zip-conformance -- compare --expectations tests/zip-expectations/wpt.conformance-checkers.expectations --results target/wpt.conformance-checkers.results
```
