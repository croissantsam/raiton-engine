# The apng work plan

This plan brings the APNG work from its recorded baseline to its final state.
It covers two scopes:

- the `apng/` area: **2 test files**, target **2 pass, 0 fail, 0 skip, 0
  remaining** (100 % of the area);
- the `png/apng/` scope of the `png/` area: **37 test files**, target the
  **29 automated reftests pass whole**, with the 8 `png/apng/manual/` files
  kept as recorded manual skips (see "What 100 % means" below).

The test rules stay in §16 ([`07-testing.md`](../07-testing.md)): the suite is
the test, no upstream case changes, and every count comes from a run. The work
touches the PNG decoder of `zip-paint`, the animation source of `zip-engine`,
the source-type check of `zip-js`, the reftest runner (`tests/tools/wpt-reftest`)
and the conformance tooling. No `zip-ffi`, `zip-shell` or `third-party/` brick
is involved.

## Status

**The first part is closed on 2026-12-23.** Both scopes reach their
target. The remaining APNG-dependent work (CSS `image-animation` and the
APNG largest-contentful-paint case) is in the continuation at the end of
this plan.

Done on 2026-12-23 at pin `3d7a5a5ccb0373abe7072dab20be08072ac99753`:

- `apng/` passes whole (**2 test files: 2 pass, 0 fail, 0 skip, 0
  remaining**). `supported-in-source-type.html` passes after `image/apng` was
  added to `imageSourcesSupportedType` in `zip-js`; `animated-png-timeout.html`
  passes through `zip-wpt-reftest` at its 1,000 ms page time.
- `png/apng/` passes all **29 reftests** (0 fail, 0 skip). The 8
  `png/apng/manual/` files have no reftest link or testharness script, so they
  are outside the recorded test files and stay manual skips in the harness
  result. `png/` as a whole passes whole: **65 test files: 65 pass, 0 fail, 0
  skip** in the current record (`docs/conformance/png.md`), after the
  `png/errors/`, `png/cICP-wins.html` and `png/progressive/` reftests passed
  in later work.
- The APNG frame model lives in `zip-paint/src/decode/png_animation.rs` over
  the existing `png` 0.17.16 crate (chunk scan, default image rule, blend and
  dispose, delay, play count, cICP Display P3 to sRGB, the three caps) and
  reaches painting through `ImageAnimation::Png` in `zip-engine`.
- `apng` and `png` are dual-runner areas in `run-subdir.sh`,
  `conformance-pages.py` and the CI dedicated area list in
  `tests/tools/ci-scopes.py`, and are no longer in `longtail-areas.txt`. The reftest script limit
  `MAX_FRAMES` is 320 frames (about 5.1 s of page time) so the 5,000 ms
  `acTL-plays-two` timer fires.
- The remaining limits are in [`conformance/gaps.md`](../conformance/gaps.md).

## What 100 % means

- `apng/` has 2 files and no manual file. 100 % is reachable: 2 pass whole.
- `png/apng/` has 29 reftests with `<link rel="match">` and 8 files under
  `manual/`. A manual file has no reftest link and no `testharness.js`; a
  person must watch the animation to judge it. The runner cannot pass it
  headlessly and §16 forbids editing the case. The honest ceiling of the scope
  is therefore 29 pass, 0 fail, 8 skip with reason `manual` (29/37 = 78.4 % of
  the files). Do not count a manual file as a pass and do not automate it. If
  a later rule gives manual checks a non-score state, the scope becomes 100 %
  without new engine work.

## Baseline

Recorded on 2026-12-23 at pin `3d7a5a5ccb0373abe7072dab20be08072ac99753`:

- `docs/conformance/apng.md`: **2 test files: 0 pass, 1 fail, 1 skip, 0 not
  run. Remaining: 2 (0.0 % of all remaining).**
  - `apng/animated-png-timeout.html`: skip, `0 tests, 0 passed, ...` — a
    reftest sent to `zip-wpt-harness`, which does not run reftests.
  - `apng/supported-in-source-type.html`: fail, 1 test failed.
- `docs/conformance/png.md`: **65 test files: 0 pass, 4 fail, 61 skip.**
  The `png/apng` scope row is 37 test files, 0 pass, 0 fail, 37 skip:
  every APNG file goes through `zip-wpt-harness` (in
  `tests/tools/longtail-areas.txt`) and is skipped as a non-testharness file.
- Both `apng` and `png` are in `tests/tools/longtail-areas.txt`. Neither has a
  branch in `run-subdir.sh` or `conformance-pages.py` (`SOURCES`,
  `DEDICATED_JOBS`, expectation mapping), and neither is in the dedicated area
  list of `tests/tools/ci-scopes.py`.
- No reftest expectation file exists for either scope. `apng/` has a harness
  expectation file `tests/zip-expectations/wpt.apng.expectations`.

## Where apng stands

### `apng/supported-in-source-type.html` (testharness)

- `<picture><source srcset="/images/anim-gr.png" type="image/apng"><img
  src="/images/anim-gr.gif" style="visibility:hidden"></picture>`. On `load`
  it asserts `img.currentSrc === URL("/images/anim-gr.png")`.
- The picture/source selection already exists in
  `zip-js/src/connection/image_source/00-intro/select.ts`
  (`updateSourceSetFor`, `imageSourcesSupportedType`). That function accepts
  only `image/gif`, `image/png`, `image/jpeg`, `image/svg+xml` and
  `image/x-icon`. `image/apng` returns `false`, so the `<source>` is skipped
  and the `<img>` picks `anim-gr.gif`.
- Both `/images/anim-gr.png` and `/images/anim-gr.gif` exist in the pinned
  suite, so the failure is the MIME check, not a missing resource.
- `zip-js/` is built with `npm run build` in `zip-js/`; the TypeScript fragment
  is the source of truth, not the built bundle.

### `apng/animated-png-timeout.html` (reftest)

- `<html class="reftest-wait">`, an `<img src="../images/apng.png"
  onload="loaded()">`, and a 1,000 ms `setTimeout` that removes
  `reftest-wait`. The reference is `animated-png-timeout-ref.html` with
  `<img src="../images/green.png">`.
