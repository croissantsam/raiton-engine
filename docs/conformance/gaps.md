# What does not run yet

[Back to README.md](README.md)

Zip is in development. These gaps are work in progress, not technical debt.

- Fenced frames (`fenced-frame/`): a fenced frame is a frame realm of the
  same process, not a process isolation boundary. The 9 pinned files pass
  with `HTMLFencedFrameElement.config` (a `FencedFrameConfig` built from a
  same-origin `http(s)` URL or `null` for `about:blank`), `contentWindow` and
  `contentDocument` returning `null` to the embedder, a per-fenced-tree user
  activation record (`isActive`, `hasBeenActive`) and fenced script and
  `window.focus()` rules. Cross-origin `FencedFrameConfig` construction,
  Protected Audience, Shared Storage, URNs, reporting beacons,
  `onfencedtreeclick` and the `Supports-Loading-Mode: fenced-frame` response
  check are not implemented. `IntersectionObserver` exists with the geometry
  the pinned case needs: a positioned target box clipped by the frame
  viewport, the frame's CSS `transform` and `clip-path: inset()`, and the
  page viewport; it polls the style, has no painting or opacity model, and
  `isVisible` under `trackVisibility` is the intersection ratio against the
  first threshold.

- Web Install (`web-install/`): the five pinned files pass whole and test only
  `navigator.install()` exposure and rejection paths. There is no install UI,
  no manifest fetch, no install prompt and no `WebInstallResult` data; a call
  that passes every precondition rejects with `NotSupportedError`.
  `HTMLInstallElement`, `InstallResultEvent`, `InstallResult` and
  `oninstallresult` are not implemented, and no test in this area covers them.

- Global Privacy Control (`gpc/`): the page value starts `false` and only the
  WPT testdriver bridge changes it today. The shell and `zip-ffi` expose no
  user setting or control for it. The `gpc/` cases pass whole, and the value
  makes the engine network send `Sec-GPC: 1`.

- GIF animation (`gif/`): the decoder keeps at most 1,024 frames, a logical
  screen of 16,777,216 pixels and 67,108,864 decoded frame pixels per file;
  a file over a cap paints no image. The pinned `gif/` case checks only the
  frame shown after a non-looping animation ends and that a frame without a
  graphic control extension has no transparent index. Disposal methods 2 and
  3, looping, intermediate frames and malformed files have no pinned WPT case.
  `image-rendering: pixelated` and `crisp-edges` are not implemented, which
  this pair cannot observe because its frames are one color. The frame is
  chosen from the page time the host passes to `Page::render_at`; the engine
  has no real-time animation loop.

- AVIF (`avif/`): the pure-Rust `heifer` crate decodes still images, image
  sequences and the `lsel` property (`layer_id = 0xffff` accepted). The
  decoder runs with one thread, a 16,777,216 pixel image cap and a 4,096 frame
  cap; each frame duration is rounded to whole milliseconds with a 1 ms floor.
  The pinned `avif/` cases cover a uniform green still with `lsel` and a
  two-color 1,801-frame sequence shown at 1,000 ms. AVIF alpha auxiliary
  items, derived-image grids, `irot`/`imir`/`clap` transforms, gain maps,
  10/12-bit and non-sRGB color, and malformed files have no pinned WPT case
  in the area. `image-rendering: crisp-edges` is not implemented, which these
  uniform-color pairs cannot observe. The engine has no real-time animation
  loop; the frame comes from the page time the host passes to
  `Page::render_at`.

- APNG (`apng/` and `png/apng/`): both scopes pass whole in the current
  record (`docs/conformance/apng.md`, `docs/conformance/png.md`): `apng/` is
  2 of 2 test files, and the 29 automated `png/apng/` reftests pass. The
  `png` crate parses the `acTL`, `fcTL`
  and `fdAT` chunks and returns raw subframes; `zip-paint` composes them with
  the blend and dispose ops, delays, play count and a `cICP` Display P3 to sRGB
  conversion. The caps are 1,024 frames, a 16,777,216 pixel canvas and
  67,108,864 decoded frame pixels. The 8 `png/apng/manual/` files (looping play
  counts and delays) have no reftest link and no testharness script, so they
  stay manual skips and outside the recorded test files. Colour management
  covers only Display P3 primaries with the sRGB transfer and full-range RGB;
  other `cICP` code points, iCCP profiles, HDR, gamma and 16-bit colour
  conversion are not applied to pixels. The automated cases observe the final
  resting frame after a 1.3-5 s wait, not intermediate frames; malformed APNG
  files have no pinned case beyond the chunk ordering one. The engine has no
  real-time animation loop; the frame comes from the page time the host passes
  to `Page::render_at`. The remaining APNG-dependent work (CSS
  `image-animation` and `:animated-image` in `css/css-image-animation`, and
  the APNG `largest-contentful-paint` case) is planned in
  [`apng-plan.md`](../plan/apng-plan.md).

