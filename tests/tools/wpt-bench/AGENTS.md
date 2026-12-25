# zip-wpt-bench

## Responsibility

Measures how much time and memory Zip and Chromium need to load and render
the same WPT files. One pinned WPT checkout is served by one local WPT
harness server (`zip_wpt_harness::HarnessServer`). Every browser loads the same
manifest file from that server.

It measures; it does not judge correctness. The WPT verdict of Zip comes from
`zip-wpt-harness` and `zip-conformance`. The manifest only lists files that Zip
passes at the pinned WPT revision.

## Files

- `wpt-manifest.txt`: the versioned benchmark manifest. Lines `class NAME` and
  `area NAME` set the context; every other line is one WPT test file relative
  to the suite root. `# wpt-revision PIN` records the pin.
- `src/manifest.rs`: the manifest parser and its error type.
- `src/measure.rs`: browser detection, the timing/memory run, the Chromium and
  Chromium command line, and the Zip `--zip-worker` body.
- `src/main.rs`: the command line and the tab-separated results file.

## Public API

- `parse_manifest`, `read_manifest`, `Manifest`, `Entry`, `ManifestError`.
- `measure_manifest`: run every manifest entry in each selected browser.
- `zip_worker`: load one URL in Zip, render once and return `Metrics`.
- `Measurement`, `Metrics`, `Browser`, `BrowserPaths`, `detect_browser`.
- `--zip-worker URL`: internal mode; loads one page in Zip and prints
  `key=value` lines for the parent process.

## Invariants

- The manifest stays outside `tests/wpt`, which is read-only.
- Every browser runs the same URL of the same server, at the same viewport.
- Only files that both Zip and Chromium pass at the pin enter the manifest.
- Every browser and file is measured `runs` times (default 3) and the record
  keeps the median wall time, peak memory and Zip counters, plus the minimum
  and maximum wall time.
- The WPT verdict is recorded next to the figures: for Zip from
  `zip-wpt-harness` over the same checkout, for Chromium from the
  `testharness.js` result table in the dumped DOM. A page with no result rows
  is `unknown`.
- Chromium runs with a 3 second virtual time budget so the test scripts finish
  before `--dump-dom`.
- Browsers run one after another, so they never share CPU or memory.
- Each browser measurement is a fresh child process. Peak RSS comes from
  `/usr/bin/time` (`-l` on macOS, `-v` on Linux) when the tool exists.
- The Zip child measures the same work for every file: navigate over the
  network, wait for `complete`, render the viewport once, read `PageMetrics`.
- Page scripts are not run by the Zip worker yet. The WPT test scripts run in
  `zip-wpt-harness`, which gives the Zip WPT verdict and script-mode check.
- A browser that is missing on the machine gives the status `unavailable`, not
  a failure.
- Chromium gets `--host-resolver-rules` that map the WPT hosts to loopback.
- Results are tab-separated with a header row; errors go to stderr.

## Performance and memory discipline

- Measure before and after a change before claiming an improvement.
- Track time and peak memory separately for every browser, class and area.
- Never sacrifice correctness or file selection for a faster run.
- Keep the manifest at files Zip passes; a file that regresses leaves the
  manifest only after the verdict is rechecked with `zip-wpt-harness`.
- Keep the same URL, viewport, concurrency and script policy across browsers.
- Do not add an execution-time limit without a measured baseline.
- Report the exact command, manifest and revision with any comparison.

## Commands

```sh
cargo run -p zip-wpt-bench
cargo run -p zip-wpt-bench -- --runs 1 --out target/bench.tsv
cargo run -p zip-wpt-bench -- --browsers zip --out target/bench.zip.tsv
cargo clippy -p zip-wpt-bench --all-targets --no-deps -- -D warnings
```