- `images/apng.png` is an APNG (100×50, 8-bit palette): chunk order is `IHDR`,
  `acTL` (2 frames, 1 play), `fcTL` before `IDAT`, `IDAT`, then `fcTL` and
  `fdAT`. Frame 1 is red and frame 2 is green; the case proves the second
  frame replaces red with green quickly and the animation rests on the final
  green frame after 1,000 ms.
- The reftest runner already discovers `<link rel="match">` pages, runs
  inline scripts on a virtual clock, removes `reftest-wait` when the timer
  fires, reads the page clock and calls `Page::render_at(milliseconds)`
  (built for the GIF and AVIF work). The engine realm fires `load` on `img`
  (`zip-js/src/connection/js/current-script/images.ts`), so `onload="loaded()"`
  is expected to schedule the timer. Phase 0 confirms this on the real case.
- The skip is only ownership: `apng/` has no reftest branch.

### `png/apng/` (29 reftests)

- Every automated file is a reftest with a `<link rel="match">` to a static
  reference under `png/apng/` (for example `apng-lime-rectangle-ref.html`, which
  paints `support/lime.png` inside the same 128×64 checkerboard div). The case
  images are `support/*.png` (128×64). Each case has a 1,300–5,000 ms
  `setTimeout` that removes `reftest-wait`.
- Coverage from the file names and their `<meta name="assert">` text:
  - `acTL` play counts (`acTL-plays-one`, `acTL-plays-two`);
  - first frame from `IDAT` (`first-frame-IDAT`) and a default image that is
    not part of the animation (`first-frame-not-IDAT`, and the older images
    whose chunk order is `IHDR`, `acTL`, `IDAT`, then `fcTL`/`fdAT`, such as
    `support/020.png`);
  - `fcTL` ordering (`fcTL-acTL-ordering`);
  - blend ops (`fcTL-blend-over-*`, `fcTL-blend-source-*`);
  - dispose ops and regions (`fcTL-dispose-none`, `fcTL-dispose-background*`,
    `fcTL-dispose-previous*`, `fcTL-dispose-in-region-*`,
    `fcTL-dispose-before-region-background`);
  - frame formats and subframe data (`fdAT-16bit`, `fdAT-1bit-PLTE`,
    `fdAT-1bit-PLTE-tRNS`, `fdAT-2bit-PLTE-tRNS`, `fdAT-8bit-gray`,
    `fdAT-8bit-gray-alpha`, `fdAT-split-basic`, `fdAT-split-zero-length`);
  - chunk property inheritance (`fDAT-inherits-cICP`, `support/062.png`).
- The 8 files under `png/apng/manual/` cover looping play counts (`0`, 1, 2)
  and delays (basic, 16-bit, rounding, zero numerator, zero denominator). They
  have no reftest link and are manual skips.

### Engine and decoder state

- `zip-paint/src/decode.rs` decodes PNG only through `decode_png`: it creates a
  `png::Decoder` with `EXPAND | STRIP_16`, calls `reader.next_frame` once and
  returns that image. `acTL`, `fcTL` and `fdAT` are ignored, so an APNG yields
  only its default image (or its first decoded frame) and no animation.
- `zip-paint` already has `png = "0.17"` (locked to 0.17.16 in `Cargo.lock`)
  and no other image dependency is needed. `png` 0.17.16 already parses the
  APNG chunks: `Info::animation_control()` gives `num_frames` and `num_plays`,
  `Reader::next_frame` returns the `OutputInfo` of each frame with
  `frame_control` (`width`, `height`, `x_offset`, `y_offset`, `delay_num`,
  `delay_den`, `dispose_op`, `blend_op`), and its documentation states that
  `next_frame` returns **raw subframes that the caller must mix according to
  blend and dispose**. The crate does not compose the canvas. Verify in Phase 0
  how it reports the default image when the first `fcTL` follows `IDAT`.
- `zip-engine/src/page/render.rs` already has `ImageAnimation { Gif, Avif }`
  with `frame_at(milliseconds)`, filled in `layout_and_images` beside the
  image cache, and selected by `Page::render_at(milliseconds)`. Adding a
  `Png(Arc<ApngAnimation>)` arm is the same shape as the GIF and AVIF arms.
- `tests/tools/wpt-reftest/src/resources/urls.rs` already accepts `png` and
  `data.rs` accepts `image/png`, so the reftest runner needs no new resource
  extension for APNG.
- `Page::render` is `render_at(0)`; there is no real-time animation loop.

## Decisions, before any code

1. **Both areas are owned by two runners.**
   - `apng/` stays a harness area for its `testharness.js` file and gains a
     reftest scope for its `<link rel="match">` file, like `mathml/`, `svg/`
     and `webvtt/`. Keep `tests/zip-expectations/wpt.apng.expectations` for
     the harness file and add
     `tests/zip-expectations/wpt.apng-reftest.expectations` for the reftest.
   - `png/` stays a harness area for its `testharness.js` files and gains a
     reftest scope for all its reftests (`png/apng/`, `png/cICP-wins.html`,
     `png/errors/`, `png/progressive/`), like `css/`. Add
     `tests/zip-expectations/wpt.png-reftest.expectations`. The non-APNG
     reftests were already skipped; their new result (pass, fail or skip with
     reason) is recorded honestly and does not lower the pass count.
   - Add `apng` and `png` branches to `run-subdir.sh`,
     add both to `conformance-pages.py` (`SOURCES`, `DEDICATED_JOBS`, the
     expectation mapping and the result-file names), add both to the dedicated
     area list in `tests/tools/ci-scopes.py` and remove both from
     `longtail-areas.txt`.
     Do not keep a second harness pass for the reftests in these areas.
2. **The APNG decoder lives in `zip-paint` and stays platform independent.**
   It takes bytes and returns RGBA pixels, like the GIF and AVIF decoders.
   The new code goes in `zip-paint/src/decode/png_animation.rs` (split into a
   chunk/frame reader and a frame composer if it grows past the 200–400 line
   target). It uses the existing `png` crate; no new dependency.
3. **Still PNGs keep the current code path.** `decode_image` checks for an
   `acTL` chunk before `IDAT` (a cheap chunk scan) and calls the APNG path
   only for animated files. A PNG without `acTL` calls the unchanged
   `decode_png`, so `png/`, `css/` and every other image-bearing suite keep
   their pixels.
