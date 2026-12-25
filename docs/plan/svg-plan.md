# The SVG work plan

Reftests run only in CI, never locally.

This plan continues the SVG work with one person, one step at a time, without
agents. Each step changes one behavior, runs the cases that cover it, and
updates the record. The rules of [`07-testing.md`](../07-testing.md) (§16) apply:
the suite is the test, no case is edited, and the numbers come from a run.
The speed rules and the remaining work to 100 % of the scored files
are in the continuation sections at the end of this plan.

## Where SVG stands

From the `svg/` runs of 2026-12-22 at pin `3d7a5a5`; the totals live in the record (`conformance/README.md`, `svg/` row). The 844 non-reftest files take
their state from `zip-wpt-harness` and `tests/zip-expectations/wpt.svg.expectations`:
827 pass, 15 fail, 2 skip. The 743 reftests take their state from
`zip-wpt-reftest --filter svg` and
`tests/zip-expectations/wpt.svg-reftest.expectations`: 498 pass, 91 fail,
154 skip.

- The `svg/animations` reftest cluster now passes. The realm sends its SMIL
  animated presentation values to layout before it closes, an SVG image with a
  temporal media fragment is paused at that time in a small realm, and a
  simple `<set>` active at time zero covers external resources copied into a
  `<use>` tree. `svg/painting` gained calculated dash arrays, inherited
  `currentColor` for inline SVG and dash arrays that follow a viewBox change.

- The reftests now run in their own runner and own expectation file. The
  harness still writes a `skip` line for each reftest because it does not
  compare pixels; that line is not their final state, as for `mathml/`.
- `wpt.svg.expectations` also lists out-of-scope skipped support and reference
  files (`-ref.svg`, `resources/`, manual `.svg` files under `svg/import`).
  They need no work.
- The 154 reftest skips: 95 both pages paint the same color, 26 a page runs
  a script, 11 `<iframe>`, 8 `url()`, 4 `<object>`, 5 templated HTTPS
  resources, 2 `<embed>`, 2 `<canvas>`, 1 missing reference.
- Phase 1, stylesheet links: done. The reftest runner now inlines local
  stylesheets of SVG documents too, including `h:link` and `html:link` prefixed
  elements, with the CSS wrapped in CDATA. All 24 stylesheet skips reached the
  comparison: 7 pass, 8 fail, 9 become blank/blank skips (text pages that paint
  nothing yet).
- Phase 1, SVG text: done for Ahem text. `zip-layout/src/svg/walker/text.rs`
  paints each Ahem glyph as a filled square with the text `fill`, so `text`,
  `tspan` and `textPath` now render with `x`/`y`/`dx`/`dy` lists,
  `text-anchor`, `textLength`, `lengthAdjust`, `dominant-baseline`,
  `font-size`, `font-size-adjust`, `letter-spacing`, `word-spacing` and
  vertical writing modes, `::first-letter` rules, group opacity of nested
  text containers, and `auto` radii on referenced ellipses. Other fonts stay
  unpainted. Result: 8 failures and 10 skips now pass, and the 3 skips that
  became measurable failures (`ellipse-auto-rx-textpath.html`,
  `first-letter.svg`, `opacity.svg`) now pass too.
- Phase 1, SVG `<image>`: done for static images. `zip-layout/src/svg/walker/image.rs`
  emits the image rectangle with `x`/`y`/`width`/`height`, `preserveAspectRatio`
  and the `href` URL; `zip-paint` blits the decoded resource and `zip-engine`
  loads `<image>` hrefs, decodes SVG images at their painted size with the
  element's `preserveAspectRatio`, and data URLs drop their fragment before
  decoding. Result: 9 skips and 8 failures now pass, including HTML `img` cases
  with SVG preserveAspectRatio.
- Phase 1, scripts in SVG: done for SVG documents. The reftest script runner
  parses XML SVG documents with `parse_xml`, and SVG pages with scripts no
  longer return early. Result: 17 skips now pass and 7 skips became measurable
  failures; 26 script skips remain, mostly waiting for resource `load` events
  or missing SVG interfaces.
- The 95 blank/blank skips split into honest blanks by design (zero radius,
  zero width or height, zero `viewBox`, `display:none`) and pages that need a
  missing paint feature (SVG text, patterns, masks, foreignObject, `use`
  transitions). None can pass until that feature lands.
- Harness timer fix (2026-12-22): the 15 `svg/animations` files that ended
  with `1 tests never finished` and the two files that reached the 300 s limit
  (`pointer-events-fill-stroke-hittest.html`, `stroke-dasharray-composition.html`)
  now pass. `zip-wpt-harness` counted a run of zero-delay timers as stall turns,
  so the ten second testharness timeout fired while a test still chained
  zero-delay steps (`step_timeout(..., 0)` in the animation tests). The loop now
  counts a zero-delay timer that ran as progress and caps a busy zero-delay
  timer at 1,000 turns. `correct-events-for-short-animations-with-syncbases.html`
  also passes. The recorded harness run has 827 passed, 16 failed and 863 skipped
  rows, 16 failed case files in the record plus `idlharness.window.js`, which
  is outside the test-file scope.

What exists today:

- The XML parser in `zip-dom` (through the `dom-tree` brick) reads `.svg`
  documents into the SVG namespace; the harness loads them as XML documents.
  Inline scripts in the SVG namespace run during XML parsing.
- `zip-js/src/svg/` holds the SVG element interfaces, value types, animated
  wrappers, list interfaces, reflected attributes, path data, path length,
  shape geometry, `getBBox`, `getCTM`/`getScreenCTM`, hit testing and the
  text-metrics geometry scripts. `zip-js/src/smil/` holds the SMIL timeline,
  `set`/`animate`/`animateTransform`/`animateMotion`, syncbase, events and
  animated values.
- SVG CSS parsing and computed values live in `zip-js/src/style/`
  (`SVG_DEFS`): geometry, paint, stroke, marker, text and interaction
  properties, presentation attributes and `getComputedStyle` over the
  cascade. `zip-style` still has no SVG property table.
- `zip-layout/src/svg/` lays out a root `.svg` document into paint shapes:
  root viewport, `viewBox` with `preserveAspectRatio`, transforms, simple
  style rules, `rect`, `circle`, `ellipse`, `line`, `polyline`, `polygon` and
  flattened `path` data, with fill, stroke and opacity. `zip-paint/src/svg.rs`
  fills with the nonzero winding rule and strokes with flat caps. The XML
  entry point is `Page::from_xml` in `zip-engine`.
- `zip-wpt-reftest` accepts an `svg/` filter, reads `.svg` documents with the
  XML parser and renders them through `Page::from_xml`. Inline `<svg>` inside
  an HTML page is still a skip, and the full `svg/` reftest baseline has not
  moved into that runner yet: `wpt.svg.expectations` still owns those files
  through the harness run.

## The next slices, in order

SVG resource images (`img` and CSS background-image with `.svg` URLs, including
media fragments and fragment directives), markers and marker properties,
`transform-origin`/`transform-box`, nested `<svg>` sizing, viewport units,
`var()` on geometry attributes, CSS `d`/`path-length`, rectangular `clip-path`,
and SVG `color()` spaces are in the layout and paint slices. The recorded
filtered `svg/` reftest run at pin `3d7a5a5` on 2026-12-22 reached 743 case files: 415
passed, 112 failed, 216 skipped.