- PNG (`png/`): all 65 recorded test files pass. Still PNG files apply the
  same `cICP` Display P3 to sRGB conversion as APNG frames, and ignore iCCP
  when cICP is present. Truncated Adam7-interlaced files decode the passes
  received before the image data stops, with missing pixels transparent.
  `image-rendering: pixelated` and `crisp-edges` select nearest-neighbor
  sampling for content and background images. The canvas decoder reads the
  `cICP` colour space (Display P3 with sRGB transfer and full-range RGB) and
  the `eXIf` orientation tag, and reads image bytes without checking their
  CRC, so a PNG with a bad `IDAT` CRC still decodes. Other `cICP` code points
  and iCCP profiles are not converted in the canvas decoder. The 8
  `png/apng/manual/` files stay manual skips.

- Accessibility has no tree and no platform mapping. The engine exposes no
  accessible object; the `test_driver.get_computed_role` and
  `test_driver.get_computed_label` bridges in `harness.js` delegate to the
  engine hooks in `zip-js/src/accessibility/`, which compute the role string
  and the AccName label over the DOM for the script cases that call them (for
  example `wai-aria/`, `graphics-aria/`, `html-aam/`, `svg-aam/`, `accname/`,
  `core-aam/`, and some `html/` and `dom/` cases). The hooks follow HTML-AAM,
  SVG-AAM and AccName 2.1 over the DOM, the CSS values that
  `getComputedStyle` answers and shadow DOM, so `html-aam/`, `core-aam/` and
  `graphics-aria/graphics-roles.html` pass; that is a harness bridge result,
  not engine accessibility support. The bridges miss these parts:
  CSS generated content in names (`::before`/`::after` `content` with
  counters and `/` alternative text, `::marker` with its default bullet or
  number): `zip-js` answers no pseudo-element style, so
  `accname/name/comp_name_from_content*`, the two `alt_counter` files and
  `comp_name_from_pseudo_content_marker.tentative.html` stay failed;
  `comp_content_visibility.tentative.html`,
  `wai-aria/heading/invalid-nesting*` and
  `wai-aria/role/role_none_conflict_resolution.tentative.html` expect the
  literal `SPEC_AMBIGUOUS_LOG_VALUE` in three to five tests each, which no
  implementation can return, so they stay failed; `svg-aam/role/role-img.tentative.html`
  expects an `image` title child that the HTML parser turns into an `img` with
  a `title` sibling, and `interestfor` hint naming is not computed. The ARIA
  IDL reflection (`ariaActionsElements`, `ariaNotify` and the rest of
  `wai-aria/idlharness.window.js`) and the testdriver accessibility property,
  checked/pressed and subtree APIs (`get_accessibility_properties_for_element`,
  `get_accessibility_properties_for_accessibility_node`,
  `get_accessibility_subtree`) are not implemented: those files stay failed. The 6 `graphics-aam/`
  manual files (ATK, AXAPI, IAccessible2 and UIA roles for
  `graphics-document`, `graphics-object` and `graphics-symbol`) are skips with
  the manual reason, and their mappings cannot be verified by a headless run.
  The same holds for the 39 `dpub-aam/manual/` files, which check the ATK,
  AXAPI, IAccessible2 and UIA mappings of the DPUB `doc-*` roles, and for
  `dpub-aria/inuse-manual.html`, which needs a person to paste markup and click
  a button; the pinned suite has no automated DPUB-ARIA role-usage case
  outside the computed-role bridge. The same manual-only limit applies to the
  168 `core-aam/manual/`, 159 `accname/manual/` and 233 `wai-aria/manual/`
  files, which are skips with the manual reason. Keep `dpub-aria/inuse-manual.html`
  as a skip until the pinned suite has an automated case; do not automate
  the manual page. `accessibility/crashtests/`
  runs in a crashtest mode without a testharness: Zip loads each page, runs
  its scripts and waits for its `test-wait` class to clear. That pass is crash
  coverage only, not evidence of an accessibility tree or a platform mapping.
  `activedescendant-crash.html` needs Chromium's `accessibilityController` and
  `animated-textarea.html` waits for the Web Animations `finish` event; both
  stay recorded failures.

