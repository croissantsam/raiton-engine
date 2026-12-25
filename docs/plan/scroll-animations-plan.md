# The scroll-animations work plan

This plan brings the `scroll-animations/` area into the record, one behavior
at a time, driven by its WPT cases. The test rules stay in §16
([`07-testing.md`](../07-testing.md)): the suite is the test, no upstream case
changes, and every count comes from a run. The engine boundary stays in
[`03-architecture.md`](../03-architecture.md): scroll position, layout boxes and
animation progress are engine state; the shell sees pixels only through
`zip-ffi`, and nothing here adds a shell or FFI surface.

## Where scroll-animations stands

Taken from the record and the tree at pin `3d7a5a5ccb0373abe7072dab20be08072ac99753`
on 2026-12-22 (phase 0 is done; no phase 1 code has landed yet):

- **Phase 0 is complete.** `tests/zip-expectations/wpt.scroll-animations.expectations`
  exists (293 lines, owner `@wpt.scroll-animations`), `scroll-animations` is
  the first line of `tests/tools/longtail-areas.txt`, and the record in
  [`conformance/README.md`](../conformance/README.md) carries the row in both
  tables: 271 files, 4 pass, 230 fail, 37 skip, 267 remaining.
- The 4 passes are the four invalid-value parsing cases of
  `animation-trigger/parsing/` (`timeline-trigger-*-range-*-invalid.tentative.html`);
  every other in-scope file fails or skips.
- No scroll-animation code exists yet: `zip-js/src/animations/js/core/web-animations.ts`
  is still the 144-line SVG-oriented stub (no `KeyframeEffect`, no
  `AnimationTimeline`, no `getAnimations`), `zip-js/src/style` has no
  `scroll-timeline-*`/`view-timeline-*`/`animation-timeline` property, and
  `CSSUnitValue`/`CSSNumericValue` are still missing (`CSSKeywordValue` exists in
  `zip-js/src/style/js/values/core/install-03.ts`; `CSS.percent` is still the
  canvas stub in `zip-js/src/canvas/color/install-globals.ts`).
- Probes to rerun before phase 1, with Node on `PATH` (this machine's Node is
  under `~/.nvm/versions/node/v24.15.0/bin`, otherwise the `zip-js` build
  script stops with "could not run node"):
  `cargo run -q -p zip-wpt-harness -- scroll-animations/scroll-timelines/constructor.html --out /tmp/probe.results --details`
  and the same for `view-timelines/view-timeline-range.html`,
  `css/animation-timeline-parsing.html`,
  `css/scroll-timeline-name-computed.html` and
  `animation-trigger/timeline-trigger-toggle.tentative.html`.
- `docs/conformance/README.md` has an uncommitted edit from another task
  (shadow-dom count); do not fold it into a scroll-animations commit.

The files by directory, in scope (harness and reftest together):

| Files | Directory | Kind |
|---:|---|---|
| 116 | `css/` | parsing, computed values, named timelines, ranges |
| 53 | `animation-trigger/` | tentative trigger spec, mostly `.tentative.html` |
| 51 | `scroll-timelines/` | the JS `ScrollTimeline` interface |
| 50 | `view-timelines/` | the JS `ViewTimeline` interface and its ranges |
| 1 | `responsive/` | one reftest |

What the area needs that Zip does not have anywhere yet:

- **Real scroll geometry in the realm.** `scrollTop`/`scrollLeft` are an
  unclamped `WeakMap` stub (`zip-js/src/svg/geometry_layout/*.js:480`);
  `document.scrollingElement`, `clientWidth`/`clientHeight` and the
  `offset*` properties do not exist, yet 112 files assign a scroll position
  and read it back through exactly those members
  (`scroller.scrollHeight - scroller.clientHeight` opens
  `scroll-timelines/scroll-animation.html`). The JS layout of
  `geometry_layout/*.js` already computes boxes and a scrollable extent
  (`layoutDocumentBoxes`, `scrollSize` at line 509); it ignores scroll
  offsets, so a rect never moves when its scroller scrolls.
