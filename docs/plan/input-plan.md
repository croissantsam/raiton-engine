# Shell input work plan — hit test, click and key events

Status: implemented for the top-level page and Swift shell (ABI v2), with the
limits listed below. Pin `3d7a5a5ccb0373abe7072dab20be08072ac99753`.

This plan gives the page area of `zip-shell` an input path: the user clicks
or types in the page, the engine finds the element under the pointer, and the
page's default action and scripts react. The rules stay in §5 (boundaries),
§16 ([`07-testing.md`](../07-testing.md)) and §17 (shell). The suite is the
test: no new unit or integration tests, no upstream case changes.

## What is missing today

Taken from the tree at the pin above:

- **Shell.** `pageArea` in `zip-shell/Sources/ZipShell.swift` shows the
  full-page image of `zip_engine_copy_page_full_pixels` in a SwiftUI
  `ScrollView`. It has no gesture, no first responder and no scroll offset
  that the engine can read. The scroll offset lives only in SwiftUI.
- **FFI.** `zip-ffi/include/zip.h` (ABI v1) has no input call: no pointer,
  mouse, key, focus or hit-test entry point.
- **Engine.** `zip-engine` has no input state and no hit test. A `Page` owns
  its document privately, runs one document only through
  `Page::run_script` or `Page::open_script_realm`, and keeps the window and
  form requests of the last realm in `take_window_requests` and
  `take_form_submissions`. Navigation does not run page scripts: the realm of
  a loaded page exists only inside a host call, so `window` listeners that a
  page script registers are gone before any input can arrive.
- **Layout.** `zip-layout` boxes carry geometry, style and paint flags, but
  `BlockBox` has no DOM node identifier. `TextRun` carries one. There is no
  function that maps a point to a box or a node.
- **zip-js.** `MouseEvent`, `KeyboardEvent`, focus events, dispatch,
  activation behavior (`links-activation.ts`, `dispatch.ts`) and the `click`
  trust rules already exist. A click on a link only changes the page for a
  `javascript:` URL, because "the engine does not navigate", and a form
  submit only notes a request. That is enough for `Element.click()` in the
  test harness, not for a browser window.
- **WPT harness.** `tests/tools/wpt-harness/src/harness.js` dispatches its
  own `test_driver.Actions` pointer and key events into the realm. It does not
  use layout or a hit test, so no suite exercises the path this plan adds.
  This is recorded in [`conformance/gaps.md`](../conformance/gaps.md).

## Boundary

- The hit test and the input state live in `zip-engine` and `zip-layout`.
  They never cross into `zip-ffi` or the shell as structures: a host sends
  coordinates and keys and gets a `ZipStatus`, and learns about the result
  through engine events and a new frame.
- `zip-ffi` exposes a small set of input calls in ABI v2. It never exposes a
  node, a box, a rectangle list or a DOM event.
- The shell converts view points to CSS pixels and sends them on the main
  actor. It keeps no second copy of the focus, hover or document state.
- Web content decides behavior through the normal spec path (DOM events and
  activation behavior in `zip-js`). Do not reimplement link, form or control
  behavior in the engine.
- Tests stay level 3. A new behavior is checked by the suite cases that
  cover it, and any part that a suite cannot reach is written as a gap in
  `docs/conformance/README.md`.

## Work order

### Phase 0 — Scripts of a loaded page (prerequisite)

A click is only useful on a real site if the page's script listeners are
alive. Today they are not. This phase belongs partly to a scripting plan of
its own; do not start Phase 2 before it is decided.

1. Decide where a page's document scripts run for the shell's navigation:
   in `zip-engine` during navigation (one realm per page and frame, kept
   alive after `complete`, pumped on the host tick for timers and microtasks),
   or in the harness only. The shell path needs the engine option.
2. Keep the realm state across host calls: the document moves into the realm
   and back, as `open_script_realm` already does, but the realm, globals and
   listener tables stay attached to the page.
