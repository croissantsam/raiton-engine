# Interfaces, namespaces and DOM mutation checks — zip-js invariants

[Back to zip-js/AGENTS.md](../AGENTS.md)

- `customElements` is the registry: `define` checks the name, refuses a name the
  standard reserves and refuses a second definition of one name, and
  `get`, `getName` and `whenDefined` read it back. An element does not upgrade
  yet: the factory of the bindings gives every element the prototype of its tag
  and `HTMLElement` is not constructible, so a defined element keeps the
  surface of its tag.
- The store keeps only an HTML or XML kind, so a document notes the content
  type its creator asked for (`__zipContentType`). Without it a `parsererror`
  document, whose element is in the XHTML namespace, would call itself XHTML.
- `HTMLElement`, `HTMLUnknownElement` and the per-tag interfaces exist, and
  `document.createElement` and `createElementNS` give a created element the
  prototype of its interface. An element the parser built keeps
  `Element.prototype`, so `instanceof` reads the namespace and the local name
  through `Symbol.hasInstance`: a parsed `input` is an `HTMLInputElement`, and
  a tag with no interface is an `HTMLUnknownElement`. A valid custom element
  name (lowercase, with a hyphen, not reserved) is an `HTMLElement`; any other
  unknown name is an `HTMLUnknownElement`.
- Each node interface prototype carries its own `Symbol.toStringTag`, so
  `Object.prototype.toString` names the interface of a node. `Element.prototype`
  answers it with a getter that reads the interface of the local name, because
  a parsed element keeps that prototype.
- `setAttribute` lowercases the name on an element in the HTML namespace, and
  `nodeName` returns the HTML-uppercased qualified name. A namespaced attribute
  keeps its case, and the `*NS` methods compare the local name exactly.
- A clone keeps the namespace URI and the prefix of its element and of each of
  its attributes.
- A rejected DOM mutation throws a `DOMException` with the name and legacy code
  that the DOM standard gives. A value that is not a node throws a `TypeError`.
- `appendChild`, `insertBefore` and `replaceChild` run the DOM pre-insertion
  validity checks in their standard order before any write, so the parent kind,
  the inclusive-ancestor rule and the reference-child rule win in that order.
  A doctype may go before the root element, as a standard document has it.
- `PointerEvent` constructs a `MouseEvent` subclass with `pointerId`, `width`,
  `height`, `pressure`, `tangentialPressure`, `tiltX`, `tiltY`, `twist`,
  `pointerType` and `isPrimary`; a script-built one is untrusted, and the
  harness pointer actions send a trusted `PointerEvent` when the realm has
  the interface.
- `navigator.ink` is one `Ink` object per window realm; the invariants of the
  Ink API (`Ink`, `DelegatedInkTrailPresenter`) are in
  [`script-modules.md`](script-modules.md) and `docs/conformance/gaps.md`
  records that no ink trail is painted.
- `navigator.install` exists in a secure page or frame realm only
  (`[SecureContext]`). The argument conversion, the precondition order and the
  `NotSupportedError` limit are in [`web-install.md`](web-install.md).
- `navigator.globalPrivacyControl` and `WorkerNavigator.globalPrivacyControl`
  are read-only booleans shared by every realm of the page. The invariants are
  in [`gpc.md`](gpc.md).
- `virtualKeyboardPolicy` reflects the `virtualkeyboardpolicy` content
  attribute on every element through the common reflected-attribute table:
  `auto` and `manual` are ASCII case-insensitive, and a missing, empty or
  invalid value reads as the empty string. It is not gated on
  `contentEditable`, so a non-editable element still has the property.
- Computed ARIA role and accessible name live in `src/accessibility/` (bundle
  `src/accessibility.js`). The module publishes `computedRole` and
  `computedLabel` on the window state for the WPT `test_driver` bridge; Zip
  still has no accessibility tree, accessible object or platform mapping. The
  role follows HTML-AAM, SVG-AAM, ARIA and `focusgroup`; the name follows
  AccName 2.1 over the DOM, computed styles and shadow trees. The synthetic
  keyboard input of the `test_driver` bridge lives in `src/input.ts` (bundle
  `src/input.js`): it publishes `sendKeys` and `keyboardAction` on the window
  state, and uses the engine's event constructors, `trustEvent`,
  `inputCapabilitiesRecord`, `setFocus`, `sequentialFocusNavigation` and
  `userInputKey`. Synthetic sensor readings run in `src/sensors/`, which
  also publishes the virtual sensor store hooks on the top window state: the
  harness `test_driver` commands only delegate to them.
- `VirtualKeyboard` and `navigator.virtualKeyboard` exist in a secure page or
  frame realm only (`[SecureContext]`, `[Exposed=Window]`), as one
  `EventTarget` instance per realm. `show()` and `hide()` ask the host through
  `WindowHost`, `boundingRect` reads the host rectangle (0x0 with no
  keyboard), `overlaysContent` reads and stores the page flag, and
  `ongeometrychange` is an event handler of `geometrychange`. Focus on an
  editable element with an effective `auto` policy asks the host to show the
  keyboard and focus leaving editable content asks it to hide; manual
  policy waits for a script. The host generation feeds the realm pump, which
  dispatches `geometrychange` (not bubbling, not cancelable). The
  `keyboard-inset-top|right|bottom|left|width|height` environment values
  resolve in `src/style/js/values/core/env.ts` from the host geometry, as
  insets from the viewport edges, and are `0px` when hidden; the page module
  publishes the reader in the window state.
- `Error.prototype.stack` is the accessor of the TC39 proposal: the realm
  installs it from the native getter of a probe Error, its setter creates an
  own data property (writable, enumerable, configurable) on the receiver and
  ignores `Error.prototype` itself. `DOMException` and `QuotaExceededError`
  delete the own `stack` accessor that V8 gives each Error instance, so only
  the prototype accessor answers.
- `ImageDecoder` (WebCodecs) and `MIDIMessageEvent` (Web MIDI) are minimal
  interface objects installed after `Event`: `ImageDecoderInit.data` accepts an
  `[AllowShared]` view, while `MIDIMessageEventInit.data` is a `Uint8Array`
  without `[AllowShared]` and throws `TypeError` for a view over a shared or
  growable buffer. `TextEncoder.encodeInto` rejects a destination view over a
  growable `SharedArrayBuffer`, and a `BodyInit` rejects a resizable or growable
  buffer before the bytes are read.
- `document.location` is an alias of `window.location`: the Rust accessor reads
  and writes the realm global's `location`, and a frame document gets a direct
  getter and setter on the frame window when it is built. `document.location =
  url` therefore navigates the frame like `window.location = url`.
