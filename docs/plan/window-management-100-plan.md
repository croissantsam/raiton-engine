# The window-management 100 % plan

This plan brings the `window-management/` WPT area to 100 % of its test files.
The test rules stay in §16 ([`07-testing.md`](../07-testing.md)): the suite is
the test, no upstream case changes, and every count comes from a fresh run.
The engine boundary stays in [`03-architecture.md`](../03-architecture.md):
screens and windows are host capabilities, so the page API lives in `zip-js`
and the host (the shell, or the headless harness for a suite run) owns the
screen list, the window bounds and the activation state.

The work touches `zip-js` (`Screen.isExtended`/`onchange`, `getScreenDetails`,
`ScreenDetails`, `ScreenDetailed`, `alwaysOnTopPopup`, the window control
methods, window bounds getters and the screen-targeted fullscreen option),
`zip-engine` (a shared window-manager host handle with the screen list and the
per-window record), `tests/tools/wpt-harness` (a headless dual-screen host and
the popup/feature wiring), and the record (`tests/zip-expectations/`,
`docs/conformance/`, `docs/conformance/gaps.md`, local `AGENTS.md` files). No
`zip-ffi` ABI change, no `zip-shell` change and no `third-party/` brick is
expected.

## Status

Baseline from the record and `tests/zip-expectations/wpt.window-management.expectations`
at pin `3d7a5a5ccb0373abe7072dab20be08072ac99753` on 2026-12-23:

- Area page `docs/conformance/window-management.md`: **5 test files: 0 pass,
  5 fail, 0 skip, 0 not run**; the only subfolder is `window-management/`.
- Result lines: **6 files, 0 pass, 6 fail, 0 skip; 20 tests, 0 passed, 20
  failed, 0 timed out**:
  - `window-management/additional-windowing-controls.tentative.https.html`:
    fail, 5 tests, 0 passed. First failure: `window.maximize should be
    exposed`.
  - `window-management/always-on-top.tentative.https.window.js`: fail, 11
    tests, 0 passed. First failure: `window.alwaysOnTopPopup should be
    exposed`.
  - `window-management/multi-screen-fullscreen-companion.tentative.https.html`:
    fail, 1 test, 0 passed. `assert_implements` / `getScreenDetails` missing.
  - `window-management/multi-screen-fullscreen-enter.tentative.https.html`:
    fail, 1 test, 0 passed.
  - `window-management/multi-screen-fullscreen-move.tentative.https.html`:
    fail, 1 test, 0 passed.
  - `window-management/multi-screen-window-open.tentative.https.html`: fail,
    1 test, 0 passed.
- The area page counts the 5 `.html` files; `always-on-top...window.js` is a
  script test that is not a scored test file, but its line must also pass so
  the expectation file ends with no line for the area.

## What 100 % means

- The five scored `.html` test files pass whole in a fresh run, and
  `always-on-top.tentative.https.window.js` passes 11/11 so
  `tests/zip-expectations/wpt.window-management.expectations` holds only its
  header. The area subfolder table then reads **5 pass, 0 fail, 0 skip** and
  the global table moves by 5 passing files.
- A pass comes from the upstream pages' own `testharness.js` assertions. No
  page is edited, no result is forced, and no feature constant is returned
  from a test name. The harness supplies what a person and a multi-monitor
  desktop supply: two virtual screens, the permission state via
  `test_driver.set_permission`, trusted clicks/`test_driver.bless` activation,
  and a host window manager that places windows and answers their bounds.
- **The honest ceiling must be checked in Phase 0.** The tests are tentative
  and assume a host with 2+ screens (`window-management/README.md`). The plan
  uses two virtual screens in the harness (for example a 1024×768 primary at
  `(0,0)` and a 1024×768 secondary at `(1024,0)`). If any page's own
  assertion cannot be satisfied by that model (for example an assumption about
  real desktop pixels or a browser install scope), record it with its exact
  reason in the expectation file and `gaps.md`; do not claim 100 % unless the
  fresh run shows 5 pass, 0 fail, 0 skip and the script test green.
- The related `screen-details/` directory (`getScreenDetails.tentative.https.window.js`,
  `permission.https.window.js`) has no record or expectation file yet. It
  reads the same permission and `ScreenDetails` surface; use its two files as
  probes while building Phases 1–2, but it is not part of this area's score.

