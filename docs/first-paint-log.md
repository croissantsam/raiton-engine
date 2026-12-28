# First Paint Comparator Log

[Back to first-paint-plan.md](plan/first-paint-plan.md)


Measured on 2026-12-17 at the pin `3d7a5a5`. Numbers are from the runs below,
never from reading the code.

| Run | Cases | Pass | Fail | Skip |
|---|---|---|---|---|
| `css/`, engine against engine | 18,990 | 5,668 | 9,858 | 3,464 |
| `css/css-text`, engine against engine | 1,547 | 642 | 744 | 161 |

- Full run: 5,668 pass, 9,858 fail and 3,464 skip with reason 615 `script`,
  958 `resource`, 731 `element`, 166 `text`, 977 `color` and 17 `missing`.
  The expectation file comes from that run, 13,322 entries, and
  `compare --complete` says `13322 expected outcomes matched`.
- The reftest runner now keeps a case when one page names Ahem and the other
  page names no font: the engine draws Ahem for both pages, so 619 cases leave
  the `text` skip. Self-collapsing block-in-inline margins collapse through
  their parent, so `css/CSS2/box-display` passes 30 of 30 cases. Containment
  sizing reads the logical `contain-intrinsic-inline-size` and
  `contain-intrinsic-block-size` properties, flex items, replaced elements,
  inline boxes, inline-grid and vertical writing modes, and grid tracks use
  the contained height when the grid has an automatic height; duplicate
  inline-flex painting is skipped. `css/css-sizing/contain-intrinsic-size`
  goes from 12 fail to 3 fail, with 25 pass and 0 skip. The full run gains 623
  pages net: 5,668 pass, 9,858 fail and 3,464 skip.
- Images and resources (lot 1.3): `zip-paint::decode_image` decodes PNG, JPEG
  and ICO bytes; `zip-layout` sizes replaced `img` elements from their HTML
  `width`/`height` attributes, CSS size, intrinsic ratio, `object-fit` and
  `object-position`, and builds `background-image` layers with
  `background-size`, `background-position`, `background-repeat` and
  `background-clip`. `zip-paint::paint_with_images` tiles and samples decoded
  images with rounded-corner clipping; `Page::set_resource_loader` lets a host
  resolve local image and font URLs, and the runner reads local PNG, JPEG, ICO,
  TTF and OTF files and loads local `@font-face` families into `FontSet`. The
  full run gains 129 passes: 4,581 pass, 9,346 fail and 5,063 skip; the 444
  new failures and 573 fewer skips are recorded in the expectation file.
  `css/css-backgrounds` gives 83 pass, 201 fail and 291 skip, `css/css-images`
  gives 84 pass, 116 fail and 303 skip, `css/css-masking` gives 53 pass, 88
  fail and 262 skip, and `css/css-lists` gives 92 pass, 77 fail and 36 skip.
- Scripts in the reftests: `zip-wpt-reftest` opens the engine realm of the page,
  parses the document with the live parser, runs inline and local external
  scripts through the script loader of the engine, and gives the page a
  prelude with timers, `requestAnimationFrame`, `DOMContentLoaded`, `load` and
  `pageshow` on a virtual clock. It waits for `reftest-wait` to leave the root
  element, then paints the final state. A module script, a script that does not
  finish, or a page that never releases `reftest-wait` keeps the `script` skip.
  The full run gains 917 passes and loses none: 4,452 pass, 8,902 fail and 5,636
  skip. `css/css-text` goes from 479 to 504 pass and from 378 to 438 fail,
  `css/css-text/white-space` from 162 to 168 pass, `css/css-display` from 12 to
  19 pass, and `css/css-ui/compute-kind-widget-generated` from 0 to 274 pass.
  The `getComputedStyle` path caches whether a document has animations, so an
  ordinary HTML element no longer runs the SVG presentation lookup for every
  property.
- Real fonts and the CSS `font-family` property: `zip-layout` parses TrueType
  and OpenType faces with `ttf-parser` and computes glyph advances and baseline
  metrics, `Page::set_default_font` registers the default face of a page, and
  `zip-paint` rasterizes glyph outlines with its own coverage scanlines. A
  page that names no font draws with the suite's Lato face; a page that
  declares Ahem keeps the synthetic Ahem metrics and squares, so no earlier
  pass changes. Both pages of a case are re-run with real text and compared.
  The full run gains 2,081 passes and loses none, all recorded: 3,535 pass,
  7,349 fail and 8,106 skip. `css/css-text` goes from 299 to 479 pass and from
  61 to 378 fail, and `css/css-text/white-space` goes from 122 to 162 pass
  with no loss.
- Grid vertical and safe alignment plus item track sizing fix failures in
  `css/css-grid`: the percentage-size cases resolve `calc()` and percentage
  items after track sizing, and vertical writing keeps `min-content` and
  `max-content` width keywords on grid items without changing block layout.
  The `border` shorthand now gives an omitted width `medium`, the HTML `dir`
  attribute sets `direction` (including `dir=auto` from the first strong
  character), and grid-container children skip horizontal shrink-to-fit.
  The safe-alignment and grid-lanes subgrid regressions are gone, and
  `css/css-grid` goes from 223 pass and 279 fail to 228 pass and 274 fail.
  The full run gains two pages net: 1,456 pass, 1,656 fail and 15,878 skip.
  The correct 3px border exposes missing anchor positioning in five
  anchor-position cases: one pass and four skips become fails, all recorded.
- Grid static-position alignment covers vertical writing modes and `safe`
  overflow. Vertical writing swaps grid tracks onto the physical axes, normal
  grid items follow the vertical block and inline directions and shrink to fit
  their cell when alignment is not `stretch`, and safe alignment uses an
  inset-modified containing block before it falls back to the start edge.
  `css/css-grid/abspos` goes from 47 pass and 18 fail to 65 pass and 0 fail,
  and `css/css-grid` goes from 204 pass and 298 fail to 223 pass and 279 fail.
  The full run gains 19 pages and loses none: 1,449 pass, 1,659 fail and
  15,882 skip.
- Grid abspos static positions are aligned in the grid area its placement names,
  or in the content box when the grid container is not its containing block,
  and right-to-left grid containers mirror their columns. The alignment reads
  `start`/`end` from the container direction, `self-start`/`self-end` from the
  child direction, physical `left`/`right`, `last baseline`, `safe` overflow
  and the container `align-items`/`justify-items` fallback; a vertical writing
  mode keeps the plain origin until the grid lays out vertical tracks.
  `css/css-grid/abspos` goes from 8 pass and 57 fail to 45 pass and 20 fail
  (`safe-001` now fails, recorded), and `css/css-grid` goes from 165 pass and
  337 fail to 202 pass and 300 fail. The full run gains 37 pages and loses
  none: 1,427 pass, 1,681 fail and 15,882 skip.
- The containing block of an absolutely positioned child of a grid container
  is its grid area, with an `auto` line on the padding edge (CSS Grid §9.1),
  including right-to-left grids; a float or positioned grid with fixed column
  tracks shrinks to fit their sum, and a positioned box with a definite height
  gives that height to its absolute descendants. `positioned-grid-items-025`,
  `positioned-grid-items-sizing-001`, `calc-offsets-absolute-top-1` and
  `calc-offsets-absolute-bottom-1` pass. `css/css-grid/abspos` goes from 45
  pass and 20 fail to 47 pass and 18 fail, and `css/css-grid` goes from 202
  pass and 300 fail to 204 pass and 298 fail. The full run gains 4 pages and
  loses 1: `preserve3d-overflow-percent` now skips because the resolved
  `top: calc()` paints the page blank without 3D transforms, and
  `preserve3d-button` moves from skip to fail, both recorded. The full run
  gives 1,430 pass, 1,678 fail and 15,882 skip.
- Flex gap decoration insets, breaks and lists are painted: `rule-break:
  intersection` splits rules at perpendicular gaps, the inset shorthands and
  logical `*-inset-start/end` values resolve lengths and percentages against
  the perpendicular gap at each junction, `overlap-join` joins rules across
  rows, and `repeat(auto, ...)` color lists assign colors per gap. Positioned
  boxes paint after the flow except negative `z-index` boxes, and side borders
  of positioned boxes paint when the page has no grid or multicol gap rules.
  `rule-overlap: column-over-row`, `flex-direction: *-reverse`,
  `flex-wrap: wrap-reverse`, vertical `writing-mode` and row and column
  multicol fragmentation (`column-count`, `column-width`, `column-fill`,
  `columns`) are covered. `css/css-gaps/flex` gives 79 pass, 0 fail and 39
  skip; `css/css-gaps/flex/fragmentation` gives 22 pass, 0 fail and 13 skip.
  All numbered `flex-gap-decorations-040` to `-070` pages pass. The full run
  gains 52 pages and loses 24, all recorded: 1,390 pass, 1,718 fail and 15,882
  skip. The 24 lost pages are 14 multicol cases and 10 grid and abspos cases.
- The white-space reftest lot reads the `css/css-text/white-space` cases:
  restored trailing spaces on ordinary last lines, hanging spaces in controls,
  block and inline clipping, float line obstacles, word breaking and the
  `word-wrap` alias, soft hyphens, `tab-size` lengths, intrinsic min/max-content
  sizing, shrink-to-fit absolute boxes, positive `z-index` paint order, logical
  `inline-size` keywords, grid item stretch and clipping, and
  `-webkit-text-fill-color`. `css/css-text/white-space` goes from 99 to 111 pass
  and from 23 to 11 fail. `css/css-text` goes from 262 to 283 pass and from 98
  to 77 fail. The run gains 40 pages and loses none: 41 failing pages leave the
  fail list, 40 pass and one skips as `color`.
- The last white-space lot fixes the 11 excluded bidi, right-to-left alignment
  and `text-wrap: balance` cases. It adds the bidi reordering pass and
  `unicode-bidi: bidi-override`, physical alignment for start/end/left/right
  with RTL lines and overflowing lines, hanging and `break-spaces` trailing
  spaces, `text-wrap: balance` wrapping, no-break-space glue, two background
  layers, positive `z-index` boxes above normal text inside their stacking
  context, and first-line `text-indent` in max-content sizing.
  `css/css-text/white-space` goes from 111 to 122 pass and from 11 to 0 fail;
  `css/css-text` goes from 283 to 294 pass and from 77 to 66 fail. The full run
  gains 14 pages and loses none (three `transform-stacking` cases also pass):
  1,280 pass, 1,832 fail and 15,878 skip.
- The positive `z-index` paint-order change sorts positive boxes and text runs
  by `z-index` and then document order, paints each layer's boxes and text
  together, carries descendants inside their stacking context, ignores
  `z-index` on non-positioned boxes unless they are flex or grid items, and
  recognizes transforms, `transform-style: preserve-3d`, `will-change`,
  `clip-path` and `contain` as stacking contexts. The full run gains one page,
  `css/css-will-change/will-change-stacking-context-opacity-2.html`, and loses
  none: 1,281 pass, 1,831 fail and 15,878 skip.
- Solo Lot 2 reads the `break-spaces` cluster: a preserved space or tab that
  does not fit moves the last glyph of a breakable pair to the next line with
  it, a tab takes its room on its line, `<wbr>` offers its break opportunity,
  an inline control keeps its horizontal margin, and U+2007/U+202F act as glue
  spaces with no break on either side. `css/css-text/white-space` goes from 79
  to 99 pass and from 43 to 23 fail, `css/css-text` goes from 242 to 262 pass
  and from 118 to 98 fail, and the full run gains 20 pages with no loss.
- Lot 2 gives the `body` its user agent margin of 8 pixels in the cascade
  before the author sheets, so an author `margin: 0` wins, and a declared zero
  length stays zero. The run gains 35 pages and loses 6: fifteen
  `css-will-change`, five `css-grid`, three `multicol`, three `grid`, three
  `css-transforms`, two `clip-path`, and one each in `flex`, `filter-effects`,
  `css-values` and `css-images`. The six losses are `css-page` print pages whose
  two images are now one uniform green after the body margin takes effect, so
  they skip as `color` (the `color` count moves from 254 to 266). The net gain
  is 29 pages.
- Lot 3 reads `z-index` and paints the text of a negative box before the text
  of the normal flow. The boxes keep document order, so a negative child still
  paints over the background of its parent. The run gains 13 pages and loses
  none: eleven `css-text/line-breaking` pages whose red reference layer was
  hiding the green text, and two `css-shapes` pages. `css/css-text` goes from
  216 to 227 pass and from 144 to 133 fail.