- `annotation-protocol/` is a manual conformance kit for Web Annotation
  servers and clients, not a browser feature. `files/index.html` is a fixture
  page whose `Link` header advertises the annotation service for external
  clients; `server/server-manual.html` needs a person to enter a container URL
  and an annotation URL and click Go, then it tests that external
  CORS-enabled server over XHR. The upstream reference server
  (`tools/protocol-server.py`, Python 2) is not run by Zip, and there is no
  WebDriver bridge to fill the form. `zip-wpt-annotation` is an opt-in
  diagnostic outside the score: it starts a small local HTTPS annotation
  server, fills the form, clicks Go and prints the page's report (45 tests).
  It writes no expectation or results file, so both WPT files stay manual or
  support skips in the record.
  `annotation-model/` (7 files) and `annotation-vocab/` (6 files) are the same
  kind of manual test: each page expects a person to paste or load a Web
  Annotation JSON-LD document in a form and judge the result, so all 13 are
  manual skips too.

- `PaymentRequest` exists for construction and payment method identifier
  validation only (`payment-method-id/`). `show`, `abort`, `canMakePayment`,
  `id`, the shipping attributes, `onpaymentmethodchange`, `PaymentResponse`,
  `PaymentMethodChangeEvent` and `PaymentRequestUpdateEvent` are not
  implemented, and no payment handler or payment sheet exists.
  `MerchantValidationEvent` exists with its constructor, `validationURL`,
  `methodName` and `complete`, and `PaymentRequest.onmerchantvalidation`
  exists (`merchant-validation/`). No payment sheet or merchant-validation
  flow exists, so a trusted `MerchantValidationEvent` is never built and the
  trusted path of `complete` is a no-op; `MerchantValidationResponse`
  conversion is not implemented.

- Web Monetization has no WPT case beyond the `monetization` link type on
  `<link>` (`web-monetization/rellist-supports.tentative.html`). The runtime
  (`document.monetization`, `MonetizationEvent`, the `monetization` event,
  Payment Pointer parsing and the payment request flow) is not implemented and
  has no suite to test it.

- EyeDropper has the `EyeDropper` interface, `ColorSelectionResult` and `ColorSelectionOptions`
  conversion and `open()` with activation checks, abort and dismissal
  (`eyedropper/`). The screen sampler is a host capability: the page side
  calls `WindowHost` (`open_color_picker`, `dismiss_color_picker`,
  `take_color_picker_result`) and `Page` exposes the pending requests through
  `take_color_picker_requests`, `take_color_picker_dismissals` and
  `complete_color_picker`. `zip-ffi` exposes the request, dismissal and
  completion calls, and the Swift shell serves a request with
  `NSColorSampler` and converts the picked color to sRGB `#rrggbb`.
  `Page::color_picker_host` returns a shared `ColorPickerHost` handle for the
  same bounded queue, so the harness can answer a request while a realm is
  open. The harness drives the 3 `eyedropper/manual/` pages with trusted
  clicks and a headless picker that reads the page background color at the
  target box; the page's own PASS/FAIL marker decides the result, and all 3
  pass in the suite run (they carry no testharness script, so the recorded
  test-file score still counts only the abort-signal page). The headless
  sampler reads layout and computed style, not screen pixels: it proves the
  page API, activation, request, completion and `#rrggbb` formatting path,
  but not the macOS `NSColorSampler`, the P3-to-sRGB conversion on a
  wide-gamut display (`eye-dropper-srgb.tentative.html`), or the repeated-open
  freeze regression. Engine navigation runs the script elements of a
  loaded document once, in tree order, and keeps the realm open: its globals,
  event listeners and page timers survive until the next navigation, reload or
  close, and the shell pumps the realm on every poll tick through
  `zip_engine_tick_page`. A loaded page that waits for a timer before it calls
  the sampler can therefore reach the real sampler path. The shell now sends
  page pointer and key events through the ABI v2 input calls: layout hit test
  names the element, the live realm dispatches trusted `mousedown`, `mouseup`,
  `click`, `keydown` and `keyup` events, and a cross-document link or form
  navigation is noted through `WindowHost::request_navigation` and loaded by
  the engine. The hit test covers HTML boxes, text runs and inline controls; it
  does not invert transforms, test SVG shapes, or cross into child frames yet.
  The shell path was not observed on a running graphical app. A request in a
  suite page without the manual driver still stays pending until its signal
  aborts.