3. Expose a `Page::run_pending_scripts` or equivalent tick that drains timers
   and microtasks and writes document changes back. A bounded budget per tick
   keeps one page from freezing the main actor.
4. Record the new behavior in `docs/conformance/gaps.md` if no suite covers
   it for the engine path.

Done when: loading a page with an inline script that sets a title or an
attribute leaves that change visible in `Page::title()` and `Page::render()`,
and a `click` listener added by that script fires when the engine dispatches
a trusted click at its element.

### Phase 1 — Layout hit test

1. Give `BlockBox` the DOM `NodeId` it came from and keep it with the box
   through fragmentation, absolute positioning, transforms and the stacking
   pass. `TextRun` already carries its node; keep the text node separately
   from its parent element where the spec needs it.
2. Add a private hit-test pass in `zip-layout` (not exported from
   `zip-ffi`): `hit_test(&Layout, x, y) -> Option<Hit>` where `Hit` names the
   node and the box. Walk boxes in reverse paint order (z-index, stacking
   contexts, positioned boxes), apply `clip`, `clip_path`, corner radii and
   2D transforms, and treat `pointer-events` from the computed style.
3. Keep the first cut honest: border boxes, text runs and inline widgets
   only. SVG shapes, replaced content and `::before`/`::after` boxes are hit
   through their owning element until the SVG walker reports a node.
4. Hit test in page coordinates (CSS pixels from the top-left of the content,
   not the scrolled viewport). The caller subtracts the scroll offset before
   it calls, or passes the offset; pick one and write it in the module doc.

Done when: for a static page, a hit test at the centre of a link returns the
link element at every scroll offset and with a transform applied, and a point
in a clipped-away area returns `None`.

### Phase 2 — Engine input model

1. Add a typed input API on `Page`, for example:
   - `pointer_move(x, y, modifiers)`
   - `pointer_press(x, y, button, modifiers)` / `pointer_release(...)`
   - `key_press(key, code, modifiers, repeat)` / `key_release(...)`
   - `scroll_by(dx, dy)` if page scrolling moves into the engine later
   Coordinates are CSS pixels in page coordinates plus the current scroll
   offset, as fixed in Phase 1.
2. Keep per-page input state: hover target, pressed target, focus target,
   last click time and position for `dblclick`. Synthesize the spec sequence
   from it: `mouseover`/`mouseenter`, `mousemove`, `mousedown`, focus change,
   `mouseup`, `click`, `dblclick`, `mouseout`/`mouseleave`. Dispatch through
   the live realm of Phase 0 as trusted events, with `clientX`/`clientY` in
   viewport coordinates and `pageX`/`pageY` in page coordinates.
3. Make `zip-js` report the results of activation that the engine must carry
   out: a link click returns the resolved URL and target to navigate, a form
   submit returns the submission (`take_form_submissions` already has the
   shape), and a focus change reports the focused node. Remove the comment in
   `links-activation.ts` that says the engine does not navigate; the request
   goes to the engine through a host bridge like `window_host`.
4. Run the resulting navigation asynchronously, as a normal
   `Engine::navigate`, so a click never re-enters the page from inside the
   event dispatch. A same-document fragment or `history` change stays on the
   page.
5. Emit an engine event that tells the host to copy a new frame (reuse
   `NavigationFinished` where the page navigated, add a `Repaint` kind for a
   script change in the same page). Keep it ordered with the other events.
6. Suppress clicks on `pointer-events: none`, on a disabled control and on a
   covered box; an event that a page listener cancels suppresses the default
   action, as the dispatch already does for `click()`.

Done when: a trusted click on a link navigates the page to the link URL, a
click on a checkbox toggles it, a click on a `button` dispatches `click` to
the listener registered by a loaded page script, and `Tab` moves focus through
the same path.

### Phase 3 — C ABI v2

