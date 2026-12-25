# zip-wpt-reftest

## Responsibility

Finds the WPT reftest cases of the pinned checkout, renders them and compares
the pixels. A reftest carries a `<link rel="match">` or a `<link rel="mismatch">`
reference; WPT renders both pages and compares the images.

It never writes to the WPT checkout and never changes an upstream case.

## Current state

The engine paints a white canvas, the root or body background and the
background of block boxes at any depth, with borders, gradients, corner radii,
text in Ahem metrics or in the suite's default Lato face, outlines, box shadows
and text decoration, so a case reaches the comparison when neither page needs a
resource or an element the engine cannot paint, or holds text in another font.
A page with a script runs it in the engine realm, waits for `load` and
`reftest-wait`, and paints the final state. The recorded `css/` run gives 4,452
pass, 8,902 fail and 5,636 skip. On `css/css-text` the 1,547 cases give 504
pass, 438 fail and 605 skip. `--verify-passes --jobs 4` replays the passes
with Chromium: a pass is a candidate until the browser agrees, because two
engine renders can agree on the same wrong page. The verified run of the pin
(before the text lot) confirms 255 of 1,206 passes and disproves 951, mostly
because Chromium draws
the descriptive text of a page with a real font where the engine draws Ahem
squares.

A blank pair is a skip, never a pass, and only when both images are uniform and
the same color and neither page holds visible content: a uniform pair whose
pages hold content is a skip with its own reason, because layout or paint
dropped the boxes. Two uniform images of different colors are a measured fail.

`--chromium` makes a real browser paint the reference page. The engine's render
of the test page is then compared with Chromium's screenshot, which catches the
case a reftest cannot catch on its own: two pages with the same wrong color.

## Public API

- `run_suite(suite, revision, filter, chrome)`: discovers the cases under one
  scope and records one outcome each.
- `run_suite_with_jobs(suite, revision, filter, chrome, jobs)`: the same run
  with `jobs` workers; results stay in path order, so the results file matches
  a serial run.
- `run_cases(suite, revision, paths, chrome, jobs)`: the same run over an
  explicit list of suite-relative case paths, for the smoke gate.
- `Chrome`: the reference browser, with `Chrome::new(binary, references,
  refresh)` and `Chrome::detect()`.
- `RunSummary`, `Case`, `Outcome`: the records and the results file.
- `RunSummary::per_directory`: one line per directory, for `--summary`.
- `RunError`: typed read failures.
- `DEFAULT_SCOPE`: `css`, the default scope under the suite root.

## Invariants

- One result is written per case file, which is WPT's own granularity.
- A case is a file with a `match` or `mismatch` link type. A file without one is
  not a reftest and gets no result.
- The reference href resolves against the case path, or against the suite root
  when it starts with `/`. A fragment and a query are dropped.
- A case passes only when both pages render and the comparison matches; a
  `mismatch` case passes when the images differ.
- A `fuzzy` annotation relaxes that comparison for its case, and only for it.
  It comes from a `<meta name="fuzzy">` content or from a `fuzzy` attribute on
  the link, and holds `maxDifference;totalPixels`, with optional names and
  `a-b` ranges that take their upper bound. A bare attribute means a small
  tolerance, 1 per channel and 100 pixels, which WPT does not define. A size
  mismatch is never inside an allowance.
- `--verify-passes` replays every pass with Chromium and prints the passes it
  confirms and the ones it disproves, with the first difference. A pass the
  browser contradicts stays visible, because a reftest can pass on two pages
  that share the same wrong paint. `--jobs N` runs N Chromium workers, each with
  its own profile; a screenshot goes to a unique temporary file and is renamed
  into the cache, so two workers never share a half-written PNG.
- `--fail-causes` groups the failures of a run by directory and first
  difference, and writes no results file unless `--out` is given. `--jobs N` (default 4) splits the passes
  between that many workers: each takes its own browser profile, and each
  screenshot goes to a unique temporary name before an atomic rename into the
  cache, so two workers never write one PNG.
- `--fail-causes` groups the failures of a run by directory and by first
  difference, as a table on stderr, so the next feature is chosen from data.
  It changes no result.
- A run without the new flags must write the same results file as before: the
  new options only add output or workers, never a different outcome.
- Failures are data: the binary exits `0` when the run finished, and
  `zip-conformance compare` decides pass or fail.
- The runner uses no network and no WebDriver. A page with a script runs it in
  the engine realm: inline and local external scripts, timers and
  `requestAnimationFrame` on a virtual clock, `load`, and a wait for the removal
  of `reftest-wait`. A pending timer due in a later frame keeps the clock
  stepping until it fires, up to `MAX_FRAMES` (320 frames, about 5.1 s of page
  time); a page that still never
  releases `reftest-wait` keeps the `script` skip. Once `reftest-wait` leaves,
  the runner reads the page clock and paints at that page time through
  `Page::render_at`, so a delayed screenshot sees an animated image at the
  frame of the page time, not the first frame. A page with no script paints at
  time 0.
