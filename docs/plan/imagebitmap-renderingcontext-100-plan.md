# The `imagebitmap-renderingcontext/` 100 % plan

This plan brings the `imagebitmap-renderingcontext/` area to 100 % of its test
files. The test rules stay in §16 ([`07-testing.md`](../07-testing.md)): the
suite is the test, no upstream case changes, and every count comes from a
fresh run. The work is entirely in `zip-js` (the canvas TypeScript bundle
under `zip-js/src/canvas/color/`). No `zip-engine`, `zip-ffi`, `zip-shell` or
`third-party/` change is expected.

## Where the area stands

From the record and the expectation file at pin
`3d7a5a5ccb0373abe7072dab20be08072ac99753` on 2026-12-22:

- Area page `docs/conformance/imagebitmap-renderingcontext.md`: **14 test
  files: 9 pass, 5 fail, 0 skip, 0 not run**.
- `tests/zip-expectations/wpt.imagebitmap-renderingcontext.expectations` holds
  5 `fail` lines and no script-test lines:
  1. `bitmaprenderer-as-imagesource.html` — 3 tests, 2 passed, 1 failed.
  2. `toBlob-origin-clean-offscreen.sub.html` — 1 test, 0 passed, 1 failed.
  3. `transferFromImageBitmap-TransferToImageBitmap-offscreen.html` — 1 test,
     0 passed, 1 failed.
  4. `transferFromImageBitmap-TransferToImageBitmap-transferControlToOffscreen.html`
     — 1 test, 0 passed, 1 failed.
  5. `transferFromImageBitmap-detached.html` — 1 test, 0 passed, 1 failed.
- Passing today: the 14-file scope's other 9 files, including
  `context-creation*`, `context-preserves-canvas`,
  `transferFromImageBitmap-ToBlob-*`, `transferFromImageBitmap-null*` and the
  `-with-alpha` variants.
- Present in `zip-js/src/canvas/color/`:
  - `ImageBitmapRenderingContext` and `newBitmapRenderingContext`
    (`canvases.ts`), the `canvas` and `transferFromImageBitmap` members
    (`install-offscreen.ts`), `BITMAP_DATA`/`BITMAP_CONTEXTS` maps and
    `bitmapPresentation`/`surfaceSnapshot` helpers (`canvas-state.ts`,
    `canvases.ts`).
  - `createImageBitmap` polyfill (`install-polyfills-2.ts`) over canvas,
    `ImageData`, `ImageBitmap`, `Blob`/`Response`-like objects and
    `img`/`image` elements.
  - `OffscreenCanvas.transferControlToOffscreen`, `getContext`,
    `transferToImageBitmap` and `convertToBlob` (`canvases.ts`,
    `install-offscreen.ts`).
  - Origin-clean tracking exists only on the 2D surface
    (`surface.tainted`) and on `ImageEntry.clean` in `element-image.ts`;
    `drawImage` propagates it to the destination surface
    (`install-text.ts`).
