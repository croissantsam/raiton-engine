# The viewport work plan

This plan brings the viewport spec areas (`viewport/`, `visual-viewport/`,
`viewport-segments/`) and the viewport part of `css/css-device-adapt/` into the
record, one behavior at a time, driven by their WPT cases. The test rules stay
in §16 ([`07-testing.md`](../07-testing.md)): the suite is the test, no upstream
case changes, and every count comes from a run. The engine boundary stays in
[`03-architecture.md`](../03-architecture.md): the layout viewport is engine state,
the shell sees pixels only through `zip-ffi`, and nothing here adds a shell or
FFI surface.

## Where viewport stands

Taken from the record and the tree at pin `3d7a5a5` on 2026-12-22:

- `viewport/`: 1 test file (`viewport/viewport-segments.html`), 0 pass, 1 fail.
  Probe: `viewport is not defined`.
- `visual-viewport/`: 31 test files (32 in the table with the helper file),
  0 pass, 31 fail. Probe on `viewport-type.html`:
  `window.visualViewport is an object: expected "object" but got "undefined"`.
  Twelve cases are `*-manual.html` yet recorded as `fail` with 0 tests, not as
  the harness skip `manual test: needs a user`.
- `viewport-segments/`: 3 test files, 0 pass, 3 fail. They need
  `window.viewport.segments`, the `(horizontal|vertical)-viewport-segments`
  media features, `env(viewport-segment-*)`, and a
  `test_driver.set_display_features` / `clear_display_features` bridge.
- `css/css-device-adapt/`: 7 test files, 1 pass, 6 fail. They read
  `window.visualViewport.scale` (2.0 for `initial-scale=10, maximum-scale=2`)
  and `document.documentElement.clientWidth` under `minimum-scale`.
- `css/css-viewport/` (record `css.md`): harness 6 pass, 28 fail, 4 skip;
  reftests 15 pass, 87 fail, 11 skip. Mostly CSS zoom and viewport units.

What exists and what is missing:

- The realm has no `innerWidth`, no `innerHeight`, no `visualViewport` and no
  `viewport` object. The WPT harness adds `innerWidth = 1024` and
  `innerHeight = 768` in `tests/tools/wpt-harness/src/harness.js` when the
  realm has none.
- `window.scrollTo`, `scrollX`/`scrollY` and `pageXOffset`/`pageYOffset` exist
  in `zip-js/src/navigation/js/core/scroll.ts`; the scroll state is an
  unclamped realm value, and `zip-js` geometry reads it back.
- The engine has one layout viewport (`zip_base::ViewportSize`). It has no page
  scale, no visual viewport offset and no segments. `meta_viewport` in
  `zip-layout/src/page.rs` reads only `width=<number>` and only to evaluate
  media queries; it ignores `device-width`, scales and `user-scalable`.
- No pinch-zoom gesture, no scrollbar thickness and no display features exist
  in the engine or in the harness.
- The working tree of `main` carries uncommitted work from another task
  (`docs/conformance/` regeneration, CI, harness). Do not fold it into a
  viewport commit; branch first and stage only viewport files.

## Decisions, before any code

1. **One viewport model per window, in the realm, fed by the host.** The
   realm's `zip:host` / window state gets one viewport record per window:
   layout viewport width/height (the page `ViewportSize` for the top window,
   the frame box for an iframe), visual viewport scale and offset, page offset
   from the navigation scroll state, and optional segments. `innerWidth`,
   `innerHeight`, `visualViewport` and the CSS unit bases read this record, so
   the harness fallback never shadows a real value. The harness keeps its
   1024x768 default only when a host gives no size, so existing areas keep the
   same numbers.
2. **Zoom is a realm model, not a gesture.** `visualViewport.scale` is 1 unless
   a `<meta name="viewport">` sets an initial scale that the clamp rules keep.
   Pinch zoom from `test_driver.Actions` touch points is not modelled: the
   cases that need real pinch zoom (`page-and-offset-in-iframe.html`,
   `visual-scrollIntoView-*`, `touch-events/pinch-zoom-change.html`) keep a
   fail or skip line with that reason. No compositor or input change is needed
   for unzoomed viewport behavior.
