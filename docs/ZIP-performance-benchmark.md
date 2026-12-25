# Zip WPT benchmark

[Roadmap](plan/performance-memory-roadmap.md) defines what to measure. This page
records the exact environment, the manifest, the method and the baseline of the
Phase 0 benchmark.

## Purpose

One pinned WPT checkout is served by one local WPT harness server. Every
browser loads the same manifest files from that server, at the same viewport.
The benchmark records the median wall time and peak resident memory for each
run, and Zip also reports its own timing and memory counters. Next to the
figures it records the WPT verdict of the file.

The benchmark measures cost. Correctness stays with WPT. A speed figure is
valid only next to a passing WPT result.

## Environment

- Date: 2026-12-21.
- Machine: Apple M4, 16 GiB memory, macOS 27.2.1 (build 26B131).
- WPT pin: `3d7a5a5ccb0373abe7072dab20be08072ac99753` (`tests/wpt`).
- Zip: working tree on commit `3cd43fe89fa050a41920eb4e3d01a0fd767186f1`.
- Zip build: `cargo build --release -p zip-wpt-bench`.
- Comparison browser: Google Chrome `159.0.8154.113` headless.
- Viewport: 1280x720, device scale factor 1.
- Runs: 3 per browser and file, aggregated by median.

## Manifest

`tests/tools/wpt-bench/wpt-manifest.txt` is the versioned manifest. It lists 21
WPT test files that both Zip and Chromium pass at the pin, grouped by workload
class and area:

| Class | Files | Workload |
|---|---|---|
| `static` | 2 | small `testharness.js` documents |
| `dom` | 3 | DOM construction and query tests |
| `domparsing` | 3 | `innerHTML`, `outerHTML`, `DOMParser` |
| `html-parsing` | 2 | document write and rendering tests |
| `css-style` | 4 | cascade, CSSOM and selector parsing |
| `svg` | 2 | SVG painting and computed style |
| `mathml` | 1 | MathML CSS parsing |
| `network` | 2 | `fetch` content-length and referrer |
| `images` | 2 | lazy image loading with a decoded PNG |

A file enters the manifest only when its WPT verdict passes in both Zip and
Chromium. Four files where Chromium fails and the CSS reftest files were
removed; reftests need a pixel comparison runner instead of the
`testharness.js` table.

## Method

1. `zip-wpt-bench` starts one `HarnessServer` over the pinned checkout.
2. For each manifest file it builds one URL from the server origin.
3. Browsers run one after another, never at the same time.
4. Every run is a fresh child process under `/usr/bin/time -l`, so peak
   resident set size comes from the operating system.
5. Zip runs its own `--zip-worker` mode: navigate over HTTP, wait for lifecycle
   `complete`, render the viewport once, then read `zip_engine::PageMetrics`.
   The worker also reports its resident set size at the end through `ps`.
6. Chromium runs headless (`--headless=new --disable-gpu --dump-dom`) with a
   3 second virtual time budget and `--host-resolver-rules` that map the WPT
   hosts to loopback. The page runs its scripts, so the dumped DOM carries the
   `testharness.js` result table.
7. The WPT verdict of Zip comes from `zip-wpt-harness` over the same checkout
   and the same scripts. The verdict of Chromium is read from that result
   table: any failing, timed-out or not-run test row makes the file fail; at
   least one passing row with no failing row makes it pass.
8. Each browser and file runs 3 times. The record holds the median wall time,
   peak memory and Zip counters, plus the minimum and maximum wall time.
9. Results are written as one tab-separated row per browser and file.

## Counters

`zip_engine::PageMetrics` reports, in microseconds and bytes:

- `navigation_us`: navigation start to `complete`;
- `parse_us`: document parse;
- `style_layout_us`: resource loading, style computation and layout;
- `paint_us`: one viewport paint;
- `decoded_images_bytes`: decoded pixels in the shared image cache;
- `cached_resources_bytes`: resource bytes in the per-page cache.

Style and layout share one counter because `zip-layout` exposes them as one
call. Raster and composite do not exist as separate phases yet.

