# The CSS work plan to 100 %

This plan continues the CSS work with one person and small steps, like
[`svg-plan.md`](svg-plan.md). It covers both `css/` rows of the record: the
`css/` reftests through `zip-wpt-reftest` and the `css/` testharness files
through `zip-wpt-harness css`. The goal is zero remaining files in both rows:
no fail, no skip and no not-run file. The gate is every subfolder scope of
each row comparing green with `--scope --complete`; there is no full-area run.

Rules that do not change ([`07-testing.md`](../07-testing.md), §16):

- The suite is the test. No unit or integration test, and no edit of
  `tests/wpt`.
- All counts live in the two tables of
  [`conformance/README.md`](../conformance/README.md). This plan names order and
  causes, not counts. Read the counts from the record and the expectation
  files (`wpt.reftest.expectations`, `wpt.css.expectations`).
- One behavior per step. Run the cases that cover it before the change and
  after it.
- A file passes only when a real run shows it. A skip is not a pass, and a
  skip must carry the name of the missing feature.
- Update the expectations, the record, `first-paint-log.md` and this plan in
  the same change that moves the numbers.

## Where CSS stands

- `zip-wpt-reftest` renders both pages of a reftest and compares the pixels.
  It runs page scripts on a virtual clock, waits for `load` and
  `reftest-wait`, paints block, inline, flex, grid and multicol layout, Ahem
  and loaded TrueType/OpenType text, images, gradients, borders, radii,
  shadows, clip paths and a first slice of inline SVG, and reads a local
  stylesheet. A page with no script, no missing resource, no unpaintable
  element and no foreign text reaches the comparison.
- `zip-wpt-harness css` runs the `css/` testharness files over loopback HTTP.
- Every other CSS file carries a line in an expectation file with its reason:
  a first difference at a pixel for a fail, or the missing feature for a
  skip.
- The remaining work has two kinds of cause. Runner gaps hide cases (local
  `url()` resources, scripts, `canvas`, nested documents, fonts). Engine gaps
  make measured cases differ (layout, text, fragmentation, grid, flex,
  transforms, paint, CSSOM).
- Recent steps that are done: `will-change` validation
  (`css/css-will-change` passes whole), overscroll-behavior parsing, inheritance
  and logical mapping (five files of `css/css-overscroll-behavior`), color-scheme
  parsing and the print-color-adjust keyword with its color-adjust alias (five
  files of `css/css-color-adjust`), content, quotes and bookmark parsing with
  computed content gradients and `::before`/`::after` content `none`, list-style and counter property parsing and computed values, line clamp across block children, zoom and
  `sign()` lengths, viewport-segment media queries and `env()`, fallback boxes
  for form widgets and the generated-widget paint gap (all
  `css-ui/compute-kind-widget-generated` skips are gone), the split of
  paint-gap skips from blank pairs, `ch` against the monospaced advance,
  script skip classification by missing feature and script error detail, the
  writing modes computed values and logical size mapping in the harness row,
  initial and inherited values from the property table, align keyword
  validation, and the gap and `place-*` shorthands in `css/css-align/parsing`
  and `css/css-align/gaps` (both parse scopes pass; the gap failures left are
  animation interpolation), and grid parsing plus the `grid-row`,
  `grid-column`, `grid-area`, `grid-template` and `grid` shorthands in
  `css/css-grid/parsing` (38 pass, 22 fail, 1 skip; the failures left need
  layout-computed grid tracks or computed grid-line math), and flex shorthands
  (`flex`, `flex-flow`), `flex-basis` validation and computed calc(), `order`
  validation and the `-webkit-` flex aliases in `css/css-flexbox/parsing` and
  `css/css-flexbox/getcomputedstyle`, plus canonical `calc()` serialization
  and numeric/length `calc()` evaluation for flex (parsing scope now passes
  whole), and numeric `calc()` evaluation for `opacity`, `tab-size` and
  `z-index` (`calc-numbers` and `calc-integer` pass whole), and `width` and
  `height` now validate their grammar (`calc-invalid-parsing` passes whole),
  `transform: scale()` evaluates `abs()`/`sign()` with infinity and NaN, and
  `letter-spacing` validates and computes its `calc()` (`signs-abs-serialize`
  and `calc-letter-spacing` pass whole), and the shared math evaluator reads
  `pow()`, `sibling-index()`, `min()`, `max()` and `clamp()` for number
  properties (  `calc-complex-unresolved-serialize` passes whole), and `round()`, `mod()`
  and `rem()` evaluate for `opacity` and `transform: scale()`
  (`round-mod-rem-serialize` passes whole), and percentages keep their own
  math type (`round-mod-rem-invalid` passes whole), and the evaluator resolves
  used math for length, angle, time, resolution, flex and number properties
  (`signs-abs-computed` and `round-mod-rem-computed` pass whole), and
  `min()`, `max()`, `clamp()` and `progress()` validate, fold, serialize and
  compute across math properties, length math and `rgb()` channels (the
  `minmax`, `clamp` and `progress` scopes pass whole, and invalid `color`
  values are rejected), and `forced-color-adjust` joins the keyword properties
  with inheritance (`css/css-forced-color-adjust` passes whole), and counter
  style rules parse escaped names, reject reserved and CSS-wide names, accept
  image symbols and either order of weight and symbol, serialize predefined
  and alias names, and expose named IDL accessors (the `css/css-counter-styles`
  testharness row has no failing file left; 13 files pass and only the manual
  `speak-as-manual.html` stays skipped), and the CSS Rhythm `block-step-size`,
  `block-step-insert`, `block-step-align`, `block-step-round` and
  `block-step` properties parse, serialize their shorthand and compute lengths
  (all 10 recording files of `css/css-rhythm/parsing` pass), and the Color HDR
  `dynamic-range-limit` property parses keywords and nested
  `dynamic-range-limit-mix()` lists, inherits, and normalizes mixed weights in
  computed values (the `computed.html`, `inheritance.html` and `parsing.html`
  files of `css/css-color-hdr` pass), and the `page` property, `@page`
  selectors, the `size` descriptor, margin at-rules and `CSSPageRule` /
  `CSSMarginRule` objects parse and serialize (the `css/css-page/parsing` files,
  `css/css-page/inheritance.html`, `cssom/page-001.html`,
  `cssom/margin-001.html` and `page-rule-declarations-002.html` pass), and the
  stale records of
  `css/css-env`, `css/css-parser-api` and `css/css-device-adapt` are cleaned
  up, and `link-parameters` validates and serializes `param()` lists with typed
  parameters and URL modifiers in `background-image` and resolves inherited
  `var()` values (all 9 `css/css-link-params` files pass; the shared
  computed-style and transition performance fix removed the interpolation
  timeout). Start the next step from the queue,
  not from those done.

- The computed-style harness work (writing modes, logical sizes, initials,
  align parsing) lives in `zip-js/src/style/js/values/core/`, not in
  `zip-style`. Check `docs/first-paint-log.md` and `git log` before editing:
  the log is the owner of what moved and why.
- The oracle is engine against engine. A pass can be two equal mistakes.
  `--verify-passes --chromium` checks a sample; judge its confirmed list, not
  the disproved total, because Chromium draws page text with a real font where
  the engine draws squares.
- The multi-agent lane split and the speed rules are in the
  continuation sections at the end of this plan. This plan is the
  single-person roadmap.

## Step 0: baseline and queue (already done)

The tree is clean and the baseline is current at pin `3d7a5a5`: the reftest and
testharness scope comparisons are green against their expectation files. Start
directly at the first work step below. Take fresh scope baselines only when
the pin moves or a wide change makes the queue stale: rebuild the release
runners in `target/release`, run the affected subfolder scopes with
`--jobs 4`, compare each with `--scope SCOPE --complete`, and rewrite the
working queue under `target/css-queue/` (not committed), grouping every
remaining file by directory and naming one shared cause per group.

Reftests run only in CI, never locally. CI uses
`tests/tools/wpt-reftest/smoke.txt` as the fast gate for every layout or print
change; do not run it locally.

## The loop for one step

1. Pick one cause from the queue and the directory that holds it.
2. Run that directory before the change (the reftest part runs only in CI,
   never locally):

   ```sh
   ./target/release/zip-wpt-harness css --filter css/<dir> --jobs 2 \
     --out target/one.results --details --failures
   ```

3. Fix one behavior in the crate that owns it (`zip-css`, `zip-style`,
   `zip-layout`, `zip-paint`, `zip-js`, `zip-engine`, or a runner in
   `tests/tools`).
4. Rebuild release, run the harness directory, and check the reftests and the
   smoke set in CI. Run the affected subfolder scopes when the change is wide.
5. Run the checks: `cargo fmt --all -- --check`,
   `cargo clippy --workspace --all-targets -- -D warnings`,
   `cargo test --workspace`, `cargo run -p zip-conformance -- check`, the
   `url/` suite and the html5lib parser cases.
6. Update the expectation lines that changed, the record tables from the run,
   the log, and the step state in this plan. Commit.
7. Every loss is reported. A fail that appears because a page is now rendered
   correctly is still recorded as a fail until the page passes.

## Phase 1: unlock the hidden cases

Each item turns skips into measured cases. Take them in the order the queue
shows from the expectation files:

