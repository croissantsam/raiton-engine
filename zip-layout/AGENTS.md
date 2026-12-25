# zip-layout

## Responsibility

Turns a parsed document and a viewport into block boxes and their inline text,
in viewport coordinates. The block boxes are the `body` box and the boxes of
its block children. It reads `width`,
`height`, the four `margin-*` and the four `padding-*` from the `<style>` sheets
of the document, plus `display` to decide which child is a block, `position`,
the four offsets and `overflow` to place it, `font-size`, `line-height`,
`letter-spacing`, `word-spacing`, `white-space`, `text-align`, `text-indent`,
`overflow-wrap`, `word-break`, `text-align-last`, `tab-size`, the four
`text-decoration-*` properties and `color` for the text, and `border-style`,
`border-radius`, `background-color`,
`background-image`, `box-shadow` and the four `outline-*` properties for what
the painter draws.

It produces geometry only. It never writes pixels, never reads a window and
never touches a script.

## Public API

- `layout_page(document, viewport) -> Layout`: one layout pass for one viewport.
- `Layout`: `root()`, `body()` and `children()`, painted in that order.
  `root()` is the `html` box; CSS paints its background on the canvas, and the
  body background reaches the canvas only when the root has none.
- `BlockBox`: the border box (`x`, `y`, `width`, `height`), the optional
  `background`, the border (`border_width`, `border_color`, `border_style`), the
  `border_radius` and the optional `gradient`.
- `BODY_MARGIN`: the 8 pixel default margin of the body, in CSS pixels.

## Invariants

- Coordinates are viewport CSS pixels, with the origin at the top left.
- The box is the border box: content plus padding plus the border. A uniform
  border is read from `border-width`, `border-style` and `border-color`, and
  exists only when the style is not `none` and the width is positive. When the
  four sides differ, the top side wins.
- A length is a pixel value, a percentage, `auto`, or a font-relative unit:
  `em` is one font size of its element, `ch` is one `em` because every Ahem
  glyph advances one em, and `rem` is the sixteen pixel root size. A percentage of a width,
  of a margin or of a padding resolves against the width of the containing block
  content box; a percentage of a height resolves against the height of that box,
  which must be definite, and against the viewport on the root. A declared length
  wins. Otherwise the body keeps an 8px margin and the width the viewport leaves,
  and a child keeps no margin and the width its parent leaves.
- `auto` on a horizontal margin centres a box of declared width in its containing
  block, with half of the free space on each side and no negative margin. `auto`
  on a vertical margin counts as zero, and so does `auto` on a margin of a box
  whose width is also `auto` and fills its containing block.
- `border-style` reaches `BlockBox::border_style` as `Solid`, `Dashed` or
  `Dotted`. A style the painter does not draw, such as `double` or `inset`,
  becomes `Solid`. `border-radius` reaches `BlockBox::border_radius` as one
  uniform radius in pixels, bounded to half of the smaller side. A percentage
  radius stays square for now.
- `background-color` reads a hex triplet or pair with or without alpha, `rgb()`,
  `rgba()`, `hsl()`, `hsla()`, the 148 named colors and `transparent`.
  `background-image` reads the first layer of the list: a `linear-gradient`, a
  `repeating-linear-gradient`, or a `radial-gradient` with its shape, its size,
  its centre and its stops. A form the reader does not know paints nothing,
  never a wrong color.
- `position: relative` keeps the box in the flow and moves the box and its whole
  subtree by `top`/`left`, or by `bottom`/`right` in the negative direction. The
  flow does not move.
- `position: absolute` takes the box out of the flow: it adds no height to its
  parent, takes no room from its siblings, and collapses no first-child margin.
  It is placed against the padding box of the nearest positioned ancestor, or
  against the viewport when there is none. `fixed` counts as `absolute` against
  the viewport. `sticky` counts as `static`, because there is no scroll.
- An absolutely positioned box anchors with `left` + `right` and `width: auto`
  for its width, and with `top` + `bottom` and `height: auto` for its height. A
  side of `auto` keeps the static position. A percentage offset resolves against
  the containing block, and `bottom` against an automatic height counts as
  `auto`. A declared `height` is the border box height, padding and border
  included.
