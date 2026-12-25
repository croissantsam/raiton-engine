# Events and event dispatch — zip-js invariants

[Back to zip-js/AGENTS.md](../AGENTS.md)

- Every event the agent makes is trusted, so `isTrusted` is true and only a
  script-made event reads false. `loadstart`, `progress`, `load`, `error`,
  `abort`, `loadend` and `timeout` are `ProgressEvent`s that carry the bytes the
  request moved; `readystatechange` is an `Event`. `ProgressEvent` takes one
  required argument, so `ProgressEvent.length` is 1, its attributes are
  enumerable getters on the prototype, and its interface object reports a
  read-only `prototype`, as the interface test checks.

- Page scripts get the DOM event system. `Event` and `CustomEvent` carry the
  type, the phase, the target and the propagation and canceled flags.
  Listeners live in the realm and are keyed by target identity, so every
  wrapper of one node shares a list and the document node shares the list of
  the `document` global. A dispatch runs capture, target and bubble phases and
  resets its propagation flags when it ends. A listener added during a dispatch
  waits for the next one; a listener removed during a dispatch is skipped. A
  listener that throws has no effect on the rest of the dispatch.
- The payment event surface is `MerchantValidationEvent : Event` in
  `src/payment.ts`: its constructor resolves `validationURL` against
  `document.baseURI` and checks `methodName` as a payment method identifier
  (the empty default is valid). A script-built event reads `isTrusted` false,
  so `complete()` throws `InvalidStateError`. `PaymentRequest.prototype`
  carries `onmerchantvalidation`, one listener for `"merchantvalidation"`.
- The event classes follow the UI Events surface: `UIEvent`, `FocusEvent`,
  `MouseEvent`, `WheelEvent`, `KeyboardEvent` and `CompositionEvent` copy their
  members into the base event state, so every getter and the dispatch behave   the same. `document.createEvent` accepts the 19 legacy aliases and returns an
  uninitialized event. The window is an event target: it ends the path of a
  document event,   `window.event` is `[Replaceable]` and set only during a
  dispatch, and touch and wheel listeners on window, document, documentElement
  and body are passive by default.
- `InputDeviceCapabilities` is a `[Exposed=Window]` interface object with the
  optional dictionary constructor, readonly `firesTouchEvents` and
  `pointerMovementScrolls` getters and `Symbol.toStringTag`. `UIEvent` carries
  the nullable `sourceCapabilities` getter from `UIEventInit.sourceCapabilities`
  (null or an `InputDeviceCapabilities` of any realm, by a shared brand, not
  `instanceof`; any other non-null value is a `TypeError`). `DragEvent` is a
  `MouseEvent` subclass with the nullable `dataTransfer` member.
- A canonical input-source record of `{firesTouchEvents, pointerMovementScrolls}`
  lives in the shared state of the top window, so one input source has one
  record across all realms of a page. Each realm keeps a `WeakMap` from record
  to its own `InputDeviceCapabilities` wrapper; `event.sourceCapabilities`
  materializes the wrapper of the realm that constructed the event, and an
  explicit init object is returned unchanged. Trusted events built by the
  harness and the focus events of `setFocus` read the scoped record of the
  current action from the top window state (`currentInputCapabilities`). The
  fixed answers are keyboard and mouse `{firesTouchEvents: false,
  pointerMovementScrolls: false}`, touch `{true, false}` and wheel `{false,
  true}`; script focus with no input has `sourceCapabilities` `null`.
  Sequential focus navigation enters a frame's first focusable (the last in
  backward navigation) when the frame element takes focus, and leaves through
  the parent order when the frame order ends. A trusted `touchstart`, `touchmove`,
  `wheel` or `mousewheel` event becomes non-cancelable when a passive listener
  handles it on its path; a script-dispatched event keeps its own flag. A
  trusted event is trusted on the dispatch the host makes for it, and a script
  that dispatches it again makes `isTrusted` false. `__zipTrustEvent` marks an
  event the harness builds as trusted, and `XMLHttpRequest.prototype` inherits
  `EventTarget.prototype`, so a request dispatches through the event system.
  A click a script starts with `element.click()` is trusted. An `on*` handler attribute is a listener
  added at the position of its assignment; a body or frameset forwards it to
  the window, and `onload` on an element is stored only, because `frame` calls
  it itself. `window.postMessage` sets `event.source` to the global of the
  realm that called it, read from the entered context, so a frame can reply to
  the page with `event.source.postMessage`.

