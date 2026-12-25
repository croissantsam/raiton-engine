# First Paint Slice Plan — Driven by WPT Reftests

This is a plan, not a new part of the charter. The test rules stay in §16, the
brick rules in §4 and the rendering boundary in §3 and §18.

Status: steps 1 to 5 exist and the comparator is live. `zip-wpt-reftest` finds
the 26,600 case files under `css/` at the pin, renders each case and its
reference, and compares the pixels. A case reaches the comparison when neither
page needs a resource beyond a local stylesheet, holds an element the engine
cannot paint, or holds text in another font; a page with a script runs it in
the engine realm, waits for `load` and `reftest-wait`, and paints the final
state. The rest skip with a reason. A pass is still a candidate: the count in
`conformance/README.md` includes passes that Chromium has not confirmed.

A comparison of two uniform images is a skip with reason `blank`, never a pass.
Two blank images are equal whatever the engine paints, so a pass there would
inflate the number with nothing tested.

`--chromium` asks a real browser to paint the reference page. The comparison is
then the engine against Chromium instead of the engine against itself, which
tests the color as well as the shape.

## Why reftests

A WPT reftest is two documents. The runner renders the test page and its
reference page, then compares the pixels:

```html
<link rel="match" href="green-square-ref.html">
```

- `rel="match"` means the two images must be the same.
- `rel="mismatch"` means they must differ.
- `fuzzy` on the link relaxes the comparison for one case.
- `reftest-wait` on `<html>` tells the runner to wait for the page script.

The case is upstream code. We never write a test and we never edit a case: the
case is the failing test of the TDD loop. The pinned checkout holds 26,600
reftest case files under `tests/wpt/css`, and the reference pages are part of
WPT too.

Only a real `<link>` element counts, and the brick's HTML parser decides what is
one. One upstream file writes `<line rel="match">`, a typo in
`css/css-images/gradient/gradient-eval-010.html`, and two more write their
`<link rel="match">` inside an HTML comment. WPT does not treat those files as
reftests either, so the runner leaves them out.

## What the engine does today

- Layout holds the body box and its block children, at any depth, from the
  `zip-layout` crate. A `div` is block, any other child needs a declared
  `display: block`, and children stack from the top of the parent content box.
  A length may be a pixel value, a percentage or `auto`, and a horizontal
  `auto` margin centres a box of declared width. Inline text is laid out in
  Ahem metrics, so a body with `height: auto` takes the height of its lines.
- `zip-paint` paints a white canvas and, for every block box, its background
  color, its `linear-gradient`, its border and its corner radius. A translucent
  color blends over what is below it, a `dashed` or `dotted` border draws its
  pattern, and a radius clips everything its box paints. No display list and
  no images; Ahem text is painted.
- The runner reads the case, its reference and their local stylesheets, and
  runs a page script in the engine realm; it needs no WebDriver and no network.

So the first slice is not a paint step alone. It is one thin vertical cut:
block layout, background paint and a native runner, with a reftest as the test.

## Slice boundary

In the slice:

- Fixed viewport 800 by 600, device pixel ratio 1, 8-bit sRGB output.
- One block box: `body` and its block children, with inline text in Ahem
  metrics.
- Properties: `display` as `block` or `none`, `width`, `height`,
  `margin-top`, `margin-right`, `margin-bottom`, `margin-left`, `padding-top`,
  `padding-right`, `padding-bottom`, `padding-left`, `background-color`, and
  the text, border, shadow, outline and background-image properties that the
  cascade reads.
- The default user agent values of `body`: 8px margins, `display: block`.
- The document source is a local file that the runner reads. No network, no
  images, no fonts.

Out of the slice:

- Text outside Ahem: font loading, shaping and rasterization. Ahem itself is
  laid out and painted, because its metrics are fixed and its glyphs are
  squares.
- Images, borders, outlines, shadows, rounded corners, `overflow`.
- Floats, positioning, flex, grid, tables, columns.
- CSS animations and transitions. Scripts, timers, `requestAnimationFrame`
  and `reftest-wait` now run in the engine realm.
- Resize, scroll, DPI changes.
- The C ABI and the shell. The runner calls the public engine API directly.

## Pieces