- **A Web Animations model.** `Animation` is a stub
  (`zip-js/src/animations/:690`): the constructor ignores its
  `(effect, timeline)` arguments, `currentTime` is a plain number that
  starts at 0, there is no `KeyframeEffect`, no `AnimationTimeline`, no
  `document.timeline`, no `ready`/`finished` promise and no
  `getAnimations()` — 96 files call `getAnimations` and the tests build
  scroll-linked animations as
  `new Animation(new KeyframeEffect(el, keyframes, timing), timeline)`.
  The same stub is what keeps `web-animations/` (162 files, also not run)
  out of the record, so this plan builds the shared model once and both
  areas use it. The existing hook is worth keeping:
  `__zipSvgAnimatedValue` already feeds animated values into
  `getComputedStyle` (`zip-js/src/style/`, `elementRaw`), which is where
  a scroll progress enters a computed value.
- **CSS typed values.** `currentTime` must answer a `CSSUnitValue`
  (`{value, unit: "percent"}` that passes `instanceof CSSUnitValue`, see
  `assert_percents_equal` in `scroll-timelines/testcommon.js`), and the
  range options take `CSS.percent(...)` / `CSS.px(...)` objects. Today
  `CSS.percent` is a plain-object stub in the canvas module
  (`zip-js/src/canvas/context-*.js:3293`) and no `CSSUnitValue` class exists.
- **The CSS properties.** `scroll-timeline-name`, `scroll-timeline-axis`,
  `view-timeline-name`, `view-timeline-axis`, `view-timeline-inset`,
  `timeline-scope`, `animation-timeline` and `animation-range` appear in
  124 files' stylesheets and in the parsing/computed cases of `css/`. None
  of them is in the `PROPERTIES` table of `zip-js/src/style/:732`, and
  none is a `PropertyId` of `zip-style` (`zip-style/AGENTS.md`: "no
  animation or transition layer"). The `animation-trigger` properties
  (`animation-trigger`, `timeline-trigger-*`, `trigger-scope`) are the
  tentative tail of the same grammar.
- **Engine-side application, last.** The 37 reftests scroll a real
  scroller and compare pixels, so they need the render path — layout,
  paint, `zip-engine` — to apply an animation value at the scroll position
  of the page. The harness phases below are realm-only; the reftests are
  not, and `zip-wpt-reftest` still skips every case whose page runs a
  script, which is most of them.

## Decisions, before any code

1. **Scroll geometry first, in the realm's JS layout.** Every timeline
   algorithm reads three numbers: the scroll offset of a source, its
   scrollable range, and (for view timelines) the subject's box inside
   the scroller. `geometry_layout/*.js` already lays out the block boxes
   these cases use (a 100×100 scroller around a 500×500 content). The
   plan extends that layout with scroll offsets — clamped writes,
   `scrollingElement`, `client*`, `offset*` — instead of adding a second
   geometry engine in Rust. `zip-layout` keeps owning paint geometry;
   the realm layout stays a test-side model, exactly as it does for SVG
   geometry today.

2. **One timeline model in `zip-js`, shared with `web-animations/`.**
   `zip-js/src/animations/` gains a real `AnimationTimeline` base,
   `DocumentTimeline` (the `document.timeline` of the time-based cases),
   `KeyframeEffect` with `getComputedTiming()`, and an `Animation` that
   honors its timeline argument: `currentTime`/`startTime` are `null`
   while idle or pending, `ready` and `finished` are promises,
   `playState`, `pause`/`play`/`cancel`/`finish`/`reverse` and
   `updatePlaybackRate` follow the timing model for finite timelines.
   Scroll and view timelines (phase 3 and 4) are subclasses whose
   `currentTime` derives from scroll position instead of the clock. The
   class lives in JavaScript like the rest of `animations.rs`, installed
   in the page and frame realms through the same `install` the SVG hook
   uses; its names join the hidden-interface list so `for (var name in
   window)` stays clean. No brick: the suite is page scripts over a
   realm, which the brick rule excludes. `web-animations/` gets its
   baseline in the same change that lands the model, because its files
   start executing against a `document.timeline` that did not exist.

3. **Progress is sampled, not animated by a clock.** A scroll timeline's
   `currentTime` is read from the current scroll offset at read time —
   clamped into `[0, 100%]` with the spec's null cases (no source, source
   not scrollable, zero range) — and a CSS animation's progress is
   sampled when a value is asked (the `__zipSvgAnimatedValue` hook) or
   when `getComputedStyle` runs. The harness already advances rAF as a
   zero-delay timer (`tests/tools/wpt-harness/src/harness.js:110`), and
   the cases `await waitForNextFrame()` after scrolling, which is the
   sampling point. No compositor thread, no per-frame ticker in Rust:
   the realm stays deterministic under the harness's virtual clock.