- VirtualKeyboard (`virtual-keyboard/`) has the `VirtualKeyboard` interface,
  `navigator.virtualKeyboard`, the `virtualKeyboardPolicy` reflection and the
  `keyboard-inset-*` environment values. The keyboard is a host capability:
  `WindowHost` carries show, hide, visibility, rectangle, `overlaysContent`
  and a geometry generation, and `Page::virtual_keyboard_host` returns a
  shared `VirtualKeyboardHost` handle. The default host has no keyboard, so
  `boundingRect` is 0x0, show and hide do nothing and no `geometrychange`
  fires. The harness enables a headless keyboard of the bottom 300 px of its
  1024x768 viewport only for the two `virtual-keyboard/` manual pages, and
  `src/runner/keyboard.rs` clicks `#continue` and focuses the tapped element
  of each step. The two manual pages stay failed on their own assertions: both
  register `addEventListener('onfocusin', ...)` (a literal event type no
  browser dispatches; the platform event is `focusin`), so their manual-policy
  `show()`/`hide()` steps never run. The auto-policy show and hide steps of the
  show-hide page pass; the css-env page also asserts a non-`0px` margin after
  the keyboard hides, which contradicts the spec default of `0px`. The
  `keyboard-inset-*` values follow the spec insets from the viewport edges and
  return `0px` when hidden. No on-screen keyboard, visual viewport resize or
  Swift shell integration exists; the headless keyboard is synthetic and does
  not prove real device input.

- Delegated Ink (`delegated-ink/`) has the IDL surface and the validation
  path, but no ink trail is painted and there is no compositor or OS ink
  delegation. `navigator.ink` is one `Ink` object per window realm;
  `requestPresenter()` rejects with `TypeError` for a non-dictionary argument,
  rejects with `NotAllowedError` for a disconnected `presentationArea`, and
  otherwise fulfills with a `DelegatedInkTrailPresenter`. Its
  `updateInkTrailStartPoint()` converts the `PointerEvent` and `InkTrailStyle`
  arguments, throws `NotAllowedError` for an untrusted event, `TypeError` for an
  invalid CSS color and `NotSupportedError` for a diameter at or below 0, and
  does nothing after the presentation area is removed. No trail state is
  stored and no rendering hook exists, so the API proves only the checks the
  five pinned files cover.

- Region Capture has only `CropTarget` and its static `fromElement`
  (`mediacapture-region/`). `fromElement` accepts any `Element` of the realm
  and returns a new `CropTarget`, and it is exposed in a secure page realm
  only. `BrowserCaptureMediaStreamTrack` and its `cropTo()` and `clone()` are
  not implemented, there is no display capture, `CropTarget` is not exposed in
  worker realms, and it has no serialization steps.

- HSTS (`Strict-Transport-Security`) keeps an in-memory store of at most 1,024
  hosts per client and clamps `max-age` to one year. The header is read only
  over verified `https:` responses, and a cross-site child-frame navigation is
  not upgraded. State is not persisted, hosts are ASCII without IDNA, a
  non-default port is kept as written, and `includeSubDomains` follows a simple
  suffix match. The pinned `hsts/` case checks only the third-party exemption;
  no WPT case exercises an actual upgrade or a top-level HSTS navigation.

- HTTPS upgrades rewrite a main-frame `http:` navigation (`destination`
  `document`, `GET` or `HEAD`) to `https:` on the same port and retry the
  original `http:` URL once when the secure request fails with a transport
  error. Subresource requests, `fetch()`, XHR, workers, `POST` navigations and
  child-frame navigations are not upgraded by this rule, and there is no
  preload list, no persisted state and no opt-out switch. A failed upgrade
  falls back only on `Tls` or `Io` errors; an HTTP error response never
  triggers a fallback. The `https-upgrades/` cases cover only `GET` top-level
  navigations.

- WebHID (`webhid/`) has the IDL surface and the `hid` permissions policy, but
  no HID device source, no permission prompt and no `connect`, `disconnect` or
  input-report events. `navigator.hid` is one `HID` instance per realm in
  secure page, frame and worker realms; `requestDevice` is window-only. With
  no device, `getDevices()` resolves with an empty array when the realm policy
  allows `hid` and rejects with `SecurityError` when it does not, and
  `requestDevice()` rejects at the prompt with `NotFoundError` after options
  validation. The policy comes from the `Permissions-Policy` response header,
  the iframe `allow` attribute and the ancestor chain; there is no
  `document.permissionsPolicy` API. The three `.html` files pass; the `.js`
  files (`idlharness.https.any.js` and `unload-iframe.https.window.js`) are
  not in the test-file score. Report, feature-report and device I/O paths have
  no test and no implementation.