The two `use` event-handling files in `svg/struct/scripted` and
`svg/painting/animations/stroke-dasharray-composition.html` now pass. A full
run under heavy machine load still had two failures:
`svg/animations/correct-events-for-short-animations-with-syncbases.html` (one
failed test, too many `onend` events) and
`svg/interact/scripted/pointer-events-fill-stroke-hittest.html` (no tests
reported, stopped after 186.7 s). Both are timing-sensitive under contention;
`correct-events-for-short-animations-with-syncbases.html` passes alone when
the machine is quieter. `FILE_TIME_LIMIT` is now 300 seconds. The remaining
skips are the reftests, which need SVG layout and paint slices. Each slice
changes one behavior, runs the filtered case or affected subfolder scope, then
updates the expectation file and the record.

Done in the 2026-12-17 pass: text metrics and character queries (items 1, 2),
textPath (item 3), SMIL integer pairs, additive values, `pathLength` animation
and discrete transitions (item 4), `historical.html`,
`disabled-shapes-not-hit.svg`, SVG scripts (`href` preference, `async` and
`defer`), embedded root focus, anchor fragment base URL and referrer policy,
SMIL events on a paused timeline, the escaped-dots syncbase flake and
`image-crossorigin.sub.html`, `foreignObject` `containing-block.html`, the
outer SVG intrinsic-size and resize files, `text-query-fragments.html`,
`use-script-not-executed.html`, the IDL harness, `historical.html`, shaped text
and bidi, SVG text-path geometry, `use-inline-event-handlers.tentative.html`,
`use-load-error-events.tentative.html`, anchor ping and `rel=noopener`,
dynamic `target`, autofocus, the zero `font-size-adjust` files and the full
`pointer-events-fill-stroke-hittest.html` matrix. The first SVG layout, paint
and reftest slice is also in: root `.svg` documents render basic shapes, and
the `svg/geometry/reftests` shape cases and the two painting fallback cases
pass in filtered reftest runs.

1. **SVG text metrics, simple cases first** (`zip-js/src/svg/`):
   `lengthadjust`, `lengthadjust-char-positions`, `getsubstringlength`,
   `getstartpositionofchar`, `getendpositionofchar`, `getextentofchar`,
   `getextentofchar-zoomed`, `getcharnumatposition`,
   `typographic-character-position-methods`. These need correct character
   selection, `textLength`/`lengthAdjust` scaling, `dx`/`dy`/`rotate` lists and
   zoom-aware coordinates.
2. **SVG shaped text and bidi** (`zip-js/src/svg/`): `getrotationofchar`,
   `text-query-bidi`, `text-query-fragments`, `text-query-ligature-dx`,
   `shaped-text-metrics`, `shaped-text-metrics-bidi`. These need font shaping
   data (ligatures, advances) and bidi runs. Start with the character-position
   queries that fail on the offset of a rotated or positioned glyph, then the
   bidi run order, then ligature clusters.
3. **textPath** (`zip-js/src/svg/`): `textpath-href-basic-shape-transform`,
   `textpath-path-attr-smil`, `textpath-pathlength-zero-startoffset`,
   `textpath-textlength-text-anchor-002/003`, `getcharnumatposition-slr`.
   They need text laid out on a referenced path or basic shape, path `d` and
   `pathLength` animation, and `textLength` with `text-anchor` along the path.
4. **SMIL and paint-expression leftovers**: `svg/animations`
   (`additive-type-by-animation`, `animate-pathLength`,
   `svginteger-animation-2`) and `svg/painting`
   (`color-interpolation-animation`, `fill-rule-no-interpolation`,
   `paint-stroke`). Additive values for paint, enum, integer and pathLength,
   animated `d`/`pathLength`, and no interpolation for discrete properties.
5. **`use` instances, events and shadow content** (`zip-js`):
   `svg/struct/scripted` (`use-event-handler-no-loss-of-events`,
   `use-event-listener-no-loss-of-events`, `use-inline-event-handlers`,
   `use-load-error-events`, `autofocus-attribute`), plus
   `svg/shapes/scripted/disabled-shapes-not-hit.svg`,
   `svg/historical.html` (6 of 68 checks) and `svg/idlharness.window.js`.
   These need a real `use` instance tree (events, inline handlers, scripts not
   run in the shadow tree), load-error events for missing references, focus on
   autofocus, and the remaining historical attributes and interfaces.
6. **SVG scripts and navigation** (`zip-js`, `zip-engine`):
   `svg/interact/scripted` (`async-01.svg`, `defer-01.svg`,
   `embedded-document-root-focus.html`) and `svg/linking/scripted`
   (`a-href-fragment-with-base`, `a-referrerpolicy-navigation`,
   `a.ping-functionality`, `a.rel-noopener-policy`,
   `a.rel-noreferrer-policy`, `a.target-dynamic-update`,
   `href-animate-element`, `href-mpath-element`,
   `href-script-element-markup`). These need `async`/`defer` script ordering
   in SVG documents, fragment navigation with `<base>`, and navigation of
   `SVGAElement` (target, `rel`, ping, referrer policy, `href` on animation
   elements).
7. **SVG layout, paint and the reftests** (`zip-layout`, `zip-paint`,
   `zip-wpt-reftest`): the 748 skips. Build it in slices, as
   [`first-paint-plan.md`](first-paint-plan.md) does for CSS:
   1. layout boxes for root `.svg` documents and inline `<svg>` elements,
      with default viewport, `width`/`height`, `viewBox` and transforms;
   2. painting for `rect`, `circle`, `ellipse`, `line`, `polyline`, `polygon`
      and `path`, with fill, stroke, caps/joins, dash, opacity, `transform`
      and `paint-order`;
   3. `zip-wpt-reftest` SVG scope: read `.svg` documents with the XML parser,
      accept `svg/` cases, and stop skipping a page with an inline `<svg>`
      once the paint slice can draw it;
   4. then the reftest groups in order: `svg/shapes`, `svg/painting`,
      `svg/styling`, `svg/struct`, `svg/coordinate-systems`, then `pservers`
      (gradients, patterns), `linking` (`use`, `symbol`), `text` last;
   5. paint servers, markers, `clip-path`, `mask`, filters and `foreignObject`
      stay skips with a reason until their slice.
8. **Layout-dependent testharness files** after slice 7:
   `svg/coordinate-systems/outer-svg-intrinsic-size-002`, `outer-svg-resize-001e/o`
   and `svg/extensibility/foreignObject/containing-block.html`.

The larger parts in step 8 of the step list (fonts, embedded images,
`foreignObject`, filters/masks/clip paths, focus over layout) follow the paint
slice and need their own subsystems first.

## Step 0: agree the baseline

Status: done on 2026-12-22. The `svg/` reftests now belong to
`zip-wpt-reftest --filter svg` and `wpt.svg-reftest.expectations`; the harness
expectation file no longer lists them. Steps 1-3 below stay as the reference
for the next pin change.

1. Settle the working tree. The 2026-12-17 tree has uncommitted changes in
   `docs/plan/html-plan.md`, `tests/tools/wpt-harness/` and the `tests/wpt`
   submodule. Commit or restore them before measuring, so a count belongs to a
   known commit.
2. Run each subfolder scope with `tests/tools/run-subdir.sh SCOPE` and compare
   it alone with `--scope SCOPE --complete`. Take every number from those scope
   runs, then update the record tables of
   [`conformance/README.md`](../conformance/README.md) and the expectation entries
   in the same change.
