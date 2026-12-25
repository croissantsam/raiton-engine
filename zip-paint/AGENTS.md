# zip-paint

## Responsibility

The canvas and the painter. It turns the block boxes of `zip-layout` into the
pixels of an 8-bit sRGB image. It knows no document, no cascade and no page, so
one geometry produces the same pixels in any host.

## Public API

- `paint(layout, viewport) -> Option<RgbaImage>`: paints one laid-out page into
  a new canvas. `paint_with_images` takes the decoded resources as shared
  `Arc<RgbaImage>` values, so the caller can cache them without a copy.
- `paint_recorded(layout, viewport, fonts, images) -> Option<RgbaImage>`: the
  render path of the engine. It records the page through `record` into a
  `zip_gfx::DisplayList` and executes it with `paint_display_list`; a page with
  a feature the list cannot express yet (transform, filter, `backdrop-filter`,
  `clip-path`, inherited overflow or corner clip, mask, blend mode, group
  opacity below one or any SVG shape) falls back to the direct painter.
- `record(layout, viewport, images) -> Option<DisplayList>`: returns `None` when
  the page needs the direct painter fallback.
- `RgbaImage`: the canvas. Four bytes per pixel, row-major, red, green, blue,
  alpha; the first row is the top of the page.
- `decode_gif_animation(data) -> Option<GifAnimation>`: decodes a GIF file into
  its logical screen and its frames; `GifAnimation::frame_at(milliseconds)`
  composes and returns the RGBA frame shown at that page time. `decode_image`
  returns the first frame of a GIF, as for a still image.
- `decode_avif_animation(data) -> Option<AvifAnimation>`: reads the timed track
  of an `avis` image sequence; `AvifAnimation::frame_at(milliseconds)` decodes
  and returns the RGBA frame shown at that page time. `decode_image` returns
  the first frame of a still or animated AVIF.
- `decode_apng_animation(data) -> Option<ApngAnimation>`: reads an APNG file
  into its canvas size and frame controls; `ApngAnimation::frame_at(milliseconds)`
  composes and returns the RGBA frame shown at that page time. `decode_image`
  returns the first displayed frame of an APNG.

## Invariants

- The canvas starts white.
- The background of the root box covers the whole canvas. The body background
  reaches the canvas only when the root box has none, which is what CSS
  propagates, and a body that painted the canvas does not paint its background
  a second time. A transparent color paints nothing.
- The `background-color` and the `background-image` of the same box propagate
  together: the canvas takes the color first, then the gradient, and the
  gradient keeps the line of the box it comes from. A gradient of a box smaller
  than the viewport does not repeat yet, and neither does a `background-repeat`.
- A gradient is linear, radial or conic, and either form can repeat: a
  repeating gradient folds the sample point back into the interval of its
  stops. A conic gradient turns around the centre of its box from the angle the
  cascade gives. Only the first layer of a `background-image` list is painted,
  and an `image-set()` around a gradient picks its first argument. The reader
  refuses a form it does not know (a corner position in `em`, hue
  interpolation), so the box paints its color alone.
- Each block box paints its background over its border box, then its gradient,
  then its border frame inside that box, on the four sides, in `border_width`
  pixels. A box with a zero side, or no border color, paints no border.
- A `clip-path` shape on the box masks the background, the gradient, the
  border, the shadow, the outline, the descendants and the text of the box: the
  painter saves the frame, paints, then restores the pixels the shape rejects
  (`src/clip.rs`). A polygon uses the even-odd rule, a circle its radius, an
  ellipse its two radii, an inset, `rect()` and `xywh()` their rectangle, and
  `shape()` its lines. A pixel shows only when the shape and the corner radius
  both hold it. A `clip-path` on the root box also masks the canvas. An ancestor
  that clips with a corner radius or `corner-shape` masks its descendants with
  the same shape.
- A corner radius clips the background, the gradient and the border of its box.
  A pixel of a corner is painted when its centre falls in the quarter disc of
  the radius from that corner, and a radius past half the smaller side is
  bounded there.
- A translucent color blends source over the pixels below, in 8-bit sRGB, with
  one rounding per channel. An opaque color copies its bytes.
- A rectangle is clipped to the image, so a negative origin or a size past the
  edge paints only the part inside it.
- The viewport is the image size. A zero side, or a buffer that does not fit in
  memory, returns `None`.
- A `Solid` border fills its four bands. A `Dashed` border paints three units
  of border width and one of gap, a `Dotted` border one unit of paint and one of
  gap, both starting at the corner of their side. A style the painter does not
  draw yet, such as `double`, `groove`, `ridge`, `inset` or `outset`, paints
  solid.
- A box paints its `shadow` first, behind its background: the shadow box is
offset, grown by `spread`, blurred when `blur` is positive and clipped to its
corner radius.
- An `outline` paints after the border, as a frame of its width `offset` pixels
outside the border box, clipped to the canvas. It takes no room, so it may fall
past the edge.
- A `double` border paints two bands a third of the width apart by a gap. A
  `groove` or a `ridge` paints a band of two tones per side, the dark one on
  top and left for a groove and swapped for a ridge. An `inset` or an `outset`
  paints one band, dark on top and left for an inset. A tone is the color with
  each channel scaled by 0.8 or 1.2 and clamped.
- A `clip` from layout restricts what a box or a run paints: the painted
  rectangle is intersected with it, and an empty intersection paints nothing.