4. **Frame semantics follow the PNG Third Edition animation model.**
   - The canvas is the full `IHDR` size, starts transparent black.
   - A `fcTL` before `IDAT` makes the default image the first frame. If the
     first `fcTL` comes after `IDAT`, the default image is not part of the
     animation and the first displayed frame is the first `fcTL`/`fdAT` frame.
   - Each frame is a subframe at `x_offset`, `y_offset`, `width`, `height`.
     `blend_op = SOURCE` replaces the region pixels (including transparent
     ones). `blend_op = OVER` composites the subframe over the canvas with
     alpha (straight alpha, integer math with the PNG rounding rule).
   - After the frame, `dispose_op = NONE` keeps the canvas;
     `dispose_op = BACKGROUND` clears the frame rectangle to transparent
     black; `dispose_op = PREVIOUS` restores the canvas saved before the
     frame. The last frame of a finite animation is displayed before its
     dispose runs, so a final `BACKGROUND`/`PREVIOUS` frame does not move the
     resting image (`*-final` cases).
   - Delay is `delay_num / delay_den` seconds; `delay_den = 0` means 100.
     Convert to whole milliseconds with integer math and document the rounding
     (the automated cases only observe the state at their timeout; the delay
     manual files stay manual).
   - `num_plays = 0` loops forever and `frame_at(t)` uses the time modulo the
     total duration; a non-zero `num_plays` stops after that many plays and
     holds the last frame for all later times. At time 0 the first frame shows.
   - `EXPAND | STRIP_16` transforms apply to every frame, so 1/2/4-bit
     palette with `tRNS`, 8-bit gray, gray-alpha, RGB, RGBA and 16-bit frames
     all arrive as 8-bit straight-alpha RGBA. `PLTE`/`tRNS` from before the
     first `IDAT` apply to all frames. Interlace, split `fdAT` and zero-length
     `fdAT` are the crate's job; Phase 0 checks each pinned form against the
     crate before writing the composer.
5. **Bounds are explicit.** Cap the frame count at 1,024, the canvas at
   16,777,216 pixels, the total decoded frame pixels per file at 67,108,864,
   and reject any frame rectangle outside the canvas, a zero width or height,
   or a file over a cap with `None`. Every chunk and slice read is checked; no
   `unwrap` or `expect` on file data. Decode frames on demand up to the asked
   frame and keep the composed canvas (plus one saved canvas for
   `dispose_op = PREVIOUS`), not one RGBA canvas per frame. Record the caps in
   `docs/conformance/gaps.md`.
6. **`decode_image` stays honest for existing callers.** For an APNG it
   returns `frame_at(0)` (the first displayed frame), so a still-image caller
   sees what the page shows at page time 0. The engine's animation map still
   receives the animation, and `Page::render_at` picks the frame at the page
   time. No change to `Page::render`.
7. **The source-type check lists APNG.** Add `image/apng` to
   `imageSourcesSupportedType` in
   `zip-js/src/connection/image_source/00-intro/select.ts`, rebuild `zip-js`
   with `npm run build`, and change nothing else there. Do not add other
   image types without a failing pinned case; record them as a gap if needed.
8. **The runners stay honest.** No test-specific file, no change to an
   upstream case, no change to the reftest clock or the compare rule for these
   areas. The pass must come from a real composed frame at the page time the
   runner passes to `Page::render_at`. A same-color uniform pair is a skip,
   never a pass; check that no APNG case turns into one.

Reftests run only in CI, never locally. Every `zip-wpt-reftest` run below
happens in a manual CI workflow or in the complete run on `main`.

## Phase 0: a fresh baseline

No behaviour change. Only honest numbers and verified facts.

- Check `git status` and do not overwrite other agents' uncommitted work
  (the workspace currently has uncommitted `docs/conformance/` changes).
- Run the two scopes through today's runners and record wall time and each
  result:
  - `tests/tools/run-subdir.sh apng` (expect the harness fail and skip as in
    the baseline),
  - `tests/tools/run-subdir.sh png/apng` (expect harness skips),
  - in CI, `cargo run -p zip-wpt-reftest -- --filter apng --out
    /tmp/apng-reftest.results --details` and `--filter png/apng` to see what
    the reftest runner reports today (it should discover the reftests and
    report a real `paint` failure or a `resource`/`script` skip, not a harness
    skip).
- Confirm the `supported-in-source-type` failure message names the selected
  `anim-gr.gif` URL; confirm `apng/animated-png-timeout.html`'s `onload`
  fires and the virtual clock reaches 1,000 ms in the reftest runner (run it
  with `--details 9`); confirm the 5,000 ms timers of `png/apng` fit inside
  the runner's frame limit.
- In a scratch check outside the checkout (delete it afterwards), feed the
  pinned files to the `png` crate 0.17.16 and record: `next_frame` output for
  `first-frame-IDAT` vs `first-frame-not-IDAT` (frame_control present or not),
  split and zero-length `fdAT`, 16-bit and 1/2-bit palette transforms, and
  the frame control values of `images/apng.png`.
- Gate: the baseline is reproducible, the crate facts are written down, and
  the `url/` and html5lib fast suites are green.

## Phase 1: give `apng/` and `png/` their reftest scopes

- Edit `tests/tools/run-subdir.sh`: add `apng` and `png` reftest branches with
  the new expectation files; allow the direct-in-root guard for `apng` if the
  area root holds the reftest (the guard currently special-cases `gif` and
  `avif`). Keep the harness branch for both areas.
- Each scope compares alone with `--scope --complete`; there is no full-area
  merge step to edit.
- Edit `tests/tools/conformance-pages.py`: add both to `SOURCES` (harness file
  plus `wpt.<area>-reftest.results`), `DEDICATED_JOBS` (the same dedicated area
  list as `tests/tools/ci-scopes.py`) and the expectation-name mapping. Keep
  the existing `wpt.apng.expectations`
  and `wpt.png.expectations` for the harness files.