- Lot 4 reads the individual transform properties `translate`, `rotate` and
  `scale`: it combines them in the CSS order `translate * rotate * scale *
  transform` before `transform-origin`. All six `individual-transform` pages
  pass. It also reads `text-transform` for `uppercase`, `lowercase`,
  `capitalize` and `full-width`, with collapsed spaces handled before the
  full-width mapping and preserved spaces kept. The `letter-spacing` page with
  `ß` passes and the two `full-width` end-of-line pages `006` and `007` stay
  green; `008` and `009` still fail. The run gains seven pages and loses none.
  `css/css-text` goes from 227 to 228 pass and from 133 to 132 fail.
- Lot 5 reads `hanging-punctuation` for `first` and `last`. It stores the
  character of every glyph, shifts the first line when it starts with opening
  punctuation, and leaves closing punctuation of the last line out of the line
  width. A non-zero border on the hanging side blocks the hang. The run gains
  two pages (`last-ascii-quote` and `first-and-last-together`) and loses none.
  `css/css-text` goes from 228 to 230 pass and from 132 to 130 fail.
- Lot 6 reads `wrap-inside: avoid`. Inline boxes with `avoid` become groups of
  tokens in line building. A group that fits in the block width stays whole on
  one line, and a group that does not fit breaks before the box, then inside it
  as a last resort. Forced breaks are kept outside the grouping. All twelve
  failing `wrap-inside` pages pass, and the run gains twelve pages with no loss.
  `css/css-text` goes from 230 to 242 pass and from 130 to 118 fail.
- Lot 7 reads `background-clip: text` for boxes with a transparent text color
  and a background color or gradient. The box skips its normal background, and
  the painter paints it into a temporary canvas, then copies only pixels under
  the runs inside the box. The root and body background propagation skip such
  boxes. Five pages pass (`multi-line`, `inline-block-child`, `relative-child`,
  `on-body-not-propagated-to-root`, `stacking-context-child`), and the run gains
  five pages with no loss. `css/css-backgrounds` goes from 17 to 22 pass and
  from 44 to 39 fail.
- Lot 8 reads `contain-intrinsic-size` with `contain: size`. A block with size
  containment takes its intrinsic width and height when the size is automatic.
  A width of `min-content`, `max-content` or `fit-content` in a subtree with
  containment uses that intrinsic width. Intrinsic widths now include the
  edges of inline-block children. Eight `css-sizing` pages pass, and five
  `grid-lanes` pages pass too, with no loss. `css/css-sizing` goes from 34 to 42
  pass and from 32 to 24 fail. The run gains thirteen pages.
- Lot 1 of the solo reftest work fixes the text pass: inline elements now take
  their horizontal padding and margin in the line (`Token::Edge`); a preserved
  space at the end of a line hangs, keeps its advance only to paint its inline
  background, and is ignored by alignment and justification; `word-spacing`
  accepts percentages and a `calc()` with unitless numbers; `text-align:
  justify-all` reaches the cascade; a `<pre>` drops one leading line feed; and
  `text-decoration-thickness` reads `em`, percentages and `calc()`, with the
  line no longer capped at the line height. `css/css-text` goes from 205 to 216
  pass (`word-spacing` 1 to 3, `letter-spacing` 5 to 9,
  `white-space` 72 to 79, `text-align` 32 to 38), and `css/css-text-decor` goes
  from 24 to 26. Eleven pages that passed before now fail, all recorded in the
  expectation file: seven `text-autospace` pages pass negative space via inline
  margins, which now move their reference spans, so the missing `text-autospace`
  feature shows; two `clip-path` inline `padding-box` pages now see the inline
  padding, one `hanging-punctuation` and one `ruby` line-breaking page also
  changed. The net gain is 24 pages fixed and 11 lost.
- Grid containers are laid out: explicit tracks (a length, a percentage, `auto`,
  `fr`, simple `minmax()`), `repeat()` with a count or with `auto-fill` and
  `auto-fit`, implicit tracks from `grid-auto-*`, placement by line number,
  span, area and `order`, auto-placement with `dense`, `row-gap`/`column-gap`,
  and the `justify`/`align` items, self and content alignment. A `display` of
  `grid-lanes` or `inline-grid-lanes` falls back to the grid layout.
  `css/css-grid` goes from 91 to 149 pass and `css/css-gaps` from 11 to 109,
  because the grid tracks keep their gaps. Subgrid, named lines, baseline
  alignment and fragmentation stay out: 52 grid pages that passed while
  `display: grid` was ignored now fail, and `css/css-align` stays at 14 pass.
- Flex gap rules are laid out and painted: one `Rule` per gap with a
  `row-rule` or `column-rule`, and the painter draws the line in its style and
  color. `css/css-flexbox` goes from 23 to 26 pass (`flex-wrap: balance`,
  collapsed items, paint order, `row-reverse`). Five complex
  `css-gaps/flex` pages (rule break, inset, overlap-join) that passed while no
  gap rule painted now fail; the flex gap decoration lot above paints them,
  with `css/css-gaps/flex` at 46 pass.
- `box-sizing: border-box` reaches layout: a declared `width`, `height`,
  `min-width`, `max-width`, `min-height` and `max-height` include the padding
  and the border. The text pass transforms segment breaks, handles no-break and
  zero-width spaces, and keeps `pre` white space: `css/css-text` goes from 185
  to 205 pass. Seventeen text pages that passed before fail now: fifteen U+1680
  `break-spaces` pages, one `text-indent` page that uses `<pre>` and one
  `hanging-punctuation` page.
- Paint and geometry read more colors, relative colors, `calc()` colors, conic
  and repeating gradients, more `clip-path` shapes, shadows and border styles:
  `css/css-images` goes from 32 to 45 pass, `css/css-backgrounds` from 14 to
  17, `css/css-borders` from 25 to 26, `css/css-shapes` from 12 to 22 and
  `filter-effects` from 20 to 21. A floating box with `width: auto` shrinks to
  fit its content, and a wider list of block tags (`p`, `section`, `article`,
  headings, lists, ...) is block-level by the user agent.
- Ninety-three pages that passed before now fail and 300 pages that did not
  pass now pass (92 fail to pass and 208 skip to pass), all recorded in the
  expectation file. Besides the grid, flex gap and text groups named above:
  six `shape-outside` shape-box pages, two `flexbox` abspos safe-alignment
  pages, two `text-box-trim` inline pages, one `overflow` clip-margin page, one
  `box-shadow` multiple page and a handful of single pages in `css-break`,
  `css-contain`, `css-sizing`, `css-ui`, `css-will-change` and `motion`.
- `flex-wrap`, `align-content`, `clear` and `direction` reach layout again,
  through the flow values of the cascade. `flex-wrap: balance` splits lines by
  width in a row and by height in a column, and an item with `visibility:
  collapse` leaves the main axis. `css/css-flexbox` goes from 21 to 23 pass,
  `css/css-text` from 175 to 185, and `css/CSS2/floats` from 14 to 17.
- A float never starts above an earlier float, a float with `width: auto`
  shrinks to fit its content, and the rules of `clear` apply. The `lowest`
  lookup finds the deepest float of the band instead of the highest.
- `clip-path` reads the reference boxes, `rect()`, `xywh()` and part of
  `shape()`, and it masks the descendants and the text of its box. The root
  `clip-path` masks the canvas. `css/css-masking/clip-path` goes from 10 to 22
  pass and `css/css-transforms` from 80 to 81.
- The cascade stores `box-sizing` and flattens `@media` blocks that always
  apply (`all`, `screen`, `not print`). Layout did not read `box-sizing` at
  this point; it does now.
  Skip reasons name the missing detail, such as the font family, the missing
  `url()` or the tag of an element the painter cannot draw.
- Twelve cases that passed before now fail, all recorded in the expectation
  file. Four cases of `css/css-gaps/flex/fragmentation/` and three of
  `css/css-break/flexbox/` use `columns` fragmentation, which the engine does
  not lay out, and passed only while `flex-wrap` and `align-content` were
  dropped. Two `corner-shape` overflow cases fail now because the reference
  relies on a `clip-path` that the engine now applies. Two `css-overflow` cases
  and one `filter-effects` case also changed to fail.
- Floats are laid out: `float: left|right` keeps its margin box in the band of
  the flow, following content wraps beside the floats of its first band, a
  negative margin lets two floats overlap, and a box that starts a formatting
  context goes below the floats it meets. `css/CSS2/floats` goes from 3 to 14
  pass and `css/CSS2` from 7 to 17. The change costs 12 pages that passed while
  a float was laid out as a block, six of them `shape-outside` pages that need a
  real shape and one that needs text to wrap line by line beside a float. The
  two `calc-offsets-relative-*` pages are back: a percentage `top` inside a
  float now resolves against the height of the float.
- `css/motion` goes from 0 to 57 pass with `offset-path`, `offset-distance`,
  `offset-rotate`, `offset-position` and `offset-anchor`: a ray, a `path()` or a
  basic shape (`circle`, `ellipse`, `inset`, `rect`, `xywh`, `polygon`,
  `shape()`) places the box at its distance and turns it with the tangent. A
  curve is flattened into short segments, and the tangent is interpolated. A
  `url()` path gives no matrix rather than a guess, and so does a shape that
  needs `round` corners or a `<coord-box>`.
- `justify` no longer stretches the last line, and a kept space or tab that
  hangs at the end of a line pushes the next word to a new line. With that,
  `css/css-text` goes from 148 to 153 pass.
- `line-height: 1em` reached the layout as `normal`, so a line box above a
  1em Ahem glyph was 4 pixels too tall and its text sat 2 pixels too low. The
  cascade reads `em` there now. With `U+3000` kept as a hanging space instead of
  a glyph, `css/css-text` goes from 118 to 148 pass: `pre-wrap` and
  `break-spaces` keep their trailing spaces, and no page loses one. The cases
  that remain need a `textarea` box, `min-content` sizing or `text-wrap:
  balance`.
- `direction: rtl` comes from the property or from the `dir` attribute of the
  nearest ancestor, and `text-align: start`/`end` follow it: `css/css-text`
  goes from 153 to 164 pass, with `text-align` from 12 to 18 and `white-space`
  from 63 to 68, and no page loses one.
- A `textarea` gets a box of its own in the text pass (`text/control.rs`):
  `cols` and `rows` give its width and height, its text breaks inside that
  width, and the block continues under it. Eight `white-space` cases pass; six
  `trailing-space-and-text-alignment` cases fail now, because the text of a
  `textarea` used to join the line and its border is not painted.
- A conic gradient, a two-position stop (`blue 0% 50%`) and an `image-set()`
  around a gradient are read and painted: `css/css-images` goes from 20 to 32
  pass.
- `min()`, `max()` and `clamp()` resolve as lengths, with a percentage part
  kept apart: `css/css-values` goes from 7 to 9 pass.
- `min-width`, `max-width`, `min-height` and `max-height` clamp the used size of
  a block box (`flow/size.rs`). The four `calc-*-block` pages still fail on the
  position of their floating columns, not on the bound.
- A `textarea` is an inline box inside the line (`text/control.rs`): it carries
  its border, its background and its own width, and its text breaks inside the
  content box. The eight `textarea-pre-wrap-*` pages keep passing. The six
  `trailing-space-and-text-alignment-*` pages cannot come back until
  `display: inline-block` paints a real box: their reference needs one.
- `min()`, `max()` and `clamp()` take one argument or many, nest inside each
  other and inside a `calc()`. `css/css-values` goes from 9 pass / 38 fail to
  9 / 36: two pages move from fail to skip because their box is absolute.
- `flex-shrink` was written, measured and reverted: with a reduced width it
  gained three pages and lost four `css/css-gaps/flex` fragmentation pages and
  two `balance` pages, which passed only because the items overflowed. It waits
  for the gap rules to be painted.
- A `clip-path` polygon masks the background, the gradient, the border and
  the shadow of its box (`zip-paint/src/clip.rs`). `css/css-masking` goes from
  11 to 12 pass. Two `corner-shape` pages fail now because their reference
  uses a `clip-path`: they passed while the mask was ignored. The text of a
  masked box is not clipped yet.
- `display: inline-block` builds a real inline box in the text pass
  (`text/inline_box.rs`): its width from `width` or its content, its height
  from its content, and its own border and background. `css/css-text` goes
  from 166 to 175 pass, the six `trailing-space-and-text-alignment-*` pages
  come back, and `css/css-align` goes from 1 to 14 pass. Its block children
  still need the flow pass.
- `vw`, `vh`, `vmin` and `vmax` resolve against the viewport, which the `Flow`
  now carries (`length/viewport.rs`, `length/horizontal.rs`): `css/css-values`
  goes from 9 to 12 pass. Vertical margins and the offsets do not take the
  viewport yet.
- `background` and `flex-flow` reset the parts they omit (`background: none`
  clears the color): no page moves.