## Where window-management stands

Present on 2026-12-23:

- `zip-js/src/viewport/js/core/index.ts` defines `window.screen` as a `Screen`
  instance with `width`/`height`/`availWidth`/`availHeight` equal to the
  viewport size, `colorDepth`/`pixelDepth` 24, a plain `availLeft`/`availTop`
  0 and a plain `isExtended = false` data property. `screen.orientation` reads
  the harness override. No `onchange` handler, no `getScreenDetails`, no
  `ScreenDetails` or `ScreenDetailed` interface.
- `zip-js/src/window/js/popup-viewport.ts` gives a popup proxy viewport-sized
  `innerWidth`/`outerWidth`/`innerHeight`/`outerHeight`, `visualViewport` and
  a `resizeTo` that only changes the realm viewport. Window proxies have no
  `screenX`/`screenY`/`screenLeft`/`screenTop`/`moveTo`/`moveBy`/`resizeBy`.
- `zip-js/src/window/mod.rs` declares `WindowHost` for history, name, opener,
  close and `open(url, target, features)`. The host gets the raw `features`
  string; nothing parses `popup`, `alwaysOnTop`, `left`, `top`, `width` or
  `height`. There is no window bounds state, no screen state and no
  `alwaysOnTopPopup`.
- `zip-js/src/bindings/document/js/core/fullscreen.ts` implements
  `requestFullscreen`/`exitFullscreen` as per-document state only: it consumes
  transient activation, sets `fullscreenElement` and fires `fullscreenchange`.
  It ignores the `FullscreenOptions.screen` dictionary member and has no host
  call to move a window to a screen or back.
- `zip-js/src/permissions.ts` and `permissions.rs` keep one permission store
  per realm (`origin -> name -> state`), and the harness
  `driver.set_permission` writes it through `windowState.permissionSet`. The
  module comment lists a limited set of accepted query names; Phase 0
  confirms whether `navigator.permissions.query({name: 'window-management'})`
  is accepted and adds the name if not.
- `tests/tools/wpt-harness/src/harness.js` overrides `globalThis.open` for
  normal URLs: it creates a hidden `iframe`, sets `frame.__zipPopupOpener` and
  returns `frame.contentWindow`. That keeps the popup in the page's realm, but
  the popup returned by `window.open` never receives the engine's `features`
  string or any window bounds/screen state. `frame_driver.rs` has a similar
  hidden-iframe `openPopup` for frame realms.
- The harness serves the `.https.` pages over its HTTPS listener and has
  trusted click (`test_driver.click`) and activation (`test_driver.bless`)
  paths used by other areas.
- There is no multi-screen model, no virtual window manager and no `maximize`,
  `minimize`, `restore` or `setResizable` on `Window`.

Missing:

- The `Window`/`Screen` extensions and interfaces of
  `tests/wpt/interfaces/window-management.idl` (`isExtended`, `onchange`,
  `getScreenDetails`, `ScreenDetails`, `ScreenDetailed`, `FullscreenOptions.screen`,
  `alwaysOnTopPopup`, the four window control methods).
- A host window-manager model: screens, per-window bounds, current screen,
  popup/always-on-top flags, window state (normal/fullscreen/minimized) and
  the restore screen for fullscreen exit.
- `window.open` feature parsing and popup state propagation from opener to
  popup realm, including across the popup's load.
- Screen-targeted fullscreen and window-control permission/policy rules.
- The harness dual-screen host, popup wiring and any needed manual-less
  activation path for `buttonClick`.

## Decisions, before any code

1. **100 % is reached through real API behaviour and a headless dual-screen
   window manager.** The six upstream files stay read-only. The harness
   supplies two virtual screens and a window manager that places and moves
   windows; the pages' own assertions decide the outcome. Prove the pass is
   not vacuous: with one screen, or with the permission denied, the affected
   cases must fail or log the expected rejection; never hardcode a test
   answer.