- The HTML parser of the `html5lib-parser` brick reads each case into a probe
  tree, so only a real `link` element counts. A link inside a comment, a style
  or a script is text, and a misspelled element such as one upstream `<line>`
  is not a link. The parser drops nothing else the runner needs.
- A comparison of two uniform images is a skip in both modes only when they
  hold the same color. Two uniform images of different colors are a failure,
  because the pair disagrees. A uniform same-color pair with visible content on
  either page is a skip with reason `same-color`, not `blank`.
- A skip names what it needs: `text` (a font other than Ahem), `script` (a
  module script, a script that does not finish, or a page that never releases
  `reftest-wait`), `resource` (a file the harness cannot find), `element` (an
  image, a frame or an inline `svg` that the engine cannot paint), `blank` and
  `no-reference`.
- The Chromium reference is the reference page painted by the browser, not the
  test page: the semantics of `match` and `mismatch` stay WPT's.
- A screenshot is cached as PNG under `--references`, one file per reference
  page. `--refresh` takes it again. The official conformance number stays the
  engine against itself; Chromium is the oracle that checks the color.

## Dependencies

`html5lib-parser`, `zip-conformance`, `zip-engine` (public API only) and `png`
to decode a screenshot. The parser is the brick, used by path like `zip-dom`
uses it; a parsing fix goes into the brick, never into this crate.

## Module layout

| File | Responsibility |
|---|---|
| `src/lib.rs` | Discovery, link lookup, path resolution, render, compare, results file |
| `src/script.rs` | Script realm, prelude, timers, `reftest-wait` loop, local script loader |
| `src/tree.rs` | The probe tree that the parser fills |
| `src/chromium.rs` | Chromium screenshot cache and PNG decode |
| `src/main.rs` | Command line |

## Build and run

Reftests run only in CI. Never run `zip-wpt-reftest` locally, not even a
filtered subset or `smoke.txt`. The binary refuses to run unless `CI` or
`GITHUB_ACTIONS` is set. Run a manual CI workflow with the reftest scope on any
branch:

```sh
gh workflow run ci.yml --ref <branch> -f scopes="css/css-backgrounds"
```

A complete run on `main` includes every reftest scope. Locally, run only the
format and clippy checks:

```sh
cargo fmt -p zip-wpt-reftest -- --check
cargo clippy -p zip-wpt-reftest --all-targets -- -- -D warnings
```

The commands below document what CI runs; do not run them on a local machine:

```sh
cargo run -p zip-wpt-reftest -- --filter css/css-color --jobs 4 \
  --out target/wpt.reftest.css-color.results --details
cargo run -p zip-wpt-reftest -- --filter css/css-color --chromium auto \
  --references target/reftest-references \
  --out target/wpt.reftest.chromium.results --details
cargo run -p zip-wpt-reftest -- --verify-passes --jobs 4 \
  --references target/reftest-references \
  --out target/wpt.reftest.verified.results
cargo run -p zip-wpt-reftest -- --filter css/css-backgrounds --fail-causes
cargo run -p zip-wpt-reftest -- --filter css/css-backgrounds --summary
cargo run -p zip-wpt-reftest -- --cases tests/tools/wpt-reftest/smoke.txt \
  --out target/wpt.reftest.smoke.results
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.reftest.expectations \
  --results target/wpt.reftest.css-color.results \
  --scope css/css-color --complete
```

`--jobs N` defaults to one worker per core. Each worker has its own page and
its own Chromium profile, and the results keep the serial path order, so a
parallel run writes the same results file as `--jobs 1`.

`smoke.txt` lists 300 fixed cases across the 15 largest `css/` directories, a
mix of passes and failures. Run it after a directory run to catch a loss
outside the directory that changed. `--fail-causes` lists the top five causes
of each directory.

A Chromium screenshot costs about a second, so a run with `--chromium` needs a
filter. The cache makes the second run free: only a page without a screenshot
starts the browser.

There is no test of this tool. The suite is its check, and it runs only in CI.

## Testing discipline

- Track pass, fail and skip counts separately; never count a skip as a pass.
- Never run a reftest locally. CI runs one dump case and focused `--filter`
  subsets, one subfolder scope at a time.
- Investigate every new failure, skip and time-out; never change a test or a
  reference to hide a bug.
- Preserve reproducible results by recording the filter, revision, jobs,
  browser mode and references directory.
- Measure wall time and memory of a change. Track slow cases and performance
  regressions, and do not change a time limit without a measured baseline.