1. **Fonts and WOFF2.** `WOFF2` is all skip today, and `css-fonts` holds the
   next large skip group. Register the suite fonts, decode WOFF2, keep
   `@font-face` loading local, and resolve the font-family fallback so a page
   keeps the `text` skip only when the engine cannot draw its face.
2. **Generated widgets. Done for skips.** The fallback widget boxes and the
   generated-widget paint gap landed: `css/css-ui/compute-kind-widget-generated`
   has no skip left and `css/css-ui` measures its reftests. Keep the remaining
   `css-ui` failures in reftest cluster 19, not here.
3. **`<img>`, `<canvas>` and local `url()` resources.** Serve local files and
   stylesheets that the runner rejects; add a small software 2D canvas with
   fills, gradients, paths and Ahem text. Keep templated `{{hosts}}`/`{{ports}}`
   URLs as a named runner limit only when no local file exists.
4. **Nested documents.** Render `iframe`, `object` and `embed` content into
   its box; handle `video` and `audio` as a named track.
5. **Scripts.** The `script` skip is split by cause: module script, Layout
   API and Paint API worklets, view transitions, animation-event waits, and
   unnamed script failures. Fix what the engine can run (timers, frames,
   events) and keep a named reason for what needs the animation track.
6. **Same-color pairs. Split done.** Keep the honest blanks and move every
   "painted no box" case into the layout or paint cluster that owns it.
   A same-color skip whose page holds visible content is still a layout or
   paint gap, not a pass.
7. **Reference files.** The few cases with a missing reference file are a
   runner path or case-lookup gap.
8. **Harness skips.** The `css/` testharness files that report zero tests need
   the reason classified: missing API, module script, worker, or harness
   timeout. Layout API and Paint API files move to their feature track.

Gate: every skip in both rows carries the name of a missing feature, and no
skip says only "not triaged".

## Phase 2: the reftest failure clusters, in order

Work the largest shared cause first. The order below is the default; change
it only when the queue shows a bigger cause, and record why in this plan.
The order was set on 2026-12-23 from the remaining `fail` and `skip` lines of
`wpt.reftest.expectations`; counts stay in the record and the expectation
file, not here. This refresh puts CSS2 back first because it is the largest
remaining fail block after the writing-modes computed-value work moved the
harness row, and it drops the generated-widget skip cluster because the
fallback boxes unlocked it. Previous orders (2026-12-22, then the earlier
2026-12-23 order) are kept in the commit history.

1. **CSS2 core layout.** `css/CSS2` (`abspos`, `floats`, `floats-clear`,
   `linebox`, `tables`, `normal-flow`, `positioning`, `backgrounds`,
   `box-display`, `fonts`, `generated-content`, `syntax`): absolute
   positioning and containing blocks, floats and clearance, inline
   formatting, vertical-align, margin collapsing, tables, replaced elements,
   backgrounds. Largest remaining fail block in the reftest row.
2. **Writing modes and logical properties.** `css/css-writing-modes`,
   `css/css-logical`: vertical text, logical-to-physical mapping, bidi,
   `text-orientation`, orthogonal flows, logical sizing. The computed-value
   harness part moved; the reftest layout part is still open.
3. **Grid lanes.** `css/css-grid/grid-lanes`: lane placement, virtual tracks,
   span and track sizing.
4. **Flexbox and grid fragmentation.** `css/css-break/flexbox`,
   `css/css-break/grid`, `css/css-break/table`, and the rest of
   `css/css-break`: fragmentation of flex, grid and table containers, then
   block and line fragmentation.
5. **Flexbox layout.** `css/css-flexbox`: flex item sizing, alignment,
   wrapping and gaps.
6. **Multicol.** `css/css-multicol`: columns, `column-fill`,
   `box-decoration-break`, column spanners.
7. **View transitions.** `css/css-view-transitions`: view-transition
   snapshots on the virtual clock, navigation transitions.
8. **Inline text.** `css/css-text`, `css/css-text-decor`, `css/css-ruby`:
   `word-break`, `line-break`, wrapping, preserved space, `text-align` and
   justification, `text-wrap: balance` and `pretty`, `text-autospace`, bidi
   runs, decorations and shadows, ruby layout.
9. **Float shapes and overflow left.** `css/css-shapes`,
   `css/css-overflow` outside the line-clamp part already done:
   real float shapes, scroll markers, the remaining line-clamp boxes.
10. **Sizing and containment.** `css/css-sizing`, `css/css-contain`,
    `css/css-display`, `css/css-inline`: intrinsic sizes, `aspect-ratio`,
    `min-content` and `max-content`, `contain: size` and `layout`, container
    queries, `content-visibility`, run-in boxes.
11. **Fragmentation and pages.** `css/css-page`, `css/css-break` leftovers,
    `css/printing`, `css/css-rhythm`: page size and margins, print pagination,
    `box-decoration-break`.
12. **Positioning and anchor positioning.** `css/css-position`,
    `css/css-anchor-position`: static position, `inset`, sticky offsets,
    anchor references and fallbacks, `position-area`, `position-try`.
13. **Transforms, motion and zoom.** `css/css-transforms`, `css/motion`,
    `css/css-viewport`: 3D transforms, `preserve-3d`,
    `backface-visibility`, transform origin and boxes, singular matrices,
    individual properties, path and shape offsets, zoom.
14. **Paint and effects.** `css/css-backgrounds`, `css/css-borders`,
    `css/css-images`, `css/css-masking` outside `clip-path`,
    `css/filter-effects`, `css/compositing`, `css/css-shadow`: background
    layers and clipping, corner shapes, gradients and images, masks over
    text, filters and backdrop filters, blend modes, shadows and outlines.
15. **Generated content, lists and counters.** `css/css-content`,
    `css/css-counter-styles`, `css/css-lists`, `css/css-pseudo`,
    `::before`/`::after` boxes, quotes, counters and ranges, marker boxes,
    first-line and first-letter, selection and highlight pseudo-elements.
16. **Grid gaps and grid leftovers.** `css/css-gaps/grid`,
    `css/css-gaps/grid-lanes`, `css/css-grid/subgrid`,
    `css/css-grid/alignment`: gutters, subgrid, baseline alignment.
17. **Cascade, values and selectors.** `css/selectors`, `css/css-values`,
    `css/css-conditional`, `css/css-cascade`, `css/css-variables`,
    `css/css-nesting`, `css/css-mixins`, `css/css-properties-values-api`,
    `css/css-color`: selectors and specificity, `@supports` and `@media`,
    layers and scoping, custom properties and registered properties,
    nesting, value functions, color spaces and HDR.
18. **Animations and transitions.** `css/css-animations`,
    `css/css-transitions`, `css/css-view-transitions` harness: keyframes,
    timing functions, interpolation, events, transitions.
19. **UI and interaction.** `css/css-ui` failures left after the
    generated-widget unlock, `css/css-highlight-api` outside painting,
    `css/css-scroll-snap`, `css/css-scroll-anchoring`,
    `css/css-overscroll-behavior`: box sizing, resizing, cursors, outlines,
    highlight ranges, scroll snapping and anchoring, scrollbars.
20. **Everything left.** Remaining small directories in the queue, each with
    a named cause.

Gate: each cluster moves the row by its shared cause, the smoke set stays
green, and every loss is recorded.

## Phase 3: the testharness row

The `css/` harness files test APIs and computed values, not pixels. Work them
in this order, in parallel with the reftest cluster that shares the code.
The order was set on 2026-12-22 from the directories with the most `fail`
lines in `wpt.css.expectations`; counts stay in the record and the
expectation file, not here.

1. **Grid alignment and geometry.** `css/css-grid/alignment`, then the other
   `css/css-grid` harness directories: geometry of alignment and used grid
   values, on the same engine work as reftest cluster 16. Largest harness
   fail group.
2. **Typed OM.** `css/css-typed-om/the-stylepropertymap`,
   `css/css-typed-om/stylevalue-subclasses`: value objects,
   `attributeStyleMap`, `computedStyleMap` over the existing parser and
   computed values. The `inline`, `declared`, and `computed` StylePropertyMap
   folders now pass all runnable files, and `stylevalue-subclasses` passes
   whole; the `properties` folder remains.
3. **Container queries and conditional.**
   `css/css-conditional/container-queries` and the rest of
   `css/css-conditional`: style and size queries, `@supports` and `@media`
   over the computed values, with the containment work of Phase 2 item 10.
4. **CSSOM and values.** `cssom`, `cssom-view`, `css-parser-api`,
   `css-values`, `css-cascade`, `css-variables`, `css-logical`,
   `css-nesting`, `css-color`, `css-fonts/parsing`: a fix here moves both
   rows. The initial/inherited answer path in `zip-js/src/style` is the place
   to extend before adding new engine surface.
5. **Selectors.** `css/selectors`, `css/selectors/old-tests`,
   `css/selectors/invalidation`: matching and invalidation, on the parser
   and style work that moves both rows. The selector matcher stays in
   `zip-css` until the whole `css/selectors` suite can test it alone; only
   then is it a brick candidate under `third-party/`.
6. **Align geometry.** `css/css-align/abspos` and the align geometry files:
   parsed alignment and gap values now compute, so the used values follow the
   reftest clusters. `css/css-align/parsing` and `default-alignment` pass
   whole; the gap files left in `css/css-align/gaps` are animation
   interpolation (track 4), and `content-distribution` keeps one
   scroll-container layout failure.