- A block child of an inline element (block-in-inline) is laid out by the
  block flow: the wrapper in the flow (`span` or `a`) yields the blocks it
  holds (`flow/inline_blocks.rs`), a zero-height box without border or padding
  collapses through, and an inline box honours `vertical-align` (`top`,
  `bottom`, `middle`, a length, a percentage). `css/CSS2` goes from 17 to 36
  pass, `box-display` from 0 to 16, and `css/css-inline` gains four
  `text-box-trim-block-in-inline-end` pages while losing three `-start` ones
  that passed only because the block was invisible.
- `attr(name)` is resolved at cascade time when it forms the whole value, or
  the only argument of `max()`. `css/css-values` goes from 12 to 19 pass.
  `color-mix()` in sRGB is read in `color.rs` but gains no page yet.
- The `clip-path` mask reads `circle()`, `ellipse()` and `inset()` as well as
  `polygon()`; no page moves, because most remaining cases use an SVG
  `url(#clip)` or the text of a masked box.
- Block-in-inline is complete: a block lifted out of a `span` keeps the text
  before and after it, and its top margin collapses with its parent
  (`margin.rs::first_block_child`). `css/CSS2/box-display` goes from 16 to 21
  pass and 0 fail, `css/CSS2` from 36 to 41. An `inline-block` lays out its
  block children inside its content box through the new
  `text::layout_inline_in`.
- `currentcolor` resolves inside `color-mix()` and relative colours, and the
  cascade applies `inherit` to any property. `css/css-color` goes from 2 to 18
  pass. The 15 relative-colour spaces live in `color/relative.rs`.
- The corner shapes are painted: `bevel`, `scoop`, `notch`, `square`, `round`
  and a `squircle` approximated by a superellipse, with the border band drawn as
  the difference of the outer and inner shapes. No page passes yet: most cases
  declare `box-sizing: border-box`, which the engine does not read, and the
  per-corner forms need four shapes instead of one.
- A tile smaller than a pixel paints its whole area, so
  `background-size-near-zero-gradient` passes, and an outer shadow keeps half
  its blur past the edge. `css/css-backgrounds` goes from 13 to 14 pass.
- A box whose `display` is `flex` lays its children out in a line:
  `flex-direction` (row or column), `justify-content`, `align-items`, the two
  gaps, `flex-basis` and `flex-grow`. `css/css-flexbox` goes from 10 to 20 pass
  and `css/css-gaps/flex` from 0 to 14, but `css/css-flexbox` also gains 29
  fails: the children of a flex container used to be dropped from the flow, so
  39 pages now paint a box where none was painted. The same child test costs
  `blank` 105 pages, which now render, and 32 pages that passed while a flex
  subtree was invisible fail now. `flex-wrap` then cuts the items into lines
  and `align-content` places them, a column container wraps too, `align-self`
  of an item wins over `align-items`, a `margin: auto` takes the free space,
  and the `flex-flow`, `flex` and `gap` shorthands are read. An item still
  cannot shrink below its declared width.
- An inline element that declares a background, a border or a padding paints a
  fragment per line under its runs. It changed no score: the pages that need it
  still disagree for another reason, but the paint is now there.
- Absolute units (`pt`, `in`, `cm`, `mm`), `em`, `ch`, `rem` and `calc()` with a
  percentage and a pixel part resolve now. `vw`, `vh`, `vmin`, `vmax` do not,
  because a length read has no viewport.
- A 2D `transform` paints: `translate`, `scale`, `rotate` and `skew`, composed in
  written order around `transform-origin`. A rotation or a skew paints the box
  as a parallelogram, without antialiasing, and does not rotate its text.
- `em`, `ch` and `rem` lengths resolve now, against the font size of the element
  for `em` and `ch`; `ch` is one `em` because every Ahem glyph advances one em.
  That was the cause of most text failures, where `width: 16ch` gave the box the
  whole parent width.
- A box whose `overflow` is not `visible` clips its descendants and its runs to
  its padding box. Nested clips meet, and the box itself paints outside its own
  clip.
- The background of a box paints as one tile of `background-size` at
  `background-position`, repeated by `background-repeat` and clipped by
  `background-clip`. `cover` and `contain` fill the layer, because a gradient
  has no intrinsic size, and one image layer is read.
- The decoration, the outline and the box shadow paint, and the bordered styles
  `double`, `groove`, `ridge`, `inset` and `outset` draw their pattern.
- The comparator reads a resource skip in two: `resource` names a file the
  harness cannot find (1,653), and `element` names an image, a frame or an
  inline `svg` that the engine cannot paint (1,317). A `blank` pair is a skip
  only when both images are uniform and the same color.
- Text is laid out in the metrics of Ahem, the test font of WPT: each glyph is
  a filled square of the font size, so the engine draws it exactly without
  reading a font file. A page whose text names another font keeps the `text`
  skip, because the engine would draw squares for letters.
- A local `/fonts/Ahem.css` is inserted and its `@font-face` is dropped, so the
  `url()` of the font file no longer counts as a missing resource. That moved
  1,788 files from `resource` to a measured result, and the `text` count grew
  because those pages now reach the text rule.
- The cascade reads `line-height`, `letter-spacing`, `word-spacing`,
  `white-space` and the simple `font` shorthand.
- Fails grew with the passes: a page that now renders can also disagree. Only a
  pass that a real browser confirms proves anything, and Chromium is a weak
  judge of a text page, because it draws the descriptive text of the case with
  a real font where the engine draws squares.
- A local `<link rel="stylesheet">` and a local `@import` become a `style`
  element before the checks, so a page whose only resource is a local sheet now
  renders. That moved two counts as well: a page that stopped at `resource` now
  reaches the next reason, and a page that painted one color now paints a box.
- The cascade expands `border`, `border-width`, `border-style`, `border-color`
  and `border-radius`, reads the image part of `background`, and keeps the top
  side of a border whose sides differ. Paint reads `border_style`,
  `border_radius` and `gradient` from the box, and layout fills them.
- A fail is not always a regression: a page that passed because both of its
  renders were wrong in the same way becomes a `fail` as soon as one side is
  right. `--verify-passes` says how many passes a real browser confirms, and
  that is the honest measure of the slice.
- A border style the painter does not draw, such as `double` or `groove`, still
  paints solid. A four-sided border keeps its top side, and a percentage radius
  stays square.
- A page whose only paint is the body background is uniform in both images, so
  it still skips as `blank`. Two boxes of two colors give a real comparison.
- Lot 2.1 covers `css/css-grid`: named grid lines and `<area>-start`/`-end` fall back through `grid-area`, `grid-column: span N` no longer collapses to one line, and `grid-lanes` gets column lanes and row lanes with shortest-lane placement, spans, gaps, virtual tracks, alignment containers and paint positions. Baseline keywords parse and item baseline alignment runs on regular grids; subgrid, fragmentation, full vertical baseline alignment and the complete grid-lanes rules stay out. Processing-instruction attribute methods move from `Node.prototype` to `ProcessingInstruction.prototype`, so a text node no longer throws "Illegal invocation" in the testharness. `css/css-grid` goes from 567 pass and 1,003 fail to 597 pass and 973 fail; the full run gains 61 pages and loses 36: 4,606 pass, 9,321 fail and 5,063 skip.
- CSS custom properties and `var()`, `@supports` flattening in `zip-style`, plus
  CSS `:dir()`, `:nth-child(An+B of S)` and `:nth-last-child(An+B of S)` in
  `zip-css`. `css/css-variables` reaches 162 pass, 5 fail and 16 skip, and
  `css/selectors` 145 pass, 56 fail and 25 skip. The tokenizer keeps CDATA
  blocks in styles and rejects bad strings and malformed declaration values, so
  XHTML reference styles now parse; 266 files that passed by comparing two
  unstyled pages become recorded failures. The full run gains 439 pages net:
  5,045 pass, 8,873 fail and 5,072 skip.

For the current full-run numbers, see [`conformance/README.md`](conformance/README.md):
10,084 pass, 13,597 fail and 2,919 skip of 26,600 `css/` reftest files.

- Baseline of 2026-12-22 (uncommitted tree) and resync: the full reftest run
  gives 14,240 pass, 9,908 fail and 2,452 skip of 26,600 cases; the full
  testharness run gives 1,268 pass, 7,098 fail and 22,240 skip of 30,606 files
  (22,238 skips are reftest and support files, not testharness cases). The
  committed expectation files were out of date: 284 reftest failures and 274
  harness failures were unrecorded, 49 reftest failures and 446 harness
  failures now pass, and 142 reftest skips and 95 harness skips became fails.
  The expectation files were reconciled with the run and both comparisons pass
  with `--complete`. The new failures are untriaged; the 49 and 446 passes are
  removed from the expectation files. The CSS rows of `conformance/README.md`
  were updated from these runs: 14,182 + 1,171 pass, 9,882 + 7,003 fail,
  2,450 skip and 154 not run.

- CSS backgrounds and layout (2026-12-22): `background-position` reads the
  three- and four-value forms with `center`; an inline-block with a background
  layer, a gradient, a mask, a border radius or an absolute child paints as a
  block box; an inline-block gives its declared height to absolute children;
  an absolute replaced box keeps its natural size unless both insets are set;
  inline border corners paint once; body `overflow` propagates to the viewport
  unless paint containment stops it. `css/css-backgrounds/background-origin`
  goes from 2 to 10 pass (the two `*_with_radius` cases stay recorded: the
  reference paints the image child unclipped while the test clips the
  background). Full reftest run: 14,358 pass, 9,766 fail and 2,476 skip of
  26,600 cases; the record row counts 14,301 pass, 9,742 fail, 2,475 skip and
  150 not run of 26,668, and the WPT total is 30,353 pass whole of 64,648
  (47.0 %).

- Scripted reftest resources (2026-12-22): the script path opened the page at
  `http://web-platform.test/...`, so the engine resolved local URLs against
  that origin and the runner rejected them as remote; every scripted page
  lost its images, fonts and other resources. The runner now maps that origin
  back to a suite-root path. Full reftest run: 14,376 pass, 9,754 fail and
  2,470 skip of 26,600 cases (+18 pass, -12 fail, -6 skip net). The run flips
  59 cases: 24 recorded failures and 8 skips now pass, 9 passes and 5 skips
  fail on newly loaded resources, and 13 move between fail and skip. Among
  the gains are `background-position-xy-three-four-values-passthru.html` and
  the object-view-box and image-orientation dynamic cases; newly recorded
  failures include `selection-image-002.html` (no selection paint) and the
  `object-view-box` fit cases. CSSOM `background-position-x/y` aliases are
  still absent: the passthru script's assignment is a no-op and the page
  passes on its original style. The record row counts 14,319 pass, 9,730
  fail, 2,469 skip and 150 not run of 26,668; the WPT total is 30,387 pass
  whole of 64,648 (47.0 %).

- Grid lanes intrinsic width and inline-grid shrink-to-fit (2026-12-22):
  `grid::intrinsic_width` now sizes regular track lists (`repeat`, `minmax`,
  flex and percentage tracks) through the track sizing path and falls back to
  it for grid-lanes; an `inline-grid` with auto inline size shrinks to fit its
  min and max content widths (unless it has auto-fill/fit or a subgrid); and
  `resolve_flex` subtracts the non-flex track sizes in a spanning item's
  contribution. Focused grid-lanes run: 530 pass, 425 fail, 21 skip of 976
  (from 519 pass, 436 fail, 21 skip; 11 fail to pass, no losses). A full
  reftest run in the shared tree gave 14,413 pass, 9,804 fail and 2,383 skip
  of 26,600 cases; the 21 css pages this change moves from fail to pass are
  the 11 grid-lanes cases, 5 inline-grid order cases, inline-grid multicol,
  shrink-to-fit aspect-ratio relayout, max-content child border box, percent
  columns shrinkwrap and the positioned dynamic change. Other moves in that
  run belong to parallel work not part of this change, so the record row adds
  only the 21: 14,340 pass, 9,730 fail, 2,469 skip and 150 not run of 26,668;
  the WPT total is 30,408 pass whole of 64,648 (47.0 %).

- Fit-tolerance percentage basis and transform text ownership (2026-12-22):
  a row-lanes grid resolves a percentage `fit-tolerance` against its used
  block size, taking the intrinsic row tracks, aspect ratio, stretch and the
  parent's definite block size into account; text runs now carry their owning
  box index, so a transformed sibling no longer moves another box's text.
  Zero-height relative boxes also shift their overflowing text. Focused
  grid-lanes run: 538 pass, 417 fail, 21 skip of 976 (from 530 pass, 425 fail,
  21 skip; 8 fail to pass, no losses); the transforms filter keeps
  `transform-propagate-inherit-boolean-001.html` green and gains `css-skew-001`
  and `fractional-scale-gradient-bg-obscure-red-bg`. A full reftest run in the
  shared tree gave 14,425 pass, 9,807 fail and 2,368 skip of 26,600 cases; the
  10 css pages this change moves from fail to pass are the 8 grid-lanes cases
  and the 2 transforms cases, with no losses. Other moves in that run belong
  to parallel work not part of this change, so the record row adds only the
  10: 14,350 pass, 9,730 fail, 2,469 skip and 150 not run of 26,668; the WPT
  total is 30,418 pass whole of 64,648 (47.0 %).

