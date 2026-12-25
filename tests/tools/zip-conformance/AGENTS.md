# zip-conformance

## Responsibility

Tracks conformance expectations for the WPT suite. It parses the
versioned expectation files under `tests/zip-expectations/`, parses the results
file that a suite runner writes, and compares the two. It fails a run on an
unexpected failure, reports an unexpected pass and checks that both files pin
the same suite revision. It also writes a baseline expectation file from one
results file, so a new area starts from a real run. `update` rewrites one
expectation file from a new run and keeps the owner and reason of every entry
that still fails or is skipped, so a passing file drops out with one command.

It runs no test suite itself, reads no web content and knows no engine type.
Suite runners live in `tests/tools`.

## Public API

- `parse_expectations`, `ExpectationFile`, `Expectation`, `ExpectedStatus`.
- `parse_results`, `ResultFile`, `Observation`, `ObservedStatus`. An
  observation carries an optional `duration_ms`, written as `300ms` after the
  path of a `pass` or `fail` line, or right after the path of a `skip` line.
- `merge_results`, `MergeError`: merge the results files of one suite run.
- `compare`, `Comparison`, `CompareError`.
- `FormatError`: typed failures for both file kinds.

## Invariants

- Both files start with `suite` and `revision`. The revision is a lowercase
  forty character commit hash, so a suite cannot silently move.
- Every expectation has an owner handle (`@name`) and a non-empty reason.
- Test paths are suite-relative: no leading `/`, no `\`, no empty or dot
  segment, no whitespace. A path appears once per file.
- `compare` rejects a suite or revision mismatch before it looks at outcomes.
  `compare --scope DIR` restricts both the expectations and the results to the
  test paths under one subfolder, so one subfolder is checked alone and
  `--complete` covers that subfolder only. With no scope it compares every path.
- `merge` keeps the outcome of every path once: the files must name one
  suite and pin one revision, and a path in two files is an error. The merged
  outcomes are in path order and keep the duration of each outcome.
- An unexpected failure fails the comparison. An unexpected pass is reported
  and does not fail it. A recorded failure that the runner skipped is counted
  as `skipped_by_runner`, and a recorded skip that the runner executed is
  counted as a stale skip; both are reported and neither fails the run.
- A recorded expectation without a result fails only a complete run. Manual
  scope runs stay green; each complete scope run uses `--complete`.
- `update` keeps an entry whose path has no result in the new run, so an update
  from a filtered run does not drop other entries. It needs `--owner` when the
  run has a failing or skipped path that is not in the file yet.
- The crate has no dependencies and forbids `unsafe`.

## Reporting discipline

- Never treat a skipped, stale or unexecuted test as passed. Compare counts
  for pass, fail, skip and time-out separately.
- Update `docs/conformance/README.md` and `tests/zip-expectations/` from the
  same real run. Take numbers from the run, never from memory.
- Preserve reproducible results: the results file, expectation file and suite
  revision must match.
- Investigate an unexpected pass or failure before updating an expectation.
- Measure run time and memory when the comparison changes; do not add a limit
  without a measured baseline.

## Module layout

| File | Responsibility |
|---|---|
| `src/lib.rs` | Crate docs, modules, re-exports |
| `src/format.rs` | `FormatError`, token splitting, name, pin, path and owner rules |
| `src/expectations.rs` | Expectation file parser |
| `src/results.rs` | Results file parser and outcome map |
| `src/compare.rs` | Comparison rules and `Comparison` |
| `src/cli.rs` | Argument parsing for the binary |
| `src/main.rs` | `check`, `compare`, `merge`, `baseline` and `update` commands, exit codes, output |

## Dependencies

None. Do not add a table parser or a serialization crate while a line format
covers the need.

## Tests

```sh
cargo test -p zip-conformance
cargo clippy -p zip-conformance --all-targets -- -D warnings
cargo run -p zip-conformance -- check

# Write an expectation file from one run. `--log` carries the per-file counts
# that the runner writes to stderr, so every reason names them.
cargo run -p zip-conformance -- baseline \
  --results target/wpt.area.results \
  --expectations tests/zip-expectations/wpt.area.expectations \
  --owner @wpt.area --log target/wpt.area.log

# Update an existing expectation file from one run; existing reasons stay.
cargo run -p zip-conformance -- update \
  --results target/wpt.area.results \
  --expectations tests/zip-expectations/wpt.area.expectations \
  --owner @wpt.area --log target/wpt.area.log

# Merge the results files of the shards of one run.
cargo run -p zip-conformance -- merge \
  --out target/wpt.area.results target/wpt.area.*.results
```

There is no test of this tool. The suites are its check: run a suite runner and
`zip-conformance compare` as above. The format is documented in
`tests/zip-expectations/README.md`.