7. **Text analysis and i18n.** `css/css-text/i18n`, `css/css-text/parsing`:
   bidi, vertical text and value parsing.
8. **Registered properties and layout-dependent assertions.**
   `css-properties-values-api`, `css-flexbox`, `css-sizing`,
   `css-anchor-position`, `css-overflow`, `css-scroll-snap`, `css-tables`,
   `css-shapes`, `css-position`, `css-borders`, `css-fonts`: geometry and
   used values follow the reftest clusters.
9. **Animations and transitions.** `css-animations`, `css-transitions`,
   `css-view-transitions`: animation API, events and the virtual clock.
10. **Worklets.** `css-paint-api`, `css-layout-api`: run the worklet script
    in the engine realm and paint or lay out its result.
11. **The rest.** `css-mixins`, `css-shadow`, `css-ui` outside the manual
    skips, `css-pseudo`, `filter-effects` and the small directories.

## Feature tracks

A track starts when a cluster cannot move without a missing subsystem. Each
track has one owner, a design note under `docs/conformance/`, and a named WPT
subset.

| Track | Exit condition |
|---|---|
| Fonts and WOFF2 | Local and suite faces load, metrics and shaping match the cases, `css/WOFF2` and `css/css-fonts` reach the comparison |
| Canvas and replaced content | Software 2D canvas, missing image formats, `object-fit` and video poster cases measure |
| Frames and embedded content | `iframe`, `object`, `embed` render into their boxes |
| Animations and view transitions | CSS animations, transitions and view transitions run on the virtual clock and fire their events |
| Houdini worklets | Paint API and Layout API worklets run in the realm |
| Print and pages | `css-page` pagination, page boxes and print media |
| Testharness harness gaps | Module scripts, workers and zero-test files settle or carry a named limit |

## First ten steps (one person)

Order set on 2026-12-23 from the remaining lines of
`tests/zip-expectations/wpt.reftest.expectations` and
`wpt.css.expectations`, then checked against the Phase 2 order. The form
widget fallback boxes (`98c141d`) and line clamp are done; continue from the
remaining part of each item.

1. CSS2 core layout in the reftests: `abspos`, `floats`, `floats-clear`,
   `linebox`, `tables`, `normal-flow`, `positioning`.
2. Writing modes layout left in the reftests: vertical text,
   logical-to-physical layout, orthogonal flows, bidi.
3. Grid lanes: lane placement, virtual tracks, span and track sizing.
4. Fragmentation of flex, grid and table containers in `css/css-break`,
   then multicol.
5. Flexbox layout left in `css/css-flexbox`.
6. Unlock skips that hide measured cases, in this order: `<canvas>` (small
   software 2D canvas), local `url()` resources and `<img>`, `<iframe>`,
   `<object>` and `<embed>` and `<video>` rendering, the animation-event and
   view-transition script waits, then the Layout API worklets.
7. Inline text and decorations: `css/css-text/white-space`, i18n and
   parsing, `css/css-text-decor`, `css/css-ruby`.
8. Sizing, containment and shapes: `css/css-sizing`, `css/css-contain`,
   `css/css-shapes/shape-outside`, the remaining `css/css-overflow` cases.
9. Fonts: loading of the suite faces, WOFF2 decode and metrics.
10. Anchor positioning: references, fallbacks, `position-area`,
    `position-try`.
11. Parallel harness steps that share the code: grid alignment geometry,
    align abspos geometry, CSSOM/CSS values, selectors, and Typed OM.

Then the rest of the Phase 2 order, and the testharness row in its own order
(Phase 3). Take the next steps from the queue after the affected scope runs.
The queue for the 2026-12-23 pin is in the expectation files:
`tests/zip-expectations/wpt.reftest.expectations` and
`tests/zip-expectations/wpt.css.expectations`. Rebuild the working queue
(`target/css-queue/queue.md`, not committed) after scope runs that move a
large cluster or after a pin move.

## Done when

- Both `css/` rows of the record have zero fail, zero skip and zero not-run
  files, and every subfolder scope compares green with `--scope --complete`.
- `wpt.reftest.expectations` and `wpt.css.expectations` hold no `css/` line
  left for work, and the skip reasons that remain are documented limits only.
- `cargo fmt --all -- --check`,
  `cargo clippy --workspace --all-targets -- -D warnings`,
  `cargo test --workspace`, `cargo run -p zip-conformance -- check`, the
  `url/` suite and the html5lib parser cases pass.
- A Chromium sample of the new passes confirms them or names the confirmed
  share.

## Risks

- **Engine against engine can pass the same wrong page twice.** Sample with
  Chromium after each cluster and keep the confirmed share.
- **Unlocking a skip grows the fail list.** That is measured progress, not a
  regression; record it.
- **Some cases need a missing subsystem.** Do not hide a skip or edit a case.
  Open a feature track and keep the record honest.
- **The whole-area run is long.** Run only the affected subfolder scopes
  while iterating.
- **Another agent may edit the same files.** Check `git status` first, keep
  one writer per file, and never discard uncommitted work.
- **A pin move resets the baseline.** Take new scope runs and a new queue.

---

## Continuation: CSS WPT fix plan

Status: plan only. This document changes no code and no expectation file.

Goal: every `css/` file in the WPT record passes through its runner. That means
the `css/` reftests and the `css/` testharness cases both reach zero remaining
files, including files that are now skipped or not run.

The record is [`conformance/README.md`](../conformance/README.md). Read the current
`css/` rows from a fresh run; do not copy counts into this plan. The pin is
`3d7a5a5`. A pin move starts a new baseline.

### Rules for the agent team

- One agent owns one lane and one set of paths. No two agents edit the same file
  at the same time.
- Workers may edit engine, runner and test-tool code in their lane. They never
  edit `tests/wpt`, `tests/zip-expectations/`, or `docs/conformance/README.md`.
  The integration agent owns those files and all merges.
- Use an exclusive branch or worktree per worker. If two workers share a
  worktree, they still use disjoint paths and the integration agent merges one
  lane at a time.
- Start each behavior change from a failing WPT case. The suite is the test; do
  not add unit tests.
- Reftests run only in CI, never locally. A worker runs a focused harness
  directory locally; a manual CI run runs the reftest scope when layout or
  paint changes. It reports every pass that becomes a failure.
- A worker that needs a change in another lane's file sends a request to the
  integration agent. The owner makes the change; the worker does not cross the
  boundary.
- Use no more than five workers plus one integration agent at a time. Run no
  more than two heavy suite runs at once; the machine must stay usable.
- A cluster stays open only while it has a shared cause and a material net gain.
  Target at least 25 net files. If the cause is a missing feature, move it to a
  feature track instead of fixing one file at a time.

### Lanes

| Lane | Owns | First WPT targets |
|---|---|---|
| `parse-style` | `zip-css/**`, `zip-style/**`, `zip-layout/src/generated.rs` | `css/selectors`, `css/css-values`, `css/css-conditional`, `css/css-cascade`, `css/css-logical`, `css/css-counter-styles`, `css/css-fonts/parsing`, `css/css-borders`, `css/css-align/parsing`, generated content and lists |
| `grid-flex` | `zip-layout/src/grid*`, `grid/**`, `flex*`, `flex/**`, `grid_style*`, `flex_style*`, `aspect.rs` | `css/css-grid/grid-lanes`, `css/css-grid/subgrid`, `css/css-grid/alignment`, `css/css-flexbox`, `css/css-gaps`, `css/css-break/grid`, `css/css-break/flexbox` |
| `text-writing` | `zip-layout/src/text*`, `text/**`, `flow/inline_blocks.rs` | `css/css-writing-modes`, `css/css-text`, `css/css-inline`, `css/css-overflow/line-clamp`, `css/css-text/i18n`, `css/css-text/text-transform` |
| `layout-core` | `zip-layout/src/lib.rs`, `types*`, `style.rs`, `style/**`, `flow.rs`, `flow/**` except `inline_blocks.rs`, `margin*`, `float.rs`, `absolute*`, `page*`, `multicol*`, `table*`, `clip.rs`, `length*`, `shift.rs`, `corner.rs`, `offset*`, `transform*` | `css/CSS2`, `css/css-break`, `css/css-multicol`, `css/css-page`, `css/css-position`, `css/css-anchor-position`, `css/css-sizing`, `css/css-transforms`, `css/css-contain`, `css/css-display`, `css/css-pseudo`, `css/css-tables` |
| `paint-media` | `zip-paint/**`, `zip-layout/src/color*`, `color/**`, `image*`, `image/**`, `shadow.rs`, `clip/shape*`, `svg/**`, `font.rs`, `woff.rs` | `css/css-images`, `css/css-backgrounds`, `css/css-masking`, `css/filter-effects`, `css/css-text-decor`, `css/css-fonts`, `css/WOFF2`, `css/css-color`, inline SVG |
| `js-dom` | `zip-js/**`, `zip-engine/src/page.rs`, `zip-engine/src/page/**` except `loaders.rs`, `zip-engine/src/page/realm.rs`, `zip-engine/src/page/render.rs`, `zip-engine/src/page/construct.rs` | `css/css-typed-om`, `css/cssom`, `css/cssom-view`, `css/css-animations`, `css/css-transitions`, `css/css-view-transitions`, `css/css-properties-values-api`, `css/css-highlight-api`, `css/css-paint-api`, `css/css-layout-api`, `css/css-scroll-snap`, `css/css-scroll-anchoring` |
| `runtime-harness` | `tests/tools/wpt-reftest/**`, `tests/tools/wpt-harness/**`, `zip-engine/src/page/loaders.rs`, `zip-engine/src/frame.rs`, `zip-engine/src/net/frame.rs` | Skip causes in both runners, resource and script loading, nested documents, the `css/` testharness files the record marks not run, `--fail-causes` triage quality |