- Missing, by failure group:
  - **`createImageBitmap` intrinsic size** (`bitmaprenderer-as-imagesource`):
    the polyfill computes `size = ownerSize(image)` and `source =
    snapshotSource(image)` but resolves the bitmap with the canvas size
    instead of the presented bitmap size. A bitmaprenderer canvas has no 2D
    surface; its intrinsic size is the transferred bitmap's size, not the
    canvas `width`/`height` attributes. `snapshotSource` already answers the
    bitmap's size through `bitmapPresentation`, so the resolve must use the
    source size and copy only the source bytes.
  - **`transferToImageBitmap` over a bitmaprenderer context**
    (`transferFromImageBitmap-TransferToImageBitmap-offscreen` and
    `-transferControlToOffscreen`): `OffscreenCanvas.prototype.transferToImageBitmap`
    only looks up `CONTEXTS` (2D) and throws "the canvas has no context" for a
    bitmaprenderer context. It must accept `BITMAP_CONTEXTS`, return the held
    bitmap (detached from the context, keeping its pixels), and reset the
    renderer to no bitmap so the next transfer returns a transparent black
    bitmap of the canvas size. It must work through a
    `transferControlToOffscreen` placeholder backing canvas too.
  - **ImageBitmap detach semantics** (`transferFromImageBitmap-detached`):
    `transferFromImageBitmap(bitmap)` stores the JS object in `data.bitmap`
    and never detaches it. The source bitmap must become detached: its
    `width`/`height` read 0, its pixel data is moved into the context, and a
    second `transferFromImageBitmap` with the same object throws
    `InvalidStateError`. `ImageBitmap.prototype.close()` is a no-op and must
    detach the same way. The current `width`/`height` are fixed own data
    properties, so they must become accessors (or be updated on detach).
  - **Origin-clean flag on ImageBitmap and bitmaprenderer**
    (`toBlob-origin-clean-offscreen.sub.html`): `createImageBitmap(img)`
    discards `ImageEntry.clean`, `ImageBitmap` carries no origin-clean flag,
    `transferFromImageBitmap` does not taint the renderer, and
    `OffscreenCanvas.convertToBlob` only inspects 2D surfaces. A bitmap made
    from a cross-origin image must be marked not origin-clean; transferring it
    to a canvas/OffscreenCanvas turns that canvas not origin-clean;
    `convertToBlob` (and the canvas `toBlob`/`toDataURL` path for a
    bitmaprenderer owner) must reject/throw `SecurityError`.

## What 100 % means

- A fresh `imagebitmap-renderingcontext/` scope run reports **14 test files:
  14 pass, 0 fail, 0 skip** and
  `tests/zip-expectations/wpt.imagebitmap-renderingcontext.expectations`
  holds no line except its header.
- Each pass comes from the upstream pages' own `testharness.js` assertions.
  No page under `tests/wpt` is edited and no result is forced.
- The related canvas files that exercise the same code paths do not regress:
  `html/canvas/element/manual/imagebitmap/*`, `html/canvas/offscreen/*`,
  `html/canvas/element/canvas-context/*` and the already passing
  `imagebitmap-renderingcontext/` files (see the regression gates below).

## Decisions, before any code

1. **One bitmap model, detached on transfer.** Store the pixel data and the
   origin-clean flag in the `ImageBitmap` record (`IMAGEBITMAP_DATA`), and
   make `width`/`height` accessors that read that record and answer 0 when the
   record is gone. A helper `detachImageBitmap(bitmap)` removes the record
   (and clears the pixel reference) so `close()`,
   `transferFromImageBitmap(image)` and the post-transfer state all agree:
   `width`/`height` are 0, a second transfer throws
   `InvalidStateError` (the existing check already throws for an absent
   record), and `createImageBitmap(detached)` rejects like a closed bitmap.
   `transferFromImageBitmap` moves the record's pixels to the renderer
   instead of holding the JS object, and sets `data.clean` from the bitmap's
   flag. Passing `null` clears the held bitmap but keeps the canvas size.
2. **Origin-clean propagates through every image source.** Extend
   `snapshotSource` (or a sibling that returns `{width, height, data, clean}`)
   so `createImageBitmap` learns the clean flag of `img`/`image` elements
   (`ImageEntry.clean`) and of 2D canvases (`surface.tainted`). Store it in the
   `ImageBitmap` record. `transferFromImageBitmap` marks the renderer
   not origin-clean when the bitmap is not clean, and merging two bitmaps into
   one canvas keeps the taint (`clean = clean && previous`). A renderer's
   presentation carries the flag to `snapshotSource` when the canvas is used
   as a source, matching the existing `drawImage` taint rule.
   `OffscreenCanvas.convertToBlob` rejects with `SecurityError` when the
   renderer owner (or the 2D surface) is tainted; the element canvas
   `toBlob`/`toDataURL` checks do the same for a bitmaprenderer owner.
3. **`convertToBlob` and `surfaceSnapshot` read the presentation.** They
   already route through `surfaceSnapshot`/`bitmapPresentation`; keep that
   single path, adding the taint check beside the existing 2D taint check, so
   `transferFromImageBitmap-ToBlob-offscreen` stays green.
