# Window, history, cookies, storage and named access — zip-js invariants

[Back to zip-js/AGENTS.md](../AGENTS.md)

- `document.cookie` reads and writes through `CookieBridge`, which the host
  installs with `set_bridge`. The accessor uses `set_document_url`, the
  committed URL that the engine sets when it opens the realm, and falls back to
  `location.href`. A frame realm carries `__zipRealmDocumentUrl`, the absolute
  URL of its frame document, which `frame` sets when it opens the realm: a
  cookie is stored and read at the path of the frame, not at the path of the
  page that holds it. A read hides `HttpOnly` cookies; the jar, not the binding,
  applies the attribute rules of RFC 6265. With no bridge a read gives `""` and
  a write does nothing. `document.URL` and the page location come from the same
  URL, and a realm whose host gives no `location` still gets one.
- `btoa` and `atob` work on one byte per code point. A code unit above U+00FF
  and a character outside the base64 alphabet throw `InvalidCharacterError`.

- `navigator.cookieEnabled` answers `true`, and so does the navigator of a
  frame that a cookie policy would block: the realm has one cookie store.
- `window.history`, `window.name`, `window.length`, `window.opener`,
  `window.closed`, `window.open` and the `EyeDropper` color picker requests read
  and write through `WindowHost`, which
  a host installs with `set_window_host`. Every method has a default, so a
  realm with no host has one empty history entry, no opener and a `window.open`
  that returns `null`. `history.length`, `state`, `pushState`, `replaceState`,
  `go`, `back` and `forward` keep the entry list of the realm; the host serves
  the reads and the writes, and refuses a cross-origin URL with
  `SecurityError`. A traversal fires `popstate` as a task, not inside the call.
  A window a page opened is a proxy with `name`, `opener`, `closed`, `length`,
  `close` and `focus`; its `document` stays absent. With a host, `window.open`
  gives the proxy at once and notes the request: the host opens the page and
  links it to the proxy, and a page the engine closes reads `closed` true.
  Only `_blank`, `_self`, `_parent` and `_top` are target keywords: another
  name that starts with `_`, such as `_current`, names a window. `_self`,
  `_parent` and `_top` answer this window, and a named window answers the same
  proxy object on a later call until it is closed. The `opener` of a proxy is
  an own accessor, and a write replaces it with a data property, as the
  `WindowProxy` object does; the getter of the page answers a proxy receiver
  with the opener that proxy keeps. A proxy also answers `document` for
  `about:blank` and for an empty address: the first read adds a hidden `iframe`
  to the opener document and answers its frame document, so the popup runs in a
  frame realm whose `opener` is the opener window and whose location is
  `about:blank`. An `about:` opener URL gives it no referrer. A
  `data:text/html` address is parsed in the realm of the opener; another address
  has no document. Its `postMessage` delivers a
  `message` event to its own listeners in a later task, because a proxy is not
  an event target of the bindings, and `onmessage` sets the one handler.