The remaining `css/` directories follow the same lanes: `layout-core` takes
`css-overflow` (outside `line-clamp`), `css-shapes`, `css-align` (outside
`parsing`), `css-viewport`, `motion`, `css-box`, `css-exclusions`, `printing`;
`paint-media` takes `css-ui`, `css-shadow`, `compositing`, `css-color-adjust`,
`css-will-change`, `css-scrollbars`, `css-font-loading`, `css-color-hdr`,
`css-image-animation`, `css-forms`, `fill-stroke`, `css-forced-color-adjust`;
`parse-style` takes `mediaqueries`, `css-variables`, `css-content`,
`css-mixins`, `css-syntax`, `css-nesting`, `css-navigation`, `css-env`,
`css-link-params`, `css-device-adapt`, `css-style-attr`; `text-writing` takes
`css-ruby`, `css-rhythm`, `css-size-adjust`; `js-dom` takes `geometry`,
`css-easing`, `css-overscroll-behavior`, `css-parser-api`; `runtime-harness`
takes `css/fetching` and `css/reference`. The Wave 0 queue applies this map; a
case with no lane goes to research.

`parse-style` owns all of `zip-style`, including `content/**` and the value and
cascade modules. `layout-core` owns the shared layout files that other lanes
read. A lane that needs a new field or entry point in those files asks the
integration agent to schedule the owner.

### Shared files

These files have one writer only:

| File or directory | Writer |
|---|---|
| `tests/wpt/**` | nobody; upstream is read-only |
| `tests/zip-expectations/**` | integration agent |
| `docs/conformance/README.md`, `docs/first-paint-log.md` | integration agent |
| `zip-layout/src/lib.rs`, `types*`, `style.rs`, `flow.rs` | `layout-core` |
| `tests/tools/**` | `runtime-harness` |

The integration agent does not write engine code. It resolves merge order,
runs the scope gates, and updates the record from those runs.

### Phases

#### Phase 0: baseline and queue (one integration agent)

1. Take fresh runs of the affected reftest scopes and testharness scopes with
   `--jobs` and per-case details.
2. Compare each scope run with its expectation file using `--scope SCOPE
   --complete`.
3. Group every remaining case by lane, then by directory, then by first
   difference or first failed test. Use `--fail-causes` for reftests and
   `--details` or `--failures` for the harness.
4. Name the first shared cause for each directory. A case with no shared cause
   goes to a research bucket, not to a fix worker.
5. Write the working queue under `target/` so it is not committed. Keep the
   plan and the record free of duplicate counts.

Gate: both comparisons exit 0, every remaining CSS case has one lane and one
named cause, and no worker has started.

Start with these waves:

- Wave 0: the integration agent takes the baseline and writes the queue.
  Done for the 2026-12-22 baseline: `target/css-queue/queue.md` holds the
  grouped queue from commit `9efda51`. Start Wave 1 against it while a fresh
  baseline runs.
- Wave 1: `layout-core`, `grid-flex`, `text-writing` and `parse-style` work
  while the integration agent handles merges.
- Wave 2: `runtime-harness`, `paint-media` and `js-dom` start as soon as a
  wave 1 lane frees a slot. Never run more than five workers and one
  integrator at once; a lane keeps its path ownership when its agent is
  replaced.

The machine has 10 cores. Keep at most four workers at once and two heavy
suite runs at once so it stays usable.

#### Wave 1 directory ownership (2026-12-23)

Workers in the same wave take disjoint WPT directories as their first target:

| Lane | First target directories |
|---|---|
| `layout-core` | `css/css-break` outside `flexbox` and `grid`, `css/css-multicol`, `css/CSS2/tables`, `css/CSS2/positioning`, `css/CSS2/floats-clear` |
| `grid-flex` | `css/css-flexbox`, `css/css-grid/subgrid`, `css/css-grid/alignment`, `css/css-gaps`, `css/css-break/flexbox` |
| `text-writing` | `css/css-writing-modes`, `css/css-text`, `css/css-inline`, `css/css-text-decor` |
| `parse-style` | `css/selectors`, `css/css-values`, `css/css-conditional`, `css/css-cascade` (harness row), `css/css-counter-styles` (reftest row) |

#### Phase 1: unlock hidden cases

The `runtime-harness` lane leads this phase. Other lanes join when a skip needs
painting or layout.

- Classify every skip reason in both CSS rows. Separate local resources that
  the runner can serve from templated URLs, WebDriver-only features, and
  missing engine features.
- Make local `url()`, images, nested documents and scripts reach the comparison
  where the engine can support them. Keep a named reason for what still cannot
  run.
- Find the `css/` testharness files that the record marks not run and close the
  discovery or runner gap.
- Split uniform-color skips into honest blank pairs and pages that painted no
  box. The second group is a layout or paint failure.
- Check the largest skip groups first: page resources, scripts, images, canvas,
  frames, fonts, and generated widget cases.

Gate: every formerly hidden case becomes pass, fail, or a skip with a named
remaining feature. No skip has only "not triaged" as its reason.

#### Phase 2: failure clusters by lane

Each lane works its queue from largest cluster to smallest:

1. Read the directory causes and name one shared engine behavior.
2. Run the directory before the change.
3. Fix that behavior in the lane's files. Do not edit cases.
4. Run the directory, the smoke set, and the affected crate checks.
5. Report the net change and every loss. The integration agent updates the
   expectation entries only after it reproduces the result.

Run the lanes in this order when machine slots are limited:

1. `runtime-harness` and `grid-flex`
2. `text-writing` and `parse-style`
3. `layout-core`
4. `paint-media`
5. `js-dom`

The order can change when the fresh queue shows a larger shared cause, but the
integration agent records why it changed.

#### Phase 3: feature tracks

A feature track starts when a cluster cannot move without a missing subsystem.
Each track needs a short design note, one owner, and its own WPT subset.

| Track | Lead lane | Exit condition |
|---|---|---|
| Font loading and WOFF2 | `paint-media` | Font cases reach the comparison and text metrics match the oracle sample |
| Images, canvas and replaced content | `paint-media` | Image and canvas skips become measured cases |
| Nested documents and objects | `runtime-harness` | Frame, object and embed cases render into their boxes |
| Form widgets and `appearance` | `paint-media` | The generated widget reftests compare |
| Scripts, timers and `reftest-wait` | `runtime-harness` | Module, promise, timer and animation-frame waits settle or have a named limit |
| CSSOM and Typed OM | `js-dom` | CSSOM and Typed OM harness directories pass |
| Animations, transitions and view transitions | `js-dom` | Relevant harness and reftest directories pass |
| Worklets, Layout API and Paint API | `js-dom` | Worklet cases run, or the architecture limit is reported before the record claims completion |
| Legacy CSS2 layout and tables | `layout-core` | The CSS2 directories pass |

View transitions and scroll-driven work span more than one lane. Keep the file
ownership table; the lead lane asks owners for the layout, paint or script part.

#### Phase 4: honesty and close-out

- Run `--verify-passes` with Chromium on a sample from each directory that
  gained passes. Judge the confirmed list, not the disproved total, because the
  browser uses real fonts where the engine uses Ahem.
- Never remove an expectation line until the integration run shows the pass.
- Replace a skip line when a case becomes measured; do not leave a stale skip.
- Update `tests/zip-expectations/`, `docs/conformance/README.md` and the log in
  `docs/first-paint-log.md` in the same integration change.
- Close the plan only when both CSS coverage rows have no remaining files and
  every subfolder scope passes with `--scope --complete`.

### Commands

Build the runners in release mode first. The debug runner is about 50 times
slower on cases that wait for a test timeout, so a scope run takes minutes
instead of seconds:

```sh
cargo build --release -p zip-wpt-reftest -p zip-wpt-harness -p zip-conformance
```

Scope gates (the reftest part is CI only, never local):

```sh
# One subfolder scope at a time, with a scoped comparison.
tests/tools/run-subdir.sh css/css-grid
```

Reftest gate (CI only, never local): a manual scope run (or the complete run on
`main`) runs the focused reftest directory and
`tests/tools/wpt-reftest/smoke.txt`, then compares against
`wpt.reftest.expectations`.

Worker gate for one harness directory:

```sh
./target/release/zip-wpt-harness css --filter css/css-typed-om \
  --jobs 2 --out target/agents/js-dom/typed-om.results
./target/release/zip-conformance compare \
  --expectations tests/zip-expectations/wpt.css.expectations \
  --results target/agents/js-dom/typed-om.results
```

Do not use `--complete` on a filtered result. It fails when a result is missing.
A scope gate uses `--scope SCOPE --complete`.

Rebuild the release binaries after an engine change before a runner gate;
`cargo run` builds the debug binary, which is correct but much slower.

Integration gate after each merge:

```sh
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
cargo run -p zip-conformance -- check
```

Then run the two CSS comparisons with `--complete`. Before a commit, keep the
`url/` suite and the html5lib parser cases green as the two fast suites.

### Worker prompt

Give each worker this shape of brief:

```text
You own the <lane> lane. Edit only <paths>. Do not edit tests/wpt,
tests/zip-expectations, docs/conformance/README.md, or another lane's files.
Start from this failing WPT directory: <directory>. Run it before the change.
Name the shared cause, fix one behavior, then run the directory, the smoke set
when applicable, and the crate checks. Report the exact commands, files changed,
pass/fail/skip movement, every loss, and the next remaining cause. Stop and ask
the integration agent if the fix needs a file outside your lane.
```

### Risks

- **Parallel agents can collide.** Exclusive paths, one writer per shared file,
  and one merge at a time are mandatory.
- **A skip unlock can grow the failure count.** That is measured progress, not a
  regression. The expectation file records the new failure.
- **Engine-against-engine can pass the same wrong page twice.** Sample with
  Chromium after each phase.
- **Some CSS tests need a missing browser subsystem.** Do not mark them done by
  editing the case or by hiding the skip. Open a feature track and keep the
  record honest.
- **The whole-area run is expensive.** Run only the affected subfolder scopes
  while iterating, with the smoke set on every merge, and use CI for the
  reftest scopes.

---

## Continuation: The CSS speed plan

This plan makes CSS reftest work faster without lowering the bar. The rules of
[`07-testing.md`](../07-testing.md) (§16) stay: the suite is the test, no case is
edited, and counts come from a run. The state and history stay in
[`first-paint-plan.md`](first-paint-plan.md) and `docs/conformance/README.md`.
The multi-agent plan to fix all remaining CSS cases is above.

### Where CSS stands

From the runs of 2026-12-17 at pin `3d7a5a5`, the last recorded `css/` reftest
run:

- 18,990 case files: 5,668 pass, 9,858 fail, 3,464 skip. 29.8 % pass.
- The 9,858 failures are concentrated. The top 20 directories hold about 6,900
  of them: `css-break` 1,132, `css-grid` 956, `css-text` 744, `css-flexbox`
  572, `css-overflow` 511, `css-transforms` 459, `css-gaps` 353,
  `css-counter-styles` 320, `css-writing-modes` 270, `css-view-transitions`
  263, `css-multicol` 263, `css-contain` 223, `css-anchor-position` 217,
  `css-backgrounds` 197, `css-sizing` 188, `css-shapes` 185, `css-text-decor`
  172, `css-fonts` 163, `CSS2` 160, `filter-effects` 157.
- The 3,464 skips are not measured at all. The large reasons: `color` 977,
  `url()` resource 898, `script` 615, `<canvas>` 306, `<img>` 193, `<iframe>`
  133, `<video>` 43, `<object>` 35, `<embed>` 18.

### Why it is slow

1. **The run is serial.** `run_suite` in `zip-wpt-reftest` walks the files one
   by one. `--jobs` only splits the Chromium pass of `--verify-passes` and the
   downloads of `--fail-causes`. A run over the whole `css/` area is a long
   wait, so each change gets few runs, and each run covers too much.
2. **Work is picked by property, not by failure cluster.** A lot often fixes
   two or three pages in a directory and moves a few in others. `css-text`
   took many lots to move from 185 to 644 passes. The failures left in the big
   directories usually share one cause (for example line clamp, fragmentation,
   grid-lanes), and one fix there returns tens of pages.
3. **A quarter of the cases never reach the comparison.** Every skipped case
   is a feature the score cannot see. Unlocking one skip reason (an `img`, an
   `iframe`, a local `url()` resource) turns hundreds of unknown cases into
   passes or clear failures at once.
4. **The oracle is weak.** Engine against engine passes when both pages are
   wrong in the same way. Running Chromium over 1,206 passes took 709 s on 4
   jobs and disproved 951, mostly because Chromium draws page text with a real
   font where the engine draws Ahem squares. So a lot can gain pages that are
   not right and lose them later.
5. **Big files and one layout crate.** `grid.rs` (2,152 lines),
   `svg/mod.rs` (2,602), `color.rs` (1,612), `cascade.rs` (1,492) and
   `flow.rs` (1,200) all live in the crates that every CSS change rebuilds.
   Every edit recompiles a large unit, and a failure is hard to pin to one
   cause.

### The plan

Reftests run only in CI, never locally.

#### Phase 1: cut the cost of one iteration

1. **Parallel reftest runs. Done.** `zip-wpt-reftest --jobs N` (default one
   per core) renders the cases in parallel. Each worker takes files from one
   shared queue and has its own page and Chromium profile, and the results are
   written in the serial path order, so the results file matches a serial run.
   Measured on 2026-12-18 at pin `3d7a5a5`: `css/css-grid` (1,835 files) fell
   from 52.5 s with `--jobs 1` to 16.1 s with 10 workers, and its results file
   is byte-identical to the serial run. `css/css-color` fell from 1.7 s to
   0.5 s, also identical. The recorded `css/` run took 6 min 28 s with 10 workers
   under shared machine load. That run found 26,600 case files, because the
   current tree also runs the `CSS2` `.xht` pages (6,312 files in `CSS2`); the
   18,990 count above is from the older scope.
2. **Make the triage command cheap. Done.** `--fail-causes` now prints only
   the five most common causes of each directory and a `+N more` count, so the
   table is a triage input and not a dump of every coordinate.
3. **Gate each change with two runs. Done.** `tests/tools/wpt-reftest/smoke.txt`
   lists 300 fixed cases across the 15 largest `css/` directories (104 pass,
   173 fail, 23 skip at the pin). `zip-wpt-reftest --cases FILE` runs an
   explicit case list. The 300-case smoke gate takes 8.1 s with 10 workers and
   matched the recorded full run on every case. Run only the affected `css/`
   subfolder scopes; the whole area never runs.
4. **Parallel agents on separate files.** Split independent causes across
   subagents (the rules in `AGENTS.md` already allow this), one crate and one
   file area each. Merge only after the directory runs of each agent.

Gate: one subfolder scope run finishes in under a minute, and the recorded
`css/` run stays fast enough for several runs a day on the development machine.

#### Phase 2: unlock the skips that hide the most cases

Do these in this order, because each one turns a skip reason into measured
cases. Each item lands with its filtered run and its skip count from the run.

1. **`<img>` and `url()` resources (193 + 898 skips).** The engine already
   decodes PNG, JPEG and ICO and paints `img` content; find why these cases
   still skip (missing file, missing format, or a resource the loader rejects)
   and close the gap. The `url()` group is mostly local files and WPT
   server placeholders (`{{hosts}}`, `{{ports}}`); the local part is real work,
   the templated part stays a skip with a named reason.
2. **`<canvas>` (306 skips).** A small software canvas that draws fills and
   text is enough to compare the many canvas reftests.
3. **`<iframe>`, `<object>`, `<embed>` (186 skips).** Nested documents exist
   in the engine; render the frame's document into its box.
4. **`script` (615 skips).** Find the three causes: module scripts, scripts
   that do not finish, and pages that never release `reftest-wait`. Fix the
   ones the engine can run (timers, animation frames) and record the rest.
5. **`color` (977 skips).** These are pairs that paint one uniform color. Some
   are honest blanks, some mean layout painted no box. Sample them with
   `--fail-causes` and split them into "blank" and "missing paint", so the
   second group becomes work.

Gate: measured cases rise from about 15,500 to about 17,500, and every skip
still carries a reason from the list of remaining limits.

#### Phase 3: attack the failure clusters by count

Take one cluster at a time, in descending count, with one owner. For each
cluster:

- Read the directory with `--fail-causes` and write down the top three first
  differences in this plan.
- Find the shared cause in the engine. One fix, one behavior, no case edits.
- Run the directory and the smoke set. Record the net change, including any
  loss.
- Update the expectations and the record in the same change.

Order of the first clusters:

| Order | Directory | Failing | First cause to check |
|---|---|---:|---|
| 1 | `css/css-grid/grid-lanes` | 611 | lane placement and track sizing |
| 2 | `css/css-overflow/line-clamp` | 310 | line-clamp block layout |
| 3 | `css/css-break/grid`, `flexbox` | 558 | fragmentation of grid and flex |
| 4 | `css/css-text/white-space` | 215 | line breaking and preserved space |
| 5 | `css/css-text/i18n` | 158 | bidi and vertical text |
| 6 | `css/css-counter-styles/ready-made` | 134 | counter style ranges and symbols |
| 7 | `css/css-grid` remaining | ~300 | subgrid, alignment, items |
| 8 | `css/css-shapes/shape-outside` | 179 | float shape refs |
| 9 | `css/css-transforms` | 459 | matrix, origin, 3D |
| 10 | `css/css-gaps` | 353 | grid and multicol gaps |

Gate: each cluster moves by at least 25 net pages, or the cause is written
down as a gap and the next cluster starts.

#### Phase 4: keep the score honest

- Run `--verify-passes` on a sample of one directory before and after each
  cluster, with `--chromium`, not on the whole suite. Count the confirmed
  share, not the disproved total, because of the font difference.
- Keep the expectation diff in every change so a loss is visible and recorded.
- Write the skip reasons that remain (templated URLs, WebDriver-only,
  animations, workers) as limits in `conformance/README.md`, not as work.