- A run that carries `paint` draws the background of its inline element first:
  consecutive runs of the same element on one line give one rectangle, grown by
  the padding, with the border frame drawn inside it. Each line of the element
  gets its own fragment, the whole thing is clipped by the run clip, and a
  transparent color or a zero border paints nothing.
- A box with a `transform` paints through its matrix: a translation or a scale
  stays a rectangle, a rotation or a skew becomes a parallelogram, filled
  scanline by scanline from the matrix inverse, with no antialiasing. A
  transform aligned with the axes moves the runs of the box; a rotation leaves
  their text in place, and the gradient, the shadow and the outline of a
  rotated box are not drawn.
- A box with a background `layer` paints its gradient as one tile of the
  declared size at the declared position, repeated on the declared axes and
  clipped to the declared area. `cover` and `contain` fill the layer, because a
  gradient has no intrinsic size. A box without a layer paints its gradient
  over the whole border box, as before. One image layer only: a list keeps its
  first.
- A run with a `decoration` paints its lines after its glyphs: `underline` at the
bottom of the run, `overline` at the top, `line_through` in the middle, of the
run width and the declared thickness. `offset` moves the underline down and the
overline up, and `inset` shortens the line at its start and its end.
- Each `TextRun` of the layout paints as a filled rectangle in its color: a
glyph of Ahem, the test font of WPT, is exactly a square of the font size, so
the box of the run is the glyph. Runs paint after every box, and a run of a zero
side or a clear color paints nothing. A later box that covers an earlier line
would paint over it, which CSS would not do.
- The gap rules of the layout paint after the text: each `Rule` draws a line
  of `line_width` centred in its gap, across the gap, in its color and with its
  style (`solid`, `dashed`, `dotted`, `double`; the other styles paint solid
  and `none` paints nothing).
- GIF: the logical screen is a transparent canvas. A graphic control
  extension applies to the next image block only; a frame without one has no
  transparent index and disposal 0. A delay of 0 or 1 centiseconds is 100 ms.
  Disposal 0 and 1 keep the canvas, disposal 2 clears the frame rectangle to
  transparent, and disposal 3 restores the canvas saved before the frame. A
  NETSCAPE2.0 loop count of 0 repeats forever; an absent extension plays the
  animation once and holds the last frame. The caps are 1,024 frames, a
  16,777,216 pixel logical screen and 67,108,864 decoded frame pixels.
- AVIF: the `heifer` crate (`default-features = false`, feature `avif`, one
  dependency for the ISOBMFF container, AV1 and 8-bit sRGB) decodes still
  images and sequences. The file must carry an `avif` or `avis` `ftyp` brand.
  A still uses the primary image; an `avis` file reads its main `moov` track,
  rounds each frame duration to whole milliseconds with a 1 ms floor, wraps at
  the total duration when the edit list repeats forever and holds the last
  frame otherwise. The caps are 4,096 frames, a 16,777,216 pixel image and one
  decoder thread. The `lsel` property with `layer_id = 0xffff` is accepted.
  Malformed or unsupported files return `None`, including alpha auxiliary
  items, grids and transforms outside what `heifer` supports.
- APNG: the chunk stream needs an `acTL` before `IDAT`; a `fcTL` before
  `acTL` is accepted. A `fcTL` before `IDAT` makes the default image the first
  frame; otherwise the default image is outside the animation. The canvas
  starts transparent black. `blend_op = SOURCE` replaces the frame rectangle
  and `blend_op = OVER` composites straight-alpha pixels over the canvas with
  the PNG rounding rule. `dispose_op = NONE` keeps the canvas, `BACKGROUND`
  clears the frame rectangle to transparent black and `PREVIOUS` restores the
  canvas saved before the frame; the final frame is shown before its dispose
  runs. Delay is `delay_num / delay_den` seconds (`delay_den = 0` means 100),
  floored to whole milliseconds. `num_plays = 0` loops forever modulo the
  total time; a non-zero count holds the last frame after the last play. A
  `cICP` record of Display P3 primaries (12), sRGB transfer (13), matrix 0 and
  full range converts the frame pixels to sRGB before composing. The caps are
  1,024 frames, a 16,777,216 pixel canvas and 67,108,864 decoded frame pixels.
  A malformed or over-cap APNG returns `None`, and `decode_image` falls back
  to the default PNG image.
- Images and any font other than Ahem are not painted.

## Performance and memory

The painter works over whole images, so avoid per-pixel allocations and extra
canvas copies. Keep clip, layer and playback buffers bounded. Measure a change
to the painter with the benchmark locally, or with a filtered reftest run in CI
(never locally), and report both time and memory.

## Dependencies

`zip-base` for `ViewportSize`, `zip-layout` for `Layout` and `BlockBox`, and
`heifer` (pure Rust) for AVIF/AV1 decoding, and `png` for PNG and APNG
chunk parsing and subframe decoding.
Never depend on `zip-dom`, `zip-engine`, `zip-ffi` or shell code: the painter
never reaches a document.

## Tests: level 3 only

```sh
cargo fmt --check
cargo clippy -p zip-paint --all-targets -- -D warnings
```

`zip-wpt-reftest` compares the pixels of a reference page with the paint of the
same page, so it is the suite of a paint change. This crate holds no test of its
own; `docs/conformance/README.md` records what runs.

Never run a reftest locally, including a filtered subset. Reftests run only in
CI; run a manual CI workflow with the reftest scope (see the root `AGENTS.md`
"CI" section). Track pass, fail and skip counts separately; never treat a skip
as a pass. Measure a timing limit against the current baseline before changing
it.
