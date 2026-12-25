# Geometry, computed style, editing commands and canvas — zip-js invariants

[Back to zip-js/AGENTS.md](../AGENTS.md)

- `Element.getClientRects` and `getBoundingClientRect` answer boxes from the
  JS layout in `src/svg/geometry_layout/box-helpers/`. `layoutDocumentBoxes`
  keeps boxes in document coordinates; `elementClientRect` subtracts the
  scroll offsets of the scrolling ancestors (`SCROLL` in `layout.ts`, and
  `window.scrollX`/`scrollY` for the root scroller) and keeps `position: fixed`
  boxes still. `scrollTop`/`scrollLeft` clamp into the scrollable range and
  keep reversed ranges negative for `direction: rtl` and the rl writing
  modes (`scrollLeftTop.html` is the check). `clientWidth`/`clientHeight` read
  the padding box, `offset*` the border box, and `clientLeft`/`clientTop` the
  border widths. The scrolling properties are defined unconditionally when the
  geometry domain installs, so a lazy getter left by another property (for
  example `clientTop` first) never shadows them.
  `Element.hidden` reflects the `hidden` attribute: `until-found` in any ASCII
  case reads and sets that string, another value reads true, and an absent
  attribute reads false.   One viewport record lives on the window state under `viewport`
  (`src/shared/viewport.ts`): the layout viewport size, the visual viewport
  scale and offset, and the display-feature segments. The host gives the
  layout size in CSS pixels through `RealmHost::viewport`; a realm with no
  host size keeps 1024 by 768. `innerWidth`, `innerHeight`, `outerWidth` and
  `outerHeight` read it, and `window.visualViewport` (`src/viewport/js/`)
  answers its width, height, scale, offsets and page offsets; its `pageLeft`
  and `pageTop` read `scrollX` and `scrollY`. A frame window records its own
  size from the content box of its frame element, and a frame size change
  sends `resize` to the frame window before its visual viewport. A window
  scroll queues `scroll` (and `scrollend` after a smooth scroll) on the window,
  not on the visual viewport. `window.viewport` (`src/viewport/js/`) answers
  `innerWidth`/`innerHeight` and `segments`: `null` in an iframe, one full-size
  segment by default, and one segment per side of each display feature in the
  window state under `displayFeatures`; the harness
  `test_driver.set_display_features` writes that list and refreshes the
  viewport-segments media queries. On the first `visualViewport` read of a
  top-level page, the first `<meta name="viewport">` sets `scale` to its
  initial scale clamped into `[minimum-scale, maximum-scale]`
  (`src/shared/meta-viewport.ts`).
  MathML layout is in `box-helpers/math-node.ts`, `math-row.ts` and
  `math-font.ts`. Every child box enters its parent with its margin box: the
  parent sizes and places by `mathOuterWidth`/`mathOuterAscent`/
  `mathOuterDescent`, and the child box is offset by its left margin, so a
  margin on a child of `mfrac`, a script, a radical or `mmultiscripts` expands
  the parent without moving the child's own border box. Block math centers its
  content when it fits the content box and uses safe centering at the inline
  start edge when it overflows, and `scrollWidth` counts the overflow on the
  side that matches the inline direction. A CSS border longhand wins over the
  `border` and `border-<side>` shorthands, so `border-top-width` survives a
  `border: 0` shorthand.
  `getComputedStyle(element)` answers a read-only
  declaration with `display`, `visibility`, `color` and `content-visibility`:
  `display` is `none` for a hidden element except `hidden=until-found`, which
  gives `content-visibility: hidden`.
  `document.execCommand` answers `false`, except `insertText` and `insertHTML`,
  which insert at the caret of the focused field and fire a trusted, cancelable
  `beforeinput` and then `input`, and `delete` and `selectAll`, which edit the
  selection or the focused control. A listener that cancels the `beforeinput`
  leaves the value alone. `onbeforeinput` is a handler like `oninput`, on the
  element and on the window. `document.designMode` is `off` until a script sets
  `on`, and any other value is ignored. `queryCommandSupported` and
  `queryCommandEnabled` answer for the known commands, and both throw
  `InvalidStateError` on a document that is not HTML.

- `naturalWidth` and `naturalHeight` read the decoded image size through
  `imageNaturalSize`. The size reader belongs to the lazy canvas domain, so
  both getters call `zipHost.__zipCanvasLazy()` when the reader is absent,
  like the `width` and `height` reflection does. Without it a page that never
  touched canvas read `0` after `load`.

- `HTMLCanvasElement` has `getContext('2d')`, which answers one shared
  `CanvasRenderingContext2D` per canvas, and `toDataURL()` answers one fixed
  1x1 PNG. The context records no pixel: the drawing calls do nothing and
  `getImageData` gives transparent black. The methods sit on
  `Element.prototype` guarded by the tag, because a parsed canvas keeps that
  prototype; `width` and `height` stay on `HTMLCanvasElement.prototype`, so a
  `width` on an image input keeps its own accessor.

- The canvas domain's `ImageBitmap` record holds `{width, height, data, clean}`
  and its `width`/`height` read that record, so they answer 0 after `close()`
  or after `transferFromImageBitmap` moved the pixels out. A transferred
  bitmap is detached: a second transfer throws `InvalidStateError`. The
  `ImageBitmapRenderingContext` keeps `{presentation, clean}`; a non-clean
  source bitmap (cross-origin `img`, tainted 2D canvas) taints the renderer
  for good and `convertToBlob`/`toBlob`/`toDataURL` reject or throw
  `SecurityError`. `createImageBitmap` of a canvas uses the presented bitmap
  size, not the canvas attributes. `OffscreenCanvas.transferToImageBitmap`
  returns the held bitmap detached, or a transparent black bitmap of the
  canvas size, and clears the renderer.

- `focusgroup` directional navigation lives in `interfaces/js/helpers/focusgroup.ts`
  and its token model in `focusgroup-model.ts`. A tab stop per focusgroup
  segment is collapsed in `focus-order.ts`: the entry is the remembered item,
  then the `focusgroupstart` item, then the first item. Nested focusgroups and
  `none` subtrees split segments; native directional input elements keep their
  arrow keys and escape to the adjacent focusable in tree order on Tab.
