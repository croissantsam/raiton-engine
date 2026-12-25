# ZIP --- Performance & Memory Optimization Roadmap

> **Mission:** Build a web engine that aims to outperform Chromium in
> real-world speed while using substantially less memory, without
> compromising web compatibility, correctness, or stability.

This document defines the engineering principles, architecture,
measurement strategy, optimization priorities, and phased implementation
plan for ZIP.

The targets below are **engineering goals, not measured claims**. Every
improvement must be demonstrated through reproducible benchmarks.

------------------------------------------------------------------------

## 1. Product and engineering objectives

ZIP has two equally important optimization objectives:

1.  **Performance-first:** minimize the CPU time, latency, and work
    required to load, render, and interact with web pages.
2.  **Memory-first:** minimize resident memory, peak memory, allocation
    churn, fragmentation, and retained resources.

These objectives must be optimized together. A change that improves
speed by retaining unbounded caches or duplicating large buffers is not
automatically an improvement.

### Primary success metric

Measure the resources required to complete the same useful web task:

-   elapsed time and CPU time;
-   peak and steady-state memory;
-   allocation volume and allocation count;
-   memory retained after navigation and tab closure;
-   frame latency and dropped frames;
-   compatibility and correctness.

The goal is not to win an isolated synthetic benchmark at the expense of
real websites.

------------------------------------------------------------------------

## 2. Architectural direction

Keep the browser shell separate from the web engine. The shell owns
native application concerns; the engine owns web-platform behavior.

``` text
ZIP Browser Shell
  Native UI / windowing / tabs / browser controls
                 |
                 v
ZIP Web Engine (Rust)
  HTML / URL / DOM / CSS / Layout / Paint
  Networking / Fetch / Storage / platform APIs
                 |
                 v
ZIP Rendering Backend
  CPU rasterization + GPU acceleration + compositing
```

The JavaScript runtime should remain a clearly defined subsystem with
explicit integration boundaries.

### Responsibilities

  -----------------------------------------------------------------------
  Subsystem               Primary responsibility  Initial optimization
                                                  direction
  ----------------------- ----------------------- -----------------------
  Browser shell           Windows, tabs, chrome,  Keep UI overhead small;
                          lifecycle               avoid duplicating
                                                  engine state

  HTML parser             Parse markup            Streaming where
                                                  practical; reduce
                                                  temporary allocations

  DOM                     Represent document tree Compact nodes, stable
                                                  IDs, controlled
                                                  lifetimes

  CSS parser / CSSOM      Parse and represent     Intern repeated values;
                          styles                  compact representation

  Style system            Resolve computed styles Style sharing and
                                                  targeted invalidation

  Layout                  Compute geometry        Incremental layout and
                                                  dirty tracking

  Paint                   Produce drawing         Reusable display lists;
                          commands                avoid unnecessary
                                                  intermediate objects

  Rasterization           Convert drawing         Tile-based rendering
                          commands to pixels      where beneficial

  Compositor              Combine visual layers   Minimize surfaces,
                                                  copies, and retained
                                                  textures

  Images                  Decode and manage image Lazy decoding,
                          resources               size-aware caching,
                                                  eviction

  JavaScript              Execute scripts and     Efficient runtime
                          interact with DOM       integration and bounded
                                                  memory

  Networking              Fetch resources         Connection reuse,
                                                  streaming, bounded
                                                  caches

  Storage                 Persist web data        Explicit quotas,
                                                  lifecycle, and cleanup
  -----------------------------------------------------------------------

Do not force every operation onto the GPU. Use CPU and GPU paths
according to measured performance, memory cost, power use, and platform
capabilities.

------------------------------------------------------------------------

## 3. CPU and GPU rendering strategy

### Recommended default

-   Use the **CPU** for parsing, DOM operations, CSS, style resolution,
    layout, and display-list construction.
-   Use the **GPU** for operations where acceleration provides a
    measurable benefit, particularly compositing and suitable
    rasterization workloads.
-   Keep a **CPU fallback** for unsupported hardware, small workloads,
    debugging, and cases where GPU setup or transfer costs outweigh the
    benefit.