- Web Bluetooth (`bluetooth/`) has only the IDL surface and the opaque-origin
  check: `navigator.bluetooth`, `Bluetooth`, `BluetoothDevice`,
  `BluetoothUUID`, the GATT interfaces, `BluetoothAdvertisingEvent`,
  `ValueEvent`, the two data maps and `BluetoothPermissionResult` exist in a
  secure page or frame realm (except `BluetoothUUID` and
  `BluetoothPermissionResult`, which every realm has). A CSP `sandbox`
  directive without `allow-same-origin` marks the document opaque, and
  `getDevices` and `requestDevice` then reject with `SecurityError`. The engine
  has no radio, no simulated adapter and no BiDi test driver
  (`test_driver.bidi.bluetooth`), so `getAvailability` answers `true`,
  `getDevices` resolves with no device, `requestDevice` rejects every other
  option set with `NotFoundError`, `referringDevice` and `gatt` stay `null`,
  and every GATT operation rejects with `NotFoundError`. The `bluetooth/` score
  counts only the two opaque-origin `.html` files; the 150 `.https.window.js`
  files stay recorded failures until the harness gains the BiDi Bluetooth
  commands, and the plan is
  [`bluetooth-plan.md`](../plan/bluetooth-plan.md).

- Generic Sensor and Proximity Sensor have the IDL surface and a runtime in
  `zip-js/src/sensors.ts` over a host sensor hook: `Sensor`, `SensorErrorEvent`,
  `Accelerometer` and `ProximitySensor` in secure page and frame realms,
  permission checks on `start()`, frequency capping with one shared platform
  sensor per type, readings rounded to one decimal, screen `referenceFrame`
  remapping, reading stashing while the document is hidden, and iframe `allow`
  permissions policy. The virtual sensor store lives in `zip-js/src/sensors/`
  behind top window-state hooks; the harness test_driver commands delegate to
  it, and the harness also fills the BiDi permission, screen orientation and
  visibility driver commands;
  `accelerometer/Accelerometer.https.html` passes 20/20 (was 1/19). The engine
  has no real sensor source and no permission prompt, so outside the harness
  `start()` fires `NotReadableError`; the harness driver has no cross-frame
  BiDi commands (`accelerometer/Accelerometer-iframe-access.https.html` still
  fails), frame focus suspension is not modelled, worker exposure for the
  sensor interfaces is missing, and `LinearAccelerationSensor` and
  `GravitySensor` do not exist. At the pinned revision
  `proximity/ProximitySensor.https.html` and
  `proximity/ProximitySensor-iframe-access.https.html` still call the
  `generic-sensor` helpers with the old string signature, so both throw in
  `validate_sensor_data` before they register a test and stay recorded
  failures.

- Autoplay Policy Detection has the `navigator.getAutoplayPolicy()` surface
  with its three `Navigator` overloads (`autoplay-policy-detection/`). Zip has
  no autoplay restriction and no user-activation state for playback, so the
  answer is always `"allowed"` for a media element and for an `AudioContext`.
  `"allowed-muted"` and `"disallowed"` are never returned. The pinned cases
  only check the enum range and consistency with the actual `play()` result,
  and the engine allows playback, so the answer is honest today. A future
  autoplay gate must change the policy predicate and playback together.

- Audio Session has the `AudioSession` interface and `navigator.audioSession`
  (`audio-session/`): one instance per realm, `type` records the requested
  enum value (default `"auto"`, invalid values throw `TypeError`), `state` is
  always `"inactive"` and `statechange` never fires. Zip has no audio session
  host, no audio output device or category routing and no interruption
  source, so no session can become `active` or `interrupted`.

- Network Information (`navigator.connection` and `NetworkInformation`) answers
  fixed values (`type` `"unknown"`, `effectiveType` `"4g"`, `downlink` and
  `downlinkMax` `10`, `rtt` `50`, `saveData` `false`) because the engine has no
  network-quality source. The `change` event never fires. No pinned WPT case
  covers a measured value or a change event.