#### Phase 5: keep the code fast to build

- Split the largest files by responsibility when a change touches them:
  `grid.rs`, `color.rs`, `cascade.rs`, `flow.rs`. Do not split without a
  change that needs it.
- Check the build time of `zip-layout` and `zip-engine` before and after a
  split and keep the result in this plan.

### Order of work

1. `--jobs` for the normal reftest run, measured. Start here: it speeds up
   every later step.
2. Phase 2, items 1 to 3 (skips that hide the most cases).
3. Phase 3, clusters 1 to 4.
4. Phase 2, items 4 and 5 (script and color skips).
5. Phase 3, clusters 5 to 10.
6. Phase 4 and Phase 5 at the end of each phase.

### Risks

- **Parallelism changes no result.** The results file must be identical to a
  serial run at the same pin. Compare with `zip-conformance compare --complete`.
- **A skip unlock can grow failures.** A newly rendered page can fail. That is
  a gain in measured cases, not a regression; the expectation file records it.
- **Speed must not hide loss.** A fast run is only useful with the smoke set
  and the expectation diff.
- **Counts move.** Take every number in this plan from a run before you use it.

- Text box parsing (2026-12-26): `text-box`, `text-box-trim` and
  `text-box-edge` parse, expand, inherit and compute. All recorded
  `css/css-inline/text-box-trim/parsing` files pass; the `css/` count moves to
  17,110 pass and 15,959 fail; the global count moves to 33,117 pass and 26,338
  fail.

- Border values parsing (2026-12-26): `border-clip`, the side radius
  shorthands, `border-shape` and the `box-shadow-*` longhands parse, validate
  and compute. All recorded `css/css-borders/tentative/parsing` files pass; the
  `css/` count moves to 17,102 pass and 15,967 fail; the global count moves to
  33,109 pass and 26,346 fail.

- Animation and transition parsing (2026-12-26): `animation` and
  `transition` shorthands expand and serialize their longhands. Animation
  longhands validate, canonicalize and compute times, names, iteration counts,
  range offsets and easing functions. Keyframes rule names, keyframe selectors
  and allowed keyframe declarations validate. `transition-property`,
  `transition-behavior` and `@starting-style` parse. All recorded
  `css/css-animations/parsing` and `css/css-transitions/parsing` files pass;
  the `css/` count moves to 17,071 pass and 15,998 fail; the global count moves
  to 33,078 pass and 26,377 fail.

- Page rules follow-up (2026-12-26): `CSSPageRule` exposes `insertRule` and
  `deleteRule` for margin rules, page selectors canonicalize and reject invalid
  names, `selectorText` ignores invalid assignments, and page/margin rule
  styles expand and remove the `margin` shorthand. `page-orientation` validates
  as an `@page` descriptor only, and `size` accepts orientation-first forms.
  The remaining seven `css/css-page` files pass: `cssom/margin-002.html`,
  `cssom/margin-003.html`, `cssom/page-002.html`,
  `page-orientation.tentative.html`, `page-rule-declarations-000.html`,
  `page-rule-declarations-003.html` and `page-rule-declarations-004.html`. The
  `css/` count moves to 16,912 pass and 16,157 fail; the global count moves to
  32,919 pass and 26,536 fail.

- Box parsing (2026-12-26): `margin` and `padding` are shorthands that expand
  and collapse their four longhands, validate lengths, percentages and `auto`,
  and serialize through styles and computed values. Margin and padding
  percentages and `calc()` resolve against the containing block width. The
  `margin-trim` property parses, computes and serializes `none`, `block`,
  `block-start` and `block-end`. `overflow-x` and `overflow-y` validate their
  keyword grammar. All 12 recorded `css/css-box/parsing` files pass. The
  `css/` count moves to 16,924 pass and 16,145 fail; the global count moves to
  32,931 pass and 26,524 fail.

- Contain parsing (2026-12-26): `contain` validates `none`, `strict`, `content`
  and the `size` or `inline-size`, `layout`, `style`, `paint` keyword set,
  rejects duplicates and mixed single keywords, serializes in canonical order,
  computes `layout style paint` to `content` and `size layout style paint` to
  `strict`, and is no longer inherited. All four `css/css-contain/parsing`
  files pass. The `css/` count moves to 16,928 pass and 16,141 fail; the global
  count moves to 32,935 pass and 26,520 fail.

- Display parsing (2026-12-26): `display` validates the multi-keyword grammar
  with `block`, `inline`, `run-in`, `flow`, `flow-root`, `table`, `flex`,
  `grid`, `grid-lanes`, `ruby`, `list-item`, internal table and ruby values,
  legacy values and box values. It serializes canonical single and pair forms,
  computes `content` and `strict` style equivalences, and blockifies values
  under absolute or fixed position and left or right float. `CSS.supports`
  delegates display checks to the style parser. All five
  `css/css-display/parsing` files pass. The `css/` count moves to 16,933 pass and
  16,136 fail; the global count moves to 32,940 pass and 26,515 fail.

- Ruby parsing (2026-12-26): `ruby-align`, `ruby-merge`, `ruby-overhang` and
  `ruby-position` are recognized properties with keyword validation and initial
  values. `ruby-overhang: none` canonicalizes to `spaces`. All four listed
  `css/css-ruby/parsing` files pass. The `css/` count moves to 16,937 pass and
  16,132 fail; the global count moves to 32,944 pass and 26,511 fail.

- Shapes parsing (2026-12-26): `shape-outside` accepts boxes, basic shapes,
  `path()` and `shape()` with validation and canonical serialization.
  `shape-image-threshold` accepts numbers and percentages with computed
  clamping. All recorded `css/css-shapes/parsing` files pass. The `css/` count
  moves to 16,947 pass and 16,122 fail; the global count moves to 32,954 pass
  and 26,501 fail.

- Scroll initial target parsing (2026-12-26): `scroll-initial-target`
  accepts `none` and `nearest`, with computed support. All recorded
  `css/css-scroll-snap/scroll-initial-target/parsing` files pass. The `css/`
  count moves to 17,025 pass and 16,044 fail; the global count moves to 33,032
  pass and 26,423 fail.

- Scroll anchoring parsing (2026-12-26): `overflow-anchor` accepts `auto` and
  `none`, with computed support. All recorded
  `css/css-scroll-anchoring/parsing` files pass. The `css/` count moves to
  17,023 pass and 16,046 fail; the global count moves to 33,030 pass and 26,425
  fail.

- Break parsing (2026-12-26): the `css/css-break/parsing` files now pass,
  including computed `orphans` and `widows` math. The `css/` count moves to
  17,021 pass and 16,048 fail; the global count moves to 33,028 pass and 26,427
  fail.

- Paint API parsing (2026-12-26): `background-image` accepts `paint()`
  functions with canonical name whitespace and closes a missing parenthesis. All
  recorded `css/css-paint-api/parsing` files pass. The `css/` count moves to
  17,019 pass and 16,050 fail; the global count moves to 33,026 pass and 26,429
  fail.

- Content visibility parsing (2026-12-26): `content-visibility` accepts
  `visible`, `auto` and `hidden` and rejects other values. All recorded
  `css/css-contain/content-visibility/parsing` files pass. The `css/` count
  moves to 17,018 pass and 16,051 fail; the global count moves to 33,025 pass
  and 26,430 fail.

- Scroll snap parsing (2026-12-26): `scroll-margin` and `scroll-padding`
  longhands, logical longhands and shorthands accept the CSS Scroll Snap
  grammar with computed math and clamping. `scroll-snap-type`,
  `scroll-snap-align` and `scroll-snap-stop` parse and serialize their
  canonical forms. All recorded `css/css-scroll-snap/parsing` files pass. The
  `css/` count moves to 17,017 pass and 16,052 fail; the global count moves to
  33,024 pass and 26,431 fail.

- Inline parsing (2026-12-26): `alignment-baseline`, `baseline-shift` and
  `dominant-baseline` use the CSS inline grammar. `vertical-align` parses the
  CSS Inline 3 shorthand with canonical subproperty ordering. `line-height`
  computes math functions with font-size and container-query units. All
  recorded `css/css-inline/parsing` files pass. The `css/` count moves to
  16,958 pass and 16,111 fail; the global count moves to 32,965 pass and 26,490
  fail.

- Sizing parsing (2026-12-26): `size`, `min-size` and `max-size` are
  shorthands of the physical width and height pairs, with single-value
  serialization when both dimensions match. `stretch()` accepts a
  non-negative length-percentage in the twelve sizing properties. Computed
  `min-width`, `min-height`, `max-width` and `max-height` resolve lengths and
  clamp negative results to zero. All recorded `css/css-sizing/parsing` files
  pass. The `css/` count moves to 16,973 pass and 16,096 fail; the global
  count moves to 32,980 pass and 26,475 fail.

- Masking parsing (2026-12-26): `clip` and `clip-path` accept basic shapes,
  `shape()`, `path()`, `xywh()`, `rect()`, geometry boxes, computed math and
  canonical rounding. The mask longhands, gradient computed values, the `mask`
  shorthand and its resets, and `mask-type` use the CSS Masking grammar. All
  recorded `css/css-masking/parsing` files pass. The `css/` count moves to
  16,995 pass and 16,074 fail; the global count moves to 33,002 pass and 26,453
  fail.