- Font shorthand in the reftest probe (2026-12-22): a `font` declaration with a
  line height, such as `font: 16px / 32px serif`, made the probe read the
  family list as `/ 32px serif`, so every such page kept the `text` skip. The
  probe now skips the optional `/ line-height` token after the size. A full
  reftest run before and after the change gives 272 flipped cases: 221 in
  `css/css-overflow/line-clamp`, 26 in `css/css-text/line-break`, 11 in
  `css/css-text/overflow-wrap`, 9 in `css/css-text/word-break` and 5 single
  cases elsewhere. Of the 272, 131 were skipped and now pass, and 141 were
  skipped and now fail; 2 old failure expectations were removed, 84 failure
  reasons were refreshed and 3 new failure lines were added. On the shared
  tree the full run goes from 14,425 pass, 9,948 fail and 2,227 skip to 14,556
  pass, 9,948 fail and 2,096 skip of 26,600 cases. The smoke set still matches
  its expectations.

- `line-clamp: auto` block size limit (2026-12-22): `zip-layout/src/text/clamp.rs`
  read only `max-height` for `line-clamp: auto`, and forced at least one line.
  It now takes the smaller of a definite `height` and a definite `max-height`,
  raises that to `min-height` when one exists, ignores a lone `min-height`, and
  keeps zero lines when the limit is zero. Full reftest run before and after:
  5 cases move from fail to pass with no losses, 4 of them in
  `css/css-overflow/line-clamp` (`line-clamp-auto-005`, `-011`, `-014`, `-037`)
  and one in `css/css-inline/text-box-trim/text-box-trim-line-clamp-auto-003`.
  The smoke set still matches its expectations.

- `ch` for a monospaced face (2026-12-22): `ch_advance` in
  `zip-layout/src/length.rs` used 0.58 em for every family except Ahem, but the
  monospaced face the suite registers has one advance of 0.512 em. A generic
  `monospace` family now resolves `ch` to 0.512 em. Full reftest run before and
  after: 25 cases move from fail to pass and 2 from pass to fail, net +23.
  `css/css-overflow/line-clamp` goes from 157 to 161 pass (6 gains, 2 losses:
  `block-ellipsis-024` exposes a leading-whitespace wrap difference and
  `block-ellipsis-bidi-002` exposes RTL ellipsis placement). The gains are 8
  line-clamp cases (including `line-clamp-balance-001`), 14 `css-text` cases
  and 3 `css-contain` cases. The smoke set still matches its expectations.

- `line-clamp`: `block-ellipsis: ""` no longer displaces content. An empty
  ellipsis now behaves like `no-ellipsis` in `line-clamp` and `block-ellipsis`.
  The fit check in `clamp::apply` also allows a small tolerance so an item that
  fits a line exactly is not dropped. Full reftest: 2 fail to pass, no losses
  (`block-ellipsis-024`, `block-ellipsis-bidi-002`). The line-clamp directory
  goes from 161 to 163 pass; totals 14584 to 14586 pass, 9920 to 9918 fail.
  Expectations and the smoke set match.

- Block-level `line-clamp` (2026-12-22): a clamped block now counts the lines
  of its subtree, then lays it out again with a line budget shared by its block
  children and inline content when it overflows. The scope suspends inside
  independent formatting contexts, fieldsets, floats and positioned boxes; past
  the clamp point in-flow boxes and floats are hidden, while positioned boxes
  still lay out. The ellipsis is applied by the text pass that holds the clamp
  point, with that pass's root inline style. Full reftest before and after: 26
  cases move from fail to pass with no losses, 25 in
  `css/css-overflow/line-clamp` (including `line-clamp-005`, `-006`,
  `-with-block-in-inline-001`, `webkit-line-clamp-009` to `-013`) and one in
  `css/css-multicol`. `css/css-overflow/line-clamp` goes from 163 to 188 pass;
  totals 14,586 to 14,612 pass and 9,918 to 9,892 fail. Expectations and the
  smoke set match.

- Baseline and paint-gap split (2026-12-22, commit 9efda51): a full reftest
  run gives 26,600 case files, 14,632 pass, 9,872 fail and 2,096 skip. The
  committed expectations lagged the engine by 14 new failures and 125 new
  passes; both are synced in `wpt.reftest.expectations` and the full compare
  passes with `--complete`. A uniform same-color pair now records a different
  skip reason when either page holds visible content outside the document
  containers: 887 of the 958 same-color skips are paint-gap skips, and 71 are
  honest blank pairs. No pass, fail or skip count moves. The queue with the
  split is in `target/css-queue/queue.md`.

- CSS testharness baseline (2026-12-22, commit `fe7a868`): a full
  `zip-wpt-harness css` run with the release binary rebuilt at the current
  HEAD gives 8,871 testharness files: 1,411 pass, 6,950 fail and 510 skip
  (508 manual tests, 2 worker runtime). The earlier full run had used a binary
  built before the `zip-style` commits of 22:19 to 22:43, which moved 19
  files. `wpt.css.expectations` is synced from the fresh run: 85 stale pass
  entries removed, 17 new failures and 508 skips added (7,831 entries), and
  `zip-conformance compare --complete` and `check` pass. The 17 new failures
  sit in parsing and computed style (`css-animations/parsing`,
  `css-gaps/parsing`, `css-logical/parsing`, `css-scroll-snap/parsing`,
  `css-text/parsing`, `css-cascade/revert-val-005`) and still need a cause
  check. The 364 `skip` entries that stay in the file are files the runner
  now calls "not a testharness test".

- Form widget fallback boxes (2026-12-22): the text pass now gives a
  checkbox, a radio button, a color well, a meter and a progress bar a
  fallback box with a 1 px solid `#767676` user agent border and a fixed
  intrinsic size (13x13, 13x13, 44x23, 80x16 and 160x16). The layout places
  them through `Control` in `zip-layout/src/text/control.rs`; `width` and
  `height` stay out of the user agent style so `auto` still reaches the
  intrinsic size. `compute-kind-widget-generated` goes from 274 pass and 528
  skip to 494 pass and 308 skip; the 220 removed skips leave
  `wpt.reftest.expectations`. The `css/css-ui` reftest scope compares green
  and the 12 cases that the earlier, wider version broke (a border on every
  input, including text fields and range sliders) stay pass. Text fields and
  range sliders keep their previous rendering for now: they need `box-sizing`,
  percentage height, `visibility: hidden` and `:required` first. The full
  reftest run could not be used to gate this change: concurrent edits of the
  runner script (`script.rs`, `prelude.rs`) left 109 dynamic and invalidation
  cases failing. Four `css/css-ui` cases move from skip to fail with the new
  border and stay recorded as skips until they are fixed: the two
  `accent-color-*` checkbox and radio cases and the two
  `appearance-progress-bar-002` cases.

- Form widget fallback boxes for text fields, buttons and range sliders
  (2026-12-23): a default or `type=text`, `search`, `button`, `submit`,
  `reset` or `range` input now takes a fallback box with the same 1 px
  `#767676` border as the earlier widgets, with intrinsic sizes 130x20 for
  text, search and range and 50x20 for buttons. A block-level widget keeps the
  block path, a hidden control paints no box, and `:required` and `:optional`
  now match their form controls. Full reftest run: 26,600 case files, 15,131
  pass, 9,919 fail, 1,550 skip (before: 14,632 pass, 9,872 fail, 2,096 skip).
  The `css/css-ui` scope goes from 605 pass, 28 fail, 332 skip to 927 pass, 33
  fail, 5 skip; all 308 `compute-kind-widget-generated` skips are gone. Seven
  cases that passed before now fail because the range and text boxes are
  measured: `flexitem-stretch-range`, `selection-input-011`,
  `range-percent-intrinsic-size-2` and `-2a` and three
  `css-writing-modes/forms` range cases. They stay recorded as failures in
  `wpt.reftest.expectations`. `selector-required` and
  `selector-required-type-change-002` pass, and `line-clamp-form-input-003`
  passes. The `css/css-ui` reftest scope compares green. The full compare is
  not green on this tree: 24 script-driven cases fail from another agent's
  uncommitted zip-js edits, not from this change.

- Script skip classification (2026-12-23): `zip-wpt-reftest` now names the
  missing feature when a scripted page cannot finish, instead of one flat
  "a page runs a script". The 389 script skips split into 130 Layout API
  worklets, 100 unnamed script failures, 97 animation-event waits, 48 view
  transitions, 12 module scripts and 2 Paint API worklets. The skip reasons in
  `wpt.reftest.expectations` are synced from the run of those 389 cases; no
  pass, fail or skip count moves.

- Script error detail (2026-12-23): the reftest prelude now records the first
  script error a page throws (caught in load, timer and frame callbacks, and
  the harness `scriptError` hook) and the runner appends it to the `script`
  skip reason. Of the 100 unnamed script skips, 39 now name the failure:
  20 miss `getBoundingClientRect` or `getClientRects`, 14 miss `scrollTo` or
  `scrollBy`, 2 miss `image.decode`, 1 misses `ResizeObserver`, 1 hits
  `adoptedStyleSheets must be a sequence`, and 1 sets `disabled` on a null
  element. The other 61 give no message, mostly because the rejection is
  asynchronous. A full reftest run gives the same pass count (15,131) and no
  pass or fail moves from this runner change.

- Script skips from rejected promises (2026-12-23): the reftest prelude now
  attaches a rejection handler to the promise a load, timer or frame callback
  returns, so an `async` callback that throws names its error, and the
  animation-wait token list also covers `animationstart`, `transitionstart`,
  `animationiteration`, `waitForCompositorReady`, `waitForAllAnimations` and
  `.animate(`. Of the 100 unnamed script skips, 19 more now say "waits for an
  animation event" and 5 more carry an error message (two `Attr` illegal
  invocation, two `getBoundingClientRect`, one testdriver `action_sequence`).
  The 389 script skips now split into 130 Layout API worklets, 116
  animation-event waits, 48 view transitions, 12 module scripts, 2 Paint API
  worklets, 44 with an error message, and 37 still without a name. No pass,
  fail or skip count moves; the 300-case smoke set matches its expectations.

- Block direction from computed style (2026-12-23): `direction` now comes only
  from the computed style, which already carries the cascade, inheritance and
  the HTML `dir` presentational hint. The old ancestor `dir` attribute walk
  ignored a declared `direction: ltr` inside a `dir="rtl"` parent. Three
  `css/css-writing-modes` block bidi reftests pass: `block-embed-002`,
  `block-override-002` and `block-override-isolate-002`.

- Vertical auto width shrink-to-fit (2026-12-23): in a vertical writing mode
  an automatic block-axis width now takes the thickness of the inline content
  columns (fit-content) for block boxes and for the page body with inline
  content only. Grid, flex and table children keep the size their parent
  layout gives them. A `css/css-writing-modes` reftest run goes from 366 to
  386 pass (740 fail, 47 skip; 1173 files): 21 files pass, including
  `line-box-direction-vrl-002`, `available-size-020/021`,
  `vertical-alignment-002/004/006`, `text-baseline-vrl-002/004` and
  `sideways-inline-001`. One loss: `text-combine-upright-inherit-all-002`
  (first difference at (20, 53)).

- Writing modes computed values and lazy geometry (2026-12-23): the writing
  modes keyword properties now validate and canonicalize their values
  (`writing-mode` legacy `lr`/`rl`/`tb` forms, `text-orientation:
  sideways-right`, `text-combine-upright` `digits` with an integer or
  `calc()`), and `getComputedStyle` answers their inherited or initial value
  when a declaration is missing. `@media` and rule values are canonicalized
  in the computed style too. `register_lazy` now installs the lazy global
  accessor before it registers the domain name, so the named property lookup
  on the global no longer starts the SVG geometry installer before its lazy
  getters exist; `getBoundingClientRect` and `getClientRects` are present
  again in page realms. Focused `css/css-writing-modes` harness run: 89 files,
  41 pass, 48 fail (was 22 pass, 67 fail); 19 new passes and no loss. The 11
  spec files that moved to pass leave `wpt.css.expectations`; a full row run
  and the conformance page update stay for the next full baseline. The one
  remaining parsing failure, `text-combine-upright-parsing-digits-002.html`,
  is a pinned upstream duplicate id and selector that cascades to `digits 3`
  for the case that expects `digits 2`.