3. Decide who owns the `svg/` reftests. `zip-wpt-reftest` can now run a
   filtered `svg/` scope and render root `.svg` documents, but the full set is
   still recorded as skips in `wpt.svg.expectations` through the harness run.
   Move that ownership only with recorded reftest scope runs, so the `svg/` row
   and the expectation file keep agreeing on the paths.

```sh
cargo run -p zip-wpt-harness -- svg --out target/wpt.svg.results \
  --details --failures
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.svg.expectations \
  --results target/wpt.svg.results --complete
```

## Step 1: SVG interfaces and value types

Status: done; the IDL harness (`svg/idlharness.window.js`) passes 1,685 of
1,685 tests. This step stays as the reference for the interfaces the cases
name. Work in `zip-js`, in the bindings that already serve DOM nodes.

Progress: the first slice is in `zip-js/src/svg/`. It installs the element
interface constructors and their `instanceof` chain, `ownerSVGElement`,
`SVGSVGElement` factories, `SVGNumber`, `SVGLength`, `SVGAngle`, `SVGRect`,
`SVGPoint`, `SVGMatrix`, `SVGTransform`, the animated wrappers for length,
number, integer, angle, string, boolean, rect, length list, number list,
transform list and preserveAspectRatio, the list interfaces `SVGLengthList`,
`SVGNumberList`, `SVGPointList`, `SVGStringList` and `SVGTransformList`, plus
the reflected length, number, integer, angle, string, boolean, paired number,
length list, number list, point list, string list and transform list
attributes. The passing files include `SVGLength.html`, `SVGPoint.html`,
`SVGMatrix.html`, `SVGRect.html`, `SVGNumber.html`,
`SVGAngle-valueAsString.html`, `SVGAnimatedLength*-values.html`,
`SVGAnimatedNumber*-values.html`, `SVGAnimatedInteger*.html`,
`SVGAnimatedString.html`, `SVGAnimatedRect.html`,
`SVGAnimatedPreserveAspectRatio.html`, `SVGLengthList-*`,
`SVGAnimatedLengthList.html`, `SVGAnimatedNumberList.html`, `SVGList-*`,
`SVGTransformList.*`, `SameObject-identity.html`,
`SVGPointList-error-handling.html`, `svgtransformlist-replaceitem.html`,
`SVGGraphicsElement.getBBox-01/02/03/04/05/06/07/08/09/10`,
`use-with-base-001.html`, `path/error-handling/bounding.svg`,
`ownerSVGElement-01/02` and `script-invalid-script-type.html`. `getBBox`
covers the basic shapes, `points`, path data with tight curve and arc boxes,
container unions, transforms, stroke outlines, markers, clip paths, text
metrics and image intrinsic sizes.

Next in this step: the `SVGAnimatedEnumeration` tables and constants, the
remaining element interfaces and their reflected attributes that the
coordinate-system and list cases use.

Step 4 progress: the path parser, `getPathData`/`setPathData`, `getTotalLength`,
`getPointAtLength`, `getCTM`, `getScreenCTM`, `isPointInFill` and
`isPointInStroke` exist. The passing cases include the path parsing files, the
path length and point-at-length files, the CTM cases, the padding cases,
`getBBox-01..10`, `getPathData-*` and `setPathData-*` files that do not need
animation or CSS `d`, the five hit-testing files and `ellipse-auto-radii.svg`.
`getPathSegmentAtLength`, CSS `d` reflection and the remaining path data
interfaces are still open.

1. Shared value types: `SVGAngle`, `SVGLength`, `SVGNumber`, `SVGRect`,
   `SVGPoint`, `SVGMatrix`, `SVGTransform`, `SVGTransformList`, `SVGLengthList`,
   `SVGNumberList`, `SVGPointList`, `SVGStringList`, and the `SVGAnimated*`
   wrappers. Reflect their attributes, keep `animVal` equal to `baseVal` while
   no animation runs, honor `[SameObject]`, and throw the Web IDL errors and
   value limits the cases assert.
2. Element interfaces and their place in the prototype chain:
   `SVGElement`, `SVGGraphicsElement`, `SVGGeometryElement`, `SVGSVGElement`,
   `SVGPathElement`, the basic shapes, `SVGAElement`, `SVGStyleElement`,
   `SVGImageElement`, `SVGTextContentElement`, `SVGTextPositioningElement`,
   `SVGTextElement`, `SVGTSpanElement`, `SVGUseElement`, `SVGSymbolElement`,
   `SVGDefsElement`, and the paint-server, marker, mask, clip-path and filter
   element interfaces that the `SVGAnimatedEnumeration-*` cases name.
3. Attribute reflection: length, number, angle, boolean, integer, string,
   enumeration and list attributes, the `xlink:href` and `href` pair, and
   `ownerSVGElement`. The `idlharness` file is a checklist, not the first
   target.

Start with `svg/types/SVGElement.ownerSVGElement-01.html`,
`svg/types/SameObject-identity.html`, `scripted/SVGLength.html`,
`SVGPoint.html`, `SVGMatrix.html`, `SVGRect.html` and
`SVGTransform*`. Then run all of `svg/types`.

## Step 2: SVG CSS properties

Status: the property table moved into `zip-js/src/style/` (`SVG_DEFS`) for
parsing, presentation attributes and `getComputedStyle`; `zip-style` still has
no SVG property table. Keep the invalid-value files green when a property is
extended. Work in `zip-js` for now.

1. Geometry properties: `cx`, `cy`, `r`, `rx`, `ry`, `x`, `y`, `width`,
   `height`. They take `<length-percentage>`, while the presentation
   attribute also takes a bare number. Keep percentages in computed values as
   the cases require, and resolve `em`, `calc()` and viewport units.
2. Text properties: `text-anchor`, `inline-size`, `shape-margin`, the
   `text-decoration-*` family, and the historical names that must not parse
   (`dominant-baseline.historical.html`, `glyph-orientation-*`).
3. Painting and interaction properties: `fill`, `fill-opacity`, `fill-rule`,
   `stroke`, `stroke-width`, `stroke-opacity`, `stroke-linecap`,
   `stroke-linejoin`, `stroke-miterlimit`, `stroke-dasharray`,
   `stroke-dashoffset`, `marker`, `marker-start`, `marker-mid`, `marker-end`,
   `paint-order`, `color-interpolation`, `shape-rendering`,
   `image-rendering`, `text-rendering`, `vector-effect`, `pointer-events`,
   `stop-color`, `stop-opacity`.
4. Presentation attributes map to the same properties, and a declaration in a
   style sheet or the `style` attribute wins over the attribute. SVG
   selectors are case-sensitive for element and attribute names.
5. Style elements: `media`, `title` and `type` reflection, dynamic changes,
   and `attributeStyleMap`/`style` on SVG elements.

This covers the `*-valid.svg`, `*-computed.svg`, `inheritance.svg` and
`svg/styling` groups. Keep the invalid-value files green: they assert what
must not parse.

## Step 3: linking, style and embedded reflection

Status: reflection is in; the failures left in `svg/linking/scripted` are
navigation, ping, referrer policy and `rel` behavior (item 6 above). These need
only the interfaces and reflection, not layout.

1. `SVGAElement`: `href`, `hreflang`, `type`, `download`, `ping`,
   `referrerpolicy`, and the hyperlink mixin getters and setters.