- Badging has the `NavigatorBadge` mixin on `Navigator.prototype` and
  `WorkerNavigator.prototype` in secure realms (`badging/`). `setAppBadge` and
  `clearAppBadge` report the value through `WindowHost` to `Page::app_badge`,
  `zip-ffi` exposes it with `zip_engine_page_badge`, and the Swift shell shows
  the selected tab's badge on `NSApp.dockTile.badgeLabel` (a number, or a dot
  for flag mode). The page keeps a bounded origin-keyed map as a fallback
  when the realm has no host, and the value does not survive page close or
  app restart. The pinned `setAppBadge_cross_origin.sub.https.html` calls
  `postMessage` on the iframe element, which no browser exposes; the iframe
  and frame elements forward it to `contentWindow.postMessage` as a
  compatibility shim for that case.


- `css/` testharness files that need ES modules or workers. The `css/` reftests
  carry their own skips in `wpt.reftest.expectations`.
- Every top-level WPT area now runs through `zip-wpt-harness`, recorded in
  `tests/zip-expectations/wpt.<area>.expectations` and listed in
  `tests/tools/longtail-areas.txt`. The largest of them,
  `scroll-animations/`, is planned in
  [`scroll-animations-plan.md`](../plan/scroll-animations-plan.md); its harness
  baseline exists but the scroll geometry and timeline model do not.
  `webaudio/` has its own row in "The record" and its plan is
  [`webaudio-plan.md`](../plan/webaudio-plan.md); `webvtt/` has its own row too and
  its plan is [`webvtt-plan.md`](../plan/webvtt-plan.md), with its 254 rendering
  reftests still needing a `webvtt` reftest scope.
- Tests that need a real browser through WebDriver, a worker runtime, a
  device or an external service (`webrtc/`, `webxr/`, `webauthn/`,
  `geolocation/`, media capture and similar) run, fail or time out in the
  harness and carry a recorded expectation line; they cannot pass until Zip
  implements the page API or a WebDriver bridge. The harness gives each file
  a 20 second limit and has no WebDriver harness.
- `webrtc-ice/` passes its one test file (31 tests). The ICE agent is
  deliberately small: one IPv4 loopback host candidate, no STUN or TURN server
  gathering, no `srflx` or `relay` candidate, no peer-reflexive candidate, no
  retransmission timer, and no media transport. The check loop is polled by the
  realm pump on real time. The `webrtc/` interface tests that compose this
  transport under `RTCPeerConnection` stay in `webrtc/` and its expectation
  file.

- `webrtc-priority/` passes its two test files (9 tests) through the minimal
  `RTCPeerConnection` of `zip-js/src/webrtc/`. That object is limited to
  loopback offer/answer signaling over private SDP lines
  (`a=zip-encoding:`, `a=zip-datachannel:`), in-band data-channel configuration
  and RTP sender parameters. It has no media transport, DTLS, SRTP, ICE
  gathering on the peer connection, `pranswer`, renegotiation, rollback after an
  answer or `RTCRtpSender.track`, and it has no WebIDL metadata for
  `idlharness`. `RTCDataChannel.priority`, `RTCDataChannelInit.priority`,
  `RTCRtpEncodingParameters.priority` (default `low`) and `networkPriority`
  follow `webrtc-priority.idl`. The rest of `webrtc/` and the other WebRTC
  extension areas keep their own expectation files and plans.
- `webrtc-identity/` passes 3 of its 4 files (constructor 1/1,
  `getIdentityAssertion` 12/12 and `idlharness` 49/49) and 4 of the 6 tests in
  `RTCPeerConnection-peerIdentity.https.html`. The other 2 tests fail on pinned
  upstream test defects: one expects the nonstandard DOMException name
  `IdpError`, which `testharness.js` rejects as a test bug, and one loads the
  missing fixture `idp-test.js` and compares the lowercase typo
  `pc2.peeridentity` against the promise. The implementation is mock-level: the
  IdP proxy runs in a scope of the page realm, not in a worker realm, the
  `a=identity:` line always carries empty contents because the loopback SDP has
  no fingerprints, and there is no real cryptography, HTTP IdP API or login UI.
  `RTCError` is a `DOMException` subclass with plain writable `idpLoginUrl` and
  `idpErrorInfo` fields, and `MediaStreamTrack.isolated` is always false.
- Every area with a run now has its own expectation file; the 151 `Not run`
  files in the record are in-scope files that no runner covers yet.