- Create `tests/zip-expectations/wpt.apng-reftest.expectations` and
  `tests/zip-expectations/wpt.png-reftest.expectations` with the unchanged
  revision header and one line per case from the Phase 0 reftest runs.
- Add `apng` and `png` to the dedicated area list in
  `tests/tools/ci-scopes.py`, and remove both from
  `tests/tools/longtail-areas.txt`.
- Add the new reftest scopes to the CI scope list; do not add local reftest
  commands.
- Gate: `run-subdir.sh apng` and `run-subdir.sh png/apng` report every file
  through the right runner, the compares are green against the new
  expectations, the harness results for the non-reftest files do not move,
  and no other area's results change.

## Phase 2: pass `apng/supported-in-source-type.html`

- Add `image/apng` to the accepted list in
  `zip-js/src/connection/image_source/00-intro/select.ts`.
- Run `npm run build` in `zip-js/` and `npm run verify` if that is the local
  check for a TypeScript change.
- Run the `apng` harness scope and confirm the file passes (1 test). Re-run
  the `html/` scope or the `picture`/`source`-related subset that exercises
  the same function, and confirm no expectation line moves.
- Gate: `apng/` harness compare is green with the file passing; commit the
  `zip-js` change and its rebuilt output as the project convention requires.

## Phase 3: the APNG frame model in `zip-paint`

- Add `zip-paint/src/decode/png_animation.rs` with:
  - `ApngAnimation` exposing width, height and
    `frame_at(milliseconds) -> Option<RgbaImage>`;
  - a chunk scan that detects `acTL` before `IDAT` without decoding;
  - a frame reader over the `png` crate reader (re-create the reader per call
    or seek forward to the target frame; keep only the composed canvas and
    the saved canvas) that skips the default image when the first `fcTL`
    follows `IDAT`;
  - the composer for `blend_op` and `dispose_op`, delay conversion, play
    count and modulo/resting-frame rules of Decision 4;
  - the caps of Decision 5 and `None` on malformed or over-cap input.
- Export `ApngAnimation` and `decode_apng_animation` from `zip-paint` beside
  the GIF and AVIF entry points. Wire `decode_image` to return the first
  displayed frame for an APNG and keep the still path unchanged.
- Verify during development that `frame_at(0)` of `images/apng.png` is red,
  the second frame is green and `frame_at` at a time past the end stays
  green, so a decoder that always returns the last frame cannot pass. Do the
  same for at least one `fcTL-dispose-background` and one
  `fcTL-blend-over-solid` image. Do not add a committed test of our own (§16).
- Gate: filtered reftest runs for `apng` and `png/apng` show the APNG cases
  passing or failing on real pixels, not on a skip; the still `png/` files
  and the CSS image subsets do not move; the caps and limits are written in
  `docs/conformance/gaps.md`.

## Phase 4: engine paint time and the `png/apng` cases

- Add `ImageAnimation::Png(Arc<ApngAnimation>)` in
  `zip-engine/src/page/render.rs`, select `decode_apng_animation` for bytes
  that are PNG with animation data beside the GIF/AVIF branches, and make
  `frame_at` dispatch to it. Keep the image cache key and the render cache
  unchanged (the time is applied at paint, as for GIF and AVIF).
- Run the `apng` reftest scope and the `png/apng` reftest scope. Fix real
  decoder defects per failing case; do not special-case a file. Pay attention
  to:
  - `first-frame-not-IDAT` and the `support/020.png`-style files (default
    image not displayed);
  - `fcTL-dispose-*` final-frame and region cases;
  - `fdAT-16bit`, palette, `tRNS`, gray and gray-alpha cases;
  - `fDAT-inherits-cICP` (global palette/transparency inheritance);
  - the 1,300–5,000 ms timeouts of `png/apng` (page clock and frame limit).
- Check that the `png/apng` scope gives **29 pass, 0 fail, 0 skip** and
  `apng/animated-png-timeout.html` passes at its 1,000 ms page time. Record
  the exact time and memory of these two runs.
- Gate: `gif/`, `avif/`, `api/`-free image CSS reftest subsets (`css/css-images/`,
  `css/css-backgrounds/`) and the still `png/` files do not move; the `url/`
  and html5lib fast suites stay green.

## Phase 5: record, completion and manual limits

- Remove the fail/skip lines from
  `wpt.apng.expectations` / `wpt.apng-reftest.expectations` and the
  `png/apng` lines from `wpt.png.expectations` / `wpt.png-reftest.expectations`
  only for files the fresh run reports as `pass`. Leave one skip line with
  reason `manual` for each of the 8 `png/apng/manual/` files.
- Run the `apng` and `png` scopes (both runners) and regenerate
  `docs/conformance/apng.md` and `docs/conformance/png.md` with
  `tests/tools/conformance-pages.py`. Update the global table in
  `docs/conformance/README.md` only with the numbers from those runs.
- Update the topic docs that own the invariants: `zip-paint/AGENTS.md` (APNG
  chunk rules, default image rule, blend/dispose, delay, play count, caps),
  the `zip-engine` topic doc (the `ImageAnimation::Png` arm in the shared
  animation source), the `wpt-reftest` topic doc if the scope list changes,
  and the `AGENTS.md` command list. Record the real limits in
  `docs/conformance/gaps.md`: the 8 manual delay/play files are not
  automated; color management (`cICP`/`iCCP`/color profiles) is ignored by
  the painter; there is no real-time animation loop; frames past the caps and
  malformed files have no pinned case; check that `dispose_op` and `blend_op`
  are covered only through the final resting state and the pinned
  2,000–5,000 ms timeouts, not through intermediate-frame sampling.
- Run `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets
  -- -D warnings`, the `url/` and html5lib fast suites, the `apng` and
  `png/apng` scope compares, the `gif`, `avif` and image CSS reftest scopes,
  and `npm run verify` only if `zip-js/` was touched (Phase 2 does).
- Gate: checks green, no upstream case edited, and the expectation files,
  area pages and gaps agree with the runs.

## Work order