2. **One shared window-manager handle in the engine, with plain data only.**
   Add a small, cloneable `WindowManagerHost` handle in `zip-engine`, like
   `ColorPickerHost` and `VirtualKeyboardHost`: one per context/page group,
   shared by `Page`, the realm bridge and the harness handle, with a written
   bound on screens and windows. Its data is plain: screen records
   (`id`, `label`, `left`, `top`, `width`, `height`, `availLeft`, `availTop`,
   `availWidth`, `availHeight`, `isPrimary`, `isInternal`,
   `devicePixelRatio`), window records (`id`, screen id, `left`, `top`,
   `width`, `height`, `outerWidth`, `outerHeight`, `alwaysOnTop`, `popup`,
   `resizable`, state, restore screen id), and operations
   (`place`, `move_to`, `move_by`, `resize_to`, `resize_by`, `set_always_on_top`,
   `maximize`/`minimize`/`restore`/`set_resizable`, `enter_fullscreen(window,
   screen)`/`exit_fullscreen(window)`). No DOM, CSS or layout type crosses it,
   and no C ABI/`zip-ffi` change is made in this plan. The harness provides a
   headless implementation; the shell can later drive real windows.
3. **The permission and permissions-policy gate every window-management
   feature.** `window-management` is a permission name in the existing store
   (`prompt` default, `granted`, `denied`) set by
   `test_driver.set_permission` and readable by `navigator.permissions.query`.
   `getScreenDetails()` rejects with `NotAllowedError` when denied (and
   resolves when granted; confirm the `prompt` behaviour against the pinned
   pages). `alwaysOnTop=true` on a popup takes effect only when the opener's
   permission is granted **and** the `window-management` permissions policy
   allows it for that browsing context; an iframe with
   `allow="window-management 'none'"` falls back to a normal popup with
   `alwaysOnTopPopup` false. A denied always-on-top request still opens a
   normal popup (`window.open` succeeds).
4. **The screen list is a host model, and `ScreenDetails` is per window.**
   `screen.isExtended` is true when the host has 2+ screens; `screen.onchange`
   is an `EventHandler` stored per screen/window. `window.getScreenDetails()`
   resolves to a `ScreenDetails` whose `screens` is a frozen array of the
   host's `ScreenDetailed` objects and whose `currentScreen` is the screen
   holding that window (same object identity as its entry in `screens`). The
   `ScreenDetailed` prototype chains to `Screen.prototype`. `ScreenDetails` is
   an `EventTarget` with `onscreenschange`/`oncurrentscreenchange` handlers;
   the harness fires `screenschange` only when the host screen list actually
   changes and `currentscreenchange` when a window moves to another screen
   (for example on fullscreen entry/exit). A detached iframe's cached
   `getScreenDetails` rejects with `InvalidStateError` from its own
   `DOMException` constructor, and a cached `ScreenDetails` from a removed
   iframe reports `screens.length === 0` and `currentScreen === null`; no live
   object retains the destroyed realm.
5. **Window bounds belong to the host record and are visible on both the
   opener proxy and the popup realm.** `window.screenX`/`screenY` and their
   `screenLeft`/`screenTop` aliases read the window record's screen position;
   `outerWidth`/`outerHeight` read its outer size; `innerWidth`/`innerHeight`
   read its viewport size (the same record the viewport plan already uses).
   `window.open(url, target, features)` parses the HTML window-features
   grammar once: comma-separated `name[=value]` pairs, ASCII
   case-insensitive names and the HTML truthiness rules the page tests
   (`alwaysOnTop` with no value, `1`, `yes`, `true`, and mixed case is true;
   `0`, `no`, `false` is false; `popup` follows the same rule for the popup
   flag). `left`, `top`, `width`, `height` place the new window through the
   host (clamped by the host, exact for the in-bounds values the pages use).
   `alwaysOnTopPopup` is a read-only boolean on `Window`: an own/prototype
   getter with no setter (a strict-mode write throws `TypeError`), false on
   the main window and on normal popups, true on an always-on-top popup. The
   value is stored in the engine window record at open time, synchronously
   visible on the returned window, and readable in the loaded popup document
   after navigation/realm creation.