4. **CSS grammar in two layers, each where its tests read it.** The
   parsing and computed cases read through `element.style` and
   `getComputedStyle` of the realm (`zip-js/src/style/`), so the
   property names, value grammars and serializations
   (`scroll(inline nearest)` → `scroll(inline)`, `view(y 1px auto)` →
   `view(y 1px)`, `2em` → `32px` at computed time) land there first. The
   same properties become `PropertyId`s of `zip-style` when the engine
   phases need the cascade to carry them (named-timeline lookup by scope
   in phase 5, reftests in phase 6). A property that exists in only one
   layer gets an expectation line naming the missing layer, not a silent
   gap.

5. **`animation-trigger/` last.** Its 53 files are tentative, its spec
   (`animation-trigger` property, `timeline-trigger-*`, `trigger-scope`,
   `Animation.trigger`) is still moving, and every case presupposes
   phases 1–5 (`getAnimations`, scroll and view timelines). The parsing
   files of `animation-trigger/parsing/` can ride phase 2's grammar
   table; the behavior files wait for phase 7 and keep fail lines naming
   the trigger model.

## Phase 0: the runner entry and the baseline

No engine code. The probes above show the mechanics work.

- Run each subfolder scope and keep the results:
  `tests/tools/run-subdir.sh --list scroll-animations`, then
  `tests/tools/run-subdir.sh SCOPE` for each scope. The expectation file
  `tests/zip-expectations/wpt.scroll-animations.expectations` carries owner
  `@wpt.scroll-animations`. Files that await a timeline promise nothing
  settles take the harness timeout path; run per directory with `--filter` if
  a scope run is slow, and record the wall time in the report.
- Add the commands beside the other areas: the loop in the root
  `AGENTS.md`, the reproduce block and the suite table in
  [`conformance/README.md`](../conformance/README.md), and the
  `scroll-animations` row moves out of "Areas with no runner" into the
  main table with counts from this run. The 37 reftest files are
  `zip-wpt-reftest` cases, not harness cases: they stay `Not run` until
  phase 6 gives them an expectations file of their own
  (`wpt.scroll-animations-reftest.expectations`), and the record says
  so explicitly instead of folding the two counts together.

Gate: `zip-conformance compare --complete` is green on the baseline, and
the fast suites (`url/`, html5lib) still pass.

## Phase 1: scroll geometry and CSS typed values

The cheapest files in the area already pass with correct geometry and
no timeline at all: the `current-time-*` cases only read a timeline
number, and the parsing cases of phase 2 need `scrollingElement` to
exist.

- `document.scrollingElement`: the root scroller — `documentElement` in
  standards mode, `body` in quirks mode, per the cases in
  `css/scroll-timeline-default*.html` and
  `scroll-timelines/source-quirks-mode.html`.
- `clientWidth`, `clientHeight`, `clientLeft`, `clientTop` and
  `offsetWidth`, `offsetHeight`, `offsetLeft`, `offsetTop` from the
  boxes `geometry_layout/*.js` already computes (padding box for
  `client*`, border box for `offset*`), replacing the zero-rect answers.