| Step | Gate (run before and after) | Expected result |
|---|---|---|
| 0. Fresh baseline | `run-subdir.sh apng` and `png/apng`, filtered reftest runs, crate scratch check | baseline and crate facts recorded; fast suites green |
| 1. Reftest scopes | `apng` and `png/apng` scope runs and compares | each file runs through the right runner; no other area moves |
| 2. Source type | `run-subdir.sh apng` harness, picture/source subset | `supported-in-source-type.html` passes; no other `html/` line moves |
| 3. APNG decoder | filtered `apng` and `png/apng` runs, still `png/`, CSS image subset | frames composed; cases fail or pass on real pixels; no still-image regression |
| 4. Engine wiring | `apng` and `png/apng` scopes, `gif`, `avif`, CSS image subset | `apng/`: 2 pass; `png/apng`: 29 pass, 0 fail, 0 skip; no regression |
| 5. Record sync | `apng` and `png` scope runs, workspace checks | pages, record, expectations and gaps match the runs; `png/apng` shows 29 pass and 8 manual skip |

Every step follows the same ritual as the other areas: the filtered run before
the change is the failing test (§16), then the touched crate's checks
(`cargo fmt --check`, `cargo clippy -p zip-paint --all-targets -- -D warnings`,
and the same for `zip-engine`, `wpt-reftest` and `zip-js` when touched), the
scope run, and the expectation file, record and topic docs updated in the same
change. The two fast suites stay green before every commit.

## Risks

- **A vacuous pass from always painting the last frame.** Most `png/apng`
  reftests wait 2–5 s and compare against the final resting frame, so a
  decoder that always returns the last frame would pass many of them without
  time or play-count logic. Verify `frame_at(0)` is the first displayed frame
  and that an intermediate time differs where the image changes. The
  `apng/animated-png-timeout.html` case is red at time 0 and green at 1,000 ms.
- **The default image is not part of the animation.** For files with `fcTL`
  after `IDAT` (`first-frame-not-IDAT`, `support/020.png`), composing the
  `IDAT` image first gives the wrong resting frame. Handle both chunk orders
  per Decision 4 and verify with the pinned cases.
- **Crate behaviour differs from the spec.** `png` 0.17.16 parses the chunks
  and returns raw subframes; confirm in Phase 0 how it reports
  `frame_control` for the default image, split/zero-length `fdAT`, and
  transforms on 1/2/4-bit and 16-bit frames before writing the composer. Do
  not patch the crate in `~/.cargo`; if the crate cannot decode a pinned form,
  report the blocker or implement the chunk reader in `zip-paint` and record
  it.
- **Subframe blending and disposal.** `SOURCE` copies transparent pixels,
  `OVER` blends, `BACKGROUND` clears only the frame rectangle and `PREVIOUS`
  restores the pre-frame canvas. A region or `dispose-*` bug shows as a
  pixel difference in one or two cases, not a skip; fix the composer, not the
  case.
- **A uniform same-color skip.** The references paint a checkerboard div
  background, so the pair is not uniform today. Do not change page geometry
  and check that a case that loses its image fails instead of becoming a
  skip.
- **The 5,000 ms virtual timers.** The reftest runner must advance the
  virtual clock to 5,000 ms and step the timer loop without hitting its frame
  limit. Confirm in Phase 0; if a step raises the frame limit, do not change
  the clock step for other areas without checking that their results do not
  move.
- **The promise of a dual-runner area.** Editing `run-subdir.sh`,
  `conformance-pages.py` and CI for `apng` and `png` moves both areas out of
  the long-tail list. An incomplete edit leaves a scope with no runner or a
  duplicate pass. Mirror the `css`/`svg` entries exactly, keep each scope
  comparison scoped with `--scope --complete`, and run the scope list
  (`run-subdir.sh --list apng` and `--list png`) before and after.
- **Memory on a hostile APNG.** A file can claim many frames or a large
  canvas. Enforce the frame, canvas and decoded-pixel caps before allocation
  and check every frame rectangle against the canvas.
- **Unrelated uncommitted work.** The workspace has uncommitted
  `docs/conformance/` changes from other work. Stage only this change's lines
  and do not overwrite them.

## Done when

- `apng/` has **2 pass, 0 fail, 0 skip, 0 remaining** in its recorded run
  and both expectation files are line-free for passed files.
- `png/apng/` has **29 pass, 0 fail, 0 skip, 8 manual skip** with a reason on
  every manual line, and `png/` is re-recorded from its scope runs.
- `docs/conformance/apng.md`, `docs/conformance/png.md` and the global table
  carry counts from the fresh runs; the expectation files, record and gaps
  agree.
- `run-subdir.sh apng` and `run-subdir.sh png/apng` run both runners through
  `zip-wpt-reftest`,   the long-tail list names neither area, and CI's dedicated area list in
  `tests/tools/ci-scopes.py` includes both and compares each scope alone.
- The APNG chunk rules, composition invariants and caps are in the topic docs
  that own them, and `docs/conformance/gaps.md` states the manual-file,
  colour-management and no-real-time-loop limits.
- Workspace checks, the two fast suites, the `gif`, `avif` and image CSS
  reftest subsets pass, and no upstream case was edited.

## Not this plan

- APNG encoding, or an APNG generator for tests.
- Features with no pinned automated case: colour management beyond 8-bit
  sRGB (cICP/iCCP profiles are read but not applied to pixels), HDR, gamma,
  the manual delay and play-count files, and malformed-file recovery.
- Animated PNG painting on `<canvas>` or in `largest-contentful-paint`
  animated-image cases; those belong to their own areas and expectation
  files.
- A real-time animation loop in the engine, repaint scheduling or
  `requestAnimationFrame`-driven APNG playback: the engine still paints on
  demand at the page time its host or the runner passes to `Page::render_at`.
- `image-rendering` sampling, favicon selection or other `picture` work
  outside the one source-type case.
- Any brick under `third-party/`, the embedding API, `zip-ffi` or the Swift
  shell.

---

## Continuation: The apng 100 % continuation plan

The first part of this plan closed the two APNG areas at pin `3d7a5a5`:
`apng/` is 2 of 2 test files pass and `png/apng/` is 29 of 29 automated
reftests pass, with the 8 `png/apng/manual/` files as manual skips outside the
recorded test files. This plan carries the remaining APNG-dependent work to
100 % of its scored files. The test rules stay in §16
([`07-testing.md`](../07-testing.md)): the suite is the test, no upstream case
changes, and every count comes from a run.