2. `SVGStyleElement`: `media`, `title`, `type`, `disabled`.
3. `SVGImageElement`: `crossorigin`, `referrerpolicy`, `fetchpriority`,
   `decoding`, and load-error events where the image loader exists.
4. Script tests: script elements in the SVG namespace, moved or disconnected
   before their end tag, and scripts in a shadow tree.

## Step 4: geometry and layout-independent APIs

Status: items 1 to 5 are in `zip-js/src/svg/` and their cases pass, including
`disabled-shapes-not-hit.svg` and `pointer-events-fill-stroke-hittest.html`
(8,910 checks).

1. Path data parser and serializer for the `d` attribute and the CSS `d`
   property: `getPathData()`, `setPathData()`, `getPathSegmentAtLength()`,
   and the path data interfaces. Start with the empty, missing and malformed
   cases of `svg/path/interfaces`.
2. Path length algorithms: `getTotalLength()` and `getPointAtLength()` on
   paths, lines, polylines, polygons and basic shapes, including the `pathLength`
   attribute and arcs with tiny radii.
3. Bounding boxes and transforms: `getBBox()`, `getCTM()`, `getScreenCTM()`,
   the transform list and `consolidate()`, `viewBox` and
   `preserveAspectRatio`, and `currentTranslate`.
4. Shape geometry: `rx`/`ry` auto values, zero-length shapes, and the
   `svg/shapes` cases.
5. Hit testing: `isPointInFill()`, `isPointInStroke()`,
   `elementFromPoint` and the pointer-events matrix
   (`pointer-events-fill-stroke-hittest.html`, 8,910 checks). This needs the
   laid-out geometry from step 5 and 6, so leave it after them.

## Step 5: SVG text metrics

Status: character and substring metrics exist in `zip-js/src/svg/`. Simple
positioning, `lengthAdjust`, `rotate`, ligatures, `textPath`, shaped text and
bidi pass (`shaped-text-metrics*`, `text-query-bidi`, `text-query-fragments`,
`text-query-ligature-dx`).

1. Character and substring metrics: `getNumberOfChars()`,
   `getComputedTextLength()`, `getSubStringLength()`,
   `getStartPositionOfChar()`, `getEndPositionOfChar()`,
   `getRotationOfChar()`, `getCharNumAtPosition()`, `selectSubString()`.
2. Position attributes `x`, `y`, `dx`, `dy`, `rotate` as lists, `text-anchor`,
   `textLength`, `lengthAdjust`, `tspan` positioning and bidi ordering.
3. The `svg/text/scripted`, `svg/scripted/text-*` and `svg/text/parsing`
   files.

## Step 6: SVG layout, paint and the reftests

Status: the first slice is in. `zip-layout/src/svg/` lays out a root `.svg`
document: the root viewport, `viewBox` with `preserveAspectRatio`, transforms,
geometry attributes and CSS properties including percentages and `calc()`,
simple `<style>` rules, inherited fill and stroke, and `rect`, `circle`,
`ellipse`, `line`, `polyline`, `polygon` and flattened `path` outlines.
`zip-paint/src/svg.rs` fills with the nonzero winding rule and strokes with
flat caps. `Page::from_xml` parses the document, and `zip-wpt-reftest` accepts
an `svg/` filter. The `svg/geometry/reftests` shape cases pass (17 rendered
cases, 0 failed; the four blank `not-rendered-200-ref.svg` pairs stay skips,
the one scripted case stays a skip, and the three inline HTML SVG cases stay
unpainted skips) and the `svg/painting/reftests` fallback cases pass (2 of 2).
Inline `<svg>` layout, inline HTML SVG cases, dash patterns, caps and joins,
markers, paint servers, clipping and masks are not in yet. Take it in small
slices, as [`first-paint-plan.md`](first-paint-plan.md) does for CSS.

1. Layout boxes for root `.svg` documents and inline `<svg>` elements, with
   the default viewport, `width`/`height`, `viewBox` and transforms.
2. Painting for `rect`, `circle`, `ellipse`, `line`, `polyline`, `polygon` and
   `path`, with fill and stroke, stroke widths and caps/joins, opacity and
   `transform`.
3. Extend `zip-wpt-reftest` to accept an SVG scope, read `.svg` documents with
   the XML parser, and stop skipping a page that holds an `<svg>` element. A
   comparison of two blank images stays a skip.
4. Start with simple shape reftests in `svg/painting/reftests`, `svg/shapes`
   and `svg/styling/reftests`, then `svg/pservers/reftests` (gradients and
   patterns), `svg/struct/reftests` and `svg/linking/reftests` (`use` and
   `symbol`), and `svg/text/reftests` last.
5. Paint servers, markers, `clip-path`, `mask`, filters and `foreignObject`
   are later slices; keep them as skips with a reason until a slice handles
   them.

## Step 7: SMIL animations

Status: the timeline, the animation elements, syncbase, events and animated
values exist in `zip-js/src/smil/`. The `svg/animations` files and the three
paint-animation files in `svg/painting` now pass. The list below stays as the
reference for the subsystem.

1. The timeline and clock API: `pauseAnimations()`, `unpauseAnimations()`,
   `animationsPaused()`, `getCurrentTime()`, `setCurrentTime()`,
   `beginElement()`, `endElement()`, `beginElementAt()`, `endElementAt()`,
   and `SVGSVGElement` time methods. This ends most timeouts first.
2. One animation element: `set`, `animate`, `animateTransform`: `attributeName`,
   `from`, `to`, `by`, `values`, `dur`, `begin`, `end`, `repeatCount`,
   `repeatDur`, `fill`, `additive`, `accumulate`, `calcMode`, `keyTimes`,
   `keySplines`.
3. `animVal` and CSS property animation: an animated presentation attribute or
   property must not change the DOM attribute, and computed style must follow
   the animated value.
4. Events and timing: `beginEvent`, `endEvent`, `repeatEvent`, syncbase and
   event bases, `onbegin`/`onend`/`onrepeat`, accessKey as far as the input
   stack allows.
5. `animateMotion` with `mpath` and `rotate`, and path animation.

## Step 8: not in this plan

Status: still out of scope; these need another subsystem first:

- `svg/fonts`: a font stack with glyph metrics and `font-size-adjust`.
- `svg/embedded` image loading, referrer policy, CORS and `fetchpriority`:
  `image-crossorigin.sub.html` passes; the wider image resource stack of
  M4/M5 remains.
- `foreignObject` layout and `svg/extensibility/foreignObject`: HTML layout
  inside SVG; `containing-block.html` passes.
- Filters, masks, clip paths and `svg/render` non-rendered container cases:
  they follow the SVG paint slice.
- Focus and accessKey tests in `svg/interact`: focus navigation over layout.
- The 7 skipped testharness files that need HTTPS, server templating or a
  variant harness: they are records, not work.

## The rhythm of one step, without agents

1. Pick one failing file from `tests/zip-expectations/wpt.svg.expectations`.
   The line gives its failed and timed-out counts.
2. Reproduce it alone:

   ```sh
   cargo run -p zip-wpt-harness -- svg --filter <path-part> \
     --out target/wpt.one.results --details --failures
   ```

3. Read the first failure. It names the missing interface, the throwing script
   or the wrong computed value.
4. Fix the cause in the crate that owns it: `zip-js` for interfaces and
   bindings, `zip-style` for CSS, `zip-dom`/`dom-tree` for XML parsing,
   `zip-layout` and `zip-paint` for geometry and paint. A brick change goes in
   the brick, suite first, and is committed in the brick's repository.
