# Script modules and install order — zip-js invariants

[Back to zip-js/AGENTS.md](../AGENTS.md)

## Script modules

`src/` keeps one page API area per module: `range`, `mutation`,
`collections`, `iterator`, `traversal`, `events`, `attrs`, `tokens`,
`namespaces`, `implementation`, `interfaces`, `processing`, `dataset`,
`order` (document order, `isEqualNode`), `style` (`CSSStyleDeclaration`,
whose `element.style` property takes a string as `PutForwards=cssText`),
`parser` (`DOMParser`), `selection` (`Selection`, `getSelection`),
`move_before` (`Node.moveBefore`), `shadow` (`attachShadow`, `ShadowRoot`,
slots, declarative shadow roots, `ElementInternals`),
`net` (`Headers`, `Request`, `Response`, `fetch`),
`web_install` (`navigator.install()` with its two overloads, dictionary
conversion and precondition checks; secure page and frame realms only,
installed after `virtual_keyboard`; no install flow exists, so a call that
passes the preconditions rejects with `NotSupportedError`; invariants in
`web-install.md`), `payment` (`PaymentRequest` constructor and payment method identifier checks,
`MerchantValidationEvent` with its constructor, `validationURL`, `methodName`
and `complete`, and `PaymentRequest.onmerchantvalidation`; both interfaces are
lazy page and frame globals of a secure context only, and the lazy name is not
registered in an insecure realm so `in` reads false there),
`eyedropper` (`EyeDropper` and `open()` with activation, abort and the host
`WindowHost` picker bridge; no picker surface exists in the headless harness),
`region_capture` (`CropTarget` and its secure-context `fromElement`; no
`BrowserCaptureMediaStreamTrack`, no worker exposure),
`wasm` (`WebAssembly.compileStreaming`, `WebAssembly.instantiateStreaming`), `url_api` (`URL`),
`urlpattern` (`URLPattern`; its compiler, matcher, generator and comparator are
in Rust under `src/urlpattern/`, the JavaScript class only converts arguments
and calls the host functions, the compiled patterns live in thread state keyed
by an identifier and `clear_realm` drops the ones a closing realm made, and the
regular expressions are created and run in the realm of the call, so a pattern
from a detached frame still compiles its regexp in the caller and harness
closures keep working after the frame closes),
`search_params` (`URLSearchParams`, `URL.prototype.searchParams`),
`blob` (`Blob`, `TextDecoder`, `TextEncoder`), `xhr` (`XMLHttpRequest`),
`cookie` (`document.cookie`, `document.URL`, the page location),
`encode` (`btoa`, `atob`), `crypto` (`crypto.subtle.digest`), `netinfo`
(`navigator.connection` and `NetworkInformation`, installed after `sw` so the
`Navigator` and `WorkerNavigator` prototypes exist), `virtual_keyboard`
(`VirtualKeyboard`, `navigator.virtualKeyboard`, the `geometrychange` pump and
`keyboard-inset-*` environment values; secure page and frame realms only,
installed after `gpc`), `delegated_ink` (`Ink`,
`DelegatedInkTrailPresenter` and `navigator.ink` with one `Ink` object per
window realm; `requestPresenter()` validates `InkPresenterParam` and the
connected `presentationArea`, and `updateInkTrailStartPoint()` checks the
trusted `PointerEvent`, the CSS color and the positive diameter; no ink trail
is painted, installed after `gpc` in window and frame realms only), `sensors` (`Sensor`,
`SensorErrorEvent`, `Accelerometer` and `ProximitySensor`; secure page and
frame realms only, installed after `netinfo` and before `hide_interfaces`, with
null reading attributes, no sensor source, no permission prompt and no event),
`media_capabilities` (`navigator.mediaCapabilities` and `MediaCapabilities`;
configuration rules in `src/media_capabilities/config.ts`, the shared MIME
parser and codec classification in `src/shared/media-content-type.ts`, fixed
answers in `src/media_capabilities/answer.ts`, installed after `netinfo`),
`autoplay` (`navigator.getAutoplayPolicy` with its three `Navigator` overloads;
the policy allows media elements and `AudioContext` objects because Zip has no
autoplay restriction or user-activation gate, installed after `media_capabilities`
in page and frame realms only),
`audio_session` (`AudioSession` and `navigator.audioSession` with one instance
per realm, a recorded `type` defaulting to `"auto"`, a fixed `state` of
`"inactive"` and an `onstatechange` handler; no audio session host, so
`statechange` never fires; installed after `autoplay` in page and frame realms
only),
`webhid` (`HID`, `HIDDevice`, `HIDConnectionEvent`, `HIDInputReportEvent` and
`navigator.hid`/`workerNavigator.hid`; secure page, frame and worker realms,
installed after `audio_session`; the `hid` permissions policy is computed in
`realmAllowsHid()` in `src/webhid.ts` from the document policy, the iframe
`allow` attribute and the parent chain; `requestDevice` is window-only and no
device source or event exists),
`frame` (the
`iframe` document, its window, its
`load` and its `pagehide`/`unload`), `window` (`window.open`, `window.name`, `window.length` and the
`WindowHost` bridge, plus the receiver pass `src/window/js/receivers.ts` that
runs last in the realm), `bindings` (the receiver pass
`src/bindings/dom-receivers.ts` that runs after the window receivers), `history` (`window.history` and `popstate`), `xpath`
(`XPathResult`, `document.evaluate`), `named` (`window.frames`,
`window.<id>`, `window.<name>` and `window[<i>]`), `custom_elements`
(`customElements`) and `canvas` (`HTMLCanvasElement`, the 2D context). A
module offers `install(scope)` for its
classes and globals and `install_document(scope, object)` for its `document`
methods; `bindings` calls both. A module owns its file and its test file under
`tests/`. It uses the `pub(crate)` helpers of `bindings` to build or read a
wrapper, and never edits another module. The feature modules keep their classes
in JavaScript because those only need the `Node` surface, and the document
stays private to the session.