It covers one CSS scope and one cross-area dependency:

- `css/css-image-animation`: **23 scored files** (22 reftests and the
  testharness file `image-animation-pseudo-animated-image-dynamic.html`).
  Target: **23 pass, 0 fail, 0 skip**.
- `largest-contentful-paint/animated`: the APNG case
  `observe-animated-image.tentative.html` needs the first APNG frame before
  the rest of the file arrives. That is LCP work (entry emission, not APNG
  decoding); this plan lists it as a dependency and does not own it.

The work touches `zip-css`, `zip-style`, `zip-engine` (element image state and
paint time), `zip-js` when `:animated-image` or `CSSStyleDeclaration` needs a
member, and `tests/tools/wpt-reftest` (scripted reftests with
`requestAnimationFrame` and `waitForFrameTime`). No `zip-ffi`, `zip-shell` or
`third-party/` brick is involved.

### Status

Not started. Recorded on 2026-12-23 at pin
`3d7a5a5ccb0373abe7072dab20be08072ac99753`:

- `apng/`: 2 pass, 0 fail, 0 skip. `png/apng/`: 29 reftests pass, 8 manual
  skips. `png/`: 65 pass. No work remains in those areas except the limits
  this plan does not touch.
- `docs/conformance/css.md` row `css/css-image-animation`: reftests **22 test
  files: 1 pass, 15 fail, 6 skip**; testharness **1 test file: 0 pass, 1
  fail**. No `image-animation` property, no `:animated-image` pseudo-class
  and no per-element image time exists in `zip-style`, `zip-engine` or
  `zip-js`.
- `largest-contentful-paint/animated`: 7 test files, 0 pass. The recorded
  area is 0 of 75.

### What 100 % means

- `css/css-image-animation` has 22 reftests with a `match` link and 1
  testharness file; none is manual. 100 % is reachable: 23 pass whole, no skip.
- A reftest in this scope must render through the normal reftest path. A
  skip with reason `a page runs a script` or `a page holds an element the
  engine cannot paint: <img>` is an honest failure of the runner or the
  painter, not a pass. The 6 skips of the current record are such gaps.
- The manual APNG delay/play files in `png/apng/manual/` stay manual skips.
  They are not part of this plan's score.

### Where the scope stands

From `docs/conformance/css.md` and the recorded reftest scope runs:

- `image-animation-paused-exact-frame.html` passes today.
- 15 reftests fail on pixels: `img-paused`, `img-paused-normal-mixed`,
  `img-running`, `img-running-to-normal`, `img-stopped`, `background-paused`,
  `background-paused-late-add`, `background-paused-rounded`,
  `background-stopped`, `repeat-background-paused`,
  `root-background-paused`, `body-background-root-propagation-paused`,
  `display-none-reset`, `stopped-reset-frame`,
  `pseudo-animated-image`.
- 6 reftests skip: `background-paused-late-add`, `background-paused-rounded`,
  `background-paused`, `background-stopped`,
  `body-background-no-propagation-paused` (two skip reasons seen in the
  result files), `display-none-reset`, `img-paused`, `img-paused-normal-mixed`,
  `img-running`, `img-running-to-normal`, `img-stopped`,
  `paused-exact-frame`, `repeat-background-paused`,
  `root-background-paused`, `body-background-root-propagation-paused`,
  `stopped-reset-frame`. The recorded reasons are `a page runs a script` and
  `both pages paint the same color`; `pseudo-animated-image` skips with
  `a page holds an element the engine cannot paint: <img>`. The later full
  run supersedes the earlier list; Phase 0 records the exact current list.
- `image-animation-pseudo-animated-image-dynamic.html` fails in the harness.
  It checks `getComputedStyle(img).outlineColor` after `img.src` changes
  between an animated GIF, an animated PNG and a still PNG.

The cases exercise the CSS Image Animation Level 1 draft:

- `image-animation: running | paused | stopped`, initial `running`, not
  inherited, applies to all elements, animation type discrete.
  - `running` gives each element its own image timeline, starting when the
    image starts displaying, not when the file arrived.
  - `paused` freezes each animation at the frame of its current time; a
    later `paused` keeps that frame.
  - `stopped` resets to the first displayed frame. For `anim-gr.gif` and
    `anim-gr.png` the reference is the green frame, because the first frame
    has a zero delay; for `anim-rgb.gif` frame 1 (red, 20 ms) is shown.
  - `display: none` resets the animation; showing the element again with
    `paused` restarts it.
- `:animated-image` matches an element whose current image is animated: an
  `<img>` with an animated GIF or APNG, or a box with an animated
  `background-image`. It updates when `src` changes or becomes empty. A
  `video` poster counts for the poster cases.
- Covered surfaces: `img`, `background-image` on a block, the root and body
  background propagation, a repeated background, pseudo-elements
  (`::before`/`::after` `content: url(...)`), `display: none` reset and the
  dynamic `src` change.

The runner state matters: most cases use `/common/reftest-wait.js` plus
`resources/image-animation-utils.js` (`waitForFrameTime` loops on
`requestAnimationFrame`) and `takeScreenshotDelayed`. The reftest runner
already renders inline scripts on a virtual clock (it passed
`image-animation-paused-exact-frame.html`), but the skips show the loop or the
paint does not complete for the other files. Phase 0 names each cause.

### Decisions, before any code

1. **The animation clock is the page time, not a real clock.** The engine
   already has no real-time loop: `Page::render_at(milliseconds)` picks the
   frame. A per-element image timeline must therefore be derived from the
   page clock plus the element's own state, not from wall time. For a page
   rendered at time `t`, an element that has been `running` since page time
   `s` shows its image at `t - s`; a `paused` element shows the frame of
   `t_pause - s`; a `stopped` element shows time 0. The runner keeps passing
   one page time to `render_at`; the animations must agree with it.
2. **State lives where the cascade and the painter meet.** The parsed
   `image-animation` value is a computed style in `zip-style`. The per-element
   animation state (start time, pause time, reset) is page state in
   `zip-engine`, because it changes on style changes, `src` changes, DOM
   insertion and `display: none`, and because it needs the page clock. The
   painter receives the resolved frame time with the image, as it does today.