| Piece | Where | Job |
|---|---|---|
| `RgbaImage` | `zip-paint/src/image.rs` | Width, height and RGBA8 bytes, with `fill_rect` |
| Color parse | `zip-layout/src/color.rs` | Every CSS color form, and a `linear-gradient` |
| Block layout | `zip-layout/src/lib.rs` | Body box and block children, in viewport coordinates |
| Paint | `zip-paint/src/` | White canvas, then each box: background, gradient, border, radius |
| `Page::render` | `zip-engine/src/page.rs` | Returns `Option<RgbaImage>` for the current viewport |
| Runner | `tests/tools/wpt-reftest/` | Discover cases, render both pages, compare, write results |
| Expectations | `tests/zip-expectations/wpt.reftest.expectations` | One `skip` or `fail` line per file |

Rules that hold:

- Layout types stay private to the engine. Only pixels leave the engine.
-   No new brick. §4 says a brick needs no page, no layout and no window, and
  paint needs layout. Layout lives in the engine crate `zip-layout`, and paint
  in `zip-paint`; neither is a brick. The reftests test them together, through
  pixels.
- The runner uses only the public `zip-engine` API, like `zip-cli`.
- One result per file, which is WPT's own granularity. A file passes only when
  its two pages match.

## The runner

Reftests run only in CI, never locally. The commands below are CI-only:

```sh
cargo run -p zip-wpt-reftest -- --filter css/css-backgrounds \
  --out target/wpt.reftest.css-backgrounds.results
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.reftest.expectations \
  --results target/wpt.reftest.css-backgrounds.results \
  --scope css/css-backgrounds --complete
```

- A case is found by its `<link rel="match">` or `<link rel="mismatch">`. A
  file with neither is not a reftest and gets no result.
- The reference page is the `href` of the link, resolved against the case path.
- A skip carries a reason that names what the slice does not support, so the
  gap is readable: `script`, `resource`, `text`, `blank`, `no-render`,
  `no-reference`, `chromium`.
- `blank` is the guard of the number: two uniform images are equal, so the
  comparison proves nothing and the case is a skip.
- Comparison: same size first, then exact RGBA equality, pixel by pixel. A
  `fuzzy` annotation is not read yet; a case that carries one compares exactly.
  A `mismatch` case passes when the images differ.
- The Chromium reference replaces the engine's render of the reference page and
  nothing else: `match` and `mismatch` keep their meaning. The screenshot is
  800 by 600 at ratio 1, cached as PNG under `--references`, and a second run
  reads the cache instead of starting the browser.
- The runner exits `0` when it finished, even with failures. Failures are data.
- It writes the `zip-conformance` results format, with the pinned revision.

## State of the comparator

The chronological record of runs and lots is in
[`first-paint-log.md`](../first-paint-log.md). The current numbers are in
[`conformance/README.md`](../conformance/README.md).

## Next steps

1. **Propagate the `body` background to the canvas. Done.** It is CSS, the
   oracle named it, and the check pair moved from a difference at `(0, 0)` to a
   `blank` skip.
2. **Lay out one block child. Done.** A `div` with `width`, `height`, margins,
   padding and a `background-color` gets a box under the body content box, and
   the paint fills it. The two-box check pair passes in both modes, and the full
   run moves from 0 to 25 pass, 2 of them against Chromium too.
3. **Read the `style` attribute and expand `background`. Done.** The cascade
   reads an inline `style` attribute and expands `margin`, `padding` and
   `background`, then `border` and `border-radius`.
4. **Keep `--chromium` on a filtered subset as the color oracle. Done.** The
   official number stays the engine against itself, because a screenshot
   brings the browser's own font raster and its own bugs.
5. **Paint text. Started.** Ahem, the test font, is laid out and painted, so
   the deterministic text cases run. A real font needs metrics, shaping and
   rasterization, and stays out of this slice.

## Verification of this state

- `cargo fmt --all -- --check`: clean.
- `cargo clippy --workspace --all-targets -- -D warnings`: clean.
- `cargo run -p zip-conformance -- check`: 13,291 entries, 10,414 known failures,
  2,877 skipped.