5. Run the filtered file again. Then run all of `svg/`, then compare with the
   expectation file.
6. Write the record in the same change: remove the entries that now pass and
   update the two tables of [`conformance/README.md`](../conformance/README.md)
   from the run. No other page holds a number. For a reftest, also update
   `wpt.svg.expectations` or the reftest expectation file chosen in step 0.
7. Run the workspace checks: `cargo fmt --all -- --check`,
   `cargo clippy --workspace --all-targets -- -D warnings`,
   `cargo test --workspace`, and the checks of any brick touched.
8. Commit with one short message that says why.

---

## Continuation: The svg 100 % continuation plan

The earlier sections of this plan built
the SVG interfaces, the SMIL timeline, the CSS properties, the root `.svg`
layout and paint slice, and the reftest runner. This plan carries the remaining
`svg/` work to 100 % of its scored files. The test rules stay in §16
([`07-testing.md`](../07-testing.md)): the suite is the test, no upstream case
changes, every count comes from a run, and reftests run only in CI.

### Status

Recorded on 2026-12-24 at pin `3d7a5a5`
(`docs/conformance/svg.md`, `tests/zip-expectations/wpt.svg.expectations`,
`tests/zip-expectations/wpt.svg-reftest.expectations`):

- `svg/`: **1,587 scored test files: 1,365 pass, 74 fail, 148 skip,
  0 not run.** 222 files remain (14.0 % of the area).
- Harness (`zip-wpt-harness -- svg`): the last clean baseline is 844 scored
  files — 842 pass, 0 fail, 2 skip. Later CI runs show animation timing
  failures in six scopes; rerun those scopes quiet before moving the record.
  `svg/idlharness.window.js` passes and is outside the test-file score.
- Reftests (`zip-wpt-reftest --filter svg`): the last measured values are 743
  scored files — 523 pass, 74 fail, 146 skip. The 2026-12-24 mask slice
  measured 19 scopes in CI; six scopes did not reach the reftest comparison
  because their harness job failed on animation timing tests.
- The 513 `svg/import/*-manual.svg` files and the other manual or support
  files are outside the score. They stay skips with a reason; the 2 scored
  skips are recorded in `docs/conformance/gaps.md`.

Take every number from a new run before using it. Do not trust this page
after the first commit.

### What 100 % means

- Every scored `svg/` test file passes whole: 1,587 pass, 0 fail, 0 skip.
- A reftest skip with a reason (`both pages paint the same color`, `a page
  runs a script`, `a page holds an element the engine cannot paint: <iframe>`)
  is not a pass. Each skip becomes either a rendered comparison that passes or
  a written limit in `docs/conformance/gaps.md` for something no engine can
  render (for example a manual-only file). The 89 blank/blank skips must be
  triaged into honest blanks versus missing paint.
- No file is made to pass by editing the case or by weakening the comparison.

### Ownership

| Cluster | Crate / tool |
|---|---|
| Hit testing and geometry | `zip-js/src/svg/geometry*.ts` |
| Reftest comparison, resource inlining, skip reasons | `tests/tools/wpt-reftest` |
| Reftest server templates (`{{hosts[alt][]}}`, `https`) | `tests/tools/wpt-reftest` |
| XML / SVG document parsing | `zip-dom`, `third-party/dom-tree` |
| SVG layout, walker, text, filters | `zip-layout/src/svg/` |
| SVG paint, masks, clipping, blending, gradients, patterns | `zip-paint/src/svg*.rs`, `zip-paint/src/filter/svg.rs` |
| Image resources inside SVG (`<image>`, `<img>`, data URLs) | `zip-engine/src/svg_image.rs`, `zip-engine/src/svg_resources.rs` |
| Scripted SVG reftests, load events | `zip-js`, `zip-engine`, `tests/tools/wpt-reftest` |

No `zip-ffi`, `zip-shell` or other brick work is planned. A brick change goes
in the brick, suite first.

### Phase 0 — baseline and triage (do first)

Goal: turn the 261 remaining files into named causes, one line per file.

1. Settle the tree on a branch. Run each `svg/` harness subfolder scope with
   the default worker count; run the `svg/` reftest scopes with
   `gh workflow run ci.yml --ref <branch> -f scopes="svg/shapes"` (use the
   scopes needed). Store the scope results files and take the counts from
   them.
2. Name the 2 scored harness skips and the 2 harness files that fail on
   timing under load (`stroke-dasharray-composition`,
   `correct-events-for-short-animations-with-syncbases` if they appear again).
   Keep a timing-sensitive file out of the work list; it is rerun alone.
3. Triage the 154 reftest skips, grouped by reason:
   - 89 `both pages paint the same color`: render a sample with
     `--fail-causes` and split them into honest blanks (zero size, zero
     radius, `display:none`) and missing-paint cases. Write the feature each
     missing-paint case needs.
   - 24 `a page runs a script`: read the first error or the pending promise of
     each file. Most need one SVG interface or a resource `load` event.
   - 11 `<iframe>`, 8 `<image>`, 4 `<object>`, 2 `<embed>`, 2 `<canvas>`,
     8 `url()`, 5 templated HTTPS resources, 1 missing reference.
4. Append the triage table to this plan. A skip without a named cause is not
   a plan item.
5. Update `docs/conformance/svg.md`, the global row in
   `docs/conformance/README.md` and the expectation files only if the run
   differs from the record.

Gate: the 261 remaining files each have either a cluster id below or an
honest blank reason.

#### Phase 0 triage, 2026-12-24 (static read of the pinned files)

No new run was taken for this table. The files were read and sorted by the
feature they exercise. The CI check is also settled: `tests/tools/run-subdir.sh`
runs `zip-wpt-reftest` when `CI` or `GITHUB_ACTIONS` is set, so the
WPT scope shard for `svg/` owns the `svg/` reftests, both in the complete run
on `main` and in a manual run with `scopes="svg/..."`. No new workflow job is
needed.

The 89 `both pages paint the same color` skips split as follows:

| Class | Files | Action |
|---|---:|---|
| SVG text in a real font | 49 | The SVG text walker paints only when the style names Ahem (`is_ahem` in `zip-layout/src/svg/walker/text.rs`). These pages name no font or a `@font-face` font, so both pages paint white. This covers the `textpath-path-attr-*` group (the walker already reads the `path` attribute), `text-inline-size-*`, `text-multiline-*`, `text-bidi-controls-*`, `text-positioning-list-*` and `tspan-opacity-*`. Needs real font layout for SVG text. |
| Honest blank geometry | 19 | Zero or negative `width`/`height`, zero `r`/`rx`/`ry`, zero `viewBox`, `requiredExtensions=""`, a `var()` that resolves to a bare number (invalid with no unit in an SVG length attribute) or to nothing: `coordinate-systems/viewBox-zero-disables-rendering-*` (5), `geometry/reftests/{circle-006,ellipse-007,rect-005,rect-006}` (4), `shapes/{circle-01,ellipse-04,ellipse-09,rect-05}` (4), `shapes/reftests/disabled-shapes-01`, `struct/reftests/requiredextensions-empty-string`, `styling/css-var-on-length-attributes-{02,04,05}`. Keep the skip with the blank reason. |
| Paint servers | 3 | `pservers/reftests/pattern-{opacity-01,transform-01,viewbox-01}`. Patterns are not painted. |
| `foreignObject` and HTML paint | 5 | `extensibility/foreignObject/{compositing-backface-visibility,filter-repaint,foreign-object-scale-scroll}`, `painting/foreignObject-overflow`, `painting/reftests/display-none-mask`. |
| CSS animations and transitions on `use` | 4 | `styling/use-element-{animations,transitions.tentative,web-animations}` and `styling/invalidation/pct-stroke-dasharray-02`. |
| Single causes | 9 | `embedded/image-embedding-svg-with-near-integral-width`, `layout/svg-with-percent-dimensions-relayout`, `linking/reftests/href-textPath-element`, `linking/reftests/media-fragment-spatial-percent-zero-size`, `painting/reftests/{non-scaling-stroke-text-css-transform,paint-context-004.svg,paint-context-008.svg,paint-order-003.svg,paint-order-text-decorations.svg}`. |