- `.worker.js` files, which need a worker runtime, and the variant `.sub.*`
  files, which another file includes.
- Tests that need a popup, a worker runtime, ES modules or a second origin.
- Anything that needs WebDriver. There is no WebDriver harness. The layout and
  paint tests run through a native runner instead. `zip-wpt-reftest` finds the
  cases, renders both pages and compares the pixels, and `--chromium` makes a
  real browser paint the reference page so the comparison is not the engine
  against itself. A comparison of two uniform images is a skip, never a pass:
  it would prove nothing. The engine paints a white canvas and, for every block
  box, its background, its gradient, its border, its corner radius, its shadow
  and its outline; it decodes PNG, JPEG, ICO, AVIF and animated GIF resources and
  paints `img`
  content with `width`/`height`, `object-fit` and `object-position` and CSS
  `background-image` tiles with `background-size`, `background-position`,
  `background-repeat` and `background-clip`. It lays out text in the metrics of
  the Ahem test font, or in the metrics and outlines of a TrueType/OpenType font
  the host registers as the page default, and `zip-wpt-reftest` registers Lato
  from the suite for a page that names no font and loads local `@font-face` files,
  so a page that names another font keeps the `text` skip; and it reads a local
  stylesheet of the suite. Root `.svg` documents render through the XML parser
  and an SVG paint slice: root viewport, `viewBox` with `preserveAspectRatio`,
  transforms, `rect`, `circle`, `ellipse`, `line`, `polyline`, `polygon` and
  `path` with fill, stroke, opacity and simple style rules. Inline `<svg>` in
  an HTML page is still a skip with a reason; the full `svg/` reftest scope
  runs only in CI through `zip-wpt-reftest --filter svg` and
  `wpt.svg-reftest.expectations`, never locally, and each remaining reftest
  skip names the missing part. A page with a script runs
  it in the engine realm: the runner parses the document, runs inline and local
  external scripts, waits for `load` and for the removal of `reftest-wait`, and
  paints the final state. CSS animations and transitions are not implemented,
  so a page that waits for `animationend` or `transitionend` keeps the `script`
  skip. The passing files are in the record above and every other file
  carries a reason. The slice is planned in
  [`first-paint-plan.md`](../plan/first-paint-plan.md).

- `foreignObject` HTML content: the SVG walker and paint slice lay out the
  HTML children of a `foreignObject` in local pixels with the page computed
  styles and paint the result through the element matrix and clip. SVG `mask`
  now applies to a `foreignObject` (`masked.html` passes), and `use` with
  `foreignObject` (`svg/struct/reftests/use-foreignObject.html`) passes.
  Remaining tests in `svg/extensibility/foreignObject` stay failed because
  HTML `visibility` is not read by the paint slice (hidden boxes still paint),
  the HTML slice does not collapse vertical margins across a `foreignObject`
  boundary, `mix-blend-mode` inside an isolated group composites against the
  group backdrop instead of the transparent group, a `foreignObject` does not
  yet contain descendant `z-index` as a stacking context, and a scroll
  transform inside a scaled foreignObject is not resolved. SVG inside a nested
  `<object>` (`composited-inside-object.html`,
  `foreign-object-containing-svg-in-svg-in-object.html`) is not supported.

- Two scored `svg/` harness skips are SVG 1.1 manual documents,
  `svg/import/struct-dom-01-b-manual.svg` and
  `svg/import/struct-svg-02-f-manual.svg`. They name
  `../resources/testharness.js` through `xlink:href`, a URL that resolves to
  the absent `svg/resources/testharness.js` at the pin, so no suite script
  loads and the harness records `not a testharness test`. The other 513
  `svg/import/*-manual.svg` files are outside the score.

- The `js/` area meets limits of V8, not of the bindings. `rusty_v8` 158.1.0
  exposes no host hook for `HostEnsureCanAddPrivateElement`, so the private
  element checks on `Window` and `Location`
  (`js/behaviours/HostEnsureCanAddPrivateElement.window.js`) cannot throw from
  the engine and stay failed. V8 has no
  `FinalizationRegistry.prototype.cleanupSome`, so the optional weakref cases
  that call it stay failed; `--expose-gc` is now set for the realm, and
  `finalizationregistry-cleanupCallback-gets-a-microtask.optional.any.js` passes.
  The realm emulates the TC39 `Error.prototype.stack` proposal from the
  native getter of a probe Error, so
  `webidl/ecmascript-binding/es-exceptions/DOMException-stack-accessor.any.js`
  passes and `webidl/` passes all 28 test files. `GetIncumbentContext` is not wrapped by `rusty_v8`,
  so the promise reaction in `js/builtins/Promise-incumbent-global.sub.html`
  still uses the realm that created the promise; the `postMessage` event
  `origin` now reports the caller realm instead of `targetOrigin`.