## Baseline (medians of 3 runs, 2026-12-21)

Both browsers pass the WPT tests of all 21 files.

| Browser | Files ok | WPT pass | Wall ms (min / median / max of medians) | Peak RSS bytes (min / median / max of medians) |
|---|---|---|---|---|
| Zip | 21 | 21 | 22 / 35 / 102 | 18,857,984 / 18,972,672 / 20,086,784 |
| Chromium | 21 | 21 | 708 / 1,111 / 2,277 | 210,894,848 / 213,237,760 / 227,983,360 |

Zip page counters (microseconds and bytes, min / median / max over 21 files):

| Counter | min | median | max |
|---|---|---|---|
| `navigation_us` | 5,014 | 9,766 | 36,700 |
| `parse_us` | 30 | 60 | 150 |
| `style_layout_us` | 206 | 387 | 853 |
| `paint_us` | 279 | 545 | 641 |
| `decoded_images_bytes` | 0 | 0 | 40,000 |
| `cached_resources_bytes` | 0 | 0 | 91 |

Median per class, Zip against Chromium:

| Class | Files | Zip wall ms | Zip peak RSS | Chromium wall ms | Chromium peak RSS |
|---|---|---|---|---|---|
| `static` | 2 | 23 | 18,989,056 | 913 | 215,654,400 |
| `dom` | 3 | 23 | 19,120,128 | 1,030 | 221,609,984 |
| `domparsing` | 3 | 36 | 18,972,672 | 1,672 | 212,418,560 |
| `html-parsing` | 2 | 37 | 19,070,976 | 1,630 | 213,131,264 |
| `css-style` | 4 | 55 | 18,898,944 | 1,809 | 214,138,880 |
| `svg` | 2 | 29 | 18,972,672 | 756 | 211,705,856 |
| `mathml` | 1 | 24 | 18,939,904 | 1,111 | 212,647,936 |
| `network` | 2 | 30.5 | 18,964,480 | 1,247 | 213,204,992 |
| `images` | 2 | 39.5 | 19,988,480 | 790.5 | 211,533,824 |

## What the baseline shows

- Zip wall time is dominated by process start and navigation: about 35 ms per
  run, of which about 10 ms is navigation and under 1 ms each is parse,
  style/layout and paint.
- Inside Zip, HTTP fetch and document setup dominate navigation work. Parse,
  style/layout and paint are each under 1 ms on these files.
- Peak RSS of a Zip worker is about 19 MB. Almost all of it is the process and
  V8 base. The two image files raise it by about 1 MB and decode 40,000 bytes
  of pixels each.
- Chromium headless peak RSS is about 213 MB and wall time about 1.1 s. Most of
  that is browser startup, so the gap includes startup, not only page work.
- The largest Zip time consumers are process startup, navigation fetch and
  paint. The largest memory consumers are the process and V8 base, the decoded
  image cache and the page resource cache. Document and render cache bytes are
  not counted yet.

## Limits

- Chromium runs without the WPT testdriver vendor, so tests that call
  `test_driver` fail in Chromium here and stay out of the manifest.
- CSS reftests are not in the manifest: their verdict needs pixel comparison,
  not the `testharness.js` table.
- Zip script mode is measured by the WPT verdict run in `zip-wpt-harness`. The
  Zip timing counters cover document load and render without page scripts.
- Style and layout share one counter; raster, composite, per-page document and
  render cache memory are not separate counters yet.
- The manifest has 21 files and no long session, multi-tab or pressure
  scenario yet.

## Reproduce

```sh
# Full run: Zip and Chromium, 3 runs per file, median in the results.
cargo build --release -p zip-wpt-bench
./target/release/zip-wpt-bench --out target/wpt-bench.results

# Quick pass with one run per file.
./target/release/zip-wpt-bench --runs 1 --out target/bench.quick.tsv
```

CI runs the benchmark with one run per file and uploads
`target/wpt-bench.results` as the `wpt-benchmark` artifact.