1. Bump `ZIP_ABI_VERSION` to 2 and add calls with the same naming pattern as
   the existing ones:
   - `zip_engine_page_pointer_move(engine, page, x, y, modifiers)`
   - `zip_engine_page_pointer_press(engine, page, x, y, button, modifiers)`
   - `zip_engine_page_pointer_release(engine, page, x, y, button, modifiers)`
   - `zip_engine_page_key_press(engine, page, key, code, modifiers, repeat)`
   - `zip_engine_page_key_release(engine, page, key, code, modifiers)`
   or one `ZipInputEvent` struct if the argument lists grow unwieldy. Keep
   the header comments and `zip-ffi/include/zip.h` in step.
2. Add the new event kind (for example `ZIP_EVENT_REPAINT`) to `ZipEvent` and
   to the event mapping in `zip-ffi/src`. Keep an unknown kind from an older
   library an error rather than a silent no-op.
3. Extend `zip-ffi/tests/header_smoke.c` with a call to each new entry point
   (bad page id, status codes), and run the C syntax, build and link smoke
   commands from the root `AGENTS.md`.
4. Say in the header that coordinates are CSS pixels, that an out-of-bounds
   point is `ZIP_STATUS_INVALID_ARGUMENT`, and that the result of an input
   arrives as an engine event and a new frame.

Done when: the smoke test links and runs, the ABI version check refuses an old
library, and a bad page or out-of-range coordinate returns a typed status with
`zip_engine_last_error` text.

### Phase 4 — Shell wiring

1. Replace the plain image-in-`ScrollView` page view with one that can report
   the scroll offset in CSS pixels and its viewport size, for example a
   small `NSView` wrapper over `NSScrollView` or a scroll position observer on
   the SwiftUI scroll view. The engine's viewport set by
   `zip_engine_set_viewport` is the visible part; the pending frame is the
   whole content from `copy_page_full_pixels` as today.
2. In `BrowserModel`, add input handlers on the main actor: convert a window
   point in the page area to CSS pixels (divide by `deviceScale`, add the
   scroll offset), and call the new ABI. Track `mouseMoved`, `mouseDown`,
   `mouseUp`, `mouseDragged` and `keyDown`/`keyUp`; set the cursor from the
   engine later if wanted, not in the first cut.
3. Keep the existing rule: copy pixels after a navigation, a viewport change
   or a `ZIP_EVENT_REPAINT`, never on every poll. Make the page area the
   first responder when the window opens and after a tab switch.
4. Map the Swift key event to the engine key name and code with the same
   spelling the WPT harness uses; do not use the hardware key code as a
   `key` string.
5. Update `zip-shell/AGENTS.md` and §17 of the docs with the new calls, the
   coordinate rule and the scroll-offset ownership.

Done when: clicking a link on a test page navigates the tab, typing in a text
input shows the typed text after the repaint, and the address bar keeps its
own keyboard focus when the user edits it.

### Phase 5 — Tests and record

1. Run the WPT scopes that cover the behavior before and after each phase:
   `uievents/click`, `uievents/mouse`, `uievents/keyboard`, `dom/events`,
   `html/interaction` where it is in scope. Keep `url/` and the html5lib tree
   construction cases green (fast gates).
2. The engine input path has no direct suite case today because the harness
   dispatches its own events. Do not write a test for it. Record the gap in
   `docs/conformance/gaps.md`, and when feasible, move the harness pointer
   and key dispatch onto `Page` input calls in a separate change so the
   existing cases cover the hit test and the event state.
3. Update `docs/conformance/README.md` and the affected area pages from the
   run when a suite number moves; take numbers from the run only.

## Out of scope for this plan

- Scrolling inside the page by the engine (`wheel` event, scrollable boxes):
  the shell still scrolls the full-frame image. `scroll_by` is noted above
  only to keep the API shape.
- Text selection, caret movement, IME, composition, clipboard.
- Drag and drop, pointer capture across frames, touch and pen.
- Hover tooltips, the `cursor` CSS property and focus rings on the page.
- Hit testing inside SVG content and canvas pixels.
- Zoom and pinching.

Each of these is a later plan after the click, key and focus path works end
to end.