The 24 `a page runs a script` skips and the 19 nested-document skips still need
the per-file error from a CI reftest run; the static read cannot show which
promise or interface fails.

One early work item comes out of this read:

- **Pattern paint** (3 skips): `zip-paint` does not paint `pattern` fills yet;
  the `pattern-*` reftests stay blank until it does.
- `var()` on geometry attributes already works (`resolve_custom_properties`
  in `zip-layout/src/svg/rules.rs`): the test cases 01 and 03 pass, and 02,
  04 and 05 are honest blanks.

### Phase 1 — harness failures (14 files, no layout needed)

These live in `zip-js` and close without the paint work. Work file by file,
one branch per group.

1. **Hit testing (10 files)**: `non-scaling-stroke-ancestor-transform-change-hittest`,
   `svg-pointer-events-bbox`, `svg-root-border-radius`, `svg-small-big-path`,
   `text-hittest-001/002/003`, `disabled-shapes-not-hit`,
   `shapes-clip-path`, `stroke-dashes-hit-at-high-scale`.
   Shared cause expected in `zip-js/src/svg/geometry_hit_stroke.ts` and
   `geometry_clip.ts`: non-scaling stroke under an ancestor transform, hit
   boxes, dashed strokes at high scale, CSS `clip-path` and root
   `border-radius`.
2. **Never-rendered descendants** (`render/never-rendered-element-descendants`):
   `render` inheritance and `display:none` in referenced content.
3. **`historical.html`**: the remaining attribute or interface checks (1 of 68
   at the last note).
4. **`autofocus-attribute.svg`** and
   **`range-getboundingclientrect-scaled.html`**: focus on load and scaled
   client rects.
5. **`idlharness.window.js`**: keep green; it is a checklist even though it is
   outside the score.
6. The 2 scored harness skips: fix the reason or record it.

Done 2026-12-24: a recorded `svg/` harness run has 842 scored files pass, 0 fail
and 2 skip, and `svg/idlharness.window.js` passes. The fixes are the
`transformedBox` scroll overflow in
`zip-js/src/svg/geometry_layout/box-helpers/metrics.ts`, the SVG never-rendered
focus rejection in `zip-js/src/interfaces/js/helpers/focus-order.ts`, the
missing `DOMRect`/`DOMPoint` getters in `zip-js/src/geometry.ts`, and the SVG
namespace in the autofocus candidate filter in
`zip-js/src/window/js/events.ts`. The timing-sensitive files
`pointer-events-fill-stroke-hittest.html` and `autofocus-attribute.svg` are
verified alone. `stroke-dasharray-composition.html` comes from the 2026-12-22
passing baseline; in the shared tree it now times out or fails 38 composition
checks with the in-progress animation clamp, which is outside this change.
The 2 skips are SVG 1.1
manual files whose `xlink:href` testharness URL does not exist; they are
recorded in `docs/conformance/gaps.md`.

Gate: harness `svg/` scored files 842 of 844 pass, 0 skip; the last failures
have a written gap.

### Phase 2 — reftest failures (91 files), by shared cause

Take one cluster per branch. Run the directory on the server harness and the
filtered reftest in CI, then the whole-area reftest at the end of the phase.

| Order | Cluster | Files | First cause to check |
|---|---|---:|---|
| 1 | `extensibility/foreignObject` | 13 | HTML layout and paint inside `foreignObject`: margin collapsing, positioning, stacking context, `isolation`, `will-change`, masks and clip paths |
| 2 | `render/reftests` blending and stacking | 10 | `mix-blend-mode`, stacking context for positioned and `z-index` descendants, masks on the outer SVG, `visibility:hidden` with mask/clip |
| 3 | `painting` masks, clipping, shadows | 11 | `clip-path` and mask transforms, `text-shadow`, `svg-with-outline`, inline SVG resize with viewport-dependent mask, dynamic `clip-path` through `use`, `color-mix` repaint |
| 4 | `painting/reftests` stroke and paint order | 9 | `non-scaling-stroke-009/010`, `paint-order-002`, `paint-context-006/007`, `text-shadow-01..03`, `mask-print` |
| 5 | `pservers/reftests` | 6 | gradient `color-interpolation`, gradient transform inheritance, nested pattern scales, pattern target bbox change, visited `currentColor` |
| 6 | `embedded` and SVG-as-image | 16 | `<img>` and `<image>` with SVG sources: `preserveAspectRatio`, root `viewBox` handling, shared document, animated viewBox, nested data URL, fractional sprite size, img viewBox in coordinate systems |
| 7 | `styling` | 12 | CSS `url()` parameters to SVG (5 fails of 7), `use`-element transitions and DOM mutation (4), `:nth-child(... of class)` invalidation (2), filter render in `srcdoc` frame |
| 8 | `struct` and `linking` | 10 | conditional processing, `currentScale`, `requiredextensions` on XHTML, `use` with `foreignObject`, `use` inheritance, `use` with `template` and keyframes, descendant combinator, media fragment spatial viewBox, URL-processing fetch properties |
| 9 | geometry leftovers | 10 | out-of-flow SVG root, outer SVG transform and individual transform properties, `view-transform` with viewBox, `path/property/mpath`, `shapes/pathlength-002`, `text/textpath-shape-001`, `layout` intrinsic size invalidation and min-size |

Row 1 moved 9 reftest files to pass, 7 fail to pass and 2 skips to pass,
1 skip to a measured failure; its 6 remaining failures are recorded in
`docs/conformance/gaps.md`. Row 2 moved 6 blending and stacking files to
pass and measured 2 new failures (`outer-svg-transform-attribute-stacking-
context-001.html` and `foreignObject/stacking-context.html`). The SVG mask
slice then moved `foreignObject/masked.html` and `render/reftests/outer-svg-
mask.html` to pass; three `render/reftests` failures remain
(`inline-svg-paint-order-with-positioned-sibling`, `svg-stacking-context-
contains-descendant-z-index`, `visibility-hidden-container-mask-clip`) and
six `foreignObject` failures remain.

Rule: a cluster moves at least 5 net files, or its cause is written as a gap
in `docs/conformance/gaps.md` and the next cluster starts. Update
`wpt.svg-reftest.expectations` and `docs/conformance/svg.md` in the same
change, and the global table only when the whole score moves.

### Phase 3 — unlock the 154 reftest skips

Each item moves skipped files into measured cases. A newly measured failure
is progress; record it.

1. **Scripted pages (24)**: 19 non-text, 5 in `svg/text/reftests`. Fix the
   missing interface, resource `load` event, or wait condition. The reftest
   runner already parses XML SVG and runs scripts; the remaining skips come
   from the page never releasing `reftest-wait` or throwing early.