3. **Scroll offset has one owner.** `navigation/js/core/scroll.ts` keeps
   `scrollX`/`scrollY` today; geometry and the window getters read it. The
   viewport record reads the same state, so `visualViewport.pageLeft/pageTop`
   equal `scrollX`/`scrollY` and `offsetLeft/offsetTop` are 0 while undivided
   and unscaled. Clamping of the root scroll stays with the phase 1 geometry
   of `scroll-animations-plan.md`; this plan does not duplicate it.
4. **Event order is a task, not a synchronous call.** A viewport change
   dispatches `window` `resize`/`scroll` first, then `visualViewport`'s, as
   later tasks; `onresize`/`onscroll` and `addEventListener` handlers run in
   registration order within each target. No event fires when a value a test
   reads did not change (`viewport-no-scroll-event-on-layout-viewport-scroll`
   reads `offsetLeft/Top` unchanged by a layout-viewport scroll).
5. **Segments are top-level only.** `window.viewport` is a `Viewport` object
   whose `segments` is one full-viewport `DOMRectReadOnly`-like segment by
   default and `null` in an iframe. Display features come from a new harness
   `test_driver` bridge and a small realm record; media queries and `env()`
   read that record. Only the cases the suite drives are modelled.
6. **Meta viewport parsing has one rule set, two readers.** The grammar and
   clamp rules of `css/css-device-adapt` are written from its cases. The realm
   owns the scale used by `visualViewport.scale`; `zip-layout`'s
   `meta_viewport` keeps owning the width it uses for media queries. A change
   to one must keep the same result for the same `<meta>` content.

## Phase 0: baseline, classification and branch hygiene

No code. Confirm the starting numbers with real runs.

- Run the probes: `cargo run -q -p zip-wpt-harness -- viewport --out
  target/wpt.viewport.results --details`, the same for `visual-viewport` and
  `viewport-segments`, and `tests/tools/run-subdir.sh css/css-device-adapt`.
- Recheck the manual cases. Per the harness rule, a `*-manual.html` file is a
  skip with `manual test: needs a user`; if those lines stay `fail`, fix the
  classification in the expectation file (and the harness if it is the cause),
  not the count by hand.
- Branch from `main` (`agent/viewport-plan` or similar) and leave the other
  task's uncommitted files alone.

Gate: `zip-conformance compare --complete` is green on each of the four
expectation files, and the record pages match the run.

## Phase 1: the viewport record and `VisualViewport`

- Add the per-window viewport record to the window state in `zip-js`: layout
  viewport size, visual scale (default 1), visual offset (0, 0), and a setter
  that the test driver and the engine realm host can call. Expose
  `innerWidth`, `innerHeight`, `outerWidth`, `outerHeight` from it only when
  a host supplied a size, so the harness fallback stays for areas with no host
  size.
- Define `VisualViewport` as an `EventTarget` subclass with
  `Symbol.toStringTag` `VisualViewport`, `[SameObject]` access from `window`,
  getters `width`, `height` (layout viewport minus classic scrollbar
  thickness, 0 here), `scale`, `offsetLeft`, `offsetTop`, `pageLeft`,
  `pageTop`, and `onresize`/`onscroll` handlers. `pageLeft`/`pageTop` read the
  navigation scroll state.
- Install `window.visualViewport` lazily like the other window members and add
  `VisualViewport` to the hidden interface list for `for (var name in window)`.
- Reading `visualViewport.width`/`height` must run pending geometry first, so
  a style change that adds overflow changes the answer in the next read
  (`viewport-read-size-causes-layout.html`).

Gate files: `viewport-type.html`, `viewport-unscaled-size.html`,
`viewport-unscaled-scroll.html`, `viewport-unscaled-scale.html`, the three
`*-iframe` siblings (iframe size from the frame element box), and
`viewport-read-size-causes-layout.html`.

## Phase 2: resize and scroll event semantics

- Dispatch `resize` when the layout viewport, visual viewport size or scale
  changes; dispatch `scroll` on `visualViewport` when `offset*` or page offset
  changes from a visual-viewport action, not on a layout-only scroll.