4. **`transferToImageBitmap` over a bitmaprenderer context follows the spec
   order.** Check the context: 2D keeps the current surface snapshot and clear
   behavior; bitmaprenderer returns the held bitmap (detached) or, when none
   is held, a transparent black bitmap of `ownerSize` (canvas width/height),
   then clears the held bitmap. A canvas with no context still throws
   `InvalidStateError`. The placeholder path from `transferControlToOffscreen`
   uses the same code because the owner is the `OffscreenCanvas`.
5. **`createImageBitmap(canvas)` uses the presented intrinsic size.** When
   the source is a canvas (element or `OffscreenCanvas`) with a
   bitmaprenderer context, resolve the bitmap with the presentation's
   `width`/`height` and a copy of its pixels (a blank bitmap of canvas size
   when no bitmap is held). For a 2D canvas keep the surface size as today.
   Do not mix `ownerSize` with source pixels: a missing source uses
   `ownerSize` and a zero-filled buffer of that size; a present source uses
   `source.width`/`source.height` and its own bytes.
6. **No test-only branches.** All behavior is the normal canvas API. If a
   case needs a harness capability, confirm it in Phase 0 and record it in
   `gaps.md` only if it is a real limit.
7. **The record changes only after the real run.** Expectation lines are
   removed only for files the fresh run reports as `pass`. Regenerate
   `docs/conformance/imagebitmap-renderingcontext.md` with
   `tests/tools/conformance-pages.py` from the fresh result and update the
   global table in `docs/conformance/README.md` when the whole score moves.
8. **Keep the tree safe.** Other agents have uncommitted work in the tree.
   Stage only this plan's files.

## Phase 0: fresh baseline and reading

No behavior change. Only honest numbers and confirmed failure reasons.

- Check `git status` and do not overwrite other agents' work.
- Run `tests/tools/run-subdir.sh imagebitmap-renderingcontext/` and the
  matching `zip-conformance compare --expectations
  tests/zip-expectations/wpt.imagebitmap-renderingcontext.expectations
  --results target/wpt.imagebitmap-renderingcontext.results --scope
  imagebitmap-renderingcontext/ --complete`; confirm the 5 failures and the
  passing files.