### Avoid GPU memory surprises

GPU acceleration is not automatically more memory-efficient. Textures,
render targets, staging buffers, intermediate surfaces, and duplicated
copies can increase total memory use.

ZIP should:

-   account for GPU resources in its memory telemetry;
-   reuse compatible buffers and surfaces;
-   avoid unnecessary CPU↔GPU copies;
-   limit texture and tile caches by bytes;
-   release resources when their owning document or layer is destroyed;
-   avoid retaining off-screen content without a clear benefit;
-   adapt rendering quality or cache retention under memory pressure.

On unified-memory systems, CPU and GPU allocations may draw from the
same physical memory pool. Do not treat GPU memory as free or
independent.

### Rendering technologies to evaluate

Evaluate candidates through isolated prototypes and representative
workloads rather than choosing a library based on reputation alone.

-   `wgpu`: cross-platform GPU abstraction.
-   `tiny-skia`: CPU 2D rendering.
-   `Vello`: GPU-oriented 2D renderer; verify maturity, integration
    cost, and memory behavior for ZIP's needs.
-   `FemtoVG`: GPU vector graphics option.
-   `swash`: text shaping/rasterization support to evaluate as part of
    the text pipeline.

Record versions, platform, configuration, and benchmark results for
every comparison.

------------------------------------------------------------------------

## 4. Memory engineering principles

### 4.1 Every subsystem has a budget

Define explicit budgets for:

-   DOM and document structures;
-   style and layout data;
-   display lists and paint caches;
-   decoded images;
-   raster tiles and GPU textures;
-   JavaScript heap;
-   networking and resource caches;
-   per-tab and shared browser resources.

Budgets must be configurable and observable. A cache must never grow
without a defined limit and eviction policy.

### 4.2 Measure bytes, not just item counts

A cache of 100 small objects is not equivalent to a cache of 100 large
images. Use byte-based budgets and report both item count and
estimated/actual bytes.

Use LRU or another policy only where it matches access patterns.
Consider recency, visibility, reuse cost, decode cost, and memory
pressure.

### 4.3 Reduce allocation churn

Investigate, measure, and selectively use:

-   arenas for objects with a common lifetime;
-   slab or pool allocation for frequently created fixed-size objects;
-   buffer reuse;
-   compact IDs and indices instead of unnecessary pointer-heavy graphs;
-   string interning for repeated immutable values;
-   small-vector representations for collections that are usually small;
-   zero-copy parsing or borrowed slices where ownership and lifetime
    rules make it safe.

Do not apply these techniques indiscriminately. Arenas can retain memory
longer than necessary; interning can become an unbounded cache; pools
can increase baseline memory. Benchmark peak and retained memory, not
just allocation speed.

### 4.4 Explicit resource lifetimes

Every large resource should have:

-   a clear owner;
-   a documented lifetime;
-   a release path;
-   an accounting entry;
-   behavior under memory pressure.

Test that resources are released after navigation, tab closure, process
shutdown, and failed loads.

### 4.5 Memory pressure management

Implement a staged response to memory pressure:

1.  Stop speculative work and nonessential preloading.
2.  Evict low-value decoded images and raster tiles.
3.  Drop off-screen and reconstructible caches.
4.  Reduce retained history or other optional resources within product
    policy.
5.  Apply stricter per-tab budgets where appropriate.
6.  Avoid disrupting active content unless the platform or user
    explicitly requires it.

Recovery must be measurable. Ensure eviction does not cause pathological
re-decoding or repeated layout work.

------------------------------------------------------------------------

## 5. Performance engineering principles

### 5.1 Incremental computation

Do not recompute the entire document when a localized change occurs.

Build explicit invalidation and dependency tracking:

-   DOM mutation → invalidate affected style/layout/paint dependencies;
-   style-only change → avoid unnecessary DOM reconstruction;
-   geometry change → recompute only affected layout regions when
    correctness permits;
-   paint-only change → avoid full style and layout passes;
-   scroll → reuse existing layout and raster data wherever possible.