A module that runs after another one can redefine the same property. Keep the
`install` order and the `install_document` order the same, and do not leave two
definitions of one method: delete the stub when the real one arrives.

A module whose `install_document` compiles JavaScript must do it once per
realm, because a test creates documents by the hundred. `bindings` marks the
realm (`__zipRealmSurface`) after the first document and then calls only the
`install_document` functions that set a function on the object; `range`,
`iterator` and `processing` compile, so they run once. The class table and the
node cache belong to the realm, never to one document.

`range` keeps a journal of the tree and data mutations of the realm with an
absolute index, and a range replays it from its last read. A range costs its
reads, not its age. The journal is capped at 8,000 records: a range that falls
behind loses the oldest ones, which is the documented limit. A wrapper that
records a mutation must not walk the live child list for a first or last child;
`fastIndexOf` reads `firstChild`, `lastChild` or the length instead, or 10,000
appends cost a minute.

`src/bindings/` holds the shared Node and Element surface, one file per
responsibility: `support` (session reads, throws, property setters), `wrapper`
(the object and the cache of one node), `document` (the `document` object and
its creators), `node` (node reads and the `Node.prototype` table), `tree` (the
tree writes), `query` (the selectors) and `element` (the accessors).
`classes.ts` holds the TypeScript classes as an entry of the ES module graph
built from `scripts/bundles.json`; `src/js_modules.rs` loads the embedded
modules with V8 and runs that entry. Only `lib.rs` re-exports a helper for a
feature module.

Each V8 context gets one private host object, created by Rust and keyed by the
context, so a page and each frame realm keep separate modules and hosts. Engine
modules import it from the synthetic ES module `zip:host` (`import { host as
zipHost } from 'zip:host'`). Its type is declared in `src/zip-host.d.ts`.
Cross-module state and hooks use this object instead of `globalThis.__zip*`.
Cross-module hooks that need no host access use a module under `src/shared/`.
Rust bindings put their functions on the same host object with
`crate::js_modules::set_function(scope, name, callback)` and read a hook with
`crate::js_modules::lookup(scope, name)`; `lookup` checks the host first, then
`globalThis` for the names that must stay there.

When Rust evaluates a page script that needs host hooks, wrap the script as a
function that takes the host object and call it with
`crate::js_modules::run_with_host(scope, source)`. `src/url_api.rs`,
`src/urlpattern/mod.rs`, `src/selection.rs`, `src/named.rs` and the live parser
use this pattern.
Cross-realm window flags and hooks, including the hooks read by the WPT harness,
live on `windowState(window)` from `src/shared/window-state.ts`, under
`Symbol.for('zip.window.state')`. No runtime `globalThis.__zip*` bridge remains.
`src/gpc.ts` is the exception for the read/write GPC value: the testdriver
bridge calls `globalPrivacyControl` and `setGlobalPrivacyControl` on the window
state, and those two functions call the `__zip*` host functions of `src/gpc.rs`.

The first compile of each embedded module builds a V8 code cache. Later
contexts in the same process reuse it, and the cache is also stored on disk in
the per-user cache directory (`ZIP_JS_CODE_CACHE_DIR` overrides it). V8 rejects
a stale cache, and Zip rebuilds it from the embedded source. Page and frame
realms install audio, XPath, canvas, geometry (`src/geometry.ts`: `DOMRectReadOnly`,
`DOMRect`, `DOMPointReadOnly`, `DOMPoint`, `DOMQuad`), Observable, SVG geometry, SMIL,
WebAssembly streaming, `navigator.mediaDevices`, `XMLSerializer`, storage,
crypto and service-worker caches lazily on first use through the named
property handler, prototype accessors and the lazy registry in
`src/js_modules.rs`. SMIL also wakes when an animation element is wrapped,
inserted or has an attribute or event listener set, and when the window load
checks an animation element. Worker realms use the same named property template
as the page, so crypto, service-worker caches and WebAssembly streaming load
lazily there too.