- Navigation parsing (2026-12-26): `@location` accepts dashed-ident names and
  canonical descriptors, `@navigation` accepts `at`, `from`, `between` and
  `or` location conditions, and `:link-to()` accepts location arguments.
  Invalid rules and selectors are dropped or rejected. All recorded
  `css/css-navigation/tentative/parsing` files pass. The `css/` count moves to
  17,118 pass and 15,951 fail; the global count moves to 33,125 pass and 26,330
  fail.

- Compositing parsing (2026-12-26): `background-blend-mode` accepts the
  `<blend-mode>#` grammar, normalizes case and spacing, rejects invalid values,
  and computes as specified without truncating the list. The `isolation` and
  `mix-blend-mode` parsing files also pass. All recorded
  `css/compositing/parsing` files pass. The `css/` count moves to 17,121 pass
  and 15,948 fail; the global count moves to 33,128 pass and 26,327 fail.

- CSSOM View parsing (2026-12-26): `scroll-behavior` accepts `auto` and
  `smooth`, rejects other values and computes as specified. All recorded
  `css/cssom-view/parsing` files pass. The `css/` count moves to 17,123 pass
  and 15,946 fail; the global count moves to 33,130 pass and 26,325 fail.

- Text-shadow parsing (2026-12-26): `text-shadow` accepts `none` and comma
  lists of optional colors with two or three lengths. Blur lengths reject
  negatives and percentages. Computed values resolve colors and lengths and
  include the default zero blur. All recorded
  `css/css-text-decor/text-shadow/parsing` files pass. The `css/` count moves
  to 17,126 pass and 15,943 fail; the global count moves to 33,133 pass and
  26,322 fail.

- Aspect-ratio parsing (2026-12-26): `aspect-ratio` accepts `auto` and
  `<number> [ / <number> ]?` values, supports `auto` with a ratio, adds the
  default `1` denominator and rejects invalid values. All recorded
  `css/css-sizing/aspect-ratio/parsing` files pass. The `css/` count moves to
  17,129 pass and 15,940 fail; the global count moves to 33,136 pass and 26,319
  fail.

- Tables parsing (2026-12-26): `border-spacing` accepts one or two non-negative
  lengths, accepts `calc()` expressions, rejects percentages and unitless
  non-zero numbers, and computes absolute lengths with shortest
  serialization. All recorded `css/css-tables/parsing` files pass. The `css/`
  count moves to 17,132 pass and 15,937 fail; the global count moves to 33,139
  pass and 26,316 fail.

- Contain-intrinsic-size parsing (2026-12-26): `contain-intrinsic-size` and
  its width, height, inline-size and block-size longhands accept `none`,
  non-negative lengths and optional `auto` prefixes, collapse equal pairs and
  compute absolute lengths. All recorded
  `css/css-sizing/contain-intrinsic-size/parsing` files pass. The `css/` count
  moves to 17,135 pass and 15,934 fail; the global count moves to 33,142 pass
  and 26,313 fail.

- Form pseudo-element parsing (2026-12-26): `::picker(select)` now accepts only `select` as its argument, canonicalizes it to lowercase and allows a following pseudo-element. `::checkmark` and `::picker-icon` also parse as form pseudo-elements. All recorded `css/css-forms/parsing` files pass. The `css/` count moves to 17,187 pass and 15,882 fail; the global count moves to 33,194 pass and 26,261 fail.

- Responsive iframe parsing (2026-12-26): `frame-sizing` accepts `auto` and the `content-width`, `content-height`, `content-inline-size` and `content-block-size` keywords. All recorded `css/css-sizing/responsive-iframe/parsing` files pass. The `css/` count moves to 17,197 pass and 15,872 fail; the global count moves to 33,204 pass and 26,251 fail.

- Pseudo-element parsing (2026-12-27): added `::search-text`, `::file-selector-button` state pseudo-classes, `::before::marker` / `::after::marker`, and `::marker` computed styles for matching rules. Fixed `animation` shorthand expansion of `infinite` and CSSOM rule invalidation of computed caches. Four of five `css/css-pseudo/parsing` files pass. The remaining file needs animation and transition playback on `::marker`. The `css/` count moves to 17,388 pass and 15,779 fail; the global count moves to 33,395 pass and 26,158 fail.

- Grid-lanes subgrid parsing (2026-12-27): added `subgrid` parsing, `auto-fill` line-name expansion, and the `grid-lanes` axis rule that sets the standalone axis to `none`. Both `grid-subgridded-to-grid-lanes` computed-value files pass. The `css/` count moves to 17,416 pass and 15,751 fail; the global count moves to 33,423 pass and 26,130 fail.

- Grid-lanes parsing (2026-12-27): added `fit-tolerance`, `grid-lanes-direction`, `grid-lanes-pack` and the `grid-lanes` shorthand. Added computed values, track `calc()` normalization and shorthand serialization. All 15 testharness files in `css/css-grid/grid-lanes/tentative/parsing` pass. The `css/` count moves to 17,543 pass and 15,624 fail; the global count moves to 33,550 pass and 26,003 fail.

- HDR color parsing (2026-12-27): added `color()` support for `rec2100-pq`, `rec2100-hlg` and `rec2100-linear`, with percentage normalization, `none`, alpha clamping, and math evaluation for specified and computed values. All `css/css-color-hdr/parsing` files pass. The `css/` count moves to 17,806 pass and 15,361 fail; the global count moves to 33,813 pass and 25,740 fail.

- Position parsing (2026-12-27): added `position` keyword validation, logical inset longhands and `inset-block` / `inset-inline` shorthands. Computed pure-length offset math now resolves to pixels. All `css/css-position/parsing` files pass. The `css/` count moves to 17,916 pass and 15,251 fail; the global count moves to 33,923 pass and 25,630 fail.

- Multi-column parsing (2026-12-27): added `column-fill` validation, the `column-rule` and `columns` shorthands, `column-height`, column width math, `::column` computed style, and `::before::column` / `::column::scroll-marker` selectors. All `css/css-multicol/parsing` files pass. The `css/` count moves to 18,016 pass and 15,151 fail; the global count moves to 34,023 pass and 25,530 fail.

- Text decoration parsing (2026-12-27): added the `text-decoration` and `text-emphasis` shorthands, canonical line ordering, `text-decoration-inset`, emphasis style and position values, skip-spaces, and `text-underline-position`. All `css/css-text-decor/parsing` files pass. The `css/` count moves to 18,161 pass and 15,006 fail; the global count moves to 34,168 pass and 25,385 fail.

- Anchor positioning parsing (2026-12-27): added the `position-try` shorthand and parsing/computed serialization for `anchor-scope`, `position-try-order`, `position-try-fallbacks` and `position-visibility`, with canonical keyword ordering and fallback component serialization. All `css/css-anchor-position/parsing` files pass. The `css/` count moves to 18,266 pass and 14,901 fail; the global count moves to 34,273 pass and 25,280 fail.

- UI parsing (2026-12-27): added user-interface parsing and computed serialization for caret and outline colors, outline width and offset, cursor images, the `outline` shorthand, `field-sizing`, `interactivity` and `resize` keywords, and the `-webkit-appearance` alias. Added `interactivity` to the discrete transition candidates and fixed transition shorthand tokenization for function values. All 39 `css/css-ui/parsing` files pass. The `css/` count moves to 18,397 pass and 14,770 fail; the global count moves to 34,404 pass and 25,149 fail.

- Images parsing (2026-12-27): added `image-orientation` keywords and its initial value, `image-rendering: crisp-edges`, the `object-fit` two-keyword grammar with canonical `scale-down`, the `image-resolution` grammar with canonical component order, and `object-position` `<position>` parsing and computed two-value serialization. Added gradient parsing and computed serialization for color interpolation methods, positions, color stops, `color-mix()` stops and `calc()` angle-percentage positions. Added `image()` support in image properties and computed color serialization. All 26 `css/css-images/parsing` files pass. The `css/` count moves to 18,418 pass and 14,749 fail; the global count moves to 34,425 pass and 25,128 fail.

- Gap decorations parsing (2026-12-27): added repeat lists for gap rule width, style and color, computed serialization for gap rule lists and colors (`color-mix()` and relative colors), `rule-break`, `rule-visibility-items`, `rule-overlap`, the `rule-inset` longhands and the `rule`, `row-rule`, `rule-width`, `rule-style`, `rule-color`, `rule-break`, `rule-visibility-items` and `rule-inset` shorthands. Computed style shorthand serialization now uses computed longhands. All 49 testharness files in `css/css-gaps/parsing` pass. The `css/` count moves to 18,458 pass and 14,709 fail; the global count moves to 34,465 pass and 25,088 fail.

- Logical properties parsing (2026-12-27): added logical margin, padding, border color, style, width, inset and size longhands and their block/inline shorthands, logical values in computed style, border width zero-collapse when the border style is none or hidden, and logical size computed resolution. All 54 testharness files in `css/css-logical/parsing` pass. The `css/` count moves to 18,490 pass and 14,677 fail; the global count moves to 34,497 pass and 25,056 fail.