Correctness comes first: invalidation must never leave stale pixels,
incorrect hit testing, or outdated geometry.

### 5.2 Parsing

-   Stream input where practical.
-   Avoid temporary copies of large source buffers.
-   Reuse buffers where safe.
-   Track peak memory during parsing.
-   Test malformed and adversarial inputs.
-   Preserve standards compliance; do not trade correctness for parser
    microbenchmarks.

### 5.3 DOM and CSS data structures

Evaluate compact node layouts, numeric IDs, arenas, interning, and cache
locality.

Measure:

-   bytes per DOM node;
-   bytes per attribute and text node;
-   style object size;
-   computed-style sharing ratio;
-   allocations per parsed document;
-   traversal and mutation latency.

Avoid premature compression that makes common operations slower or
complicates correctness.

### 5.4 Layout and paint

-   Track dirty regions and dependencies.
-   Reuse display-list data where safe.
-   Avoid repeated conversion between equivalent representations.
-   Batch work when it reduces overhead without harming latency.
-   Keep painting separate from layout.
-   Measure worst-case and incremental update costs.

### 5.5 Images and media

-   Decode lazily when possible.
-   Avoid decoding full-resolution images when a smaller representation
    is sufficient.
-   Bound decoded-image caches by bytes.
-   Release decoded data when no longer needed.
-   Reuse compatible decoded resources across documents only when
    ownership and security boundaries allow it.
-   Measure compressed bytes, decoded bytes, and GPU texture bytes
    separately.

### 5.6 JavaScript runtime

JavaScript is a major part of modern web performance and compatibility.

-   Keep the runtime integration boundary explicit.
-   Measure JavaScript heap separately from native engine memory.
-   Track garbage-collection pauses and retained objects.
-   Avoid unnecessary copies across the JS/native boundary.
-   Optimize DOM bindings and host calls.
-   Use real application workloads, not only microbenchmarks.
-   Do not build a new JavaScript engine prematurely unless there is a
    clear, evidence-backed reason.

### 5.7 Networking

-   Reuse connections where appropriate.
-   Stream response bodies where possible.
-   Bound in-memory resource caches.
-   Avoid buffering entire resources when consumers can process streams.
-   Measure time to first byte, resource completion, cache hit rate, and
    memory retained by requests.
-   Ensure cancellation releases buffers and request state.

------------------------------------------------------------------------

## 6. Benchmark and telemetry strategy

A performance claim is valid only when it is reproducible.

### 6.1 Comparison requirements

Compare ZIP against Chromium under controlled conditions:

-   same pinned WPT revision and the same versioned benchmark manifest;
-   same WPT files, served by the same local WPT server;
-   same machine and operating-system version;
-   same power mode and thermal conditions;
-   same viewport, device scale factor, and display settings;
-   same network conditions and server responses;
-   same page content and browser features;
-   same warm/cold cache state;
-   same number of tabs and background activity;
-   repeated runs with medians and variance reported.

Report browser version, ZIP commit, build profile, runtime flags, and
test environment.

### 6.2 Common benchmark base: WPT

WPT is the common base for every comparison. Every browser runs the same
pinned WPT files, served by the same local WPT server, at the same viewport
and device scale factor. This makes performance, correctness and
compatibility measurable on one corpus, with no self-written fixtures.

-   The corpus is `tests/wpt` at the pinned revision. It stays read-only.
-   The benchmark set is a versioned manifest outside `tests/wpt`. It
    lists WPT test files by path, grouped by area and workload class: DOM,
    CSS style and layout, paint and reftests, HTML parsing, SVG, MathML,
    script-heavy `testharness.js` files and networking.
-   A file enters the comparison set only when ZIP and Chromium both
    pass it. Then every browser does the same useful task. A file that
    some browser fails can still be recorded as a diagnostic workload, but
    it does not enter a comparison score.
-   Each file runs in the modes that apply to it: load and render the
    document, and run the file as a normal WPT test with its scripts. The
    WPT outcome of the run is stored next to the timing and memory figures.
    A speed figure for a page that fails correctness is not a valid result.