- `cargo run -p zip-conformance -- compare --complete`: 13,291 matched.
- `cargo run -p zip-wpt-reftest -- --verify-passes --jobs 4 --references
  target/reftest-references` (before Solo Lot 2): 1,206 passes, 255 confirmed,
  951 disproved, 0 unverified, in 709 s. The disproved set is large because Chromium draws the
  descriptive text of a page with a real font where the engine draws Ahem
  squares, so a text page reads as a false failure; judge the confirmed list,
  not the disproved total.

## Work order

1. **Runner skeleton. Done.** It discovers the cases and writes one `skip`
   line per file with reason `no-render`. The expectation file is generated
   from that run. Nothing renders yet and the comparison is green.
2. **`RgbaImage` and a white canvas. Done.** `Page::render` fills white at the
   viewport size. Every case still skips, because equal blank images would be a
   false pass: a `match` case needs its two pages to render their own
   background.
3. **Block layout. Done.** The body is a block box. `zip-style` now carries
   `width`, `height`, the four `margin-*` and the four `padding-*`, so a
   declared pixel length reaches the box; otherwise the box keeps the 8px
   default margin and the width the viewport leaves. 800 by 600 with no style
   gives `(8, 8, 784, 0)`, and `width: 50px; height: 100px` gives
   `(8, 8, 50, 100)`. Two approximations remain: `zip-style` has no user agent
   origin, so a declared zero margin counts as undeclared, and a shorthand such
   as `margin` is not expanded.
4. **Background paint. Started.** The body box fills with its
   `background-color` when the color reads and is not transparent: `#rgb`,
   `#rrggbb`, `transparent` and five named colors. Another form is a skip until
   value parsing exists. The color also covers the whole canvas, because CSS
   propagates the body background to it when the root element has none.
5. **Compare, and check the color.** Done. The runner renders both pages and
   compares the pixels, with the `blank` guard. With `--chromium` the reference
   page is a screenshot of a real browser, so a pass does not mean that two
   engine renders agree.
6. **First passing case.** Choose the smallest file of the filtered run that
   uses only `div` blocks, `px` lengths and no text. Remove its line from the
   expectation file. The run must show that pass and no unexpected failure.
   The Chromium oracle already names the first real gap: Chromium propagates the
   `body` background to the whole canvas, while the engine paints only the body
   box, so a page with a small red body is red everywhere in Chromium and white
   outside the box in Zip. A page whose only paint is the body background is
   therefore uniform, and a skip: propagation makes it match Chromium and still
   prove nothing. The first pass needs a second box or a second color.
7. **Widen.** Add `padding`, then a solid `border`, then `color` with text once
   fonts are deterministic. Each step starts by rendering a case that fails.

## Counts

- Scope: the reftest case files of the pinned checkout, 26,600 under `css/` at
  the pin.
- Completion: passing reftest files divided by all reftest files. Do not use
  the 78,097 WPT test file number: that number pairs with the parser cases.
  The row in `docs/conformance/README.md` says which scope it uses.
- The recorded run of the pin gives 13,309 pass, 10,414 fail and 2,877 skip.
  13,309 of 26,600 files is 50.0%, and every other file carries a stated reason
  in the expectation file, as §16 requires.

## Risks

- **A reftest compares the engine to itself.** Two pages with the same wrong
  color pass. Run `--chromium` on a filtered subset to keep the color honest;
  the official number stays engine against engine, because a screenshot brings
  the browser's font raster and its own bugs.
- **Determinism.** No text means no font raster, which removes the largest
  source of difference. Keep 8-bit sRGB and ratio 1, and reject an image whose
  size differs.
- **Runtime.** Two renders per case and 25,955 cases is a nightly job. A
  manual CI scope run runs `--filter` on one directory only; pull requests run
  the affected scopes from `scopes=auto`.
- **Pin moves.** The expectation file pins the revision, so a pin move needs
  new scope runs and a new skip list.

## Done when

- One reftest passes, and the compare run with `--complete` is green.
- `cargo fmt --check`, `cargo clippy --workspace --all-targets` and
  `cargo test --workspace` pass, and the two fast suites stay green.
- `docs/conformance/README.md` carries the new row with numbers from a real
  run, and this plan says it is done.
- No upstream case is edited and no expectation line lacks a reason.

## Not this slice

- Frame delivery to the shell, Metal, compositing, threading.
- `zip-ffi` changes. The shell sees the page title today; the first pixels
  reach it in a later ABI version.
- Text, images, fonts, and every layout beyond one block box.