- Implement the task order `window` first, then `visualViewport`, for both
  `resize` and `scroll`; `onscroll` before `addEventListener` only as the
  registration order decides.
- Fire no `resize` when only the scrollable overflow recalculates and the
  viewport size did not change (`viewport-no-resize-event-on-overflow-recalc`);
  fire one when scrollbars appear or disappear and change `clientWidth`/`Height`
  (`viewport-scrollbars-cause-resize`, `viewport-scrollbars-cause-resize-in-iframe`).
- Iframe resize events follow the iframe box size change
  (`viewport-resize-event-on-iframe-size-change`, `viewport-resize-event-on-iframe-show`).

Gate files: the non-manual `visual-viewport/` set above plus
`resize-event-order.html`, `scroll-event-order.html`,
`viewport-no-scroll-event-on-layout-viewport-scroll.html`,
`viewport-no-resize-event-on-overflow-recalc.html`. The three files that time
out today (`viewport-resize-event-on-iframe-show`,
`-on-iframe-size-change`, `-on-load-overflowing-page`,
`viewport-scrollbars-cause-resize-in-iframe`) should settle or fail with a
named reason, not a timeout.

## Phase 3: `<meta name="viewport">` and `css/css-device-adapt`

- Parse the content keys the cases use: `width`, `height` (`device-width`,
  `device-height` or a positive number), `initial-scale`, `minimum-scale`,
  `maximum-scale`, `user-scalable`. Ignore malformed pairs the way the cases
  expect.
- Clamp the initial scale into `[minimum-scale, maximum-scale]`; a
  `maximum-scale` below `initial-scale` wins (`viewport-clamp-initial-scale-to-*`),
  and `user-scalable=no` does not clamp but blocks later zoom
  (`viewport-user-scalable-no-clamp-to-*`, `viewport-user-scalable-no-wide-content`).
- Set `visualViewport.scale` from the clamped scale; with `minimum-scale=0.5`
  the `document.documentElement.clientWidth` stays the device width
  (`documentElement-clientWidth-on-minimum-scale-size.tentative.html`).
  `viewport-should-not-affect-devicePixelRatio.html` must keep
  `devicePixelRatio` unchanged.
- Keep `zip-layout`'s media query viewport width consistent with the same
  parser: `width=device-width` uses the device width (1024 in the harness),
  not the desktop fallback.

Gate: `tests/tools/run-subdir.sh css/css-device-adapt` green against
`wpt.css.expectations`.

## Phase 4: `viewport/` and `viewport-segments/`

- Add the `window.viewport` `Viewport` object with `segments`: one segment
  `{x: 0, y: 0, width: innerWidth, height: innerHeight}` by default, `null` in
  an iframe, and one segment per side of a display feature when one is set.
- Add `test_driver.set_display_features(list)` and `clear_display_features()`
  to the harness driver and a realm display-feature record.
- Teach `matchMedia` in the harness and realm the
  `horizontal-viewport-segments` / `vertical-viewport-segments` features, the
  `change` event on a settled feature list (same task turn after the driver
  call), and `zip-style` the `env(viewport-segment-*)` lengths used by
  `viewport-segments-env-variables.https.html`. Inline style and computed
  style of the realm already resolve `env()` through `zip-style`; the realm
  computed path must return the same values.
- Keep the cases in `css/css-viewport` and the segment media features out of
  this phase except what those two files read.

Gate: `viewport/` (1 file) and `viewport-segments/` (3 files) pass whole; their
expectation files and record pages are updated from the run.

## Phase 5: viewport units and zoom tail (`css/css-viewport`)

- `vw`/`vh`/`vmin`/`vmax`/`sv*`/`lv*`/`dv*` in the realm must use the layout
  viewport record (`innerWidth`/`innerHeight`), including the scrollbar
  rectangle where the cases check it; `zip-layout` resolves the same units
  from `Flow::viewport` already.
- `zoom` and `viewport` CSS cases are one subfolder at a time with
  `tests/tools/run-subdir.sh css/css-viewport`. Each change is a filtered run
  before and after, plus the two fast suites.