-   The manifest, the pin and the browser versions are stored with every
    result, as in 6.1.

This does not turn WPT into a speed score. Passing WPT stays a correctness
signal. The benchmark measures the resources each browser needs to
complete the same selected WPT files.

### 6.2.1 Secondary suites

A web performance suite can add a workload that WPT does not represent.
Use it under the same conditions, and report it separately:

-   **Speedometer** --- web application interaction workloads;
-   **JetStream** --- JavaScript and WebAssembly workloads;
-   **MotionMark** --- graphics and animation workloads;
-   **WebXPRT** --- browser-based productivity workloads.

Benchmarks are not interchangeable. A score from one suite does not
establish overall browser superiority, and no secondary suite replaces
the WPT comparison set.

### 6.2.2 When conformance is ready for each phase

No global WPT percentage is a hard gate. Phase 0 measures the browser as it
is, so it can start at the current completion level. Later phases change
behavior, so they wait for enough passing files in the area they touch.
Measure the rate in the area that the phase changes, not the whole suite.

-   **Phase 0:** start now. The harness and the counters only need enough
    files that ZIP and Chromium both pass to make a first comparison.
    Each conformance gain adds files to the comparison set.
-   **Phases 1 and 2** (memory ownership, compact DOM, CSS and parser
    structures): start when the whole suite reaches about 50 to 60 %. Below
    that, a speed gain may only be measured on failing pages, outside the
    comparison set.
-   **Phases 3 and 4** (incremental style, layout and paint, rendering):
    start when the area the phase changes passes about 70 % or more, for
    example CSS reftests for layout changes. These phases change rendering
    behavior and can regress tests that already pass.
-   **Phases 5 and 6** (JavaScript, networking and lifecycle): start when the
    `testharness.js` files and the network areas of the manifest pass
    enough to give a stable workload.

Do not wait for 90 %. Performance measurement is a tool to gain conformance
faster, not a reward at the end. Take the rates from
`docs/conformance/README.md`.

### 6.3 Memory measurements

Collect at least:

-   RSS (resident set size);
-   PSS where supported;
-   peak RSS;
-   private/anonymous memory where available;
-   JavaScript heap used and committed;
-   native allocations and allocation counts;
-   decoded image memory;
-   CPU-side raster buffers;
-   GPU textures, surfaces, and buffers;
-   memory after navigation;
-   memory after closing tabs;
-   memory after idle periods and pressure handling.

Be careful when comparing process models. Chromium may use multiple
processes and shared memory. Compare both per-process figures and the
total browser footprint, accounting for shared pages and GPU resources.
Do not add overlapping metrics together.

### 6.4 ZIP internal instrumentation

Every subsystem should expose counters or snapshots through a consistent
diagnostics interface.

Suggested metrics:

``` text
memory.total_rss_bytes
memory.peak_rss_bytes
memory.native_allocated_bytes
memory.native_allocation_count
memory.js_heap_used_bytes
memory.js_heap_committed_bytes
memory.decoded_images_bytes
memory.raster_cache_bytes
memory.gpu_resource_bytes
memory.network_cache_bytes

performance.navigation_duration_ms
performance.parse_duration_ms
performance.style_duration_ms
performance.layout_duration_ms
performance.paint_duration_ms
performance.raster_duration_ms
performance.composite_duration_ms
performance.frame_time_ms
performance.dropped_frames
```

Use platform-appropriate definitions and document whether each metric is
exact, estimated, sampled, or unavailable.

### 6.5 Regression gates

Add automated performance tests to CI where the environment is stable
enough.

-   Detect meaningful regressions, not noise.
-   Keep benchmark fixtures and configurations versioned.
-   Store historical results.
-   Run heavier benchmarks on dedicated hardware when possible.
-   Require a benchmark result for performance-sensitive changes.
-   Require memory tests for changes that introduce caches, buffers, or
    long-lived objects.

------------------------------------------------------------------------

## 7. Initial target-setting