3. **`:animated-image` is a selector state derived from the element's
   current image source.** `zip-style` asks the document/page for an element's
   animation flag; `zip-engine` owns the flag and updates it when the image
   source resolves, changes or clears. The image cache knows whether a file
   is an animated GIF, APNG or AVIF. An element's current image is the `src`
   of an `<img>`, or the first `background-image` layer that resolves to an
   image; the video poster is out of scope unless a pinned case needs it.
4. **GIF, APNG and AVIF share one animation interface.** They already expose
   `frame_at(milliseconds)`. No decoder changes are needed except where a
   case shows one: Phase 0 checks `anim-gr.png` and `anim-rgb.gif` frame
   tables against the reference expectations.
5. **The reftest runner stays honest.** No test-specific file, no edit to an
   upstream case, no per-file rule. If `waitForFrameTime` skips, the cause is
   either the runner realm (missing `requestAnimationFrame`, timers not
   advancing, a script error) or the painter (`<img>` not painted); fix that
   general cause. Do not special-case `css-image-animation` in the runner.
6. **Bounds stay explicit.** Per-element image state is one small record in
   the page; no unbounded map of past times, no frames kept per element. The
   existing animation caps stay the only memory bound.

### Phase 0: a fresh baseline and the exact failure list

No behaviour change. Only honest numbers and verified facts.

- Check `git status` and do not overwrite other agents' uncommitted work.
- Confirm the local toolchain. The root build needs Node for `zip-js`; on a
  machine without Node the build script stops with
  `could not run node`. Install Node and run `npm ci` in `zip-js/`, or use a
  manual CI run (`gh workflow run ci.yml --ref <branch> -f
  scopes="css/css-image-animation"`) for the runs.
- Run `tests/tools/run-subdir.sh css/css-image-animation` and record wall
  time, memory and every line. Re-run the reftests with `--details 9` to get
  the skip reason and the first pixel difference of each failure.
- Classify each of the 22 reftests: runner script/timer failure, `<img>` not
  painted, background image not animated, or a real pixel difference caused
  by missing `image-animation` behaviour. Confirm `image-animation-paused-exact-frame.html`
  still passes.
- Confirm the 1 harness file fails with the expected `outlineColor`
  assertions and record the first failing assertion.
- Read the pinned files `anim-gr.gif`, `anim-rgb.gif`, `anim-gr.png` frame
  tables (count, colors, delays) and write them down, so the expected frame
  at each time is explicit (the `stopped` green, the `running` ref pair, the
  paused `green` after 300 ms).
- Gate: the baseline is reproducible and written down, and the `url/` and
  html5lib fast suites are green.

### Phase 1: `image-animation` in the cascade and `:animated-image` matching

- Add `image-animation` to the CSS property table (`zip-css` longhand and
  value parsing for `running`, `paused`, `stopped`), the initial value
  `running`, no inheritance, discrete animation type, and all-element
  applicability.
- Add the computed value to `zip-style` and its serialization for
  `getComputedStyle(...).imageAnimation`.
- Add the `:animated-image` pseudo-class to selector parsing and matching,
  with a document-level query the engine answers (`is_animated_image(node)`).
  An element with no image, a still image, or no image source does not match.
- Expose the computed `imageAnimation` property in the realm if the CSSOM
  surface lacks it (`zip-js`, built with `npm run build`).
- Gate: `image-animation-pseudo-animated-image-dynamic.html` passes when the
  flag updates on `src` changes; existing selector and CSS property scopes do
  not move. Start with the pinned failing case, then check a small `css/cssom`
  or selector scope.

### Phase 2: the per-element image timeline in `zip-engine`

- Add the per-element animation state in the page: the element's animation
  state (`running`, `paused`, `stopped`), the page time when the current image
  started displaying, and the page time it paused. Reset the record when the
  image source changes, when the element leaves the tree or becomes
  `display: none`, and when the animation turns `stopped`.
- Resolve the frame time per element at paint: `running` uses the page time
  minus the element start, `paused` the pause time minus the start, `stopped`
  time 0. Pass that time to the image's `frame_at`, for `img` content,
  `background-image` boxes, root/body propagated backgrounds, repeated
  backgrounds and pseudo-element content images.
- Keep the existing image cache and the render cache keyed as today; the
  per-element time is applied at paint, as for the current GIF/AVIF/APNG
  paths.
- Do not add a real-time loop: the state is evaluated at the page time the
  host or runner passes.
- Gate: `img-paused`, `img-running`, `img-stopped`, `paused-exact-frame` and
  `stopped-reset-frame` pass or fail on real pixels; `gif/`, `avif/`, `apng/`
  and `png/` scopes do not move.

### Phase 3: backgrounds and element lifecycle

- Apply the same state to `background-image` on boxes: the box, the root, the
  body/root propagation pair, a repeated background tile, and pseudo-element
  content images.
- Implement the `display: none` reset and the late-added background case (an
  element that gains an image after load starts its own timeline at that
  page time).
- Gate: `background-paused`, `background-paused-late-add`,
  `background-paused-rounded`, `background-stopped`, `repeat-background-paused`,
  `root-background-paused`, `body-background-root-propagation-paused`,
  `body-background-no-propagation-paused`, `display-none-reset` and
  `pseudo-animated-image` pass; no skip reason remains in the scope.

### Phase 4: the reftest runner gaps

- Fix the general runner causes found in Phase 0: `requestAnimationFrame`
  driven by the virtual clock in the reftest realm, timers and promises
  settling in the right order, `waitForFrameTime` completing, and `<img>`
  painting when the case only needs a decoded image. Each fix must remove a
  general skip reason, not a file name.
- Re-check that other scripted reftest scopes (`css/css-animations`,
  `css/css-images`, `css/printing` and the `css-image-animation` neighbours)
  do not move in either direction without a recorded reason.
- Gate: `tests/tools/run-subdir.sh css/css-image-animation` reports
  **23 pass, 0 fail, 0 skip**; wall time and memory are recorded.

### Phase 5: record, completion and limits