- `float: left|right` takes the box out of the flow and keeps its margin box in
  the band of the flow: following content wraps beside the floats of its first
  band, a negative margin lets two floats overlap, and a box that starts a
  formatting context (`overflow` other than `visible`, `display: flow-root`)
  goes below the floats it meets. A float never starts above an earlier float,
  a float with `width: auto` shrinks to fit its content, and `clear` moves a
  box below the floats on its side. Text does not wrap line by line beside a
  float.
- No `z-index` and no stacking context: paint order stays document order.
  `position: relative` on `body` or `html` is not applied, and `vh`, `vw` and
  `calc()` are not read.
- A `div` is a block child, and any other element needs `display: block`,
  because `zip-style` has no user agent stylesheet.
- A zero margin counts as undeclared: `zip-style` cannot tell it from the
  initial `0px`.
- A body or block child with `height: auto` takes the used height of its
  children, margins included, and of its own text lines.
- Text is laid out in the metrics of Ahem, the test font of WPT: one em of
  advance per character, a filled square of the font size per glyph, a space
  that paints nothing. No font file is read, so text in any other font is not
  drawn correctly and the runner keeps it as a `text` skip.
- Whitespace collapses: a run of spaces and a line break count as one space, a
  space at the start of a line is dropped. `white-space: pre` keeps everything,
  `pre-wrap` keeps and wraps, `nowrap` never wraps, `pre-line` keeps the line
  breaks.
- A line breaks at the content width of its block, on a space when there is
  one. `line-height` sets the height of a line box (`normal` is 1.2 times the
  font size), and `text-align` moves the line inside the content box; `justify`
  lays out as `left`. `letter-spacing` adds to every character and
  `word-spacing` to every space.
- A text run is a rectangle in viewport coordinates: `x`, `y` at the top of its
  line box, `width`, the font size as `height`, the computed `color` and its
  `decoration`, when `text-decoration-line` names a line. Runs follow their box
  through a `position` shift.
- `text-indent` moves the first line of a block, counts in the width that line
  may use, and takes a pixel length, a percentage of the content width or an
  `em`. `text-align: justify` spreads the free space of a line over its spaces
  and leaves the last line alone.
- `letter-spacing` is not added after the last glyph of a line.
  `overflow-wrap: break-word` or `anywhere` and `word-break: break-all` break
  inside a word that does not fit. A `<br>` starts a new line, and a tab in
  `pre`, `pre-wrap` or `break-spaces` is eight character cells.
- `border_style` keeps the style the painter must draw: `Solid`, `Dashed`,
  `Dotted`, or `None`. A style the painter does not draw yet becomes `Solid`.
- `outline` holds the width, the offset, the color and the style of a declared
  outline, and is absent when the style is `none` or the width is zero. It takes
  no room in layout. `shadow` holds the first `box-shadow` layer: offset, blur,
  spread and color, and no `inset` shadow.
- `border_style` keeps every style the cascade accepts: `Solid`, `Dashed`,
  `Dotted`, `Double`, `Groove`, `Ridge`, `Inset` and `Outset`.
- `clips` is true when `overflow` is not `visible`, because there is no scroll,
  so `hidden`, `clip`, `auto` and `scroll` all clip. `clip` is the rectangle
  that the content of a box keeps: the padding box of the nearest clipping
  ancestor, intersected with the clips outside it. The box that clips is not
  clipped by itself, only its descendants and its runs. A box or a run belongs
  to a clipping box when its whole rectangle lies in the padding box, which is
  exact for a page whose clipping box holds its children.
- `Decoration::offset` comes from `text-underline-offset` and
  `Decoration::inset` from `text-decoration-inset`; both default to zero.
- `layer` is the painted area of the background image: the one tile of
  `background-size` at `background-position`, the two repeat axes from
  `background-repeat`, and the clipping area of `background-clip`
  (`border-box`, `padding-box` or `content-box`). It is absent when the page
  declares no size, position or repeat, so a plain gradient keeps the older
  full-box path. Only the first layer of a `background-image` list is read.
- `transform` holds a 2D matrix and an origin, from `transform` and
  `transform-origin`: `translate`, `scale`, `rotate`, `skew` and `matrix`,
  composed in written order. A function the reader does not know, such as
  `rotateY` or `matrix3d`, gives no transform rather than a partial one, and a
  box with `transform: none` carries nothing. The transform does not change the
  layout: the box keeps its place in the flow.