The following are proposed **aspirational targets relative to a
controlled Chromium baseline on the WPT comparison set**, not current ZIP
results:

  Metric                                                      Initial ambition
  -------------------------------------------- -------------------------------
  Total browser memory on selected workloads                         50% lower
  Peak memory on selected workloads                                  50% lower
  Speedometer elapsed time                                           20% lower
  Navigation duration on selected fixtures                           30% lower
  Idle CPU usage                                 As close to zero as practical

These targets may be unrealistic for some workloads, especially
JavaScript-heavy sites, media, or pages requiring large compatibility
layers. Keep per-workload results visible rather than hiding regressions
behind an aggregate score.

Do not optimize against these percentages until the baseline methodology
is stable.

------------------------------------------------------------------------

## 8. Phased implementation roadmap

### Phase 0 --- Establish a trustworthy baseline

**Deliverables**

-   Reproducible benchmark harness over the pinned WPT corpus.
-   Versioned WPT benchmark manifest, grouped by area and workload class.
-   ZIP and Chromium runs over the same manifest and server.
-   ZIP memory and timing instrumentation.
-   Per-subsystem memory accounting.
-   CI artifact/history for benchmark results.

**Exit criteria:** ZIP can report where time and memory are spent on the
WPT comparison set, with repeatable measurements.

### Phase 1 --- Memory ownership and budgets

**Deliverables**

-   Document and tab resource ownership model.
-   Byte-based cache budgets.
-   Allocation and retained-memory profiling.
-   Explicit cleanup on navigation and tab close.
-   Initial memory-pressure handling.
-   Tests for leaks and retained resources.

**Exit criteria:** major allocations and caches are accounted for;
resource lifetimes are testable.

### Phase 2 --- Compact core data structures

**Deliverables**

-   DOM memory profile and compact representation improvements.
-   CSS/style memory profile.
-   Parser allocation reduction.
-   Buffer reuse where beneficial.
-   Benchmarks for traversal, mutation, parsing, and style resolution.

**Exit criteria:** measurable reductions in memory or CPU cost without
correctness regressions.

### Phase 3 --- Incremental style, layout, and paint

**Deliverables**

-   Dirty tracking and dependency invalidation.
-   Incremental style updates.
-   Incremental layout where valid.
-   Reusable display-list data.
-   Tests for correctness after localized changes.

**Exit criteria:** localized updates do less work than full-document
recomputation while preserving rendering correctness.

### Phase 4 --- Rendering and compositing

**Deliverables**

-   CPU/GPU backend comparison.
-   Tile-based rasterization evaluation.
-   Surface and texture budgets.
-   Reduced CPU↔GPU copies.
-   Off-screen resource eviction.
-   Frame-time and GPU-memory telemetry.

**Exit criteria:** selected workloads show a real improvement in frame
latency or memory, with no unacceptable regressions elsewhere.

### Phase 5 --- JavaScript and application workloads

**Deliverables**

-   Runtime and DOM-binding profiling.
-   JS heap and GC telemetry.
-   Reduced cross-boundary copies.
-   Speedometer and JetStream workload analysis.
-   Real-world application compatibility tests.

**Exit criteria:** JavaScript-heavy workloads improve without hiding
runtime memory costs.

### Phase 6 --- Networking, storage, and lifecycle

**Deliverables**

-   Bounded resource caches.
-   Streaming and cancellation cleanup.
-   Connection reuse.
-   Storage quotas and lifecycle management.
-   Multi-tab and long-session tests.

**Exit criteria:** memory remains bounded during long sessions and
repeated navigation.

### Phase 7 --- Continuous optimization

**Deliverables**

-   Performance regression gates.
-   Memory regression gates.
-   Benchmark dashboards.
-   Documented optimization decisions.
-   Periodic comparisons against current browser releases.

**Exit criteria:** performance and memory remain measurable product
qualities, not one-time optimization projects.

------------------------------------------------------------------------

## 9. Required test scenarios

Run these scenarios regularly. Every page scenario uses files from the
WPT benchmark manifest, so all browsers run the same content. Scenarios
that need several tabs, long sessions, memory pressure or interrupted
navigations use the same WPT files in a driven loop.