- Run the scope with `--details` (or the runner's details flag) and record the
  exact failing assertion of each of the 5 files; confirm the root causes in
  "Where the area stands".
- Read `canvases.ts`, `install-offscreen.ts`, `canvas-state.ts`,
  `element-image.ts`, `install-polyfills-2.ts`, `install-text.ts` (drawImage),
  `context.ts` (getContext) and `zip-js/scripts/bundles.json`; confirm the
  build command (`npm run build` in `zip-js/`).
- Gate: baselines and first failures recorded; fast suites (`url/`, html5lib)
  green.

## Phase 1: ImageBitmap detach and origin-clean model

- In `canvas-state.ts`/`canvases.ts`, move `ImageBitmap` creation to a record
  with `{width, height, data, clean}` and accessor `width`/`height` that
  answer 0 after detach; add `detachImageBitmap`; make `close()` detach.
- Extend the source snapshot used by `createImageBitmap` to carry `clean`
  (element `ImageEntry.clean`, 2D canvas `surface.tainted`, bitmap flag) and
  pass it into the new record. Copy pixels on `createImageBitmap` as today;
  `createImageBitmap(bitmap)` copies the flag too.
- Change `transferFromImageBitmap` to move the bitmap record into the renderer,
  detach the source object, and carry `clean` into `data.clean`. Keep the
  existing `TypeError` for non-bitmaps and `InvalidStateError` for a detached
  one; `null` clears the held bitmap.
- Gate, before and after:
  - `transferFromImageBitmap-detached.html`;
  - the already passing `transferFromImageBitmap-null*.html`,
    `context-preserves-canvas.html`, `context-creation*.html` stay green;
  - `html/canvas/element/manual/imagebitmap/` and `html/canvas/offscreen/`
    subsets that use `ImageBitmap`/`close()` do not regress;
  - `npm run build` in `zip-js/`; fast suites green.

## Phase 2: `createImageBitmap` intrinsic size and `transferToImageBitmap`

- Fix `createImageBitmap` canvas handling (Decision 5): when
  `snapshotSource` returns a source, resolve with `source.width`/`source.height`
  and the copied source bytes; otherwise use `ownerSize` and a zero buffer.
  This covers a bitmaprenderer canvas with a held bitmap (presented size) and
  one with `null`/never-consumed (canvas size, transparent black).
- Fix `OffscreenCanvas.prototype.transferToImageBitmap` (Decision 4): branch on
  `BITMAP_CONTEXTS` first, return the held bitmap detached (or a transparent
  black bitmap of `ownerSize` when none is held), clear the held bitmap, then
  keep the existing 2D branch unchanged. Verify the
  `transferControlToOffscreen` placeholder path reaches the same branch.
- Gate, before and after:
  - `bitmaprenderer-as-imagesource.html`;
  - `transferFromImageBitmap-TransferToImageBitmap-offscreen.html`;
  - `transferFromImageBitmap-TransferToImageBitmap-transferControlToOffscreen.html`;
  - `transferFromImageBitmap-ToBlob-*.html` and `transferFromImageBitmap-null*.html`
    stay green;
  - `html/canvas/element/manual/imagebitmap/bitmaprenderer-*` (if run by the
    long-tail) and the offscreen 2D `transferToImageBitmap` cases do not
    regress;
  - `npm run build` in `zip-js/`; fast suites green.

## Phase 3: bitmaprenderer origin-clean and `convertToBlob`

- Add `data.clean` (default true) to the bitmaprenderer record in
  `newBitmapRenderingContext`; set it from the transferred bitmap and keep it
  `false` once a non-clean bitmap is transferred.
- Make `bitmapPresentation`/`snapshotSource` carry the taint of the renderer
  canvas, and make `OffscreenCanvas.convertToBlob` reject with
  `SecurityError` when the owner is a tainted 2D canvas or a tainted
  bitmaprenderer; make the element canvas `toBlob`/`toDataURL` throw the same
  error for a tainted bitmaprenderer owner.
- Keep `createImageBitmap` from a cross-origin `img` marking the bitmap not
  clean (Phase 1 flag) so the chain `img → createImageBitmap →
  transferFromImageBitmap → convertToBlob` rejects.
- Gate, before and after:
  - `toBlob-origin-clean-offscreen.sub.html`;
  - `html/canvas/element/origin-clean*` and `html/canvas/offscreen/origin-clean*`
    subsets (if present in the long-tail scopes) do not regress;
  - `transferFromImageBitmap-ToBlob-offscreen.html` and
    `bitmaprenderer-as-imagesource.html` stay green;
  - `npm run build` in `zip-js/`; fast suites green.

## Phase 4: record, docs and checks

- Run the scope with `tests/tools/run-subdir.sh
  imagebitmap-renderingcontext/`, compare with `--complete`, and remove
  expectation lines only for files the fresh run passes. Regenerate
  `docs/conformance/imagebitmap-renderingcontext.md` with
  `tests/tools/conformance-pages.py` and update the global table in
  `docs/conformance/README.md` from the fresh run. State the counts in the
  task report.
- Update the owning docs: `zip-js/AGENTS.md` or its canvas topic file for the
  ImageBitmap detach/clean model, bitmaprenderer transfer and `createImageBitmap`
  intrinsic-size rule; `docs/conformance/gaps.md` if any related limit remains
  (for example cross-origin byte-level rules not covered by these cases).
- Run the checks: `npm run build` in `zip-js/`, `cargo fmt --all -- --check`,
  `cargo clippy --workspace --all-targets -- -D warnings`,
  `cargo test --workspace`, the two fast suites (`url/`, html5lib), and the
  area scope compare. No `zip-ffi` ABI change, so the C smoke test is not
  needed.
- Confirm no upstream case was edited, every remaining expectation line has a
  reason, and the diff stages only this plan's files.

## Work order

| Step | Gate (run before and after) | Expected result |
|---|---|---|
| 0. Baseline and reading | `run-subdir.sh imagebitmap-renderingcontext/` with details; fast suites | baseline and exact failing assertions recorded |
| 1. ImageBitmap detach + origin-clean flag | `transferFromImageBitmap-detached`; passing null/context files; imagebitmap subsets; build | detached bitmap reads 0/0, second transfer throws, flag stored and copied |
| 2. `createImageBitmap` size + `transferToImageBitmap` | three failing files of those groups; old passing files; build | intrinsic size follows the held bitmap; renderer transfer returns pixels then black |
| 3. Taint propagation to `convertToBlob` | `toBlob-origin-clean-offscreen.sub.html`; origin-clean/ToBlob subsets; build | cross-origin chain rejects `SecurityError`; clean chain still works |
| 4. Record, docs and checks | scoped compare, `conformance-pages.py`, workspace checks, fast suites | area page 14/14, expectation header-only, docs updated |

Every step keeps the §16 ritual: the filtered failing case before the change,
then `npm run build` in `zip-js/`, the scope run, and the expectation file,
area page and topic docs updated in the same change. The two fast suites stay
green before every commit.

## Risks

- **Detach breaks other canvas paths.** `ImageBitmap` `width`/`height` are
  currently own data properties; switching to accessors must keep `enumerable`
  behavior and must not break `drawImage(bitmap)`, `CanvasPattern`, or
  `createImageBitmap(bitmap)` in the canvas/manual imagebitmap files. Run
  those subsets after Phase 1.
- **A vacuous pass on size.** `bitmaprenderer-as-imagesource` checks the
  bitmap is 10×10 while the canvas is 20×20 and checks the green pixel at
  (5,5) and transparent at (15,15). Resolving with canvas size makes the test
  fail; copying wrong bytes can pass the size check and fail the pixel check.
  Verify both dimensions and pixels.
- **`transferFromImageBitmap(bitmap)` aliasing.** If the renderer keeps the
  same pixel buffer as a still-live bitmap, later writes or a `close()` could
  change the presentation. Move the record (drop the source's reference) so
  the source is truly detached.
- **`null` and second transfer.** The `-null-offscreen` cases pass today;
  changing the held-bitmap shape must keep `transferFromImageBitmap(null)`
  clearing to transparent black at canvas size. The TransferToImageBitmap
  cases expect the first transfer to return the green bitmap and the second
  to return transparent black.
- **Taint false positives.** `toBlob-origin-clean-offscreen` needs the
  cross-origin URL to be non-clean while data URLs and same-origin images
  stay clean (`isImageOriginClean` already decides this per element). Do not
  taint every `createImageBitmap` result; carry `ImageEntry.clean` and
  `surface.tainted` only.
- **Cross-origin image loading in the harness.** The sub test loads
  `http://www1:port/images/red.png`; confirm in Phase 0 that the harness
  serves the alternate origin and fires `img.onload`, so the failure is the
  missing taint and not the network.
- **Unrelated uncommitted work.** The tree has changes from other agents
  (`docs/plan/`, `zip-js/src/*`). Do not stage or overwrite them.

## Done when

- A fresh `imagebitmap-renderingcontext/` run reads **14 test files: 14 pass,
  0 fail, 0 skip** and
  `tests/zip-expectations/wpt.imagebitmap-renderingcontext.expectations`
  holds no line except its header.
- `docs/conformance/imagebitmap-renderingcontext.md` and the global table in
  `docs/conformance/README.md` carry the numbers from that run.
- ImageBitmap detach, origin-clean propagation through bitmaprenderer,
  `createImageBitmap` intrinsic size and `transferToImageBitmap` over a
  bitmaprenderer context have their invariants written in the owning
  `AGENTS.md` / topic docs.
- The related canvas subsets, the two fast suites, `npm run build` in
  `zip-js/` and the workspace checks pass.

## Not this plan

- Full canvas origin-clean rules beyond the paths these cases exercise (for
  example every `drawImage`/`putImageData`/`createImageBitmap` origin rule);
  those stay with the canvas area records and their plans.
- `ImageBitmapOptions` (`imageOrientation`, `premultiplyAlpha`,
  `colorSpaceConversion`, `resizeWidth`/`resizeHeight`,
  `imageOrientation` EXIF) beyond what these five cases call; the manual
  imagebitmap family in `html/canvas/element/manual/imagebitmap/` keeps its
  own records.
- Worker-side `ImageBitmap` transfer, `postMessage` transfer lists or
  WebGL/WebGPU bitmap sources.
- A new runner, CI scope list or `longtail-areas.txt` change; the area runs
  through the existing long-tail harness.