- `transform` also receives the matrix of `offset-path`, `offset-distance` and
  `offset-rotate`: a `ray()`, a `path()` of straight or curved segments, or a
  basic shape place the box at the distance and turn it with the tangent, and
  the offset is composed before the box's own `transform`. A basic shape is
  measured in the containing block, a `path()` from the box itself. A curve is
  flattened into short segments, and the tangent is interpolated between two
  points. `offset-position` starts a ray at the centre of the containing block
  (`normal`) or at the box, and `offset-anchor` is the point of the box that
  lands on the path: `auto` takes `transform-origin`. A `url()` path, a shape
  with `round` corners or a `<coord-box>` gives no matrix, never a partial one.
- A child whose `display` is `flex` is a block child, and its own children are
  laid out by `flex.rs`: `flex-direction` (row, column and the two reverse
  forms), `justify-content`, `align-items`, `row-gap`, `column-gap`, a
  `flex-basis` size, then `flex-grow` sharing the free space. `flex-wrap: wrap`
  cuts the items into lines when their outer size and the gaps pass the width,
  and `align-content` places those lines: `stretch`, `start`, `end`, `center`,
  the three space forms, and `wrap-reverse` in the other order. `flex-wrap:
  balance` splits the items into the fewest lines of similar length, in a row
  by width and in a column by height. A column container wraps too: its items
  are measured once at the origin, because a height exists only after that
  pass, and `flex/column.rs` then places them; a container of `auto` height
  stays one line. An item with `visibility: collapse` takes no room on the
  main axis and leaves no gap around it, and its boxes and runs are not
  painted. `align-self` on an item overrides `align-items` of the container,
  and a `margin: auto` on an item takes the free space of its axis. An item
  does not shrink below its declared width: a `flex-shrink` factor cannot pass
  a width to `layout_block`. A box that is not a flex container takes the block
  flow unchanged.
- A `textarea` is a control token in the line: `text/lines.rs` places it as an
  inline box that wraps to the next line when it does not fit, and
  `text/control.rs` gives it its border, its background, its width from `cols`
  or `width`, and its text inside the content box. It still paints no gap of its
  own and no scrollbar.
- `layout_block` reads `width` from the style. `layout_block_sized` takes the
  same box with an imposed content width instead, which `flex-shrink` and a
  `min-content` size need.
- `clip_path` holds the `clip-path` shape of a box, resolved to its border
  box: a `polygon()` of up to sixteen corners, a `circle()`, an `ellipse()`, an
  `inset()`, a `rect()`, an `xywh()`, part of `shape()` (`from`, `hline`,
  `vline`, `line`, `close`), and the reference boxes beside a shape. `em`,
  `ch`, `ex` and `rem` lengths resolve inside a shape. A `path()`, a `url()` or
  an unknown form gives no clip.
- `Layout::rules()` holds the gap rules the flex pass adds: one `Rule` per gap
  that carries a rule, with its rectangle in viewport pixels, its axis
  (`horizontal` true between rows), the line width, the color and the style.
  The painter draws them.
- A child whose `display` is `grid`, `inline-grid`, `inline grid`, `grid-lanes`,
  `inline-grid-lanes` or `inline grid-lanes` is a block child laid out by
  `grid.rs` and `grid_style.rs`: explicit tracks of a length, a percentage, an
  `auto`, an `fr` or a simple `minmax()`, `repeat()` with a count or with
  `auto-fill` and `auto-fit`, implicit tracks, placement by line number and
  span, auto-placement with `dense`, `order`, `row-gap`/`column-gap`, the
  `justify`/`align` items, self and content alignment. Subgrid, named lines and
  fragmenting grids stay out.
- `box-sizing: border-box` makes a declared `width`, `height`, `min-width`,
  `max-width`, `min-height` and `max-height` include the padding and the
  border of the box; `content-box` keeps the content-only sizes.
- The user agent gives a fixed list of block elements (`div`, `p`, `h1` to
  `h6`, lists, `section`, `article`, `header`, `footer`, `nav`, `main`, `form`,
  `fieldset`, `hr`, `address`, `details`, `summary`, `menu`, `center`, ...) a
  block box while their `display` is the initial `inline`. A `pre` element
  keeps its white space, as a user agent sheet would give it.
- A `clip-path` polygon is carried to the painter on `BlockBox::clip_path`.
- `Flow` carries the viewport size, and `horizontal_in`, `length_px_in` and
  `used_height_in` resolve the window units. Vertical margins and the offsets
  still read a length without the viewport.