6. **Popup realms must carry the window record.** Today the harness
   `globalThis.open` wraps normal URLs in a hidden iframe and returns its
   `contentWindow`, so the features string never reaches the engine and the
   frame realm knows nothing about bounds, screen or always-on-top. Make the
   popup returned by `window.open` (in the harness path and the engine/proxy
   path) carry the host window record: its `screenX`/`screenY`/`screenLeft`/
   `screenTop`, `outerWidth`/`outerHeight`, `screenDetails`,
   `alwaysOnTopPopup`, `moveTo`/`moveBy`/`resizeTo`/`resizeBy` and
   `close`/`closed` read and write the shared record for that popup. The
   loaded document of the popup (the `blank.html` realm or frame realm) reads
   the same record, so `popup.document.write(...)` from the opener and a script
   inside the popup agree. Keep the existing link-popup and
   no-URL/`about:blank`/`data:` behaviours of `harness.js` and `window/js`
   intact; only the window-management state and missing methods are added.
   Route the features string to the host before the harness wrapper hides it,
   or pass it through the wrapper, as Phase 0 shows is cleanest.
7. **Activation rules follow the pages, not a shortcut.**
   `moveTo`/`moveBy` do nothing on an always-on-top popup, with or without
   activation (they do not throw in the tested case, and the bounds stay
   unchanged). `resizeTo`/`resizeBy` on an always-on-top popup require
   transient user activation: without it they throw the popup realm's
   `DOMException` `NotAllowedError`; with it they resize the window (the
   record changes, `resize` fires on the window, `innerWidth` reflects the
   final value) and consume the activation, so a second call throws again.
   `test_driver.bless(..., popup)` sets the activation on the target window's
   record. `requestFullscreen` and `exitFullscreen` consume activation as the
   existing fullscreen module already does.
8. **Screen-targeted fullscreen moves the window and restores it.**
   `requestFullscreen({screen})` validates the `ScreenDetailed` object as a
   member of the same host screen list (otherwise reject with `TypeError` per
   the spec, confirmed in Phase 0), moves the window to that screen, sets the
   window state to fullscreen with its bounds matching the screen (so
   `assertWindowOnScreen` succeeds), remembers the original screen and bounds,
   and resolves after the move and `fullscreenchange`. `exitFullscreen` clears
   the document's `fullscreenElement`, moves the window back to the remembered
   screen/bounds and settles. `requestFullscreen({screen})` without a previous
   fullscreen still moves the window; a nested move while fullscreen updates
   the target and keeps the original restore point as the pages expect
   (`multi-screen-fullscreen-move` requests fullscreen on each screen, then
   exits back to the original screen). Keep the existing `fullscreen/` area
   green: no `screen` option leaves today's document-only behaviour.
9. **Additional windowing controls are exposed and reject outside app scope.**
   Add `maximize()`, `minimize()`, `restore()` and `setResizable(boolean)` on
   `Window` as promise-returning methods. They call the host handle only when
   the page is in an installed web-app scope; the suite pages are ordinary
   HTTPS pages, so each rejects with `InvalidStateError` there. Do not invent
   an install/scope model beyond what the page checks in Phase 0; the host
   answers "not an app scope" for the suite pages, and the methods are still
   present and functions.
10. **The record changes only after the real run.** Expectation lines are
    removed only for files the fresh run reports as `pass`. Regenerate
    `docs/conformance/window-management.md` (and the global table when the
    whole score moves) with `tests/tools/conformance-pages.py` from the fresh
    results. Keep `window-management` in `tests/tools/longtail-areas.txt`; no
    dedicated runner or CI list change is needed.
11. **Honest limits stay written down.**
    - `docs/conformance/gaps.md`: the headless dual-screen host is a virtual
      desktop; the window manager has no real OS window, no compositor/DPI
      scaling, no real monitor hotplug, no install/scope state and no real
      fullscreen surface. The macOS shell still sees pixels only through
      `zip-ffi`; this plan does not add shell window management.
    - `zip-engine/AGENTS.md` (or the topic file that owns host handles): the
      `WindowManagerHost` handle, its shared bounded state, plain data types
      and that it exposes no DOM type.
    - `zip-js/AGENTS.md` and `zip-js/agents/window.md`: `Screen`/`ScreenDetails`/
      `ScreenDetailed`, `getScreenDetails`, `alwaysOnTopPopup`, window bounds
      getters and the window control methods, and the `FullscreenOptions.screen`
      rule.
    - `tests/tools/wpt-harness/AGENTS.md`: the virtual dual-screen model, the
      feature parsing/popup wiring, the permission store and the activation
      used by `test_driver.bless`.

## Phase 0: fresh baseline, page reading and feasibility