- Logical sizes and viewport scroll direction (2026-12-23): `getComputedStyle`
  maps `inline-size`, `block-size`, `min-*` and `max-*` to the physical
  width or height for the element's writing mode, and clamps an explicit
  pixel size by its physical min and max. The root scroll clamp reads the
  body's writing mode and direction for the viewport, so `scrollLeft` follows
  the propagated principal flow. Focused `css/css-writing-modes` harness run:
  89 files, 46 pass, 43 fail (was 41 pass, 48 fail); 5 new passes and no loss.

- Initial values and inheritance for computed style (2026-12-23): the CSS
  property table of zip-style now feeds `getComputedStyle`. Every known
  property answers its inherited or initial value when it has no declaration,
  and every property with an initial value has a declaration getter. The
  logical size properties map `inline-size`/`block-size` and their min/max
  forms to physical width and height with the writing mode. `justify-items`
  and `justify-self` validate their grammar, canonicalize `flex-start` and
  `flex-end` to flow-relative words, and `justify-items` follows the `legacy`
  value of its parent. Focused runs: `css/css-grid/inheritance.html` 20/20,
  `css/css-align/inheritance.html` 16/16, four `css/css-align/parsing` files
  pass; `css/css-writing-modes` stays 46 pass, 43 fail.

- `css/css-align` scope pass (2026-12-23): every subfolder scope of
  `css/css-align` ran with `tests/tools/run-subdir.sh` and compared against
  `wpt.css.expectations`. 17 files moved to pass from the initial and
  inherited values work: two `content-distribution` files, eight
  `default-alignment` files, one `gaps` file, six `self-alignment` files. No
  scope showed an unexpected failure. Remaining failures are layout files;
  `distribution-values` holds only one skipped file.

- Alignment keyword grammar in computed style (2026-12-23): `align-content`,
  `justify-content`, `align-items` and `align-self` now validate their
  keywords, reject invalid words, serialize `first baseline` as `baseline`,
  and convert `flex-start`/`flex-end` to `flow-start`/`flow-end` in the
  computed value. `css/css-align/parsing` goes from 13 to 24 pass files (11
  new): the computed, invalid and valid files of `align-content`,
  `align-items` and `align-self`, plus the computed and invalid files of
  `justify-content`. Remaining failures in the scope are the gap family and
  the `place-*` shorthands.

- Gap and `place-*` shorthands in computed style (2026-12-23): `gap`,
  `place-content`, `place-items` and `place-self` now expand into their
  longhands in the declaration and computed-item paths, and the legacy
  `grid-gap`, `grid-row-gap` and `grid-column-gap` names resolve to the modern
  properties. The gap longhands validate `normal` or a non-negative
  length-percentage, compute `calc()` against the element font size and clamp
  a negative result to `0px`, and the computed shorthands serialize from the
  computed longhands. `justify-items: normal` no longer inherits a parent
  `legacy` value; only `legacy` alone inherits it. `css/css-align/parsing` goes
  from 24 to 50 pass files (797 tests, 0 fail, 0 skip). Focused
  `content-distribution` and `default-alignment` harness runs move 7 and 5
  files from fail to pass with no unexpected failure. A full row run and the
  conformance page update stay for the next full baseline.

- Gap CSSOM serialization and align parsing scopes (2026-12-23): `parse()`
  now expands the gap and `place-*` shorthands, and declaration serialization
  collapses `row-gap` and `column-gap` into `gap` when both can form one
  value (a CSS-wide keyword mixed with another value serializes as empty).
  The computed style drops an invalid gap value that came from a stylesheet
  instead of keeping it. `css/css-align/gaps` moves 9 files from fail to pass
  (10 remain, all animation interpolation); the focused
  `content-distribution`, `default-alignment` and `self-alignment` scopes gain
  3, 3 and 7 more pass files. `css/css-align/parsing` stays 50 of 50 pass.

- First baseline from a stylesheet in computed style (2026-12-23): the
  computed style now canonicalizes `first baseline` to `baseline` for the six
  alignment longhands when the value comes from a stylesheet, as the
  declaration path already did. `css/css-align/default-alignment` now passes
  19 of 19 files, `self-alignment` 16 pass with 0 fail and 9 skips, and
  `content-distribution` 16 pass with 1 fail and 1 skip; the one failure left
  there needs scroll-container layout (`offsetLeft`).

- Grid parsing and shorthands in computed style (2026-12-23): a new grid value
  module parses, validates and canonicalizes `grid-auto-flow`, `grid-template-areas`,
  the auto track lists and the `grid-row`, `grid-column`, `grid-area`,
  `grid-template` and `grid` shorthands, including line names, `repeat()`,
  `span` placement rules and scope-wide keyword mixing. Shorthand expansion now
  inserts all longhands, deduplicates grid longhands in declaration order and
  CSSOM `cssText` collapses grid longhands into `grid` or `grid-template` when
  they can round-trip. Focused `css/css-grid/parsing` run: 61 files, 38 pass,
  22 fail, 1 skip; 1600 tests, 1260 pass, 340 fail. The 31 newly passing files
  are removed from `wpt.css.expectations`; remaining failures are the layout
  computed track files, the two content-sized column resolution files, the
  node-not-connected case and the computed `grid-area` math cases.

- Flex shorthands and parsing in computed style (2026-12-24): the `flex` and
  `flex-flow` shorthands parse, validate, expand and serialize with their
  longhands, including the `none` keyword, the grow/shrink and basis order
  rules, the flex-flow default elision and pending `var()` values. The
  `flex-basis` longhand validates keywords, non-negative lengths and
  percentages, `fit-content()` and `stretch()` values, and computes calc()
  lengths against the element font size. `order` is an integer, the twelve
  `-webkit-` flex aliases map to their modern names, and CSSOM `cssText`
  collapses the flex and flex-flow longhands into their shorthands. Focused
  `css/css-flexbox/parsing` run: 12 of the 14 failing files move to pass
  (`flex-computed` and `flex-valid` still fail on calc() serialization). The
  focused `css/css-flexbox/getcomputedstyle` run adds 33 more pass files. The
  45 passing files are removed from `wpt.css.expectations`; a full row run and
  the conformance page update stay for the next full baseline.

- Canonical calc() serialization and numeric calc() evaluation (2026-12-24):
  a new math serialization module canonicalizes `calc()` values for flex
  numbers and `flex-basis`: pure numeric terms fold, a percentage term moves
  before a length term, and a literal factor moves before a function factor.
  The zoom math evaluator is shared to evaluate numeric and length `calc()`
  values with `sign()` resolved and container units measured against the
  nearest sized ancestor, so computed `flex-grow`, `flex-shrink` and
  `flex-basis` values become numbers or pixels. `css/css-flexbox/parsing`
  now passes its 30 files whole (0 fail), and the focused
  `css/css-flexbox/getcomputedstyle` run stays at 67 pass and 9 fail. The two
  last parsing lines are removed from `wpt.css.expectations`.

- Numeric calc() for opacity, tab-size and z-index (2026-12-24): `opacity`
  and `tab-size` validate their values and computed `calc()` results;
  `opacity` resolves numeric and percentage `calc()` values and clamps them
  to 0..1, `tab-size` resolves number and length `calc()` values with clamp
  at 0 and rejects mixed or percentage sums, and `z-index` evaluates its
  `calc()` to a rounded integer. `css/css-values/calc-numbers.html` (12/12)
  and `css/css-values/calc-integer.html` (7/7) pass whole and their two
  lines are removed from `wpt.css.expectations`.

- Validate HTML width and height values (2026-12-24): `width` and `height`
  now check their grammar like the other size properties, so invalid `calc()`
  and `round()` values are rejected. `css/css-values/calc-invalid-parsing.html`
  passes all 6 tests and its line is removed from `wpt.css.expectations`.

- Math in transform scale and letter-spacing calc (2026-12-24): the shared
  math evaluator now reads `infinity` and `NaN` and returns `NaN` from
  `sign()`, and `transform: scale()` evaluates `calc()`, `abs()` and `sign()`
  to a canonical `scale(calc(...))` value. `letter-spacing` validates its
  value and keeps its computed length or percentage against the HTML value.
  `css/css-values/signs-abs-serialize.html` (16/16) and
  `css/css-values/calc-letter-spacing.html` (6/6) pass whole and their two
  lines are removed from `wpt.css.expectations`.

- Math pow() and sibling-index() (2026-12-24): the shared math evaluator
  supports multi-argument calls, `pow()`, `sibling-index()`, `min()`, `max()`
  and `clamp()`, and signed zero from `sign()`. Number properties close
  missing parentheses in their `calc()` before canonical serialization, and
  `column-count`, `orphans` and `widows` compute their `calc()` to a positive
  integer. `css/css-values/calc-complex-unresolved-serialize.html` passes
  all 12   tests and its line is removed from `wpt.css.expectations`.

- Percentage type in math functions (2026-12-24): the shared math evaluator
  keeps percentages as their own type, so a mixed number and percentage in
  `round()`, `mod()` and `rem()` is invalid, while `opacity` and `zoom` still
  resolve percentage values. `css/css-values/round-mod-rem-invalid.html`
  passes all 108 tests, and `round-mod-rem-serialize` and `calc-numbers`
  still pass. Its line is removed from `wpt.css.expectations`.

- Math round(), mod() and rem() serialization (2026-12-24): the shared math
  evaluator accepts `round()` with its strategies, `mod()` and `rem()`, and
  `NaN` as a number type. `opacity` validates and computes these math
  functions, and   `transform: scale()` computes them to a matrix on HTML
  elements. `css/css-values/round-mod-rem-serialize.html` passes all 24
  tests and its line is removed from `wpt.css.expectations`.

- Math used values across numeric properties (2026-12-24): the shared math
  evaluator handles time, resolution and flex types, division by zero
  (infinity and NaN), infinite `round()` steps and default `round()` on every
  type. Computed values now resolve math and plain values for `margin-left`,
  `rotate`, `transition-delay`, `image-resolution`, `grid-template-rows`,
  `scale` and `z-index`, missing parentheses close at end of value, and
  `font-size: 0` is no longer ignored. `css/css-values/signs-abs-computed.html`
  (239/239) and `css/css-values/round-mod-rem-computed.html` (243/243) pass
  whole and their two lines are removed from `wpt.css.expectations`.

- Trigonometric math functions (2026-12-24): the shared math evaluator reads
  the `pi` and `e` constants and the `sin()`, `cos()`, `tan()`, `asin()`,
  `acos()`, `atan()` and `atan2()` functions over number, angle, length and
  time types, and it rejects a unary plus sign. The `scale` property folds a
  constant math function into `calc(...)` and keeps a context-dependent value
  written, and `transform: rotate()` serializes angle math as
  `calc(...deg)` or `calc(NaN * 1deg)`. `flex-basis` keeps an unresolved
  `calc()` whose canonical form is missing. Focused runs:
  `css/css-values/sin-cos-tan-computed.html` (32/32),
  `sin-cos-tan-serialize.html` (270/270),
  `acos-asin-atan-atan2-computed.html` (52/52) and
  `acos-asin-atan-atan2-serialize.html` (62/62) pass whole, and their four
  lines are removed from `wpt.css.expectations`. `signs-abs-computed`,
  `round-mod-rem-computed`, `round-mod-rem-invalid`, `calc-numbers` and
  `calc-integer` stay green.

- Exponential and root functions (2026-12-24): the shared math evaluator
  reads `exp()`, `log()` with an optional base (natural log by default),
  `sqrt()`, `hypot()` and `pow()` with CSS NaN rules, scientific notation,
  and the `hypot()` argument type in `mathType()`. A comma split keeps no
  separator, `opacity` and transform `scale()` fold the new number functions,
  `letter-spacing` accepts a mixed `hypot()`, and `outline-offset` validates
  its length math. Focused runs: `css/css-values/exp-log-compute.html`
  (59/59), `exp-log-invalid.html` (48/48), `exp-log-serialize.html` (19/19),
  `hypot-pow-sqrt-computed.html` (127/127), `hypot-pow-sqrt-invalid.html`
  (49/49) and `hypot-pow-sqrt-serialize.html` (25/25) pass whole, and the
  four recorded lines are removed from `wpt.css.expectations`.