1.  Empty new tab.
2.  One simple static page: a small `testharness.js` WPT file.
3.  One DOM-heavy page: a `dom/` or `domparsing/` WPT file.
4.  One CSS/layout-heavy page: a `css/` style or layout test.
5.  One JavaScript-heavy application: the slowest script-heavy WPT file
    in the manifest.
6.  One image-heavy page: a WPT file with PNG or SVG images.
7.  One long page with repeated scrolling.
8.  Ten tabs with mixed content.
9.  Fifty tabs where supported by the test machine.
10. Repeated open/close of tabs.
11. Repeated navigation between unrelated sites.
12. Thirty-minute browsing session.
13. Background tabs while one tab is active.
14. Memory pressure while several tabs are open.
15. Failed, cancelled, and interrupted navigations.

For each scenario, record startup state, steady state, peak,
post-navigation state, and post-cleanup state.

------------------------------------------------------------------------

## 10. Engineering rules for every contribution

1.  Performance and memory efficiency are equally important.
2.  No unbounded allocations or caches.
3.  Avoid unnecessary copies and allocations.
4.  Prefer incremental computation over full recomputation when
    correctness allows.
5.  Every subsystem must expose relevant memory and timing metrics.
6.  Every optimization must be benchmarked.
7.  Never sacrifice correctness, security, or web compatibility for
    benchmark scores.
8.  Investigate performance and memory regressions.
9.  Choose CPU and GPU execution based on measured efficiency.
10. Make ownership and resource lifetimes explicit.
11. Keep optimizations understandable and maintainable.
12. Document trade-offs and benchmark conditions.
13. Do not claim superiority without reproducible, comparable results.

------------------------------------------------------------------------

## 11. Definition of success

ZIP is moving toward its goal when it can demonstrate, on representative
real-world workloads:

-   lower total memory footprint than Chromium;
-   lower peak memory and less memory retained after cleanup;
-   faster navigation and interaction;
-   competitive or better frame latency;
-   low idle CPU consumption;
-   stable performance over long sessions;
-   strong standards compliance and web compatibility.

The ultimate objective is not simply a smaller browser or a faster
rendering demo.

**The objective is to complete the same web tasks with less memory and
less time, consistently, and without compromising correctness.**

------------------------------------------------------------------------

## 12. First actions

Start with these tasks before attempting broad optimizations:

-   [x] Add a benchmark document describing the exact test environment,
    the pinned WPT revision and the browser versions
    (`docs/ZIP-performance-benchmark.md`).
-   [x] Add a versioned WPT benchmark manifest outside `tests/wpt`,
    grouped by area and workload class
    (`tests/tools/wpt-bench/wpt-manifest.txt`).
-   [x] Add process-level RSS and peak RSS measurement (`zip-wpt-bench`).
-   [ ] Add per-subsystem memory counters. Partial: decoded image cache
    and per-page resource cache bytes exist; document and render cache
    bytes do not.
-   [ ] Add timing instrumentation for parse, style, layout, paint,
    raster, and composite. Partial: parse, style plus layout, paint and
    navigation exist; raster and composite are not separate phases yet.
-   [x] Run each manifest file in ZIP and Chromium through the same local
    WPT server, and record the WPT outcome next to the figures. The verdict
    comes from `zip-wpt-harness` for Zip and from the `testharness.js`
    result table in the dumped Chromium DOM.
-   [x] Keep only files that both browsers pass in the comparison set.
-   [x] Save baseline results with the ZIP commit hash, the WPT pin and
    the browser versions (`docs/ZIP-performance-benchmark.md`).
-   [x] Identify the three largest memory consumers and three largest
    time consumers from that first baseline.
-   [ ] Record the conformance rate of each manifest area, so each later
    phase starts under the rules in 6.2.2.
-   [ ] Optimize only after those bottlenecks are confirmed.

**Guiding principle:** Measure first. Optimize the bottleneck. Measure
again. Keep the improvement only if it survives correctness tests and
representative workloads.