- A run whose text sits in an inline element carries `paint`: the background
  color, the border and the padding of that element, so the painter can draw a
  fragment per line. It is absent for text outside such an element, and an
  inline element still takes no room in the block flow.
- Text geometry lives under `src/text/`: `collect.rs` turns the inline content
  into tokens, `lines.rs` builds and breaks the lines, `emit.rs` turns them into
  runs and applies `text-box-trim` and `text-align-last`, and `style/` reads the
  text properties.
- Children stack inside the content box of their parent, at any depth, and a
  parent box comes before its descendants in `children()`, so that order is a
  paint order.
- Adjacent sibling margins collapse to the larger value, and so do the top
  margin of a parent and of its first child when the parent has no border and
  no top padding. The bottom margin of the last child does not collapse yet.
- This crate is part of the engine, not a brick: the reftests test it through
  the painter, not alone.

## Performance and memory

Layout runs once per viewport and is a hot path for every reftest. Avoid
cloning subtrees, style values or text runs; reuse buffers inside the pass.
Keep recursion depths and temporary collections bounded. Measure a layout
change with a filtered reftest run and `--chromium` in CI (never locally)
before and after it, and watch render time and memory as well as pixel counts.

## Dependencies

`zip-base` for `ViewportSize`, `zip-dom` for the document, `zip-style` for the
computed styles. Never add `zip-engine`: the dependency goes the other way.

## Files

