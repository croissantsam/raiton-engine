# zip-wpt-harness

## Responsibility

Runs the WPT `testharness.js` document cases against the Zip engine. It serves
one WPT checkout over loopback HTTP and HTTPS servers, loads each document test
over the server of its scheme, extracts its scripts, and runs `testharness.js`
plus the test scripts through `zip_engine::Page::open_script_realm`. It writes
one record per test file in the `zip-conformance` results format.

It runs `.html`, `.xhtml`, `.svg`, `.xml`, `.any.js` and `.window.js` files. A
script-only test gets the document the WPT server builds for it, so
`fetch/api/` cases run as pages.

It runs no rendering and no worker tests. It owns no script engine: V8 belongs
to `zip-engine`. The runner keeps one script realm open per file, calls
`ScriptRealm::pump` and then drives the timer queue one delay at a time, so V8
runs promise jobs between steps and page network work advances.

## Public API

- `run_suite(suite, directory, revision)`: run one suite-relative directory.
- `run_suite_matching(..., filter)`: run the files whose path contains one part.
- `run_suite_with(suite, directory, revision, options)`: run with `RunOptions`:
  one or more path filters, the number of files to run at the same time
  (`jobs`), the wall-clock limit of one file (`file_time_limit`), one
  shard of a directory-balanced split (`shard: Some(Shard { index, count })`),
  and `direct` for the files directly in `directory` only.
- `list_scopes(suite, directory)`: the scopes of one WPT directory, for `--list`
  and the CI matrix. A scope is a direct subfolder, or `DIRECTORY/` when the
  directory holds test files directly.
- `RunSummary`, `FileOutcome`: per-file counts, the first failure, the
  wall-clock duration in milliseconds and the results file. The results file
  carries the duration of every outcome, passing files included, after the
  path as `300ms`.
- `HarnessServer`: the server alone, with `origin` and `second_origin`, so a
  client can read a handler or an `.asis` reply without a run.
- `run_diagnostic_page(suite, path, after_load, file_time_limit)` and
  `DiagnosticOutcome`: run one page with a script after its load event and
  return its outcome plus the failure lines, for the opt-in
  `zip-wpt-annotation` tool. Never called by a suite run and never written to
  a results file.
- `--serve`: the command line that starts `HarnessServer` and waits. It prints
  two origins and needs no directory.
- `RunError`: typed start and read failures.

## Invariants

- The server binds `127.0.0.1` only and refuses paths with `..` or empty
  segments, so a test cannot read outside the checkout.
-   Test files and their scripts are loaded over HTTP, or over HTTPS when the
  file name carries `.https.` and the file is a document or a script test. A frame is a second
  document, so the runner gives the page a frame loader that requests the `src`
  from the server with the `zip-net` client, as a browser does. A frame URL is
  either absolute on the server or relative to the test file; a path that walks
  out of the suite, a `5xx` reply and a malformed reply all give no document, and
  `contentDocument` is `null`. `X-Frame-Options` is enforced in the engine from
  the response headers the loader returns, so a blocked frame gives no
  document. A `4xx` reply
  gives the small error document a browser shows, so the frame still navigates,
  fires `load` and keeps the address it asked for. A frame URL that names a
  directory keeps its trailing slash, so the document of `/path/` keeps the
  cookie path `/path/`; the directory request gets the `4xx` reply. That error
  document carries no driver script, so a helper that checks for the cookie
  script takes its fallback path. Reading the file from disk made the status
  line and the field lines into HTML, so no frame was ever `null`.
- An external script is loaded through the page script loader over the same
  server and client as a frame. It gets the response body and its
  `Content-Type` and `X-Content-Type-Options` fields, with no frame driver
  added, so the realm can block a type that the MIME rules reject.
- A script whose `src` is `data:text/javascript,…` is decoded with the
  `DataUrl` parser of `zip-net` and runs as an inline script, because the
  loopback server cannot answer a `data:` URL. A body that is not UTF-8, and
  every other unresolved source, still fails the file.
- A test page carries the address of its test file, so `document.URL`, a
  relative `fetch` and a form action resolve against the suite server. A page
  with no address makes a relative action an invalid URL.