- Remove the fail and skip lines of the scope from
  `tests/zip-expectations/wpt.css.expectations` and
  `tests/zip-expectations/wpt.reftest.expectations` only for files the fresh
  run reports as `pass`.
- Regenerate `docs/conformance/css.md` with
  `tests/tools/conformance-pages.py` from the fresh runs; update the global
  table in `docs/conformance/README.md` only if the whole score moves.
- Update the topic docs that own the invariants: `zip-style/AGENTS.md`
  (`image-animation`, `:animated-image`), `zip-engine/AGENTS.md` (per-element
  image timeline, reset rules, page-time semantics), `zip-paint/AGENTS.md` if
  a decoder rule changes, the `wpt-reftest` topic doc for the runner fixes,
  and the `AGENTS.md` command list if a command changes.
- Record the real limits in `docs/conformance/gaps.md`: the 8 manual
  `png/apng/manual/` files; colour management limits (iCCP, non-P3 cICP, HDR,
  16-bit colour); no real-time loop; video poster only if unpinned or not
  covered; intermediate-frame sampling only where the pinned cases observe
  it; the `largest-contentful-paint` APNG case belongs to the LCP plan.
- Run the workspace checks: `cargo fmt --all -- --check`,
  `cargo clippy --workspace --all-targets -- -D warnings`, the `url/` and
  html5lib fast suites, the `css/css-image-animation` scope compare, the
  `gif`, `avif`, `apng`, `png` and image CSS reftest scopes, and
  `npm run verify` if `zip-js/` was touched.
- Gate: checks green, no upstream case edited, expectations, area pages and
  gaps agree with the runs. Commit and push per the project git workflow.

### Work order

| Step | Gate (run before and after) | Expected result |
|---|---|---|
| 0. Baseline | `run-subdir.sh css/css-image-animation`, filtered reftest `--details 9` in CI | every failure and skip classified; fast suites green |
| 1. Property and pseudo-class | scope harness file, selector and CSSOM subset | `image-animation` parsed and computed; `:animated-image` matches and updates |
| 2. Per-element timeline | `img-*`, `paused-exact-frame`, `stopped-reset-frame` reftests | frames selected from page time; no other area moves |
| 3. Backgrounds and lifecycle | background, root/body, repeat, display-none, pseudo reftests | 0 skip in the scope |
| 4. Runner gaps | scope run and neighbouring CSS scopes | 23 pass, 0 fail, 0 skip; no unrelated movement |
| 5. Record sync | `css/` scope runs, workspace checks | pages, record, expectations and gaps match the runs |

Every step follows the same ritual as the other areas: the filtered run before
the change is the failing test (§16), then the touched crate's checks
(`cargo fmt --check` and `cargo clippy -p zip-style --all-targets -- -D warnings`,
and the same for `zip-engine`, `zip-css`, `zip-js` and `wpt-reftest` when
touched), the scope run, and the expectation file, record and topic docs
updated in the same change. The two fast suites stay green before every
commit.

### Risks

- **A vacuous pass from always showing the last frame or the first frame.**
  The paused/running/stopped references differ at the same page time, so a
  constant-frame implementation fails at least one of `img-paused` (green
  after 300 ms), `img-running` (red/green pair), `img-stopped` (green) and
  `stopped-reset-frame` (red). Check `frame_at` at 0, at 100 ms and at 300 ms
  while developing.
- **The runner clock and `requestAnimationFrame`.** Most cases wait with
  `waitForFrameTime`, which loops on `requestAnimationFrame` until the virtual
  time passes the delay. If the reftest realm advances timers without
  `requestAnimationFrame` callbacks or stops its frame loop early, the case
  skips with `a page runs a script`. Fix the clock, not the case, and check
  that the existing scripted reftests keep their result.
- **Pausing at the right time.** `paused` freezes at the frame of the time
  when the style changed; `stopped` resets to time 0; `running` starts each
  element at its own start time. A single global time for all elements fails
  `img-running` (per-element timelines) and `img-paused-normal-mixed`.
- **Zero-delay frames.** `anim-gr.gif` and `anim-gr.png` show green when
  stopped or paused at the start because frame 1 has a zero delay. Read the
  frame tables in Phase 0 before changing the decoder's frame selection; a
  change there can move `png/apng/` and `apng/` results.
- **Background propagation.** The root/body background reaches the canvas
  through CSS propagation; the animation state must follow the box whose
  background is displayed, not the element that painted it a second time.
- **Selector state staleness.** `:animated-image` must update on `src`
  changes, empty `src`, load completion and removal; `zip-style` caches
  computed styles per style change, so the flag must invalidate the same way.
- **Unrelated uncommitted work and Node.** The build needs Node; do not
  commit a machine-specific fix. Stage only this change's lines and check
  `git status` again before staging.

### Done when

- `css/css-image-animation` has **23 pass, 0 fail, 0 skip** in its fresh full
  run (22 reftests plus the 1 testharness file), and its expectation lines
  are removed for passed files.
- `docs/conformance/css.md` and, when the whole score moves, the global table
  in `docs/conformance/README.md` carry counts from the fresh runs; the
  expectation files, record and gaps agree.
- The `image-animation` property, `:animated-image` state and per-element
  image timeline invariants are in the topic docs that own them.
- The `gif`, `avif`, `apng`, `png` and image CSS reftest scopes, the two fast
  suites and the workspace checks pass, and no upstream case was edited.
- The commit is created and pushed per the project git workflow.

### Not this plan

- APNG encoding, or an APNG generator for tests.
- Features with no pinned automated case in these scopes: colour management
  beyond 8-bit sRGB (iCCP, non-P3 cICP, HDR, gamma), malformed-file recovery,
  and the 8 `png/apng/manual/` delay and play-count files.
- `image-animation` on `<canvas>` drawing, CSS animations of images, or a
  real-time animation loop with repaint scheduling: the engine still paints
  on demand at the page time its host or the runner passes to
  `Page::render_at`.
- `largest-contentful-paint/animated`: its APNG case needs the LCP entry API
  and first-frame emission before the file completes, which belongs to the
  `largest-contentful-paint` area plan (0 of 75 today).
- Any brick under `third-party/`, the embedding API, `zip-ffi` or the Swift
  shell.