- `scrollTop`/`scrollLeft` writes clamp into
  `[0, scrollWidth - clientWidth]` × `[0, scrollHeight - clientHeight]`
  instead of storing the raw number, and keep the fractional part the
  writing-mode cases scroll by. `scrollWidth`/`scrollHeight` come from
  `scrollSize`, fixed to include padding and border the way the
  root-scroller case sizes its document (`min-height: 100%` plus
  padding).
- `CSSUnitValue`, `CSSNumericValue` and `CSSKeywordValue` as real
  classes with `value`/`unit`/`keyword`, `CSS.percent`, `CSS.px` and the
  other unit factories returning them, and `toString` serializing
  `50%` / `20px`. The canvas stub at `context.js:3293` is deleted, not
  wrapped.

Gate, per directory: no file passes whole yet except by accident; the
gate is that `constructor.html`'s failures now name the missing
`ScrollTimeline` class alone, and the `current-time-*` failures name
the missing timeline, not undefined geometry. Run the probes before
and after.

## Phase 2: the WAAPI timeline model

This phase is shared with `web-animations/` and is the largest single
step. It changes `zip-js/src/animations/` from the SVG-oriented stub
to a small timing model; the existing interpolation helpers
(`evaluateFrames`, `interpolateValues`, easing parsers) are reused
unchanged.

- `AnimationTimeline` base class and `DocumentTimeline`:
  `document.timeline` exists, its `currentTime` follows the harness
  clock, and an `Animation` on it behaves like the `web-animations/`
  timing cases expect.
- `KeyframeEffect(target, keyframes, timing)`:
  `target`, `getKeyframes()`, `getComputedTiming()` (`delay`, `duration`,
  `iterations`, `fill`, `easing`, `progress`), `updateTiming()`. The
  timing dictionary reads `duration` as a number or a percent string —
  the percent form is what a scroll timeline later resolves against
  its own range.
- `Animation(effect, timeline)`: both arguments optional and honored;
  `effect` and `timeline` read back what was passed (a `null` timeline
  reads back `document.timeline`); `currentTime` and `startTime` are
  `null` in `idle`, unresolved while `pending`, then numbers;
  `ready`/`finished` promises, `pending` flag, `playState`
  transitions, `play`/`pause`/`cancel`/`finish`/`reverse`,
  `playbackRate` and `updatePlaybackRate`, and the `finish`/`cancel`
  events. `Element.animate` routes through the same constructor with
  the document timeline.
- `getAnimations()` on `document` and on `Element` (with the pseudo
  argument read now, matched later): every non-idle animation whose
  effect target is in the document, in creation order. canceled
  animations drop out; CSS animations join in phase 5.
- `idlharness` support: the interface names of
  `tests/wpt/interfaces/scroll-animations.idl` and
  `web-animations.idl` exist so the harness file can name them.

Gate: `web-animations/` gets its baseline in this phase (own
expectations file, own record row), and its timing-model directories
pass whole where they use only the document timeline. In this area,
`scroll-timelines/constructor.html` still fails (no `ScrollTimeline`
yet) but `cancel-animation.html`, `pause-animation.html`,
`play-animation.html` and the `setting-*.html` files now fail on the
timeline argument, which is phase 3's work.

## Phase 3: `ScrollTimeline` and its current time

- `ScrollTimeline({source, axis})`: `source` defaults to
  `document.scrollingElement`, `axis` to `"block"`; both read back.
  An invalid axis — `nonsense`, and the removed `auto` — throws
  `TypeError`; a `null` source is kept and makes the timeline
  unresolved. `ViewTimeline` is declared here as a subclass with its
  constructor validation, so `instanceof` and the IDL names exist;
  its algorithm is phase 4.