- Borders parsing (2026-12-27): added physical border side shorthands, border-width/style/color shorthands, border-radius shorthand and corner longhands with computed radius resolution, border-image longhands and shorthand with canonical reset/default serialization, computed border colors and border-image source/slice/width/outset values, and the -webkit-border-radius aliases. Gradient angle conversion now rounds to six significant digits. All 38 files (441 tests) in `css/css-borders/parsing` pass. The `css/` count moves to 18,517 pass and 14,650 fail; the global count moves to 34,524 pass and 25,029 fail.

- Backgrounds parsing (2026-12-27): implemented `background` and `background-position` shorthands, `background-position-x`/`y`, background image layers, size, repeat, attachment, origin, clip, color and `box-shadow` parsing and computed serialization; fixed gradient and image functions for single-stop gradients, radial defaults, `cross-fade()`, `light-dark()` and `image-set()`. All 38 files (683 tests) in `css/css-backgrounds/parsing` pass.

- Text parsing (2026-12-27): added `hanging-punctuation`, `hyphenate-character`, `hyphenate-limit-chars`, `hyphenate-limit-lines`, `hyphens`, `line-break`, `text-align`, `text-align-all`, `text-align-last`, `text-autospace`, `text-autospace-size`, `text-fit`, `text-group-align`, `text-indent` keywords, `text-justify`, `text-spacing`, `text-spacing-trim`, `text-transform` ordering, `text-wrap` with `text-wrap-mode`/`text-wrap-style`, `white-space` with `white-space-collapse`/`white-space-trim`, `word-space-transform` and `wrap-inside`, with their computed values. All 99 files (912 tests) in `css/css-text/parsing` pass. The `css/` count moves to 18,606 pass and 14,561 fail; the global count moves to 34,613 pass and 24,940 fail.

- Fonts parsing (2026-12-27): added CSS Fonts parsing and computed serialization for font families, sizes, weights, widths/stretch, styles, variants, features, variations, palette values, font shorthand and `@font-face` / `@font-palette-values` descriptors, plus CSSOM rules and `<font size>` presentational hints. All 88 files (1,831 tests) in `css/css-fonts/parsing` pass. The `css/` count moves to 20,082 pass and 13,085 fail; the global count moves to 36,089 pass and 23,464 fail.

- Overflow parsing (2026-12-28): added CSS Overflow parsing and computed serialization for `overflow`, `overflow-clip-margin`, `text-overflow`, `block-ellipsis`, `max-lines`, `continue`, `scrollbar-gutter`, `scroll-axis-lock`, `scroll-target-group`, `scroll-marker-group`, `line-clamp` and `-webkit-line-clamp` shorthands, legacy `-webkit-box` display values and `::scroll-button()` selectors with writing-mode-aware computed style lookup. All 36 files (397 tests) in `css/css-overflow/parsing` pass. The `css/` count moves to 20,381 pass and 12,800 fail; the global count moves to 36,388 pass and 23,179 fail.
- Transforms parsing (2026-12-28): added `backface-visibility`, `perspective`, `perspective-origin`, `transform-origin`, `rotate`, `scale`, `transform` and the `-webkit-transform` / `-webkit-perspective` aliases, transform function parsing, position origins and computed 3D matrices. All 30 files (407 tests) in `css/css-transforms/parsing` pass.
- CSS Syntax and Easing (2026-12-28): fixed at-rules inside `@font-face` descriptor lists, non-ASCII ident code points for `animation-name`, `linear()` and `steps()` math parsing and computed serialization, `cubic-bezier()` math clamping, keyframe easing across Web Animations, `var()` substitution and `calc()` time values in CSS animations, and timing-function extrapolation. All `css/css-easing` and `css/css-syntax` testharness files pass. The `css/` count moves to 20,728 pass and 12,453 fail; the global count moves to 36,735 pass and 22,832 fail.
- Logical properties and counters (2026-12-28): added logical initial values and border radii, logical-to-physical computed mapping, logical computed-style enumeration, `revert` inheritance for `writing-mode`, CSSOM `cssText` declaration validation, container units inside counter `calc()` and CSSOM-inserted `@keyframes` discovery. Four `css/css-logical` files and three `css/css-lists/parsing` counter files pass. The `css/` count moves to 20,735 pass and 12,446 fail; the global count moves to 36,742 pass and 22,825 fail.
- Logical, list and content follow-up (2026-12-28): generalized pending shorthand substitution for `var()`/`env()`/`attr()`, added `:host(...) descendant` shadow matching, list-marker aware margin collapse, tree-scope keyword list-style transitions and pseudo-element CSS animations. Six more testharness files pass; `css/` moves to 20,741 pass and 12,440 fail, global to 36,748 pass and 22,819 fail.
- Logical box computed values and list tree scopes (2026-12-28): made logical and physical box values share computed values with cascade order and `!important`, corrected `horizontal-bt` and `sideways-lr` mappings, resolved logical border widths from their mapped physical style, mapped physical sizing values back to logical sizes, and added tree-scope provenance for custom-ident `list-style-type` transitions with shadow-root transition flushing and transition entries in `getAnimations()`. All nine `css/css-logical/logical-box-*` files and `css/css-lists/list-style-type-transition-tree-scope-custom-ident.html` pass. The `css/` count moves to 20,751 pass and 12,430 fail; the global count moves to 36,758 pass and 22,809 fail. The four `logicalprops-*-size*.html` layout files still do not finish in the local harness because a page with an inline sibling before a block hangs in layout; the same hang occurs with the previous logical-values code.
- Pseudo-elements marker animations (2026-12-28): `::marker` keeps its `white-space` longhands, applies pseudo-element keyframe values, interpolates `font-stretch`, shadows and quoted `content` strings, and samples `::marker` transitions. `css/css-pseudo/parsing/marker-supported-properties.html` and `marker-supported-properties-in-animation.html` pass. The `css/` count moves to 20,752 pass and 12,429 fail; the global count moves to 36,759 pass and 22,808 fail.
- Scrollbar properties (2026-12-28): `scrollbar-width` validates its keywords, and `scrollbar-color` parses, inherits and computes two colors with `currentcolor` resolution. The `css/css-scrollbars/inheritance.html`, `scrollbar-color-parsing.html` and `scrollbar-width-parsing.html` files pass. The `css/` count moves to 20,859 pass and 12,322 fail; the global count moves to 36,866 pass and 22,701 fail.
- Base appearance UA styles (2026-12-28): added CSS Forms base appearance defaults for controls and `::file-selector-button` / `::picker(select)`, fixed control cursors, inherited `text-rendering`, and fixed selector-list parsing after a pseudo-element. Four `css/css-forms` files pass. The `css/` count moves to 20,863 pass and 12,318 fail; the global count moves to 36,870 pass and 22,697 fail.
- Checkmark pseudo-element animations (2026-12-28): `Element.animate` stores `pseudoElement`, and computed style resolves `::checkmark` with animated color values. Two `css/css-forms` files pass; all `css/css-forms` testharness files now pass. The `css/` count moves to 20,865 pass and 12,316 fail; the global count moves to 36,872 pass and 22,695 fail.

- Shared computed-style and transition performance (2026-12-28): transition baseline reads batch computed items per flush, `readBase` bypasses the public `getComputedStyle` path, elements without animations reuse one computed-style cache key across animation-skip flags, and stylesheet animation lookup skips stylesheets without animation declarations. `link-parameters-no-interpolation.html` passes all 42 tests in about 1 s and all 9 `css/css-link-params` files pass; `text-size-adjust-interpolation.html` now completes in about 12.7 s (184 of 196 tests pass, leaving 12 value-discrete transition failures for keyword starts). The `css/` count moves to 20,873 pass and 12,308 fail; the global count moves to 36,880 pass and 22,687 fail.
- Text-size-adjust keyword transitions (2026-12-28): transitions on `text-size-adjust` start only when both endpoints are percentages; keyword-to-percentage changes are discrete and need `transition-behavior: allow-discrete`, while percentage interpolation still runs. `text-size-adjust-interpolation.html` passes all 196 tests, so all 5 recorded `css/css-size-adjust` files pass. The `css/` count moves to 20,874 pass and 12,307 fail; the global count moves to 36,881 pass and 22,686 fail.
- Logical block and inline size layout (2026-12-28): table cells ignore minimum and maximum constraints on their block axis while keeping inline-axis constraints, and blocks with an automatic block size in a vertical writing mode shrink to fit their content. All four `css/css-logical/logicalprops-*-size*.html` files pass all 8 tests. The `css/` count moves to 20,878 pass and 12,303 fail; the global count moves to 36,885 pass and 22,682 fail.
- Logical animation shorthands (2026-12-28): logical margin and padding shorthands expand to their longhands in transitions and Web Animations keyframes, `float` and `caption-side` transitions are discrete, and `initial` keyframes resolve to computed initial values. All seven `css/css-logical/animations` files pass all their tests. The `css/` count moves to 20,885 pass and 12,296 fail; the global count moves to 36,892 pass and 22,675 fail.
- Logical animation transitions and Web Animations (2026-12-28): logical and physical cascade order now respects declaration order, active transitions remap across writing-mode and direction changes and retarget from the sampled value, animation logical context is tracked, and finished forwards-fill animations clamp to the end keyframe. `css/css-logical/animation-001.html` through `animation-004.html` pass all 56 tests. The `css/` count moves to 20,889 pass and 12,292 fail; the global count moves to 36,896 pass and 22,671 fail.