No behaviour change. Only honest numbers and the facts the phases depend on.

- Check `git status` and do not overwrite or stage other agents'
  uncommitted work (the tree currently has many unrelated modified files).
- Run `tests/tools/run-subdir.sh window-management` and compare with
  `tests/zip-expectations/wpt.window-management.expectations --complete`.
  Confirm the baseline: 6 result lines, 20 tests, 0 passed, 0 failed-to-load
  vs 5/11/1/1/1/1 tests, 5 scored `.html` files failing.
- Read all six files and `resources/helpers.js` line by line and record each
  requirement: `setUpWindowManagement` (`assert_implements`, permission grant,
  `test_driver.click`, `getScreenDetails`), `openPopupOnScreen` (features,
  poll on `screenLeft`/`screenTop`, `popup.document.write`),
  `assertWindowOnScreen`/`assertWindowCurrentScreen` (bounds tolerance 100 and
  `screenDetails.currentScreen`), the fullscreen enter/move/companion flow,
  the always-on-top matrix and the additional-controls list.
- Confirm in the harness:
  - the HTTPS listener serves the `.https.` files and `test_driver.click`
    works on a `button` after the document loads (the helper awaits the click
    event, then any activation it needs);
  - `test_driver.set_permission({name:'window-management'}, state)` reaches
    `windowState.permissionSet` and the store; check whether
    `navigator.permissions.query` accepts the name;
  - how `harness.js` `globalThis.open` intercepts `/resources/blank.html` and
    whether `contentWindow` exposes `document.write`, `close`, `screenX` etc.;
  - how `test_driver.bless(..., targetWindow)` sets activation on a popup or
    frame realm, if it does at all;
  - where secure-context gating lives for `[SecureContext]` interfaces, since
    all six files are HTTPS;
  - how the fullscreen module can call a host handle and how its existing
    `fullscreen/` area cases constrain the options handling.
- Decide the virtual desktop numbers (two 1024×768 screens at `(0,0)` and
  `(1024,0)`, labels and primary/secondary flags) and verify every helper
  formula places a popup inside them: `left = availLeft + availWidth/2 - 150`,
  `top = availTop + availHeight/2 - 50`, `300x100`.
- Gate: baseline recorded; every page's API list and expected values are
  written into this plan or the task notes; `url/` and html5lib fast suites
  green.

## Phase 1: surfaces and permissions in `zip-js`

- Install the window-management JS surface (new module, bundled in
  `scripts/bundles.json` beside the other API modules and loaded from
  `src/lib.rs`, secure context only):
  - `Screen`: `isExtended` (true when the host has 2+ screens) and `onchange`
    `EventHandler`; keep the existing members and receiver checks.
  - `ScreenDetails` (EventTarget, `Symbol.toStringTag`, `screens` frozen array,
    `currentScreen`, `onscreenschange`/`oncurrentscreenchange`) and
    `ScreenDetailed` (prototype chain `ScreenDetailed -> Screen`,
    `availLeft`, `availTop`, `left`, `top`, `isPrimary`, `isInternal`,
    `devicePixelRatio`, `label`, inherited screen members).
  - `Window.prototype.getScreenDetails` (`[SecureContext]`): reads the
    permission/state from the host, rejects `NotAllowedError` when denied,
    rejects `InvalidStateError` for a detached frame using the frame's
    `DOMException`, resolves to a `ScreenDetails` whose identity for
    `currentScreen` matches its entry in `screens`.
  - `window.screenDetails` on the window itself? The test helper assigns
    `window.screenDetails = await window.getScreenDetails()`, so the page
    stores it; the API is the method, not a global property.
  - Invalidate `ScreenDetails` for a detached iframe (empty frozen `screens`,
    `currentScreen` `null`) through the existing frame-destruction hook.
- Add `window-management` to the accepted permission query names and ensure
  the store state reaches `getScreenDetails` and `alwaysOnTopPopup`.
- Gate:
  - `window-management` lines that only read interfaces start reporting the
    interface as defined (probe the individual failure messages);
  - the related `screen-details/getScreenDetails` and `screen-details/permission`
    probes report the expected interface/permission behaviour (test runs via
    the harness, not a change to their record);
  - `screen-orientation/` `window.screen` cases and `css/cssom-view`
    `window-screen-*` cases do not move; `url/` and html5lib fast suites green.