- Canonical `calc()` serialization (2026-12-24): the math serializer follows
  the CSS Values 4 simplification and sort rules. Nested `calc()` calls unwrap,
  numeric terms of one unit fold, absolute units convert to `px` (angles to
  `deg`, time to `s`, resolution to `dppx`), a sum serializes numbers first,
  then percentages, then dimensions sorted by unit ASCII case-insensitively,
  and a product puts its numeric factors first. A number factor distributes
  over a parenthesized sum of numeric values. `width` and `height` accept
  `calc()`, `min()`, `max()` and `clamp()` length values through this path,
  so `min()` and `max()` with a nested `calc()` serialize their argument
  without the wrapper. The full relative-length unit set is recognized by
  `mathType()`. Focused runs: `css/css-values/calc-serialization.html` (1/1),
  `calc-serialization-002.html` (24/24), `calc-serialize.html` (4/4) and
  `calc-dimension-serialization-order.html` (44/44) pass whole, and their
  four recorded lines are removed from `wpt.css.expectations`.
  `css/css-flexbox/parsing`, `calc-numbers`, `calc-integer`,
  `calc-invalid-parsing`, `signs-abs-serialize`, `signs-abs-computed`,
  `round-mod-rem-serialize`, `round-mod-rem-computed` and
  `calc-complex-unresolved-serialize` stay green.

- Infinity and NaN in math values (2026-12-24): the math serializer folds
  `NaN` and `infinity` through products, sums, division, `min()`, `max()` and
  `clamp()`, and serializes a non-finite dimension as `NaN * 1px` or
  `infinity * 1deg` in canonical units (`px`, `deg`, `s`, `dppx`, with `x`
  mapped to `dppx`). `mathType()` classifies time, angle and resolution
  units, splits unary signs correctly and types `min()`/`max()` arguments by
  expression. `animation-duration` and the other time properties validate and
  serialize time math, `background-image` canonicalizes resolution math inside
  `image-set()`, and `rotate()` serializes infinite angles in canonical form
  and accepts `min()`, `max()` and `clamp()`. Focused runs:
  `css/css-values/calc-infinity-nan-serialize-angle.html` (30/30),
  `calc-infinity-nan-serialize-length.html` (41/41),
  `calc-infinity-nan-serialize-number.html` (31/31),
  `calc-infinity-nan-serialize-resolution.html` (29/29),
  `calc-infinity-nan-serialize-time.html` (29/29) and
  `minmax-angle-serialize.html` (38/38) pass whole, and their six recorded
  lines are removed from `wpt.css.expectations`. `calc-serialization*`,
  `calc-dimension-serialization-order`, `calc-numbers`, `calc-integer`,
  `calc-invalid-parsing`, `calc-complex-unresolved-serialize`,
  `signs-abs-serialize`, `signs-abs-computed`, `round-mod-rem-serialize`,
  `round-mod-rem-computed`, `acos-asin-atan-atan2-serialize`,
  `sin-cos-tan-serialize`, `sin-cos-tan-invalid`, `minmax-angle-invalid` and
  `css/css-flexbox/parsing` stay green.

- Computed infinity and NaN math values (2026-12-24): computed math results
  fold NaN to zero and clamp an infinity to a large finite value
  (`100000000`). `CSS.supports` validates the size properties through
  `prepareDeclaration`, `rotate()` computes a non-finite angle as zero, and
  computed `width`, `height`, `margin-left`, `animation-duration`,
  `transition-delay`, `scale` and `translate` evaluate their math. The
  `translate` property joins the property list, validates its grammar and
  serializes canonical length-percentage components with trailing zero `px`
  values omitted. Focused runs:
  `css/css-values/calc-infinity-nan-computed.html` (73/73),
  `css/css-transforms/parsing/translate-parsing-computed.html` (19/19) and
  `translate-parsing-valid.html` (20/20) pass whole; `translate-parsing-invalid`
  stays green, and the three recorded lines are removed from
  `wpt.css.expectations`.

- Division by zero in `calc()` serialization (2026-12-24):
  `css/css-values/calc-catch-divide-by-0.html` passes whole (21/21) with the
  current math folding; its recorded expectation line is removed from
  `wpt.css.expectations`.

- Nested `calc()` and `var()` (2026-12-24): `left`, `right`, `top` and
  `bottom` validate their offset grammar and serialize nested `calc()` in
  canonical form, `border` canonically serializes a math width token, a sum
  wraps a negative product term, and computed declarations substitute
  `var(--name[, fallback])` from the element's custom properties before
  resolving math. `css/css-values/calc-nesting.html` (8/8) and
  `calc-nesting-002.html` (12/12) pass whole and their recorded lines are
  removed from `wpt.css.expectations`.

- Negative sine in computed `rotate()` (2026-12-24): the computed matrix
  formats the negated sine with `fmtNum` instead of prefixing `-` to an
  already negative value, so angle `calc()` cases with a negative sine no
  longer produce `--...` and `NaN`. `css/css-values/calc-angle-values.html`
  passes whole (27/27) and its recorded line is removed from
  `wpt.css.expectations`.

- Percentage in number math functions (2026-12-24): division of two values of
  the same kind now yields a number (`400px / 100px`), so percentages resolve
  against the containing block width inside `round()`, `sign()`, `mod()` and
  the other number functions. `css/css-values/calc-percentage-in-number-functions.html`
  passes whole (21/21) and its recorded line is removed from
  `wpt.css.expectations`.

- `min()`, `max()`, `clamp()` and `progress()` math (2026-12-24): math
  validation rejects bad `min`/`max`/`clamp` arguments and `none` misuses in
  `progress()`, `progress()` parses, folds and serializes with or without
  `no-clamp`, division of equal kinds folds to a number, products flatten
  through parentheses, and `clamp(none, ..., ...)`/`clamp(..., none)` map to
  `min`/`max` in canonical order. Length math properties (`margin-*`,
  `padding-*`, `border-*-width`, `text-indent`, `word-spacing`) validate math
  values, declarations strip comments, `lengthFactor` resolves container and
  root-relative units (`cqw`, `cqh`, `rex`, `rch`, `rcap`, `ric`), computed
  math resolves lengths and percentages and keeps percentage math, and
  `rotate3d()` normalizes its axis and accepts math arguments. `rgb()`
  channels accept validated math including `none` in `clamp()`, relative
  `rgb(from ...)` channels evaluate math, and `color` joins the validated color
  properties (invalid hex/RGB/HSL and contrast-color values are rejected; known
  color functions still pass through). Focused runs:
  `css/css-values/minmax`, `css/css-values/clamp` and
  `css/css-values/progress` pass whole (31 files, 1020 tests) and their 28
  recorded lines are removed from `wpt.css.expectations`.
  `css/css-color/parsing` gains four whole passes
  (`color-invalid`, `-hex-color`, `-hsl`, `-rgb`) and keeps
  `color-invalid-contrast-color-function` green; their four lines are removed.
  `css/css-color/parsing` has no unexpected failures against the expectations
  in its focused run; the `url/` suite (1376 cases) and the html5lib parser
  cases (62 files, 1973 cases) stay green.

- Forced color adjust property (2026-12-25): `forced-color-adjust` accepts
  `auto`, `none` and `preserve-parent-color`, rejects other values, inherits,
  and reports its initial value `auto`. `css/css-forced-color-adjust` passes
  whole (4 files, 14 tests) and its three recorded lines are removed from
  `wpt.css.expectations`. The `css/` count moves to 16,799 pass and 16,267 fail;
  the global count moves to 32,678 pass and 26,774 fail.

- Conformance record refresh (2026-12-25): `css/css-env` (13 files),
  `css/css-parser-api` (1 file) and `css/css-device-adapt` (7 files) pass
  whole, so their stale expectation lines are removed and their record rows
  read 13/0/0, 1/0/0 and 7/0/0. The `css/` count moves to 16,819 pass and
  16,247 fail; the global count moves to 32,698 pass and 26,754 fail.

- Text size adjust property (2026-12-25): `text-size-adjust` accepts `auto`,
  `none` and non-negative percentages, canonicalizes percentage math,
  inherits and reports its initial value `auto`. Computed value turns `none`
  into `100%` and evaluates percentage math including `sibling-index()`.
  `css/css-size-adjust` passes 4 files and 19 tests
  (`text-size-adjust-valid.html`, `text-size-adjust-invalid.html`,
  `text-size-adjust-computed.html`, `inheritance.html`); their three stale
  expectation lines are removed. The animation interpolation file stays a
  recorded failure until the shared animation interpolation support is fixed.
  The `css/` count moves to 16,822 pass and 16,244 fail; the global count moves
  to 32,764 pass and 26,688 fail.

- Will change property (2026-12-25): `will-change` validates the grammar
  `auto | <animateable-feature>#`: `auto` alone, or a comma list of
  `scroll-position`, `contents` and `<custom-ident>` identifiers that exclude
  the CSS-wide keywords, `default`, `will-change`, `none` and `all`. Custom
  identifiers keep their case and keyword values serialize in lowercase.
  `css/css-will-change` passes whole (5 files, 173 tests); its four recorded
  lines are removed from `wpt.css.expectations`. The `css/` count moves to
  16,826 pass and 16,240 fail; the global count moves to 32,778 pass and
  26,674 fail.

- Overscroll behavior properties (2026-12-25): `overscroll-behavior-x`, `-y`,
  `-inline` and `-block` accept `contain`, `none`, `auto` and `chain` with
  initial value `auto`; the `overscroll-behavior` shorthand expands and
  coalesces its two axes; `-inline` and `-block` map to the physical axes by
  writing mode. `css/css-overscroll-behavior` parsing, inheritance and logical
  files pass whole (5 files, 82 tests); four recorded lines are removed from
  `wpt.css.expectations`, and the remaining seven files wait on scroll
  propagation support. The `css/` count moves to 16,830 pass and 16,236 fail;
  the global count moves to 32,782 pass and 26,670 fail.

- Color adjust properties (2026-12-25): `color-scheme` accepts `normal` or a
  list of scheme idents with an optional `only` keyword at the start or the
  end, rejects CSS-wide keywords, `default` and `normal` in a list, and
  serializes `only` at the end; `print-color-adjust` accepts `economy` and
  `exact` with initial value `economy` and inheritance, and `color-adjust`
  is its alias. `css/css-color-adjust` inheritance and parsing files pass
  whole (5 files, 63 tests); five recorded lines are removed from
  `wpt.css.expectations`, and the rendering and animation files wait on dark
  color scheme support and animation interpolation. The `css/` count moves to
  16,835 pass and 16,231 fail; the global count moves to 32,787 pass and
  26,665 fail.

- Content, quotes and bookmark properties (2026-12-25): `content` parses the
  content list with strings, quote keywords, `url()`, gradients, `counter()` and
  `counters()` with `decimal` omission and `symbols()` counter styles, escaped
  identifiers and an optional `/` alt-text list; computed values resolve
  lengths in gradients and canonicalize direction, colors, shapes and angles.
  `quotes` accepts `none`, `auto`, `match-parent` or an even list of strings,
  and `bookmark-level` and `bookmark-state` accept their keywords with initial
  values `none` and `open`. Pseudo-elements `::before` and `::after` compute
  `content: none`. The parsing files, `computed-value.html`, `inheritance.html`
  and `element-replacement-dynamic-002.html` pass (9 files, 234 tests); nine
  recorded lines are removed from `wpt.css.expectations`, and the animation and
  no-interpolation files stay recorded failures. The `css/` count moves to
  16,844 pass and 16,222 fail; the global count moves to 32,807 pass and
  26,645 fail.

- Lists and counters (2026-12-26): `counter-reset`, `counter-increment` and
  `counter-set` parse their counter lists, insert the omitted default integers,
  accept `reversed()` only for `counter-reset` and resolve `calc()` integers
  in computed values. `list-style-type` accepts keywords, strings,
  counter-style names and `symbols()`, `list-style-image` accepts images and
  gradients, and the `list-style` shorthand expands and serializes its three
  longhands including `none` ambiguity. All 23 parsing files of
  `css/css-lists` and its inheritance and counter files pass (32 of 38
  testharness files pass); 19 recorded lines are removed from
  `wpt.css.expectations`. The remaining failures wait on animation, layout
  margin collapsing and tree-scope transitions.   The `css/` count moves to
  16,866 pass and 16,203 fail; the global count moves to 32,849 pass and
  26,606 fail.

- Counter styles (2026-12-26): `@counter-style` rules parse escaped
  identifier names, reject reserved, CSS-wide and non-overridable names,
  ASCII-lowercase predefined names, accept image and string symbols, accept
  either order of weight and symbol in `additive-symbols` and `pad`, accept
  `infinite` as the first `range` endpoint, validate `speak-as`, canonicalize
  predefined and legacy alias names in `list-style-type` and `content`, and
  name the `CSSCounterStyleRule` IDL accessors. All 13 recorded failures of the
  `css/css-counter-styles` testharness row pass; only the manual
  `speak-as-manual.html` stays skipped. The `css/` count moves to
  16,879 pass and 16,190 fail; the global count moves to 32,886 pass and
  26,569 fail.