- `document.domain` answers the host of the URL of the document, and a write
  accepts that host or a suffix of it and refuses the rest with
  `SecurityError`. `document.referrer` answers the address a host noted on the
  document, or `""`; a frame document notes the address of the page that holds
  it, and a frame with no source has the address `about:blank`. A frame
  document with no doctype answers `compatMode` `BackCompat`, and every
  document a script reads answers `readyState` `complete`. `localStorage` and `sessionStorage` are `Storage` objects
  of the realm, with `getItem`, `setItem`, `removeItem`, `clear`, `key`,
  `length` and named access; the engine keeps no store, so a reload starts
  empty. `window.status` is a string the page reads and writes, and nothing
  paints it. `navigator.userActivation` reads the activation tree of the realm: the page
  and its ordinary frames share one tree (`isActive`, `hasBeenActive`), and
  each `<fencedframe>` starts its own; the harness sets the tree flags for a
  trusted input, and a fenced focus crossing consumes `isActive`. `navigator.connection`
  is one `NetworkInformation` object per realm with constant values (`type`
  `"unknown"`, `effectiveType` `"4g"`, `downlink` and `downlinkMax` `10`,
  `rtt` `50`, `saveData` `false`); its `onchange` handler is stored but no
  `change` event ever fires. `navigator.mediaCapabilities` is one
  `MediaCapabilities` object per realm with `decodingInfo` and `encodingInfo`;
  its answers are fixed (see `docs/conformance/gaps.md`) and only
  `org.w3.clearkey` is a known key system. `window.screen` is an instance of
  the `Screen` interface object with viewport-sized `width`/`height` and 24-bit
  `colorDepth`/`pixelDepth`; it has no `luminance` member. `screen.isExtended`
  is true when the host reports more than one screen (screens come from
  `WindowHost::screens`, cached in the page state, with the test harness
  override in `windowScreens` first), and `screen.onchange`
  stores a handler without firing events. Window bounds start from
  `WindowHost::window_geometry` when the host reports them, and moves,
  resizes and fullscreen changes report through `WindowHost::set_window_geometry`.
  `window.getScreenDetails()` reads
  the `window-management` permission of the top-level or opener window: it
  resolves a `ScreenDetails` whose frozen `screens` list holds `ScreenDetailed`
  objects (prototype chain `ScreenDetailed -> Screen`) and whose
  `currentScreen` is the same object as the entry of the window's record
  screen, and it rejects `NotAllowedError` when denied or `InvalidStateError`
  in a detached frame. `alwaysOnTopPopup` is a read-only boolean of the window
  record, true only when the popup features ask for it and the opener's
  permission and permissions policy allow it. `screenX`/`screenY` (and their
  `screenLeft`/`screenTop` aliases) and `outerWidth`/`outerHeight` read the
  window record; `innerWidth`/`innerHeight` read the record of a popup frame
  and the layout viewport otherwise. `moveTo`/`moveBy` do nothing on an
  always-on-top popup; `resizeTo`/`resizeBy` there require and consume the
  window's transient activation and throw `NotAllowedError` without it.
  `maximize`, `minimize`, `restore` and `setResizable` reject
  `InvalidStateError` outside an installed web-app scope.
  `requestFullscreen({screen})` moves the window record to that screen for the
  fullscreen lifetime (an unknown screen rejects `TypeError`) and
  `exitFullscreen` restores the saved screen and bounds; without a `screen`
  option the document-only behaviour stays. The state and helpers are in
  `src/shared/window-management.ts`, the surface in `src/window_management.ts`,
  and the record is created by the frame builder for a popup.
  `BroadcastChannel`
  keeps its channels in the realm: `postMessage` delivers a `MessageEvent` in a
  later task to the other open channels of the same name, and `close` removes
  the channel.

- Named access answers a child window: `window.frames` is the collection of
  the child windows, `window[<i>]` is the window of the i-th frame, and
  `window.<id>` or `window.<name>` is the window of a frame element, the element
  itself for any other element.

- The global object is the window: `window` and `self` point back to it, so
  `window.document` and `window === globalThis` hold. A document realm takes its
  global template from `named::prepare`: V8 creates the inner global object as
  a `Window` instance whose prototype is the `Window.prototype` object made
  from the template, and the template marks that global object with an
  immutable prototype, so `Object.setPrototypeOf(window, ...)` refuses a new
  prototype. `Window.prototype` inherits the `WindowProperties` named
  properties object and `EventTarget.prototype`; `EventTarget.prototype` is an
  extensible object made from a V8 object template with an immutable prototype,
  so it refuses a new prototype, and `Window.prototype` is non-extensible for
  the same reason. A worker realm uses
  the separate mutable `named::worker_template`, because its script installs
  `DedicatedWorkerGlobalScope.prototype` on the global after the realm opens.
- The `Window` interface members on the global carry a receiver check. The
  pass in `src/window/js/receivers.ts` runs after every module installed its
  globals and guards the accessors and operations it names. The window itself
  and `null` or `undefined` are valid receivers; a proxy of the window, an
  object that inherits from it and every other value throw the `TypeError` of
  the realm that owns the member. A member a frame builds later (`name`,
  `opener`, `parent`, `top`, `performance`, `focus`) calls
  `guardWindowAccessors` on the window state of the frame realm. The timers of
  a frame carry the same check with the `TypeError` of the frame, and the
  harness timers use it for the page realm. `focus` of a frame window focuses
  the frame element of its page.

- The timer wrapper of a frame (`src/frame/js/helpers/location.ts`, `timerFor`)
  accepts any window receiver, not only its own window: a nested frame forwards
  its timer through the wrapper of its parent, and a grandchild `postMessage`
  reaches the page timer queue through that chain. A window carries its own
  `window` property that names itself, as the harness timer check requires.
- `FinalizationRegistry.prototype.cleanupSome` is added over the native
  registry in `src/bindings/classes/core/finalization.ts` when V8 lacks it.
  Each cell keeps a `WeakRef` to the target, its holdings and its unregister
  token; the native cleanup callback is deferred to a later task, and is not
  called for a cell that `cleanupSome` or `unregister` already drained. The
  shim does not remove the V8 limit that a suspended async frame keeps its
  loop target alive (see `docs/conformance/gaps.md`).