## Phase 2: engine window-manager handle and harness dual-screen host

- In `zip-engine`, add the shared `WindowManagerHost` handle (Decision 2):
  bounded screens list, bounded window records keyed by window id, the
  operations for place/move/resize/always-on-top/window state/fullscreen, and
  the permission + permissions-policy query for the window-management feature.
  Keep the handle plain data and out of the C ABI. Document its invariants in
  the owning `zip-engine` topic doc.
- Wire the page realm bridge and `zip-js` getters/writers to the handle:
  `screenX`/`screenY`/`screenLeft`/`screenTop`, `outerWidth`/`outerHeight`,
  `moveTo`/`moveBy`/`resizeTo`/`resizeBy`, `screenDetails.currentScreen`
  changes, `alwaysOnTopPopup`.
- In `tests/tools/wpt-harness`, add the headless dual-screen window manager,
  enabled for all suite runs or scoped as Phase 0 shows safe (default screen
  list used only where the handle is read, so other areas' `screen`/viewport
  numbers stay as they are). It must:
  - answer two 1024×768 screens, primary/secondary, with labels, availability
    rectangles equal to the screen rectangles, `isInternal` false,
    `devicePixelRatio` 1;
  - open a window at the requested `left`/`top`/`width`/`height` (defaulting
    to a normal window when omitted), clamp only when outside the desktop,
    make the popup's current screen the screen that holds its center, and
    remember the opener's screen;
  - apply `alwaysOnTop` from the parsed features only when the permission is
    granted and the policy allows; set `alwaysOnTopPopup` on the record before
    the popup document runs;
  - enforce the activation rules of Decision 7 using the target window's
    activation flag (the `test_driver.bless` path must set it on the target
    record);
  - handle `enter_fullscreen(window, screen)`/`exit_fullscreen(window)` with
    bounds set to the target screen and restore to the remembered screen and
    bounds;
  - provide the "not an installed app scope" answer for the four window
    control methods.
- Gate, before and after:
  - the popup helper `openPopupOnScreen` resolves with exact `screenLeft`/
    `screenTop` on both virtual screens in a scratch probe;
  - with permission denied the popup keeps `alwaysOnTopPopup` false, and with
    one virtual screen `screen.isExtended` is false (prove the host model is
    read, not hardcoded);
  - `window-management` failures now name the remaining API gaps, not
    `getScreenDetails undefined`;
  - `dom/`, `css/cssom-view/window-screen-*`, `screen-orientation/` and
    `viewport/` subsets do not move.

## Phase 3: popup state, feature parsing and always-on-top

- Parse the `features` string once in the engine/host path (Decision 5) and
  attach the window record to the popup in both the engine proxy path and the
  harness `globalThis.open` wrapper (Decision 6). Ensure the loaded popup
  document reads `alwaysOnTopPopup`, `screenDetails`, `screenX`/`screenY`,
  `outerWidth`/`outerHeight` from the same record; ensure the opener's
  `screenLeft`/`screenTop` reads follow `moveTo`/`moveBy` and resizes follow
  `resizeTo`/`resizeBy`; fire `resize` on the window after a real resize.
- Implement the read-only `alwaysOnTopPopup` accessor with the strict-mode
  `TypeError` write behaviour; the default on the main window is false.
- Honour the permissions-policy gate: a child frame with
  `allow="window-management 'none'"` passes a request without the
  always-on-top grant (reuse the existing document
  `__zipPermissionsPolicy` path or the host query, as Phase 0 shows).
- Gate: `always-on-top.tentative.https.window.js` passes 11/11; prove a
  wrong-permission or wrong-policy run does not set the flag; existing
  `window.open`/popup areas (`webmessaging/`, `storage-access-api/`,
  `html/cross-origin-opener-policy/` subsets that use popups) do not regress.

## Phase 4: screen-targeted fullscreen and the window control methods

- Extend `requestFullscreen(options)`/`exitFullscreen()` to call the host
  handle with the optional `screen` target (Decision 8), keeping the
  document-only behaviour when no screen is given. Move the window to the
  screen, expose fullscreen bounds, restore the previous screen/bounds on
  exit, update `currentScreen` and fire `currentscreenchange` as appropriate.