- Block step (2026-12-26): `block-step-size`, `block-step-insert`,
  `block-step-align` and `block-step-round` parse and compute their values,
  and the `block-step` shorthand expands and serializes its longhands in size,
  insert, align, round order. All 10 recorded failures of
  `css/css-rhythm/parsing` pass; the two `computedstyle` layout files stay
  recorded. The `css/` count moves to 16,889 pass and 16,180 fail; the global
  count moves to 32,896 pass and 26,559 fail.

- Dynamic range limit (2026-12-26): `dynamic-range-limit` parses the
  `standard`, `constrained` and `no-limit` keywords and nested
  `dynamic-range-limit-mix()` lists with validated percentages, inherits, and
  computes normalized weights in `standard`, `constrained`, `no-limit` order
  with duplicate keywords merged and single-surviving keywords simplified. The
  `computed.html`, `inheritance.html` and `parsing.html` files of
  `css/css-color-hdr` pass; the `color()` files stay recorded. The `css/` count
  moves to 16,892 pass and 16,177 fail; the global count moves to 32,899 pass
  and 26,556 fail.

- Page rules (2026-12-26): `page` parses and computes as a non-inherited
  property, `size` validates as an `@page` descriptor, `@page` selectors and
  escaped names parse, and margin at-rules build `CSSMarginRule` children with
  their own declarations. `CSSPageRule` exposes its `style` and `cssRules` and
  serializes page and margin declarations with a collapsed `margin` shorthand.
  All nine `css/css-page/parsing` files pass, along with
  `css/css-page/inheritance.html`, `cssom/page-001.html`,
  `cssom/margin-001.html` and `page-rule-declarations-002.html`. The `css/`
  count moves to 16,905 pass and 16,164 fail; the global count moves to
  32,912 pass and 26,543 fail.

- 2026-12-26: finished the `css/css-page` CSSOM and descriptor gaps. All
  recorded `css/css-page` testharness files now pass.

- 2026-12-26: finished the `css/css-box/parsing` cluster. Margin and padding
  shorthands, percentage resolution, `margin-trim` and overflow validation now
  pass every recorded file in the directory.

- 2026-12-26: finished the `css/css-contain/parsing` files. `contain` parsing,
  computed values and inheritance now pass.

- 2026-12-26: finished the `css/css-display/parsing` files, including the
  tentative `grid-lanes` values.

- 2026-12-26: finished the `css/css-ruby/parsing` valid and invalid files.

- 2026-12-26: finished the `css/css-shapes/parsing` files, including computed
  shape serialization.

- 2026-12-26: finished the `css/css-inline/parsing` files, including computed
  `line-height` math and the `vertical-align` shorthand.

- 2026-12-26: finished the `css/css-sizing/parsing` files, including the
  `size`, `min-size` and `max-size` shorthands, `stretch()` and computed
  min/max size values.

- 2026-12-26: finished the `css/css-masking/parsing` files, including clip
  basic shapes, the `mask` shorthand and mask computed gradients.

- 2026-12-26: finished the `css/css-scroll-snap/parsing` files, including
  scroll margin and padding shorthands, logical properties and computed values,
  plus scroll snap type, align and stop parsing.

- 2026-12-26: finished the `css/css-contain/content-visibility/parsing` files.

- 2026-12-26: finished the `css/css-paint-api/parsing` files.

- 2026-12-26: finished the `css/css-break/parsing` files.

- 2026-12-26: finished the `css/css-scroll-anchoring/parsing` files.

- 2026-12-26: finished the `css/css-scroll-snap/scroll-initial-target/parsing` files.

- 2026-12-26: finished the `css/css-animations/parsing` and
  `css/css-transitions/parsing` files. Animation and transition longhands,
  shorthands, keyframe names and selectors, easing functions, range offsets
  and `@starting-style` parsing now pass.

- 2026-12-26: finished the `css/css-borders/tentative/parsing` files.
  `border-clip`, the side radius shorthands, `border-shape`, `box-shadow-blur`,
  `box-shadow-color`, `box-shadow-offset`, `box-shadow-position` and
  `box-shadow-spread` now parse and compute.

- 2026-12-26: finished the `css/css-inline/text-box-trim/parsing` files.
  `text-box`, `text-box-trim` and `text-box-edge` now parse, expand, inherit
  and compute.

- 2026-12-26: finished the `css/css-navigation/tentative/parsing` files.
  `@location` descriptors, `@navigation` location conditions and the
  `:link-to()` argument now parse and serialize canonically.

- 2026-12-26: finished the `css/compositing/parsing` files.
  `background-blend-mode` now accepts a comma-separated list of blend modes,
  rejects invalid values and computes as specified.

- 2026-12-26: finished the `css/cssom-view/parsing` files. `scroll-behavior`
  now accepts `auto` and `smooth` and computes as specified.

- 2026-12-26: finished the `css/css-text-decor/text-shadow/parsing` files.
  `text-shadow` now parses color and length lists, rejects invalid values and
  computes colors and lengths.

- 2026-12-26: finished the `css/css-sizing/aspect-ratio/parsing` files.
  `aspect-ratio` now parses `auto` and number ratios with canonical spacing and
  rejects negative or unit-bearing values.

- 2026-12-26: finished the `css/css-tables/parsing` files. `border-spacing`
  now parses one or two non-negative lengths, accepts `calc()`, rejects
  percentages and computes absolute lengths.

- 2026-12-26: finished the `css/css-sizing/contain-intrinsic-size/parsing`
  files. `contain-intrinsic-size` and its width, height, inline-size and
  block-size longhands now parse `none`, lengths and `auto` prefixes and
  compute absolute lengths.

- 2026-12-26: finished the `css/css-forms/parsing` files. `::picker(select)` now accepts only the lowercase-canonical `select` argument and allows a following pseudo-element. The `css/` count moves to 17,187 pass and 15,882 fail; the global count moves to 33,194 pass and 26,261 fail.

- 2026-12-26: finished the `css/css-sizing/responsive-iframe/parsing` files. `frame-sizing` now accepts `auto` and the four `content-*` keywords. The `css/` count moves to 17,197 pass and 15,872 fail; the global count moves to 33,204 pass and 26,251 fail.

- 2026-12-27: finished the selector and `::marker` computed-style parts of `css/css-pseudo/parsing`. `::search-text`, `::file-selector-button` state pseudo-classes and tree-abiding `::before::marker` / `::after::marker` now parse. `getComputedStyle(element, '::marker')` now reads matching `::marker` rules. Refreshed CSSOM rule changes in computed caches and fixed `animation` expansion for `infinite`. Three files pass; `marker-supported-properties-in-animation.html` still fails because animations and transitions do not run on `::marker`. The `css/` count moves to 17,388 pass and 15,779 fail; the global count moves to 33,395 pass and 26,158 fail.

- 2026-12-27: added `subgrid` parsing for `grid-template-columns` and `grid-template-rows`. In a `grid-lanes` parent, the lanes axis keeps the subgrid with expanded line names, and the standalone axis computes to `none`. Both `grid-subgridded-to-grid-lanes` parsing files pass. The `css/` count moves to 17,416 pass and 15,751 fail; the global count moves to 33,423 pass and 26,130 fail.

- 2026-12-27: finished the remaining `css/css-grid/grid-lanes/tentative/parsing` files. Added `fit-tolerance`, `grid-lanes-direction`, `grid-lanes-pack` and the `grid-lanes` shorthand, with computed values and shorthand serialization. All 15 testharness files in the folder pass. The `css/` count moves to 17,543 pass and 15,624 fail; the global count moves to 33,550 pass and 26,003 fail.

- 2026-12-27: added `color()` parsing for the HDR spaces `rec2100-pq`, `rec2100-hlg` and `rec2100-linear`. Percent channels, `none`, alpha clamping and math functions now get specified and computed serialization. All `css/css-color-hdr/parsing` files pass. The `css/` count moves to 17,806 pass and 15,361 fail; the global count moves to 33,813 pass and 25,740 fail.

- 2026-12-27: finished `css/css-position/parsing`. Added validation for `position`, logical inset longhands and the `inset-block` / `inset-inline` shorthands. Offset math now computes to pixels for pure length expressions. All 22 files pass. The `css/` count moves to 17,916 pass and 15,251 fail; the global count moves to 33,923 pass and 25,630 fail.

- 2026-12-27: finished `css/css-multicol/parsing`. Added `column-fill` keyword checks, `column-rule` and `columns` shorthands with `column-height`, column length math, and `::column` computed style. `::column` now parses after `::before` and before `::scroll-marker`. All 31 files pass. The `css/` count moves to 18,016 pass and 15,151 fail; the global count moves to 34,023 pass and 25,530 fail.

- 2026-12-27: finished `css/css-text-decor/parsing`. Added `text-decoration` and `text-emphasis` shorthands, canonical line ordering, `text-decoration-inset`, `text-decoration-thickness`, text emphasis style and position values, skip-spaces, and `text-underline-position`. All 31 files pass. The `css/` count moves to 18,161 pass and 15,006 fail; the global count moves to 34,168 pass and 25,385 fail.

- 2026-12-27: finished `css/css-anchor-position/parsing`. Added `position-try` shorthand and parsing/computed serialization for `anchor-scope`, `position-try-order`, `position-try-fallbacks` and `position-visibility`, with sorted visibility keywords and fallback components. All 10 files pass. The `css/` count moves to 18,266 pass and 14,901 fail; the global count moves to 34,273 pass and 25,280 fail.

- UI parsing (2026-12-27): added user-interface parsing and computed serialization for caret and outline colors, outline width and offset, cursor images, the `outline` shorthand, `field-sizing`, `interactivity` and `resize` keywords, and the `-webkit-appearance` alias. Added `interactivity` to the discrete transition candidates and fixed transition shorthand tokenization for function values. All 39 `css/css-ui/parsing` files pass. The `css/` count moves to 18,397 pass and 14,770 fail; the global count moves to 34,404 pass and 25,149 fail.

- Images parsing (2026-12-27): added `image-orientation` keywords and its initial value, `image-rendering: crisp-edges`, the `object-fit` two-keyword grammar with canonical `scale-down`, the `image-resolution` grammar with canonical component order, and `object-position` `<position>` parsing and computed two-value serialization. Added gradient parsing and computed serialization for color interpolation methods, positions, color stops, `color-mix()` stops and `calc()` angle-percentage positions. Added `image()` support in image properties and computed color serialization. All 26 `css/css-images/parsing` files pass. The `css/` count moves to 18,418 pass and 14,749 fail; the global count moves to 34,425 pass and 25,128 fail.

- Gap decorations parsing (2026-12-27): added repeat lists for gap rule width, style and color, computed serialization for gap rule lists and colors (`color-mix()` and relative colors), `rule-break`, `rule-visibility-items`, `rule-overlap`, the `rule-inset` longhands and the `rule`, `row-rule`, `rule-width`, `rule-style`, `rule-color`, `rule-break`, `rule-visibility-items` and `rule-inset` shorthands. Computed style shorthand serialization now uses computed longhands. All 49 testharness files in `css/css-gaps/parsing` pass. The `css/` count moves to 18,458 pass and 14,709 fail; the global count moves to 34,465 pass and 25,088 fail.

- Logical properties parsing (2026-12-27): added logical margin, padding, border color, style, width, inset and size longhands and their block/inline shorthands, logical values in computed style, border width zero-collapse when the border style is none or hidden, and logical size computed resolution. All 54 testharness files in `css/css-logical/parsing` pass. The `css/` count moves to 18,490 pass and 14,677 fail; the global count moves to 34,497 pass and 25,056 fail.

- Borders parsing (2026-12-27): added physical border side shorthands, border-width/style/color shorthands, border-radius shorthand and corner longhands with computed radius resolution, border-image longhands and shorthand with canonical reset/default serialization, computed border colors and border-image source/slice/width/outset values, and the -webkit-border-radius aliases. Gradient angle conversion now rounds to six significant digits. All 38 files (441 tests) in `css/css-borders/parsing` pass. The `css/` count moves to 18,517 pass and 14,650 fail; the global count moves to 34,524 pass and 25,029 fail.

- Backgrounds parsing (2026-12-27): added background layer parsing and expansion, `background-position` x/y longhands and shorthands, background size, repeat, attachment, origin, clip and color computed values, `box-shadow` parsing and computed values, and gradient and image layer fixes for single-stop gradients, radial defaults, `cross-fade()`, `light-dark()` and `image-set()`. All 38 files (683 tests) in `css/css-backgrounds/parsing` pass. The `css/` count moves to 18,547 pass and 14,620 fail; the global count moves to 34,554 pass and 24,999 fail.