- The current-time algorithm: scroll offset of the source along the
  axis, over the scrollable range, as a percent `CSSUnitValue`;
  `null` when the source is `null`, not scrollable, or the range is
  zero (`current-time-nan.html`). Axis mapping follows writing mode:
  `block`/`inline` resolve through `direction` and
  `writing-mode` (`scroll-timeline-axis-writing-mode.html`,
  `current-time-writing-modes.html`), `x`/`y` are physical. The root
  scroller reads through `document.scrollingElement` including its
  quirks-mode body form.
- An `Animation` on a scroll timeline samples this current time:
  `startTime` resolves to 0 once ready, `currentTime` tracks the
  timeline, reaching 100 % finishes the animation (and fires
  `finish`), scrolling back resumes `running` from the new position.
  Percent durations and delays resolve against the timeline's range
  (`progress-based-effect-delay.tentative.html`).
- CSS named scroll timelines, first cut: `scroll-timeline-name` and
  `scroll-timeline-axis` on a scroller make an anonymous named
  timeline for its subtree; `animation-timeline: scroll(...)` and
  `--name` resolve in phase 5, this step only stores the `PropertyId`s
  and the computed values (grammar in the phase-3b table below).

Gate directories: `scroll-timelines/` minus the invalidation and
snapshot files (`scroll-timeline-invalidation*.html`,
`scroll-timeline-snapshotting.html` — those name layout-dirty and
frame-snapshot semantics phase 5 brings), and the
`css/scroll-timeline-*-computed.html` / `*-parsing.html` set.

### Phase 3b: the CSS property table

Added to `zip-js/src/style/` and, where the cascade must carry them,
to `zip-style`:

| Property | Grammar (parsing cases) | Computed form |
|---|---|---|
| `scroll-timeline-name` | `none` \| custom-ident list | as declared, `none` default |
| `scroll-timeline-axis` | `block` \| `inline` \| `x` \| `y` | keyword |
| `scroll-timeline` | shorthand of the two | expands to both |
| `view-timeline-name`, `view-timeline-axis`, `view-timeline-inset` | inset: `auto` \| length-percentage, 1–2 values | lengths resolved (`2em` → `32px`) |
| `view-timeline` | shorthand of the three | expands |
| `timeline-scope` | `all` \| custom-ident list | as declared |
| `animation-timeline` | `auto` \| `none` \| `--name` list \| `scroll(<axis>? <scroller>?)` \| `view(<axis>? <inset>? …)` | normalized order (axis last for `scroll(root y)`, dropped defaults) |
| `animation-range-start`, `animation-range-end` | `<name>? <percentage>` pairs | percent resolved |
| `animation-range` | shorthand of the two | expands |

The parsing files (`animation-timeline-parsing.html`,
`scroll-timeline-axis-parsing.html`, `view-timeline-*-parsing.html`,
`timeline-scope-parsing.html` and the trigger parsing set) are the
gate: each `test_valid_value` / `test_invalid_value` pair is a grammar
row. Custom properties as values (`--test`) stay valid only while a
timeline of that name can be declared on an ancestor — the computed
cases resolve them through `timeline-scope` (phase 5), the parsing
cases accept the syntax.

## Phase 4: `ViewTimeline`

- `ViewTimeline({subject, axis, inset})`: `subject` required,
  `inset` accepts a single value or a sequence of
  `CSSNumericValue`/`CSSKeywordValue` (`auto`); `startOffset` and
  `endOffset` answer `CSSUnitValue` px values of the cover range.
- The current-time algorithm over the subject's travel through its
  scrollport: the subject's position inside the nearest scroll
  ancestor (or the root scroller) minus the scroll offset, against
  the `cover` range by default. This needs phase 1's scroll offsets
  applied inside the layout walk — a box's position relative to a
  scroller does not move when the page rect does not, so the
  algorithm reads `box - scroll` directly; `getBoundingClientRect`
  keeps answering viewport coordinates and gains the same subtraction
  so the sticky and abspos cases read consistent rects.