- A page starts with `document.readyState` set to `loading`; the harness moves
  it to `interactive`, then `complete` while it dispatches the load lifecycle,
  so a script that waits for `complete` waits for the load event as in a
  browser.
- A realm makes its form submissions when it closes. A `GET` to a named frame
  already navigated that frame inside the realm. A submission that would
  replace the test page cannot run, because the harness has one page and the
  report of its tests: `ZIP_HARNESS_DEBUG=1` logs it, and the report stays.
- `testdriver.js` sets its default command object when it loads, and the
  checkout ships an empty `testdriver-vendor.js`, so every command throws. After
  the scripts and before any test body runs, the harness fills the cookie
  commands: `delete_all_cookies`, `get_all_cookies` and `get_named_cookie`, over
  `document.cookie`. It also fills   `get_global_privacy_control` and
  `set_global_privacy_control`, which read and write the GPC value through the
  `globalPrivacyControl` and `setGlobalPrivacyControl` functions of the window
  state, and resolves with `{gpc: <boolean>}`. It also fills the Device Posture
  commands `set_device_posture(posture)` and `clear_device_posture()`:
  they validate the posture (`"continuous"` or `"folded"`), and on a later
  microtask write the page posture through the `setDevicePosture` /
  `clearDevicePosture` hooks of `zip-js/src/device_posture.ts` and refresh the
  `matchMedia` lists, so a `DevicePosture` or `MediaQueryList` listener that
  the test registered before the await sees one `change` event. The host
  posture is `"continuous"`; a clear restores it. `matchMedia` evaluates
  `(device-posture: continuous|folded)` from the same window state. It also fills `send_keys`, which delegates to the engine `sendKeys` hook
  (`zip-js/src/input.ts`): the hook inserts each character at
  the caret of the control and fires `keydown`, `keypress`, `beforeinput`,
  `input` and `keyup` (Escape, modifier keys and Tab send no `keypress`), and
  `click`, which focuses a focusable target and runs its activation; the
  fallbacks of `testdriver.js` wait for an event that nothing sends. A keydown
  except Escape, a mouse pointerdown and a non-mouse pointerup give the
  target's activation tree transient user activation (`activationTree` in the
  window state: the page and its ordinary frames share one tree, each
  `<fencedframe>` has its own; `userActivationActive` stays set too). The bridge also
  keeps CSS interaction state: `activePointerTarget` holds the pressed
  target until pointerup (Tab clears it), `activeKeyTarget` holds the
  element while spacebar is held down on a focused control (cleared on keyup
  or Tab), and `focusFromPointer` is true during the focus a pointer press
  starts, so `:focus-visible` stays false there. `:active` matches the
  pointer target, its element ancestors, its label control and the active
  key target. Enter activates a
  button, link, summary or button-like input on keydown, and Space on keyup; a
  prevented keydown blocks both. A right click sends `auxclick` and
  `contextmenu` on release. Tab skips an element with `hidden` or `inert`
  and one inside an ancestor that has it. Every command runs on a later
  microtask, as a WebDriver round trip does, so a listener the test registers
  before it awaits the command sees the events. It also fills
  `action_sequence`, one tick at a time: each tick runs on its own zero-delay
  timer task, all ticks enter the timer queue before the command returns, and
  the command returns before the ticks run, so a test that awaits one pointer
  event sees the transient activation at that event and not the activation a
  later tick gives. Every other sequence runs all its ticks before the command
  returns, because its cases assert right after the command. That includes a
  drag and a mouse click. Only the mouse `pointerdown` gives transient activation on
  a press, and a non-mouse `pointerup` on a release; `click` gives none. A
  pointer move whose origin is an
  element targets that element, because the bindings lay nothing out; a press
  sends `pointerdown` and `mousedown`; a press on a draggable element starts a
  drag with a `DataTransfer` and sends `dragstart`; a move during a drag sends
  `dragenter` and `dragover`; and a release sends `pointerup`, `mouseup`, then
  `drop` and `dragend` for a drag, or `click` for a plain press.   A key action
  delegates to the engine `keyboardAction` hook (`zip-js/src/input.ts`), which
  sends `keydown` or `keyup` to the deep active element of the focused frame
  chain (the iframe's child `document.activeElement`, not the iframe element),
  and Tab/Shift+Tab run the sequential navigation of the realm that owns that
  document. A pointer origin that is a frame element, including a `<fencedframe>` whose
  `contentWindow` is `null` to the page (the harness reaches its window
  through the engine's `frameWindowFor` hook), enters the frame document and
  targets the deepest painted element there; every mouse, touch, key and drag
  event is built with the constructor and `view` of the realm that dispatches
  it. A drag keeps its source realm separate from the realm under the pointer:
  `dragstart`, `drag`, `dragend` and the source side of `dragleave` go to the
  source realm, and `dragenter`, `dragover` and `drop` go to the target realm.
  Each action sets the canonical input capability record of its source (key
  and mouse false/false, touch true/false, wheel false/true) on the top window
  state under `currentInputCapabilities` for the duration of the action, so
  trusted events and focus changes get `sourceCapabilities` in their realm.
  A pause does nothing. A frame document gets
  a small driver from `src/runner.rs` with the same cookie commands, and its
  `delete_all_cookies` clears the cookies of the document path and of each
  parent path. The driver is added only to a frame document that loads
  `testdriver` or the cookie helpers; adding it to every frame leaves its
  script text in the `textContent` of the frame body.
- The `test_driver.get_computed_role` bridge delegates to the engine
  `computedRole` hook (`zip-js/src/accessibility/role.ts`), which answers the
  ARIA role a browser
  computes: the explicit `role` attribute, the native role of an HTML element,
  `none` for a hidden element or a closed popover, `group` for a visible
  generic popover, and the roles the `focusgroup` attribute implies for its
  owner (`feed`, `tablist`, `radiogroup`, `listbox`, `menu`, `menubar`,
  `toolbar`, `grid`) and its items (`article` for a feed, `tab`, `radio`,
  `option` or `menuitem` for the other behaviors). A native or explicit role
  is not overridden, and an item in a shown popover does not inherit the role
  of a focusgroup outside that top-layer subtree. A `menulist` is `menu` and
  a `menubar` is `menubar`, unless the menu tree has a violation (an `a`,
  `button`, `input`, `select`, `textarea`, `option`, a `tabindex` attribute, or
  non-whitespace text outside a `menuitem` or `legend`); then every menu owner
  in the tree is `group` and `menuitem`, `menuitemradio` and `menuitemcheckbox`
  fall back to `button`, `radio` and `checkbox`. The capability elements
  `install`, `usermedia` and `geolocation` map to `button`.
- The `test_driver.get_computed_label` bridge delegates to the engine
  `computedLabel` hook (`zip-js/src/accessibility/name.ts`), which computes the
  accessible name
  over the AccName rules: `aria-labelledby` (in order, with
  visited nodes, chains and the self-reference rules, including hidden
  referenced nodes), `aria-label`, host language labels (HTML `label`, fieldset
  `legend`, table `caption`, `optgroup` legend, `figure`/`figcaption`, `img`
  `alt`, SVG `title` child and `xlink:title`), name from content with CSS
  display block/inline spacing, `text-transform`, `visibility: collapse`,
  shadow DOM and slots, embedded controls, tooltip `title`, `placeholder`,
  heading fallback and the `aria-owns` relocation. `aria-actions` IDREFs are
  excluded from the owner's name from content, but not from the action's own
  name. A disconnected element has an empty label. CSS generated content
  (`::before`, `::after` `content` with counters and `/` alternative text,
  `::marker`) is read from `getComputedStyle(element, pseudo).content`; the
  style layer of `zip-js` answers no pseudo style yet, so those cases fail.
- The bindings lay nothing out, so `document.elementFromPoint` and
  `document.elementsFromPoint` are harness functions: the second answers every
  element of the document, so the element the driver looks for is in the
  answer, and `send_keys` and `click` reach the control instead of failing on a
  missing method. A hit test that needs the real paint order still fails. The
  harness gives a page a viewport of 1024x768 through `innerWidth` and
  `innerHeight` when the bindings have none, and a wheel or touch action
  targets the deepest element that paints: the last element in document order
  whose tag paints nothing is skipped.
- The harness marks every input event it sends as trusted through
  `__zipTrustEvent`, because the input pipeline of a browser makes them trusted
  and a trusted wheel or touch event becomes non-cancelable when a passive
  listener sits on its event path. A wheel source sends `mousewheel` and then
  `wheel` at the element under the point, and a pointer   source whose
  `pointerType` is `touch` sends `touchstart`, `touchmove` and `touchend`
  beside the pointer and mouse events. A pointer event (`pointermove`,
  `pointerdown`, `pointerup`) is built with the realm's `PointerEvent` class
  when it has one, so the page sees a pointer event and not only a `MouseEvent`
  with a pointer type name. `test_driver.click` sends a trusted
  press and release (`pointerdown`, `mousedown`, `pointerup`, `mouseup`) before
  the activation behavior of the element.
- A page that declared no test yet is not finished while a callback is queued
  or a request is pending, so a test that awaits animation frames, a timer or
  the response that posts its first result still declares its test; a page
  that declares nothing after 2,000 idle steps ends with `the file declared no
  tests`. A harness status of ERROR or TIMEOUT records its message as the
  first failure.
- A `*-manual.html` file, or a document with `<meta name=flags
  content=...interact...>`, waits for a person, so it is a skip with the reason
  `manual test: needs a user` and never a failure.
- The 3 pages under `eyedropper/manual/` are driven even though they load no
  `testharness.js`. `src/runner/manual.rs` names those 3 paths explicitly and
  supplies the user's two actions: a trusted click on `#color` that sets and
  consumes transient activation the way the click bridge does, and a headless
  host picker from `Page::color_picker_host` that answers the request with the
  page background color at the target box (`#canvas` or the next `.swatch`) as
  `#rrggbb`. The page's own `span.passed` / `span.failed` marker decides the
  result, one test per page: PASS records a pass, FAIL records a failure with
  the page text, and no marker within 32 picks is a failure. The pages run
  from the HTTPS listener because `EyeDropper` is `[SecureContext]`. The
  driver is off for every other page, so a testharness page that opens a
  picker still sees a request pending until its signal aborts; every other
  page without `testharness.js` stays the `not a testharness test` skip. The
  headless picker reads computed style, not screen pixels, so it does not
  cover the real `NSColorSampler`.
- The 2 `virtual-keyboard/*-manual.html` pages load `testharness.js` with
  `explicit_done` and `vk_support.js`. `src/runner/keyboard.rs` names the two
  paths explicitly and, after the load event, clicks `#continue` for each
  step and focuses the tapped element of the step (a trusted `focus()` with
  its real `focus`/`focusin` events; it never synthesizes the pages' typed
  `onfocusin` listener or edits the DOM), then lets the page's own
  testharness assertions and report decide the outcome. Before opening the
  realm, the harness enables a headless keyboard of the bottom 300 px of its
  1024x768 viewport (`0, 468, 1024, 300`) on `Page::virtual_keyboard_host`;
  the keyboard is disabled for every other page. Both pages are served from
  the HTTPS listener because `Navigator.virtualKeyboard` is `[SecureContext]`.
  The two pages fail on their own assertions because their upstream code
  listens for the literal event type `onfocusin`; the auto-policy steps of the
  show-hide page pass.
- The `captured-mouse-events/capturing-mouse-coordinates-manual.tentative.https.html`
  page loads `testharness.js` with `explicit_timeout` and waits for a click,
  a screen share and mouse coordinates. `src/runner/captured_mouse.rs` names
  that one path explicitly: before the page parses it installs a headless
  capture hook on the window state (a `MediaStream` with a live video track,
  and the `CaptureController` passed to `getDisplayMedia({controller})`), and
  in each runner turn after the page declares its capture it clicks
  `#start_capture` with the trusted activation path, then dispatches a
  repeating sequence of `CapturedMouseEvent('capturedmousechange', ...)` at
  the four window corners, the centre, `(-1, -1)` and an inside point using
  `window.outerWidth`/`outerHeight`. The page's own 8 testharness assertions
  decide the result; the driver stops after 2,000 steps and never edits the
  page DOM. Without the headless hook `getDisplayMedia` rejects with
  `NotSupportedError`, so every other page keeps the old behaviour. The pass
  proves the page API, the stream metadata path and coordinate delivery, not
  a real screen capture.
  Every other driven manual page stays the eyedropper driver, and every other
  `-manual.html` page stays the generic skip.
- A document under `accessibility/crashtests/` has no testharness, so it runs
  in crashtest mode instead of the `not a testharness test` skip. It passes
  when its scripts ran with no reported error and the `test-wait` class left
  the root element; `__zipHarness.scriptError` reports parser and streaming
  script failures in that mode. A pass is crash coverage only, never evidence
  of an accessibility tree.
- There is one result per test file, in path order. A file passes only when it
  declared at least one test, every test passed and no script threw. `--jobs`
  defaults to one per core; the worker count never changes the results file,
  only its wall time. A file time limit (default 300 s) is wall time, so a
  loaded machine can turn a slow file into a time-out failure.
- A file the harness cannot run yet is a `skip` with a reason. A file with a
  failing or timed-out test is a `fail`.
- `testharnessreport.js` is not run: it reports only to a parent browser.
  The harness disables `testharness.js` output and reads results with
  `add_result_callback` and `add_test_state_callback`.
- The harness keeps the name and message of the first failed test, thrown
  script or timer. `--details` appends it to the file line, and `--failures`
  prints one line per failed file.
- A Python handler that writes nothing still answers with `200` and an empty
  body, so `waitForReport` keeps polling instead of treating the empty reply
  as a server error.
- A `Content-Security-Policy` sidecar header that carries
  `upgrade-insecure-requests` sets `__zipUpgradeInsecureRequests` on the top
  document, as a frame header does through its embedding document, so an
  insecure frame request is upgraded before its referrer is computed.
- A `.headers` sidecar is sent as written. A shorter `Content-Length` cuts the
  body, because no client reads past the declared length and the harness loads
  a document to the end of the stream; `fetch/content-length/content-length.html`
  needs that cut. A longer one goes out unchanged, so the client sees a short
  body.
- One loop turn pumps the network, asks `nextDelay`, runs `step` only when
  that delay is zero, and reads `pending`, the count of declared tests without a
  result. The file ends when `pending` is zero, not when the timer queue is
  empty: a test can wait on a promise.
- A timer with a delay runs only after five turns without progress. testharness
  arms one ten second global timeout per run, and running it at once ended every
  `fetch` file at its first response, with every test counted as a timeout.
  Delays are compressed by `TIME_SCALE = 10`, so their order is kept but their
  wall-clock time is not; Python handler sleeps use the same scale with a 0.5
  second cap, and `?pipe=trickle(...)` keeps its chunk count. Each compressed
  timer also moves the page clock of the harness forward by its delay
  (`Date.now` reads the real time plus that offset), so a test that waits for
  a cache entry to age sees the time pass. A timer made with
  `__zipRequestTimer` is a network timeout: it can fire while its request is on
  the wire, as can a page timer up to one second, so a test can abort a
  streaming fetch after a short wait. Such a page timer waits its full real
  delay while a request is on the wire (not the compressed delay), so a
  fire-and-forget request such as `sendBeacon` settles first. Longer page
  timers still wait for the network to settle.
- A file whose tests stop settling after 400 quiet turns ends with those tests
  counted as timeouts, and the first failure line says how many never finished.
  A quiet turn sleeps 1 ms: a turn is only a few evaluations, so without the
  wait the budget could burn faster than a V8 background task (a WebAssembly
  compilation pumped by `ScriptRealm::pump`) needs to finish and post.
- A file that runs longer than its limit (300 seconds by default,
  `--timeout SECS` on the command line) is stopped through
  `ScriptRealm::abort_handle` and recorded as a failure with "the file ran
  longer than N seconds". The event loop also checks the deadline each turn, so
  a file that only waits ends near the limit and not after the 50,000-step
  budget. A script that loops forever, such as a custom element constructor
  that rebuilds the tree it walks, cannot hold the whole run.
- Files can run at the same time (`jobs`, `--jobs N`, default one per core).
  Each worker thread opens one page and one realm at a time and shares the
  loopback server. Results stay in path order, because the main thread puts
  every outcome back in the slot of its candidate. The file limit is held per
  worker thread, so each file can carry its own limit.
- `--list DIRECTORY` prints the scopes of one WPT directory: its direct
  subfolders that hold a test file, such as `html/canvas`, and `DIRECTORY/`
  when the directory holds test files directly. `--list --json` prints the
  same list as a JSON array for a CI matrix, and `--direct` runs only the
  files directly in the directory. Each scope runs alone with its own command:
  `cargo run -p zip-wpt-harness -- html/canvas --out target/x.results`.
- `--shards N --shard K` splits a run into shards that keep every directory
  whole: a directory and its subdirectories go to one shard, the largest
  directory first to the lightest shard, so the shards hold about the same
  number of files. The shards are disjoint and cover every candidate. A shard
  with no directory writes a results file with no outcome.
- A file listed in `src/short-limits.txt` waits on a capability the harness
  lacks (a worker, a popup, a second origin, the top layer, layout) and never
  settles. It is stopped after 5 seconds instead of the run limit, so a scope
  run does not spend the file limit on it. The entries match the `fail`
  lines of the expectation file whose reason names that capability; remove an
  entry when the capability arrives.
- The console log of a page prints only when it is not empty; an empty log
  prints nothing, so a scope run does not write a line on every event-loop turn.
- Timers run shortest delay first, and promise jobs run after each evaluation.
  A `promise_test` can therefore make progress between steps. A test that waits
  for a page API the engine lacks still times out.
- XML documents (`.xhtml`, `.svg`, `.xml`) run as test documents through the
  XML parser, and a support document with no harness is a skip, not a failure.
  A `.https.html` document is loaded over the HTTPS listener, so its handlers
  and substitutions see the secure scheme. A `.https.any.js` or
  `.https.window.js` test runs from the HTTPS listener. A `.sub.` resource
  runs: the server fills its `{{...}}` placeholders itself, including
  `{{header_or_default(name, fallback)}}` with HTML escaping when the named
  request header is absent.
- The server answers like the WPT server where a case can see it: a `.headers`
  sidecar rewrites the headers of its resource, a `.asis` file goes on the wire
  byte for byte, and a `*.py` handler runs through `python3` with the surface of
  `src/http/python.rs` and a 10 second limit. `?status=`, `?delay=` and
  `?pipe=header(name,value)|status(code)|...` are the only helpers outside that
  rule; a case uses the suite's own handler when it has one. A handler that writes through
  `response.writer` owns the whole reply, status line included. A handler
  streams its bytes to the socket while it runs, so a page request can read
  the head and body before the handler exits; a handler that fails before it
  writes anything answers `500`.
- A `.wasm` file is served as `application/wasm`, as wptserve serves it, so
  `WebAssembly.instantiateStreaming` sees the MIME type it requires; a
  `.headers` sidecar can still override it, which the wrong-MIME cases use.
- A handler may return a body, `(headers, body)` or `(status, headers, body)`,
  as the WPT server takes them, and reads `request.GET`, `request.POST`,
  `request.headers`, `request.method`, `request.body`, `request.client_address`,
  `request.doc_root` (the checkout path, for a handler that reads a media file)
  and   `request.url_parts` (`scheme`, `netloc`, `path`, `query`, `hostname`,
  `port`). Header names in `request.headers` are lowercase, as the WPT server
  returns them, while `request.raw_headers` keeps the wire case. A
  `response.status` code given as bytes, as a handler passes a query
  parameter, is read as a number. A request header value
  keeps one byte per code point from the wire to the handler and back, so a
  handler reflects the bytes it received. A `multipart/form-data` body is split
  into its parts: a plain part is its bytes, and a part with a `filename` is an
  object with `filename`, `headers` and a `file` buffer, as the upload handlers
  read them. `items()` maps each name to the list of its values, as the WPT
  server does, because `redirect.py` reads `item[1][0]` for the first value.
  `request.cookies` maps each cookie name to `Morsel` objects with `name` and
  `value`: `get`, `first` and `last` return a `Morsel`, `[]` returns the last,
  and `get_list` returns every value in order.
- `request.server.stash` keeps a value between two requests of one test. Each
  handler runs in a new process, so the value is a file in a stash directory
  the server makes for the run and removes when it stops. Its `put`, `take`
  and `delete` accept an optional path that scopes the key, like wptserve. Its
  `lock` is a context manager that accepts `with stash.lock:` without a wait.
- A handler can import `wptserve.handlers.json_handler`, the decorator that
  serializes its return value as JSON with `Content-Type` and `Content-Length`.
- `request.url_parts` follows `urllib.parse.urlsplit` on the text URL, so
  `request.url_parts.query` is text: `parse_qs(request.url_parts.query)` and
  `isomorphic_encode(request.url_parts.query)` both work in a handler.
- The server listens on two loopback HTTP ports and two loopback HTTPS ports.
  `{{ports[http][0]}}` and `{{ports[http][1]}}` name the HTTP ports, and
  `{{ports[https][0]}}` and `{{ports[https][1]}}` name the HTTPS ports. The
  HTTPS listener uses the certificate and key of `tools/certs/`, and the
  runner trusts `tools/certs/cacert.pem` for the page network.
- `{{host}}` is `web-platform.test`, the primary host of the suite. The runner
  maps that host, its subdomains and `not-web-platform.test` to the loopback
  listener, so `get_host_info()` builds the same origins and same-site
  relationships as wptserve. `{{domains[NAME]}}` is `NAME.web-platform.test`,
  and `{{hosts[alt][NAME]}}` is `NAME.not-web-platform.test`.
- The origin reaches the page, so the `location` the harness installs carries
  the real port and a relative URL resolves against it. Its `toString` answers
  `href`, because a case compares a header with `location.toString()`.
- One `.any.js` file gets the `self.GLOBAL` object of a window run, so
  `self.GLOBAL.isWorker()` answers. A `.window.js` file gets the window
  document without it, as the WPT server builds it. A worker loads its script
  and `importScripts` through `set_worker_script_loader`, which serves the real
  `testharness.js`; the page script loader returns an empty `testharness.js`
  because the parser would run the harness a second time.
- The runner calls `ScriptRealm::pump` before each timer step, so page network
  work advances between steps. The realm starts a request through the
  `zip_js::Network` the host gave it, and `pump` settles its promise.
- A document without `testharness` runs as a crash page when it is under
  `accessibility/crashtests/` or is the WebTransport
  `bidirectional-cancel-crash.https.html`. Its scripts run; it passes when no
  script error is reported and its root `test-wait` class clears.
- The WebTransport over HTTP/3 server needs `aioquic` from
  `tests/wpt/tools/webtransport/requirements.txt`. `ZIP_WEBTRANSPORT_PYTHON`
  names the interpreter with that package. `tests/tools/webtransport-python.sh`
  builds the pinned environment under `target/webtransport-venv` and prints its
  interpreter path; `run-subdir.sh` and the CI scope matrix use it for the
  `webtransport` area. Without the variable the harness tries
  `python3`, and a missing server leaves the network cases waiting.

## Reporting discipline

- Track passed, failed, skipped and timed-out files separately. Never count a
  skipped or unexecuted file as passed.
- Run the smallest filtered case first, then the affected scope before a commit;
  every subfolder scope runs in CI on `main` and nightly, and a manual run can
  select scopes.
- Never edit a test or an expectation just to hide a harness bug. Investigate
  every unexpected failure and every new time-out.
- Preserve reproducible results by recording the filter, revision, jobs and
  results path. Keep results deterministic across worker counts.
- Track wall time and memory of a run. Identify slow files and investigate
  performance regressions.
- Do not change the default file time limit or the quiet-turn budget without
  first measuring the current baseline.

## Module layout

| File | Responsibility |
|---|---|
| `src/lib.rs` | Crate docs and modules |
| `src/discover.rs` | Recursive file discovery and skip classification |
| `src/limits.rs`, `src/short-limits.txt` | Short limit for files that wait on a missing capability |
| `src/http/mod.rs` | Loopback HTTP and HTTPS servers, request model, HTTP client |
| `src/http/handlers.rs` | Static file, `.headers` sidecar, `.asis`, `{{...}}` substitution |
| `src/http/python.rs` | `*.py` handler run through `python3` |
| `src/scripts.rs` | Script extraction and URL resolution |
| `src/harness.js` | Window globals, timer queue, result collector, first failure |
| `src/runner.rs` | Suite run, frame source loader (`FrameSource.refresh` carries the `Refresh` header), report parsing and results file |
| `src/main.rs` | Command line |

## Window management

- `harness.start` seeds `windowState(globalThis).windowScreens` with two
  fixed 1024×768 screens at `(0,0)` and `(1024,0)` (ids 1 and 2, primary and
  secondary, `devicePixelRatio` 1), so `screen.isExtended` and
  `getScreenDetails()` read a real two-screen host list.
- `harness.js` overrides `globalThis.open` for normal URLs through
  `openPopupFrame(url, features, opener)`: it creates the hidden popup
  `iframe` in the opener document, sets `frame.__zipPopupOpener` and
  `frame.__zipPopupFeatures`, resolves the address against the opener or page
  base, and returns `frame.contentWindow`. It also installs the hook as
  `windowState(globalThis).openPopupWindow`, which `build.ts` copies into
  frame realms and `window/js/events.ts` calls before the engine host path,
  so a frame realm opens its popups the same way; `frame_driver.rs` passes the
  features to its own `openPopup`. `build.ts` turns the features string,
  the opener's permission and its permissions policy into the popup's
  `windowRecord` (`alwaysOnTop`, `popup`, bounds, screen).
- `driver.click` activates transient user activation on the realm of the
  clicked element's document (`ownerDocument.defaultView`), because a
  `test_driver.bless(..., popup)` click targets a button in the popup
  document; the page realm stays the target for an ordinary click.
- The permission is the existing per-realm store, written by
  `driver.set_permission` through `windowState.permissionSet` and read by
  `zip-js` from the top-level/opener window. The popup placement, always-on-top
  flag, fullscreen move and restore live in the window state record; see the
  `window-management/` note in `docs/conformance/gaps.md` for the limits.

## Commands

```sh
cargo test -p zip-wpt-harness
cargo clippy -p zip-wpt-harness --all-targets -- -D warnings
cargo run -p zip-wpt-harness -- dom/nodes --out target/wpt.dom.nodes.harness.results --details
cargo run -p zip-wpt-harness -- dom/nodes --failures

# One scope, the list of scopes, and one group with filters.
cargo run -p zip-wpt-harness -- html/canvas --out target/wpt.html.canvas.harness.results
cargo run -p zip-wpt-harness -- --list html
cargo run -p zip-wpt-harness -- html --filter html/semantics/forms \
  --filter html/semantics/document-metadata --timeout 20

# Run with fewer or more worker threads.
cargo run -p zip-wpt-harness -- html/semantics --jobs 8 \
  --out target/wpt.html.semantics.harness.results

# Serve the checkout and read one resource with curl, before a case uses it.
cargo run -p zip-wpt-harness -- --serve
curl -i 'http://127.0.0.1:PORT/fetch/content-length/resources/content-length.py?length=Content-Length:%2042'
```

There is no test of this tool. The suite is its check: run `zip-wpt-harness`
and `zip-conformance compare` as above.

- `harness.js` wraps the V8 `--expose-gc` `gc()` function so a call runs the
  native collection in a timer task and resolves when it is done. A `WeakRef`
  keeps its target alive until the current job ends, so a synchronous `gc()`
  in the same microtask chain collects nothing for the weakref cases. A test
  that awaits `garbageCollect()` or `gc()` gets the collection after the kept
  objects of the previous job are cleared.