2. **Nested documents (19)**: 11 `<iframe>`, 4 `<object>`, 2 `<embed>`,
   2 `<canvas>`. Paint the nested document into its box in the reftest path,
   and add canvas rasterization only if the two cases need it.
3. **Resources (13)**: 8 `url()` and 5 templated HTTPS resources
   (`svg/styling/support/svg-filter-render-*`). Inline local `url()` target
   documents as the runner already does for stylesheets, and teach the
   reftest server the `{{hosts[alt][]}}` / `{{ports[https][0]}}` templates.
4. **`<image>` (8)**: route the engine image loader through the reftest paint
   path so SVG `<image>` no longer skips.
5. **Honest blanks (from the Phase 0 split of 89)**: implement the named
   missing paint features; keep a skip with the explicit reason for a page
   that truly paints nothing.
6. **Missing reference (1)**: confirm the upstream reference file is absent at
   the pin and record it as a gap, not a work item.
7. The 5 `both pages paint the same color` skips inside `svg/text/reftests`
   are Ahem text cases whose glyphs are white-on-white or transparent; split
   them the same way.

Gate: measured reftest files rise from 743 to at least 900, and every remaining
skip has a written reason.

### Phase 4 — close the record

1. Run every `svg/` harness and reftest subfolder scope, compare each with
   `--scope SCOPE --complete`.
2. Run `--verify-passes` with `--chromium` on one sample per directory that
   moved, so passes are confirmed against a real browser paint, not only the
   engine against itself.
3. Regenerate the pages with `tests/tools/conformance-pages.py`; update
   `docs/conformance/svg.md`, `docs/conformance/gaps.md`, the global table in
   `docs/conformance/README.md`, and both expectation files from the run.
4. Run the workspace checks: `cargo fmt --all -- --check`,
   `cargo clippy --workspace --all-targets -- -D warnings`,
   `cargo test --workspace`, plus the brick checks for any brick touched.
5. Commit and push. Use one commit per cluster, with the behavior it changes
   in the message.

### Order of work

1. Phase 0 triage.
2. Phase 1 hit testing (10 files) and the four harness one-offs.
3. Phase 2 rows 1–3 (foreignObject, blending/stacking, masks/clipping).
4. Phase 3 items 1–3 (scripts, nested documents, resources).
5. Phase 2 rows 4–6 (stroke/paint order, paint servers, SVG-as-image).
6. Phase 2 rows 7–9 (styling, struct/linking, geometry leftovers).
7. Phase 3 items 4–7 (images, blanks, missing reference).
8. Phase 4 record and workspace checks.

### Risks

- **CI-only reftests**: each reftest cluster needs a manual CI workflow with
  its scopes (`workflow_dispatch`). Batch small fixes per cluster so the CI
  round trips stay low.
- **Timing-sensitive harness files**: do not count them as work; rerun alone
  on a quiet machine.
- **Blank/blank skips can hide work**: a skip that becomes a rendered failure
  lowers the pass count for one run. That is a gain in measured coverage.
- **Counts move**: take them from the run and state the run date and pin.

---

## Continuation: The SVG speed plan

This plan makes SVG work faster without lowering the bar. The rules of
[`07-testing.md`](../07-testing.md) (§16) stay: the suite is the test, no case is
edited, and counts come from a run. The state and history stay in this plan and
[`conformance/README.md`](../conformance/README.md).

### Where SVG stands

From the `svg/` harness run and the filtered `svg/` reftest run of 2026-12-18
at pin `3d7a5a5`, the results in `target/reftest.svg5.results` and
`target/svg-harness.log`:

- The harness runs the `testharness.js` files. Almost all pass. The last full
  log has three failures: `svg/historical.html` (1 test of 68) and two files
  that hit the 300 s time-out, `pointer-events-fill-stroke-hittest.html`
  (311.7 s) and `stroke-dasharray-composition.html` (311.2 s). Both timed out
  under load and passed alone in earlier runs.
- The filtered `svg/` reftest scope has 743 case files: 390 pass, 110 fail,
  243 skip. The reftest half is where the score can move.
- The 243 reftest skips: 81 "both pages paint the same color", 46 "a page
  runs a script", 27 `<img>`, 24 "stylesheet link", 17 `<image>`, 12
  `<iframe>`, 12 text, 7 `url()`, 4 `<object>`, 3 templated HTTPS resources,
  2 `<embed>`, 2 `<canvas>` and one missing reference.
- The 110 reftest failures are concentrated. `svg/styling/css-linked-parameters`
  holds 20; `svg/extensibility/foreignObject` 13; `svg/render/reftests` 12;
  `svg/painting/reftests` 10; animations 12 (most differ first at pixel
  (8, 8)); `svg/layout` 4; `svg/linking/reftests` 5; `svg/struct/reftests` 3;
  `svg/pservers/reftests` 3. The rest are single files in `svg/painting` and
  `svg/styling`, many about masks, clip paths and `use` transitions.
- The recorded `svg/` reftest scopes still do not own the 748 skips of the
  harness run: `wpt.svg.expectations` still records them as harness skips.

### Why it is slow

1. **The tree is not settled.** The working tree holds about 5,400 added lines
   in 78 files across the engine, the harness and the reftest runner, plus
   dirty submodules. A result cannot be tied to a commit, a rollback is hard,
   and every edit rebuilds a large set of crates. The 2026-12-18 progress
   (390 passes, 110 failures) is not in one commit.
2. **One change used to cost several full runs.** The earlier rhythm ran the
   filtered case, then all of `svg/`, then the workspace checks. The whole
   harness run was serial by default (`--jobs` defaults to 1 in
   `zip-wpt-harness`). Two time-out files cost 300 s each in every run.
   The full reftest run was serial until the uncommitted `--jobs` work.
3. **Work is picked by file, not by cluster.** The 20 `css-linked-parameters`
   failures share one cause (parameters passed to an SVG used as an image or
   CSS `url()`). The 13 `foreignObject` failures share one cause. The 12
   animation failures share a first difference. Fixing one file at a time
   pays the same loop cost for one page instead of ten or twenty.
4. **A third of the reftest scope never reaches the comparison.** The 243
   skips hide unknown cases. The largest groups are blank/blank pairs (81),
   scripted pages (46), images (44) and external stylesheets (24).
5. **Big units.** `zip-layout/src/svg/mod.rs` is 2,769 lines;
   `zip-js/src/style/` is 4,961; `zip-js/src/smil/` is 2,943;
   `zip-js/src/svg/types/` and `elements/` are about 1,600 each. Every
   edit recompiles a large unit, and a failure is hard to pin to one cause.