- Add the four window control methods (Decision 9) with the app-scope gate
  and `InvalidStateError` rejection; keep them `[SecureContext]` per the IDL.
- Gate:
  - the three `multi-screen-fullscreen-*` files and
    `multi-screen-window-open.tentative.https.html` pass their assertions;
  - the `fullscreen/` area files that run through the harness do not move,
    and `fullscreen/api/element-request-fullscreen-options.tentative.https.html`
    (which reads the `window-management` permission and options) improves or
    keeps its current lines;
  - `additional-windowing-controls.tentative.https.html` passes 5/5.

## Phase 5: record, docs and completion

- Run `tests/tools/run-subdir.sh window-management` and compare with
  `tests/zip-expectations/wpt.window-management.expectations --complete`.
  Remove expectation lines only for the files the fresh run passes; the file
  should end with its header only when all 5 scored files and the script test
  pass. If a page stays failing for a documented reason, keep its line with
  the reason and state the ceiling in the report.
- Regenerate `docs/conformance/window-management.md` with
  `tests/tools/conformance-pages.py` from the fresh results and update the
  global table in `docs/conformance/README.md` when the whole score moves.
  State the new numbers in the task report.
- Update the owning docs:
  - `docs/conformance/gaps.md`: the virtual desktop limits (no real screen,
    compositor, DPI, hotplug, app scope or fullscreen surface).
  - `zip-engine/AGENTS.md` (or its topic file): `WindowManagerHost` and the
    shared bounded state.
  - `zip-js/AGENTS.md` and `zip-js/agents/window.md`: screen interfaces,
    `getScreenDetails`, `alwaysOnTopPopup`, bounds getters, window controls and
    fullscreen screen targeting.
  - `tests/tools/wpt-harness/AGENTS.md`: dual-screen host, feature parsing,
    popup record wiring, permission and activation rules.
  - Link this plan from any parent index if one exists (check
    `docs/plan/` conventions before editing).
- Run the workspace checks: `cargo fmt --all -- --check`,
  `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test
  --workspace`, the two fast suites (`url/`, html5lib), the
  `window-management` scope compare, and the `zip-js` checks (`npm run build`,
  `npm run verify` or the local equivalents). Run the touched crate checks
  for `zip-engine` and `zip-wpt-harness`. No `zip-ffi` ABI change, so the C
  smoke test is only needed if the ABI changes.
- Gate: checks green, no upstream file edited, expectations, area page,
  global table and gaps agree with the fresh run. Commit and push per the
  project git workflow, staging only this plan's files (the tree holds many
  unrelated uncommitted changes).

## Work order

| Step | Gate (run before and after) | Expected result |
|---|---|---|
| 0. Baseline and page reading | `run-subdir.sh window-management`; fast suites; harness probes | baseline recorded; virtual desktop and popup/activation facts decided |
| 1. Interfaces and permissions in `zip-js` | `screen-details` probes; `window-screen-*` and `screen-orientation` subsets; fast suites | `Screen`, `ScreenDetails`, `ScreenDetailed`, `getScreenDetails` and permission read work; no regression |
| 2. `WindowManagerHost` and dual-screen harness host | scratch popup placement, denied permission, one-screen probe; `dom/` and viewport subsets | screens, bounds, placement, activation and fullscreen state are host-driven |
| 3. Popup state, features, always-on-top | `always-on-top...window.js`; popup-related subsets | 11/11 pass; permission/policy fallback proven |
| 4. Fullscreen screen target and controls | `multi-screen-fullscreen-*`, `multi-screen-window-open`, `additional-windowing-controls` | all pass; `fullscreen/` area not regressed |
| 5. Record, docs and checks | scope run, workspace checks, fast suites | area page 5 pass, 0 fail, 0 skip (plus script test green), expectations empty, topic docs updated |

Every step follows the same ritual as the other areas: the filtered run before
the change is the failing test (§16), then the touched crate's checks
(`cargo fmt --check`, `cargo clippy -p zip-engine --all-targets -- -D
warnings`, the same for `zip-wpt-harness`, and `npm run verify` in `zip-js/`),
the scope run, and the expectation file, record and topic docs updated in the
same change. The two fast suites stay green before every commit.

## Risks