Gate: `css/css-viewport` scope green against its expectations; no regression in
`css/cssom-view` and `css/css-values`.

## Work order

| Step | Status | Gate (run before and after) | Expectation |
|---|---|---|---|
| 0. Baseline and branch | **done** (2026-12-22) | four filtered runs | expectation files green, manual lines are skips |
| 1. Viewport record + `VisualViewport` | **done** (2026-12-22) | `viewport-type`, unscaled size/scroll/scale, iframe siblings | 13 files pass whole |
| 2. Events and ordering | **done** (2026-12-22) | non-manual `visual-viewport/` set | 19 pass; 2 fail (pinch zoom) |
| 3. Meta viewport | **done, partial** (2026-12-22) | `css/css-device-adapt` | 7 files pass whole; width in `zip-layout` still reads numbers only |
| 4. Segments | **done** (2026-12-22) | `viewport/`, `viewport-segments/` | `viewport/` 1/1, `viewport-segments/` 3/3 pass |
| 5. Units and zoom | **in progress** (2026-12-22) | `css/css-viewport`, `cssom-view` | harness 19 pass, 15 fail (zoom parsing/computed/sign, computed lengths and inherit/svg computed style pass); layout zoom not done |

Every step keeps the same ritual as the other areas: the filtered run before
the change is the failing test (§16), then the TypeScript checks in `zip-js/`
(`npm run build`, `npm run check`, `npm run lint`, `npm run format:check`,
`npm run typecheck`, `npm run size`), `cargo fmt --all -- --check`,
`cargo clippy -p zip-js --all-targets -- -D warnings`, the affected subfolder
scope with `tests/tools/run-subdir.sh SCOPE` and its scoped compare, and the
expectation file, the record
pages in `docs/conformance/` (`viewport.md`, `visual-viewport.md`,
`viewport-segments.md`, `css.md`, and the global table in `README.md` when the
whole score moves) and the invariants in `zip-js/agents/window.md` and
`zip-js/agents/layout-api.md` updated in the same change. The two fast suites
(`url/`, html5lib) stay green before every commit.

## Risks

- **The harness fallback hides the realm.** `harness.js` adds `innerWidth` and
  `innerHeight` only when the realm lacks them. If the realm defines them as
  `0` or throws, every area that reads them changes. Define them from a host
  size or not at all, and run a `dom/` and `html/` smoke subset after phase 1.
- **Two scroll owners.** `currentScrollY()` and the geometry helpers read
  `globalThis.scrollY`, and `navigation/js/core/scroll.ts` writes it. Reading
  the viewport record from a second copy will desynchronize. Keep one copy in
  the window state.
- **Scrollbar thickness.** `calculateScrollbarThickness()` returns 0 in this
  harness, so the scrollbar cases pass with overlay semantics. Do not add a
  fake classic scrollbar unless a case needs it; do keep the answer consistent
  between `clientWidth` and `visualViewport.width`.
- **Manual tests.** Twelve `visual-viewport` files are manual. They must be
  skips with a reason, not failures; the expectation file is the place for
  that, never an edited upstream file.
- **Pinch zoom tests.** Four files need real pinch-zoom from
  `test_driver.Actions`. They stay recorded failures with the reason "needs
  pinch-zoom input" until an input model exists; do not make the test driver
  fake a scale for them.
- **Tentative cases.** `css/css-device-adapt` is tentative and its spec clamp
  rules moved before. Size phase 3 small and keep its lines named by rule.

## Not this plan

- Real pinch-zoom, double-tap zoom and URL-bar hiding in the engine, the shell
  or the input model (`viewport-*manual.html`, `viewport-url-bar-changes-height-manual.html`).
- A full `env()` / `viewport-segments` implementation for foldable devices
  beyond what the three `viewport-segments/` files read.
- `window-management/`, `screen-details/`, `content-dpr/` and other
  mobile-device areas: each has its own runner result. `device-posture/` is
  recorded in [`conformance/device-posture.md`](../conformance/device-posture.md).
- CSS zoom beyond `css/css-viewport`: that is the CSS layout plan's work.