- Text parsing (2026-12-27): added the text properties and shorthands of CSS Text: `hanging-punctuation`, `hyphenate-character`, `hyphenate-limit-chars`, `hyphenate-limit-lines`, `hyphens`, `line-break`, `text-align`/`-all`/`-last`, `text-autospace`, `text-autospace-size`, `text-fit`, `text-group-align`, `text-indent` with `hanging`/`each-line`, `text-justify`, `text-spacing`, `text-spacing-trim`, `text-transform` multi-keyword validation and ordering, `text-wrap` with `text-wrap-mode` and `text-wrap-style`, `white-space` with `white-space-collapse` and `white-space-trim`, `word-space-transform` and `wrap-inside`. Computed values now fold word-spacing `normal` to `0px`, letter-spacing `0px` to `normal`, resolve `text-indent` keywords, `text-align: match-parent`, `text-fit: consistent`, `text-justify: distribute` and percentage math. All 99 files (912 tests) in `css/css-text/parsing` pass. The `css/` count moves to 18,606 pass and 14,561 fail; the global count moves to 34,613 pass and 24,940 fail.

- Fonts parsing (2026-12-27): added CSS Fonts parsing and computed serialization for font families, sizes, weights, widths/stretch, styles, variants, features, variations, palette values, font shorthand and `@font-face` / `@font-palette-values` descriptors, plus CSSOM rules and `<font size>` presentational hints. All 88 files (1,831 tests) in `css/css-fonts/parsing` pass. The `css/` count moves to 20,082 pass and 13,085 fail; the global count moves to 36,089 pass and 23,464 fail.

- Overflow parsing (2026-12-28): added CSS Overflow parsing and computed serialization for `overflow`, `overflow-clip-margin`, `text-overflow`, `block-ellipsis`, `max-lines`, `continue`, `scrollbar-gutter`, `scroll-axis-lock`, `scroll-target-group`, `scroll-marker-group`, `line-clamp` and `-webkit-line-clamp` shorthands, legacy `-webkit-box` display values and `::scroll-button()` selectors with writing-mode-aware computed style lookup. All 36 files (397 tests) in `css/css-overflow/parsing` pass. The `css/` count moves to 20,381 pass and 12,800 fail; the global count moves to 36,388 pass and 23,179 fail.
- Transforms parsing (2026-12-28): added CSS Transforms parsing and computed serialization for `backface-visibility`, `perspective`, `perspective-origin`, `transform-origin`, `rotate`, `scale`, `transform` and the `-webkit-transform` / `-webkit-perspective` aliases, including full transform function lists, percentage scales and translations, position grammar, origin percentage resolution and 3D matrices. All 30 files (407 tests) in `css/css-transforms/parsing` pass. The `css/` count moves to 20,672 pass and 12,509 fail; the global count moves to 36,679 pass and 22,888 fail.

- CSS Syntax and Easing (2026-12-28): fixed at-rules inside `@font-face` descriptor lists, non-ASCII ident code points for `animation-name`, `linear()` and `steps()` math parsing and computed serialization, `cubic-bezier()` math clamping, keyframe easing across Web Animations, `var()` substitution and `calc()` time values in CSS animations, and timing-function extrapolation. All 54 files of `css/css-syntax` (46 testharness files) and all 15 files of `css/css-easing` (13 testharness files) pass. The `css/` count moves to 20,728 pass and 12,453 fail; the global count moves to 36,735 pass and 22,832 fail.

- Logical properties and counters (2026-12-28): added logical initial values (`block-size`, `inline-size`, `min-*`, `max-*`, logical border radii), logical corner-radius parsing, logical-to-physical computed mapping for margins, paddings, insets, borders and radii, `revert` inheritance for `writing-mode`, logical computed-style enumeration, validation of CSSOM `cssText` declarations, container-relative units inside `calc()` for counter properties, and CSSOM-inserted `@keyframes` discovery. `css/css-logical/inheritance.html`, `getComputedStyle-listing.html`, `logicalprops-quirklength.html`, `logicalprops-with-deferred-writing-mode.html` and the three `css/css-lists/parsing/counter-*-computed.html` files pass. The `css/` count moves to 20,735 pass and 12,446 fail; the global count moves to 36,742 pass and 22,825 fail.

- Logical, list and content follow-up (2026-12-28): added pending-substitution shorthand handling for `var()`/`env()`/`attr()` values, `:host(...) descendant` matching inside shadow trees, list marker and empty-box top-margin collapse handling, tree-scope keyword list-style transitions, and pseudo-element CSS animations for `::before` and `::after` with play-state and fill-mode animation shorthand expansion. `logicalprops-with-variables.html`, `logicalprops-with-variables-revert.html`, `list-and-margin-collapse-001.html`, `list-and-margin-collapse-002.html`, `list-style-type-transition-tree-scope-keyword.html` and `content-animation.html` pass. The `css/` count moves to 20,741 pass and 12,440 fail; the global count moves to 36,748 pass and 22,819 fail.

- Logical box computed values and list tree scopes (2026-12-28): made logical and physical box values share computed values with cascade order and `!important`, corrected `horizontal-bt` and `sideways-lr` mappings, resolved logical border widths from the mapped physical style, mapped physical sizing values back to logical sizes, and added tree-scope provenance for custom-ident `list-style-type` transitions plus shadow-root transition flushing and transition entries in `getAnimations()`. All nine `css/css-logical/logical-box-*` files and `css/css-lists/list-style-type-transition-tree-scope-custom-ident.html` pass. The `css/` count moves to 20,751 pass and 12,430 fail; the global count moves to 36,758 pass and 22,809 fail. The four `logicalprops-*-size*.html` layout files still do not finish in the local harness because a page with an inline sibling before a block hangs in layout; the same hang occurs with the previous logical-values code.

- Pseudo-elements marker animations (2026-12-28): `::marker` now keeps its `white-space` longhands, reads keyframe values from the live keyframe rules for pseudo elements, interpolates `font-stretch`, shadows and quoted `content` strings, and samples `::marker` CSS transitions. `css/css-pseudo/parsing/marker-supported-properties.html` and `marker-supported-properties-in-animation.html` pass; the `css/` count moves to 20,752 pass and 12,429 fail, and the global count moves to 36,759 pass and 22,808 fail.

- StylePropertyMap APIs (2026-12-28): added `StylePropertyMap`, `Element.computedStyleMap`, `CSSRule.styleMap`, `CSSUnparsedValue`, `CSSVariableReferenceValue`, case-sensitive custom property names, property-name validation and CSSStyleValue/list validation in `set` and `append`, and single-commit `clear`. All 15 `css/css-typed-om/the-stylepropertymap/inline` files and 14 of 15 `declared` files pass (only `declared.tentative.html` still fails). The `css/` count moves to 20,781 pass and 12,400 fail; the global count moves to 36,788 pass and 22,779 fail.

- Typed OM value subclasses (2026-12-28): added numeric value parsing and arithmetic (`CSSUnitValue`, `CSSMath*`, type calculation, `add`/`sub`/`mul`/`div`/`min`/`max`, `equals`, `to`, `toSum`, `CSSNumericValue.parse`), color values (`CSSColorValue`, `CSSRGB`, `CSSHSL`, `CSSHWB`, `CSSLab`, `CSSLCH`, `CSSOKLab`, `CSSOKLCH`), transform values (`CSSTranslate`, `CSSScale`, `CSSRotate`, `CSSSkew*`, `CSSPerspective`, `CSSMatrixComponent`, `CSSTransformValue`, `toMatrix`), dynamic `CSSUnparsedValue` indices, `CSSKeywordValue`/`CSSVariableReferenceValue` validation, and a 4x4 `DOMMatrix` implementation. All 47 `css/css-typed-om/stylevalue-subclasses` testharness files pass. The `css/` count moves to 20,826 pass and 12,355 fail; the global count moves to 36,833 pass and 22,734 fail.

- Typed OM computed and declared StylePropertyMap (2026-12-28): computed maps now list the full computed property set in sorted order, return empty values for disconnected elements and valid shorthands for `has()`, and resolve block percentage widths in `getComputedStyle().width` while keeping computed percentages in the style map. Rule parsing now validates declarations so declared maps keep the last valid value and skip invalid properties. Unicode custom property names sort correctly. The `computed`, `inline`, and `declared` StylePropertyMap folders pass all runnable files; 30 expectations clear and 30 previously stale Typed OM passes are recorded. The `css/` count moves to 20,856 pass and 12,325 fail; the global count moves to 36,863 pass and 22,704 fail.

- Scrollbar properties (2026-12-28): `scrollbar-width` validates its `auto`, `thin` and `none` keywords, and `scrollbar-color` parses `auto` or two colors, inherits, and computes both colors with `currentcolor` resolution. The `css/css-scrollbars/inheritance.html`, `scrollbar-color-parsing.html` and `scrollbar-width-parsing.html` files pass (32 tests). The `css/` count moves to 20,859 pass and 12,322 fail; the global count moves to 36,866 pass and 22,701 fail.
- Base appearance UA styles (2026-12-28): added CSS Forms base appearance defaults for controls and `::file-selector-button` / `::picker(select)`, fixed cursor defaults for labels and range inputs, made `text-rendering` inherited, and fixed selector-list parsing after a pseudo-element. The `css/css-forms/appearance-base-basic.html`, `appearance-base-cursor.html`, `input-file-base-appearance-computed.html` and `input-text-base-appearance-computed-style.html` files pass. The `css/` count moves to 20,863 pass and 12,318 fail; the global count moves to 36,870 pass and 22,697 fail.
- Checkmark pseudo-element animations (2026-12-28): `Element.animate` now stores the `pseudoElement` option, and computed style handles `::checkmark` with animated color values. The `css/css-forms/checkbox-checkmark-animation.html` and `radio-checkmark-animation.html` files pass. The `css/` count moves to 20,865 pass and 12,316 fail; the global count moves to 36,872 pass and 22,695 fail.
- Link parameters (2026-12-28): `link-parameters` now validates `none` and `param()` lists, canonicalizes `ident()` names and typed parameters, and rejects invalid parameter syntax. `background-image` URL modifiers validate and canonicalize `param()` types, and `var()` resolution reads inherited custom properties. All 8 runnable `css/css-link-params` files pass (57 tests); the interpolation file still times out. The `css/` count moves to 20,872 pass and 12,309 fail; the global count moves to 36,879 pass and 22,688 fail.
- Shared computed-style and transition performance (2026-12-28): transition baseline reads reuse one computed-items batch per flush, readBase skips the public getComputedStyle path, elements without animations no longer split the computed-style cache key by animation-skip flags, and stylesheet animation lookup skips stylesheets without animation declarations. `link-parameters-no-interpolation.html` now passes all 42 tests in about 1 s, so all 9 `css/css-link-params` files pass; `text-size-adjust-interpolation.html` finishes in about 12.7 s with 184 of 196 tests passing (the 12 failures are value-discrete transition cases for keyword starts). The `css/` count moves to 20,873 pass and 12,308 fail; the global count moves to 36,880 pass and 22,687 fail.
- Text-size-adjust keyword transitions (2026-12-28): `text-size-adjust` transitions now start only when both endpoints are percentages; keyword-to-percentage changes are discrete and need `transition-behavior: allow-discrete`, while percentage interpolation still runs. `css/css-size-adjust/animations/text-size-adjust-interpolation.html` now passes all 196 tests and all 5 recorded `css/css-size-adjust` files pass. The `css/` count moves to 20,874 pass and 12,307 fail; the global count moves to 36,881 pass and 22,686 fail.
- Logical block and inline size layout (2026-12-28): table cells keep block-axis minimum and maximum sizes unclamped while inline-axis constraints still apply, and empty vertical-writing-mode blocks shrink their automatic block size to their content. All four `css/css-logical/logicalprops-*-size*.html` files now pass 8 tests each. The `css/` count moves to 20,878 pass and 12,303 fail; the global count moves to 36,885 pass and 22,682 fail.
- Logical animation shorthands (2026-12-28): logical margin and padding shorthands now expand to longhands in transitions and Web Animations keyframes, `float` and `caption-side` transitions are discrete, and `initial` keyframes resolve to computed initial values. All seven `css/css-logical/animations` files pass. The `css/` count moves to 20,885 pass and 12,296 fail; the global count moves to 36,892 pass and 22,675 fail.
- Logical animation transitions and Web Animations (2026-12-28): fixed logical and physical cascade order in overwritten declarations, mapped active transitions across writing-mode and direction changes, retargeted transitions from the sampled value, tracked logical animation context and snapped finished forwards-fill animations to the end keyframe. `css/css-logical/animation-001.html` through `animation-004.html` now pass all 56 tests. The `css/` count moves to 20,889 pass and 12,292 fail; the global count moves to 36,896 pass and 22,671 fail.