- Named ranges: `entry`, `exit`, `contain`, `cover`, `entry-crossing`,
  `exit-crossing` map a timeline percentage onto sub-ranges of the
  travel, in px offsets; an animation's `rangeStart`/`rangeEnd`
  (phase 5) consume them. `startOffset`/`endOffset` always describe
  `cover`, whatever range the animation uses.
- Edge inputs the directories name: `display: none` subjects, subjects
  outside the scroll range, absolutely positioned subjects,
  transformed ancestors (`intermediate-transform.html`), sticky
  subjects (`view-timelines/sticky/`), SVG graphics elements, and
  `fieldset` scroll containers. Each keeps a fail line naming the
  missing geometry until its case passes.

Gate directories: `view-timelines/` (50 files) minus `sticky/` and the
SVG subjects, which stay recorded failures with those reasons.

## Phase 5: CSS animations on timelines — the `css/` directory

The largest directory becomes a consumer of phases 2–4.

- Timeline resolution for an element with a CSS animation:
  `animation-timeline: scroll()` picks the nearest scroll ancestor
  (or the element itself for `self`, the root scroller for `root`);
  `view()` picks a view timeline whose subject is the element;
  `--name` walks ancestors for `scroll-timeline-name` /
  `view-timeline-name`, honoring `timeline-scope` subtrees and tree
  order on conflicts (`timeline-name-conflict-*.html`). Anonymous
  timelines are per-element objects the animation holds; two elements
  never share one (`scroll-timeline-anonymous-reuse.html`).
- `animation-range`: the start/end pairs (name + percent) slice the
  timeline's range into the animation's active range; outside it the
  animation is inactive or fills per `animation-fill-mode`
  (`animation-fill-outside-range-test.html`,
  `animation-inactive-outside-range-test.html`), and
  `animation-duration: auto` makes the effect's iteration duration
  the range length (`animation-duration-auto.tentative.html`).
- Enumeration: `document.getAnimations()` and
  `element.getAnimations()` return CSS animations too, with their
  resolved `timeline`, `effect` (`CSSEffect` timing incl. range
  offsets) and `playState`; an animation on an inactive timeline is
  returned with a `null` current time until its range is entered
  (`get-animations-inactive-timeline.html`). `animationcancel` /
  `animationfinish` events fire at range boundaries the way the
  `animation-events.html` cases sample them.
- Application: the animated value at the sampled progress flows
  through the existing `__zipSvgAnimatedValue` hook, so
  `getComputedStyle(element).opacity` — which the view-timeline bounds
  helpers assert to 0.001 — and the `style` attribute reads agree.
  Stylesheet `@keyframes` animations (not only inline `animation-*`)
  enter the same path; today `cssAnimationValue` reads the inline
  style only (`animations.rs:550`).

Gate: `css/` (116 files) minus the reftests inside it (phase 6) and
the pseudo-element subjects (`scroll-timeline-on-pseudo*.html` — the
realm has no pseudo-element boxes to hang a timeline on; those keep
fail lines naming pseudo elements).

## Phase 6: the reftests, engine-side

37 files: the `css/` reftests that scroll and compare pixels
(`scroll-timeline-default.html` and its siblings, the
`animation-range-*` visuals, `responsive/repaint-after-finished.html`).

- The render path learns the same sampling: `zip-engine` lays out and
  paints one frame from computed styles; a CSS animation on a scroll
  or view timeline must contribute its value at the page's scroll
  position when the frame is produced. The computed layer (`zip-style`)
  gains the phase-3b properties so the cascade carries them to
  layout; `zip-layout`/`zip-paint` apply the animated `transform` /
  `opacity` the cases animate. No new FFI: the shell still gets pixels.