6. **Umbrella commits.** The last commits ("Refactor SVG rendering and layout
   to support stroke styles", 52 files and 6,000 lines) mix many changes. A
   regression is hard to bisect and the expectation diff is hard to read.
7. **The two time-out files are timing-sensitive.** They cost the most wall
   time in every harness scope run and often pass alone.

### The plan

#### Phase 0: settle the tree and measure

Do this first, before any new slice.

Baseline commit: `1b4622f`, which records the 2026-12-18 work as one state.

1. Commit the 2026-12-18 work in small, coherent commits, or park it on a
   branch. State which commit the numbers belong to.
2. Run the `svg/` harness subfolder scopes with `--jobs` equal to the core
   count, and the `svg/` reftest subfolder scopes in CI with `--jobs` equal to
   the core count. Record the wall time of each scope and check every reftest
   results file matches the recorded run.
3. Move the `svg/` reftests out of `wpt.svg.expectations` into their own
   expectation file, so the harness run stops listing 748 skips that belong to
   the reftest runner. Do it only with recorded reftest scope runs, so the
   paths agree.
4. Write the time of the recorded harness and reftest runs in this plan.

#### Phase 1: cut the cost of one iteration

1. **Parallel harness runs by default.** Done: `zip-wpt-harness` now defaults
   `--jobs` to the core count, like `zip-wpt-reftest` does, and keeps the
   output in path order. A 4-file serial and parallel run wrote the same
   results file (1.3 s serial, 0.5 s parallel, under load).
2. **Commit the reftest `--jobs` work.** It is in the baseline commit. On
   `--filter svg/struct/reftests` (56 case files), 1 job took 9.2 s and 10
   jobs took 1.3 s, with identical results files.
3. **Gate each change with two runs.** The directory that holds the fix, and
   a fixed SVG smoke set of about 100 cases from the large directories, to
   catch a loss outside the directory. Reftests run only in CI, never locally:
   CI runs the `svg/` harness scopes and the `svg/` reftest scopes.
4. **Gate the harness with a filter, not a short time limit.** A recorded full
   harness run with `--timeout 30` took 4 m 33 s and 15 m 19 s of CPU at 10 jobs, and
   14 files hit the 30 s limit, including files that pass alone. Run the
   affected directory or filter while iterating, and keep the 300 s limit for
   the affected scope runs. Record the time-out files as timing-sensitive, not
   as work.
5. **Triage with `--fail-causes` and `--summary`.** Use them on one directory
   to list failures by first difference. Keep a per-directory note of counts
   and the top difference bucket.
6. **Split the largest files only when a change touches them.** Do not split
   without a change that needs it. Measure the build time of `zip-layout` and
   `zip-js` before and after a split and keep the result here.
7. **One cause per commit.** Never mix a refactor with a behavior change.
   Each commit names the behavior and the files it moves.

Gate: one filtered directory reftest run finishes in under a minute, the
`svg/` reftest scope runs fit in a work session, and the harness scope runs
stop being dominated by the two time-outs.

#### Phase 2: unlock the reftest skips that hide the most cases

Each item turns skipped cases into measured cases. Land each with its filtered
run and its skip count from the run.

1. **Images (44 skips: `<img>` 27, `<image>` 17).** The engine already decodes
   PNG, JPEG and ICO and paints `img` content; the working tree has an SVG
   resource loader. Find why these cases still skip: the resource path, the
   media fragment or the loader. Close the gap.
2. **External stylesheets (24 skips).** The reftest runner inlines local
   stylesheets for HTML pages. Do the same for SVG pages and for CSS `url()`
   references to SVG.
3. **Scripted reftests (46 skips).** Find the causes: a module script, a script
   that never finishes, or a page that never releases `reftest-wait`. Fix the
   ones the engine can run and record the rest.
4. **Frames and objects (18 skips: `<iframe>` 12, `<object>` 4, `<embed>` 2).**
   Nested documents exist in the engine. Render the frame's document into its
   box.
5. **Blank/blank pairs (81 skips).** Sample them with `--fail-causes` and split
   them into "honest blank" and "layout painted no box". The second group
   becomes work; the first stays a skip with a reason.

Gate: measured reftest cases rise from 743 to about 950, and every remaining
skip carries a named reason.

#### Phase 3: attack the failure clusters by count

Take one cluster at a time, in descending count, with one owner. For each
cluster: read the directory with `--fail-causes`, write the top three first
differences in this plan, find the shared cause, run the directory and the
smoke set, record the net change, and update the expectations and the record
in the same commit.

| Order | Cluster | Failing | First cause to check |
|---|---|---:|---|
| 1 | `svg/styling/css-linked-parameters` | 20 | parameters from CSS `url()` and `img` to SVG |
| 2 | `svg/animations` | 12 | first difference at (8, 8): animated attribute or paint not applied |
| 3 | `svg/extensibility/foreignObject` | 13 | HTML layout and paint inside `foreignObject` |
| 4 | `svg/render/reftests` | 12 | masks and clip paths |
| 5 | `svg/painting/reftests` | 10 | paint order, text shadow, dash arrays |
| 6 | `svg/linking/reftests` | 5 | `use`, `template`, media fragments |
| 7 | `svg/layout` | 4 | intrinsic size, `use` and `symbol` |
| 8 | `svg/struct/reftests`, `svg/pservers/reftests` | 6 | conditional processing, paint servers |
| 9 | single files in `svg/painting` and `svg/styling` | ~18 | masks, clip paths, `use` transitions |

Gate: each cluster moves by at least 5 net pages, or the cause is written down
as a gap and the next cluster starts. This rule fits the smaller SVG area; the
CSS plan uses 25 pages for its larger clusters.

#### Phase 4: keep the score honest

- Run `--verify-passes` on a sample of one directory before and after each
  cluster, with `--chromium`. Count the confirmed share.
- Keep the expectation diff in every change so a loss is visible and recorded.
- Write the skip reasons that remain as limits in `conformance/README.md`, not
  as work.
- The two time-out files in `svg/animations` and `svg/painting` are separate,
  small fixes. Do them when the machine is quiet, and do not rerun the full
  area to check them.

### Measured so far

- The harness default is now one worker per core. It writes the same results
  file as a serial run.
- The reftest worker pool gives about seven times the speed on a small SVG
  directory (56 cases: 9.2 s serial, 1.3 s parallel).
- A recorded full `svg/` reftest run at 10 jobs takes 13.0 s for 743 cases. The run
  gave 407 pass, 93 fail and 243 skip, but other uncommitted engine changes
  were in the tree at that time, so take the official counts from a quiet
  tree. The wall time is the useful number: a reftest scope run is cheap
  enough to run after every change.
- A recorded `svg/` harness run at 10 jobs with `--timeout 30` took 4 m 33 s of
  wall time and 15 m 19 s of CPU, over 2,449 files. Fourteen files hit the
  30 s limit. The harness loop must use a filter or one subfolder scope; the
  whole area never runs.
- **Do not measure under load.** The machine had a load average of 56 on 10
  cores from other runs at the same time. Under that load a file that
  normally takes about 1 s hit a 20 s time limit. Two more files in
  `svg/types/scripted` ran for more than 30 s with `0 tests`:
  `SVGGraphicsElement-padding.svg` and `SVGGraphicsElement.getBBox-05.html`.
  Check `uptime` before a baseline run, and keep one suite run at a time.

### Order of work

1. Phase 0: commit the tree, measure both baselines.
2. Phase 1: parallel defaults, short time-out gate, smoke set, split when
   touched.
3. Phase 2, items 1 to 3 (images, stylesheets, scripts).
4. Phase 3, clusters 1 to 4.
5. Phase 2, items 4 and 5 (frames, blank pairs).
6. Phase 3, clusters 5 to 9.
7. Phase 4 at the end of each phase.

### Risks

- **Parallelism changes no result.** The results file must be identical to a
  serial run at the same pin. Compare with `zip-conformance compare
  --complete`.
- **A skip unlock can grow failures.** A newly rendered page can fail. That is
  a gain in measured cases, not a regression; the expectation file records it.
- **Speed must not hide loss.** A fast run is only useful with the smoke set
  and the expectation diff.
- **Counts move.** Take every number in this plan from a run before you use
  it.