- **A vacuous pass from a hardcoded screen list.** The pages' assertions are
  about what the host reports. If the harness returns fixed constants the
  tests never exercise the model. Prove with a one-screen or denied-permission
  probe that the page's own expectations change accordingly; never branch on
  a test file name in the API.
- **The harness `window.open` wrapper hides the engine.** `harness.js` turns
  normal URLs into a hidden iframe and returns `contentWindow`; the features
  string is dropped and the popup has no engine window record. Wire the
  record and feature parsing through the wrapper (or bypass the wrapper for
  this flow) without breaking link popups, `about:blank`/`data:` proxies or
  the other areas that rely on the hidden iframe (`webmessaging/`,
  `storage-access-api/`, `cookies/`, `webstorage/`).
- **Popup identity across navigation.** `alwaysOnTopPopup` must be true
  synchronously on the returned window and inside the loaded popup document.
  The record is owned by the engine/host, not by a JS closure of the opener
  realm; a new realm must look it up by window id. Otherwise test 3 and the
  cleanup across tests flake.
- **Activation is per window.** `test_driver.bless` targets the popup
  (`targetWindow` argument). Store activation in the window record, not a
  single global; consume it on resize and on fullscreen entry; a second call
  must throw `NotAllowedError` with the popup's own `DOMException`. Check
  `testdriver.js`'s `bless` implementation in Phase 0 to see what the harness
  must supply.
- **Fullscreen regression.** The existing fullscreen module is document-only
  and the `fullscreen/` area depends on it. Add the screen option and host
  move as an opt-in path (`options.screen` absent keeps today's behaviour),
  and run the `fullscreen/` harness files that currently pass before and
  after. Do not change the activation consumption or error types those cases
  already rely on.
- **Detached iframe lifetimes.** The `screen-details` probes expect a cached
  `getScreenDetails` to reject `InvalidStateError` with the frame's
  `DOMException` and a cached `ScreenDetails` to empty its arrays after
  removal. Use the existing frame-destruction hooks and WeakMap/record
  ownership; a strong reference that survives the realm leaks and returns
  stale screens.
- **Permissions policy and permissions are two different gates.** The
  `always-on-top` iframe case sets the origin permission granted but the
  policy `none`; the popup must still open and report `alwaysOnTopPopup` false.
  Do not collapse the two into one boolean.
- **Scoring move.** Removing five failing lines moves the area page and the
  global table. Regenerate with `conformance-pages.py` from the fresh run and
  never edit a number by hand. The `.window.js` line is not a scored test
  file but its expectation line must still be removed only when it passes.
- **Unrelated uncommitted work.** The tree holds many changes from other
  agents (`docs/conformance/`, `zip-js`, plans, etc.). Stage only this plan's
  files and leave the rest alone.

## Done when

- A fresh `window-management/` run reports the five `.html` test files passing
  whole, 0 fail, 0 skip, and
  `always-on-top.tentative.https.window.js` passing 11/11, or the exact
  documented ceiling with its reason.
- `tests/zip-expectations/wpt.window-management.expectations` holds no line
  for a passing file; `docs/conformance/window-management.md` carries the
  numbers from the fresh run and the global table matches when the whole score
  moves.
- The `WindowManagerHost` handle and its shared bounded state are in the
  owning `zip-engine` topic doc; the screen interfaces, `getScreenDetails`,
  `alwaysOnTopPopup`, bounds getters, window controls and fullscreen screen
  targeting are in `zip-js/agents/window.md`; the dual-screen harness, feature
  parsing and activation rules are in `tests/tools/wpt-harness/AGENTS.md`;
  `gaps.md` states what the headless pass proves and does not.
- Workspace checks, the two fast suites, the touched crate checks and the
  area compare pass, and no upstream file under `tests/wpt` was edited.

## Not this plan

- Real OS window management in the Swift shell, `zip-ffi` window/screen calls,
  a real compositor, multi-monitor hotplug or DPI scaling.
- An installed-web-app/scope model beyond the `InvalidStateError` answer the
  additional-windowing-controls page needs.
- Real screen capture, `screen-details/` record creation, or `window.open`
  popups in non-harness suites beyond keeping their existing behaviour.
- Changing the `viewport/`, `visual-viewport/` or `css/css-device-adapt`
  records; the two fast suites stay the only cross-area gates beyond the
  named regression subsets.