| Path | Role |
|---|---|
| `src/lib.rs` | Module root, `layout_page`, document discovery |
| `src/types.rs` | The public types: `Layout`, `BlockBox`, `TextRun`, the shadow, the outline, the decoration and the border style |
| `src/length.rs` | `Length`, the font sizes, the margins, the horizontal metrics and the used height |
| `src/style.rs` | The box values read from the computed style: border, radius, background, gradient, overflow |
| `src/flow.rs` | The block flow and the shift of a subtree |
| `src/flow/body.rs` | The body block and its child layout |
| `src/flow/body_finish.rs` | Final size, floats and line-clamp scope of a block |
| `src/flow/clamp.rs` | The `line-clamp` counting pass |
| `src/flow/inline_content.rs` | The inline content of a block in the flow |
| `src/flow/snapshot.rs` | Snapshots of the append-only outputs of a flow |
| `src/flow/size.rs` | `min-width`, `max-width`, `min-height` and `max-height` of a block box |
| `src/flow/inline_blocks.rs` | The blocks a `span` or `a` wrapper yields to the block flow (block-in-inline) |
| `src/flow/relative.rs` | The offset of a `position: relative` box |
| `src/absolute.rs` | The absolute placement, against a positioned ancestor or the viewport |
| `src/absolute/fallback.rs` | `layout_absolute` and `@position-try` fallbacks |
| `src/absolute/containing.rs` | The containing block of a positioned box |
| `src/absolute/place.rs` | Placement and sizing of an absolute box |
| `src/absolute/align.rs` | `flip-*` and self alignment |
| `src/absolute/paint.rs` | Paint fields and subtree offset of an absolute box |
| `src/absolute/anchor.rs` | The anchor functions of `anchor()` |
| `src/absolute/anchor/area.rs` | The anchor area rectangle |
| `src/absolute/anchor/functions.rs` | Anchor function evaluation |
| `src/absolute/anchor/lookup.rs` | Anchor lookup and named anchors |
| `src/absolute/anchor/measure.rs` | Anchor distances and measurements |
| `src/float.rs` | The float of a line: `float: left|right`, the band and the outer sizes |
| `src/margin.rs` | The collapse of adjacent margins and the block child test |
| `src/color.rs` | Reads a color in every CSS form, and the gradient forms of `background-image` |
| `src/text.rs` | The inline text pass in Ahem metrics: module root |
| `src/text/collect.rs` | Collects the inline content of one block into tokens |
| `src/text/lines.rs` | Builds and wraps the line boxes of one block |
| `src/text/emit.rs` | Turns the lines into text runs |
| `src/text/style/mod.rs` | Reads the text properties of one element: size, line height, spacing, whitespace, indent, decoration |
| `src/text/style/align.rs` | The alignment of a line, `text-align-last` and `justify-all` |
| `src/text/style/rtl.rs` | The base direction from `direction` and the `dir` attribute |
| `src/shadow.rs` | Reads `box-shadow` and `outline-*` into the values the painter draws |
| `src/clip.rs` | The clip rectangle of an overflowing box, for its descendants and its runs |
| `src/transform.rs` | Reads `transform` and `transform-origin` into a 2D matrix |
| `src/offset.rs` | Reads `offset-path`, `offset-distance` and `offset-rotate` into the same matrix |
| `src/offset/path.rs` | The length, the point and the tangent of a `path()` |
| `src/offset/ray.rs` | The length and the start of a `ray()` |
| `src/offset/shape.rs` | The outline of a `<basic-shape>` |
| `src/offset/measure.rs` | The lengths, the positions and the radii of a shape |
| `src/offset/polyline.rs` | The sampling of a closed outline, with its corners |
| `src/offset/anchor.rs` | The pivot of the box, from `transform-origin` |
| `src/flex.rs` | The entry of a flex container: one line or several |
| `src/flex/items.rs` | The items of a container and their outer sizes |
| `src/flex/items/collect.rs` | Collecting the items of a container |
| `src/flex/items/minimum.rs` | Automatic minimum sizes on both axes |
| `src/flex/items/replaced.rs` | Natural sizes of replaced items |
| `src/flex/items/sizing.rs` | Outer sizes, clamps and fit-content width |
| `src/flex/line.rs` | One line of items, its main and cross placement |
| `src/flex/line/place.rs` | Placing items on a line |
| `src/flex/line/align.rs` | Cross-axis alignment and stretched relayout |
| `src/flex/line/sizing.rs` | Main size resolution and fit-content width |
| `src/flex/line/replaced.rs` | Replaced items and aspect-ratio transfer |
| `src/flex/wrap.rs` | The lines of a wrapping container and their `align-content` |
| `src/flex/column.rs` | The lines of a vertical container, measured then placed |
| `src/flex_style.rs` | Reads the nine flex properties and the `display: flex` test |
| `src/grid/lanes.rs` | The `grid-lanes` track and placement pass |
| `src/grid/lanes/auto_repeat.rs` | Auto-repeat lane tracks |
| `src/grid/lanes/columns.rs` | Column lanes and placement |
| `src/grid/lanes/rows.rs` | Row lanes and placement |
| `src/multicol.rs` | The multi-column layout entry |
| `src/multicol/config.rs` | Column count, width and gap configuration |
| `src/multicol/layout.rs` | Column content layout |
| `src/multicol/place.rs` | Placing content into columns |
| `src/multicol/rules.rs` | Column rule geometry |
| `src/multicol/spans.rs` | Column-spanning content |
| `src/table/layout.rs` | The table layout entry |
| `src/table/layout/cells.rs` | Cell geometry, measurement and placement |
| `src/table/layout/rows.rs` | Row measurement, heights, baselines and positions |
| `src/table/layout/flow.rs` | Floating and positioned out-of-flow table children |
| `src/length/calc.rs` | Reads `calc()` as a pixel part plus a percentage part |
| `src/text/collect.rs` | The inline content of a block as tokens, after white space collapsing |
| `src/text/control.rs` | The box of a `textarea`, from `cols`, `rows`, `width` and `height` |
| `src/text/inline_box.rs` | The inline box of `display: inline-block`, sized from `width` or its content |
| `src/length/viewport.rs` | `vw`, `vh`, `vmin` and `vmax` against the viewport |
| `src/length/horizontal.rs` | `horizontal`, the margins, the padding and `width` of a box |
| `src/length/function.rs` | `min()`, `max()` and `clamp()` as a pixel part plus a percentage part |
| `src/text/lines.rs` | The line boxes and where a line breaks |
| `src/text/emit.rs` | The runs of a line, its alignment, `text-box-trim` |

## Commands

```sh
cargo fmt -p zip-layout -- --check
cargo clippy -p zip-layout --all-targets -- -D warnings
```

There is no unit test. The reftests are the test: a layout change shows in the
pass and fail counts of a filtered run, and `--chromium` checks the geometry
against a real browser. These runs happen only in CI through `zip-wpt-reftest`.
Never run a reftest locally, including a filtered subset; run a manual CI
workflow with the scope (see the root `AGENTS.md` "CI" section).

Track pass, fail and skip counts separately; never treat a skip as a pass. Do
not change a time limit without first measuring the existing baseline.