- `zip-wpt-reftest` accepts this subset: its skip rule ("a page runs a
  script") is lifted for pages whose only script is the suite's own
  `TestRendered` scroll-and-release pattern, run through the engine
  realm before the frame, the same way `css/` reftests already run
  their non-animated scripts. `--chromium` remains the cross-check.
- Expectations: `wpt.scroll-animations-reftest.expectations`, compared
  with `--complete`; the record's `scroll-animations/` row splits its
  counts between the harness file and this one.

Gate: one reftest directory at a time (`css/` scroll defaults first),
each run before and after with `--chromium auto` on the filtered set.

## Phase 7: animation triggers (the recorded tail)

- `animation-trigger`, `timeline-trigger-name`, `timeline-trigger-axis`,
  `timeline-trigger-entry-range-*` / `active-range-*` /
  `exit-range-*` (the parsing set can land with phase 3b's grammar —
  it is table rows, not behavior), `trigger-scope`, and the
  `Animation.trigger` / `addAnimation` / `state` surface of
  `animation-trigger/*.tentative.html`.
- The behavior model: an animation armed by a trigger holds `idle`
  (untriggered animations are exposed by `getAnimations` with a null
  timeline current time) until its source enters the trigger range,
  then plays on its own timeline from the corresponding range point;
  `once` and `toggle` qualifiers and re-arming follow the tentative
  cases. Because the spec is tentative, each behavior lands behind
  its own directory run and the expectation file keeps the lines it
  cannot yet satisfy, naming the trigger qualifier that is missing.

## Work order

| Step | Status | Gate (run before and after) | Expectation |
|---|---|---|---|
| 0. Baseline | **done** (2026-12-22) | yes | `wpt.scroll-animations.expectations` exists, compare green |
| 1. Geometry + typed values | **done** (2026-12-22) | probes in `scroll-timelines/` | failures name only missing classes |
| 2. WAAPI model | in progress (core landed 2026-12-22) | `web-animations/` baseline + its timing dirs | document-timeline cases pass |
| 3. ScrollTimeline + CSS table | todo | `scroll-timelines/`, `css/*-parsing|computed*` | scroll-timeline files pass whole |
| 4. ViewTimeline | todo | `view-timelines/` | range/inset files pass |
| 5. CSS integration | todo | `css/` harness files | `getAnimations`/range files pass |
| 6. Reftests | todo | one reftest dir at a time, `--chromium` | pixel cases pass or skip with reason |
| 7. Triggers | todo | `animation-trigger/` | tentative files pass or name the qualifier |

## Next task: start phase 2 (the WAAPI timeline model)

Phase 1 landed on 2026-12-22: `document.scrollingElement` already existed in
`document-basics.ts`; the geometry helpers now clamp `scrollTop`/`scrollLeft`
(negative ranges for `rtl` and the rl writing modes), apply ancestor scroll
offsets in `elementClientRect`, read `client*` from the padding box, add
`clientLeft`/`clientTop`, size scroll areas from padding and the root style,
and define the scrolling accessors unconditionally. The lazy geometry list in
`zip-js/src/svg/geometry.rs` now also covers `clientLeft`/`clientTop`.
`CSSUnitValue`/`CSSKeywordValue` already existed; `CSSNumericValue` with
`parse()`, the `percent` unit name, angle/time unit factories and the removal
of the canvas `CSS.deg`/`CSS.percent` stubs complete the typed-value half.
Checked on `css/cssom-view/scrollLeftTop.html` (fully passing),
`client-props-root.html` (passing) and the recorded `scroll-animations` scope
runs (compare green, counts unchanged at 4 pass).

Still open in phase 1, to pick up with the cases that need them: `offsetWidth`
and `offsetLeft` read transformed border boxes rather than offset parents, and
the root scroll area ignores `border` and quirks-mode body sizing.

Phase 2 started on 2026-12-22: the stub is split into `timeline.ts`
(`AnimationTimeline`, `DocumentTimeline`, `document.timeline`),
`effect.ts` (`KeyframeEffect` with keyframes, `getComputedTiming`,
`updateTiming`) and `animation.ts` (`Animation(effect, timeline)`, playback
state, `ready`/`finished`, `Element.animate`, `getAnimations` on Document,
Element and ShadowRoot). A full `web-animations` run moved the area from 3
to 26 passing files (23 newly passing, no regression, 2,086 tests pass) and the
expectations and record are updated. Finish notifications now clamp the current
time, resolve the finished promise, and fire `finish` as a later task; cancel
fires `cancel` as a microtask. The animation state machine now follows
the pending play/pause tasks, pending playback rate, hold time and cancel/ready
and finished promises; `Animation` has a minimal event target for `cancel`. Still open in phase 2: `ShadowRoot`/`subtree`
getAnimations edge cases, CSS animations in `getAnimations`, events, and
feeding script animations into the computed style of HTML properties. The `web-animations/` baseline already exists
(`tests/zip-expectations/wpt.web-animations.expectations`), so the gate is
its timing-model directories passing whole, plus the phase ritual: filtered
run before and after, `cargo fmt --all -- --check`,
`cargo clippy -p zip-js --all-targets -- -D warnings`, and a full
`scroll-animations` compare with the expectation file and the record updated
from the real run.

Every step keeps the same ritual as the other areas: the filtered run
before the change is the failing test (§16), then `cargo fmt --check`
and `cargo clippy -p zip-js --all-targets -- -D warnings` (plus the
touched crate), the affected `scroll-animations` scope compares, and the
expectation file, the record in [`conformance/README.md`](../conformance/README.md)
and the invariants in `zip-js/AGENTS.md` updated in the same change.
The two fast suites (`url/`, html5lib) stay green before every commit.

## Risks

- **The WAAPI stub is load-bearing elsewhere.** `animations.rs` today
  serves the SVG animation cases through `webAnimationValue` and the
  `__zipSvgAnimatedValue` hook. Replacing the stub must keep those
  cases green — run the `svg/` harness area in every phase 2–5 change,
  not only `scroll-animations`.
- **Geometry drift between the two layouts.** The realm's JS layout
  (`geometry_layout/*.js`) and `zip-layout` answer different questions
  (test-visible rects vs painted boxes). Phase 4's "box minus scroll"
  must not leak into painted geometry; the phase-6 reftests are where
  the two models first have to agree, and `--chromium` is the arbiter.
- **Percent current times are exacting.** `assert_percents_equal`
  tolerates half a pixel over a 400 px range, so an off-by-padding
  `scrollHeight` fails whole directories at once. The geometry cases
  (padding, borders, root-scroller sizing) are therefore phase 1, before
  any timeline code reads them.
- **Computed serialization churn.** The parsing/computed files compare
  canonical strings (`scroll(y root)` → `scroll(root y)`). A grammar
  that accepts a value but serializes it differently fails the file
  whole; the phase-3b table is written from those cases, not from the
  spec text alone.
- **Tentative churn.** `animation-trigger/` and several
  `.tentative.html` files in `css/` track a moving spec; pinning
  behavior to them is deliberate (they are the suite), but phase 7 is
  sized last so a spec change there cannot stall phases 1–6.

## Done when

- `zip-conformance compare --complete` is green for the harness files
  of `scroll-animations/`, and every one of the 234 either passes or
  carries a fail or skip line whose reason names the missing behavior
  or owning area; the 37 reftests have their own green comparison.
- `docs/conformance/README.md` carries the `scroll-animations/` row
  with counts from the last run, moved out of "Areas with no runner".
- `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets
  -- -D warnings` and the two fast suites pass.
- No upstream case was edited, and no expectation line lacks a reason.

## Not this plan

- `web-animations/` as an area: phase 2 builds its shared model and its
  baseline, but its own directory-by-directory advance is that area's
  plan, not this one's.
- The `scroll-animations` crashtests (22 files): outside the test-file
  scope, and a crash case is a harness skip, not a pass, until a
  crash-test runner exists.
- Smooth scrolling, scroll-driven compositor optimization and
  `will-change` promotion: presentation details a sampled progress
  model does not need.
- Animation worklets and `animation-worklet/` (37 files): a separate
  area with its own runner problem (worker realms).
