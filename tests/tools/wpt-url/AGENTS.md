# zip-wpt-url

## Responsibility

Runs the WPT `url/` cases against the `whatwg-url-parser` brick. It reads the JSON
files of the pinned checkout, parses each case with the brick and compares the
normalized components. It never writes to the WPT checkout and never changes an
upstream file.

It runs no browser, no network and no engine code.

## Public API

- `run_suite`: one suite run and its results file.
- `RunSummary`, `FileOutcome`, `Failure`: the counts, the records and the first
  difference of every failed case.
- `RunError`: typed read and format failures.
- `parse_json`, `Json`, `JsonError`: the JSON reader the data files need.

## Invariants

- One result is written per JSON file. A file passes only when every case in it
  passes.
- `urltestdata.json`, `setters_tests.json` and `toascii.json` run. The
  percent-encoding after a legacy encoding is skipped, with a reason and its
  case count, until the brick implements it.
- A setter case parses `href`, applies the setter of its group with
  `new_value` and compares the members of `expected`.
- A `toascii.json` case passes when `domain_to_ascii` matches its `output`, or
  when the output is null and the call fails.
- A case with `"failure": true` passes only when the parse returns an error.
- The components compared are `href`, `origin`, `protocol`, `username`,
  `password`, `host`, `hostname`, `port`, `pathname`, `search` and `hash`.
- The origin is `scheme://host[:port]` for `http`, `https`, `ws`, `wss` and
  `ftp`, and `null` for every other scheme.
- Comment strings in the JSON arrays are documentation, not cases.
- Failures are data, not errors: the binary exits `0` when the run finished,
  and `zip-conformance compare` decides pass or fail.
- The crate forbids `unsafe` and is not part of the engine.

## Dependencies

`whatwg-url-parser` and `zip-conformance`. The workspace has no JSON crate, so the
reader is part of this crate; do not add a dependency while the line format and
the files cover the need.

## Module layout

| File | Responsibility |
|---|---|
| `src/lib.rs` | Crate docs and re-exports |
| `src/json.rs` | Minimal JSON reader |
| `src/runner.rs` | Suite run, case comparison and results file |
| `src/main.rs` | Command line |

## Tests

```sh
cargo test -p zip-wpt-url
cargo clippy -p zip-wpt-url --all-targets -- -D warnings
cargo run -p zip-wpt-url -- --out target/wpt.url.results --details
```

There is no test of this tool. The suite is its check: run
`zip-wpt-url` and `zip-conformance compare` as above.

Use `--details` for the case counts of every file and `--failures` for the
first difference of every failed case.

## Testing discipline

- Run the smallest affected case first, then the related JSON file before a
  commit; the full `url/` suite runs in CI or nightly.
- Track passed, failed, skipped and timed-out files separately; never count a
  skipped file as passed.
- Investigate unexpected failures and new skips; never edit an upstream case.
- Preserve reproducible results by recording the revision, filter and results
  path.
- Measure run time and memory when the runner or parser changes.