- `input-device-capabilities/` passes its two document files and the IDL
  script. The engine has no hardware input pipeline and no real device state:
  `firesTouchEvents` and `pointerMovementScrolls` are fixed per input source by
  the harness (keyboard and mouse `false`/`false`, touch `true`/`false`, wheel
  `false`/`true`), and a script focus started without an input has
  `sourceCapabilities` `null`. Each realm materializes its own
  `InputDeviceCapabilities` wrapper from the shared canonical record of the
  input, and an explicit `UIEventInit.sourceCapabilities` object is kept as
  given. Frame-crossing Tab/Shift+Tab and drag and drop are simulated by the
  WPT harness input driver, which dispatches each event in the realm of the
  frame that owns it; the engine layout hit test covers the top-level page
  and does not cross into child frames yet.

- `media-capabilities/` passes its two document files and five script tests,
  but the answers are fixed. The engine has no media decode stack and no
  hardware query: `file` and `media-source` configurations report supported,
  smooth and not power efficient, except for an HDR or color setting that the
  VP9 codec string does not imply. `type: 'webrtc'` is answered from the shared
  WebRTC codec list (`audio/opus`, `video/VP8`, `video/VP9`). Only
  `org.w3.clearkey` is a known key system, and its `MediaKeySystemAccess` echoes
  the requested `robustness` and `encryptionScheme` (`cenc`, `cbcs`,
  `cbcs-1-9`) without any decryption. `requestMediaKeySystemAccess`, sessions
  and real encrypted media stay in the `encrypted-media/` area. `window.screen`
  is a `Screen` interface instance with constant 24-bit depths; it has no
  `luminance` object, and no `ScreenLuminance` interface, because the pinned
  `media-capabilities.idl` asks for no such member.

- `window-management/` passes its five document files and its script test
  through the engine window-manager host (`WindowManagerHost`). The screen
  list lives in the engine: the harness sets two 1024×768 screens side by side
  with `Page::set_screens` (`zip_engine_set_screens`), the Swift shell sets
  the real `NSScreen` list, and the page reads it through `WindowHost::screens`
  (`__zipHostScreens`). Window bounds come from `WindowHost::window_geometry`
  and page moves/resizes report through `WindowHost::set_window_geometry`;
  the shell reads the requested bounds with `zip_engine_page_window_geometry`,
  applies them to its `NSWindow`, and reports the real frame back with
  `zip_engine_set_page_window_geometry`. Limits: popups opened by scripts are
  still hidden frame documents placed from the `window.open` feature string,
  not separate OS windows; the fullscreen restore point, per-window activation
  and the popup record stay in realm state; there is no monitor hotplug, no
  `screenschange` or `screen.onchange` event, and no real fullscreen surface.
  The four window control methods reject `InvalidStateError` because no page
  is in an installed web-app scope. The `screen-details/` probes are not
  scored yet.

- `trust-tokens/` passes its three files by client-side validation and
  document state only. The engine has no Private State Token store, no token
  issuance or redemption and no network header: `RequestInit.privateToken` and
  `XMLHttpRequest.setPrivateToken` validate and keep the dictionary, then send
  nothing. `Document.hasPrivateToken` and `hasRedemptionRecord` always resolve
  `false` for an active document, and `HTMLIFrameElement.privateToken` reflects
  its content attribute with no effect. The `permissions-policy/` private-state
  token cases are in another area.

- `captured-mouse-events/` passes its four document files and its IDL script
  through a synthetic headless capture host in the harness. The host supplies
  a click on `#start_capture`, a `getDisplayMedia({controller})` stream with a
  live video track, and a repeating bounded sequence of `capturedmousechange`
  events. The pass proves the page API (`CaptureController`,
  `CapturedMouseEvent`, `setFocusBehavior`, `oncapturedmousechange`,
  `getDisplayMedia` with a controller, `video.srcObject` and `loadedmetadata`)
  and coordinate delivery, not a real screen capture, an OS share prompt, a
  real mouse position on a monitor or the Swift shell path. `zip-js` rejects
  `getDisplayMedia` with `NotSupportedError` when no host capture hook is
  present.
