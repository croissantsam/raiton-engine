# M7 Shell Plan — SwiftUI `ZipShell`

This is a plan, not a new part of the charter. The shell rules stay in §17 and
the dependency rules stay in §5.

Status: the first window exists in `zip-shell/`. It covers engine lifetime,
one context, the tab strip, one page per tab, the address bar, the viewport
and the event poll. The plan needs no engine change.

## Boundary

- `ZipShell` calls only `zip-ffi`. It uses one engine for the whole app.
- ABI v1 is not thread-safe. Every `zip-ffi` call and the event poll run on one
  thread, the main actor. Do not call the engine from a background task.
- Swift window and tab identifiers map to context and page identifiers. The
  engine keeps no browser UI state (§7).
- A view that needs a call that ABI v1 lacks gets a placeholder. Record the need
  here and add the call in a later ABI version. Do not change the engine for M7.

## Calls per view

| View | Action | `zip-ffi` calls |
|---|---|---|
| `ZipApp` | launch | `zip_abi_version`, `zip_engine_create` |
| `ZipApp` | quit | `zip_engine_destroy` |
| `BrowserWindowView` | window opens | `zip_engine_create_context` |
| `BrowserWindowView` | window closes | `zip_engine_close_context` |
| `TabStripView` | new tab | `zip_engine_create_page` |
| `TabStripView` | close tab | `zip_engine_close_page` |
| `PageView` | resize | `zip_engine_set_viewport` |
| `PageView` | read loading state | `zip_engine_page_state` |
| `AddressBarView` | go to URL | `zip_engine_navigate` |
| `AddressBarView` | show current URL | `zip_engine_copy_page_url` |
| `PageView` | show page title | `zip_engine_copy_page_title` |
| `StatusRow` | show last error | `zip_engine_last_error` |

`BrowserModel` holds the tab list and the page identifiers. It is the only
object that calls the engine.

## Event poll

`BrowserModel` starts a main-actor timer. Each tick calls `zip_engine_poll_event`
until it returns `ZIP_EVENT_NONE`. It maps each event to view state:

- `ZIP_EVENT_NAVIGATION_STARTED`: show the loading state for that page.
- `ZIP_EVENT_NAVIGATION_COMMITTED` and `ZIP_EVENT_NAVIGATION_FINISHED`: update
  the loading state, read the URL again.
- `ZIP_EVENT_LIFECYCLE_CHANGED`: update the status row.
- `ZIP_EVENT_VIEWPORT_CHANGED`: update the page size in the model.
- `ZIP_EVENT_PAGE_CREATED` and `ZIP_EVENT_PAGE_CLOSED`: keep the tab list in
  step with the engine.

Each event names a `page_id`. Find the tab by page identifier.

`zip_engine_last_error` returns a borrowed pointer. Copy the message at once.

`zip_engine_copy_page_url` has two passes. Pass a null buffer and a zero
capacity first to read the length, then copy into a buffer of `length + 1`
bytes. Handle `ZIP_STATUS_BUFFER_TOO_SMALL` in both passes.

## Not in ABI v1

These are needed by a real page view. They are not M7 engine work.

- Rendering surface attach and frame delivery. `PageView` shows the page title
  and a placeholder until the paint work of M6 and an ABI v2 call exist.
- Input: mouse, key and scroll events.
- Reload, stop, back and forward.
- Favicon.
- Tab crash and close notices that arrive without a poll.

## Work order

1. `ZipApp`: engine lifetime and the ABI version check. Quit must destroy the
   engine exactly once.
2. `BrowserWindowView` and `TabStripView`: context per window, page per tab,
   close in the reverse order.
3. `AddressBarView`: navigate with an error message from the returned
   `ZipStatus`, then read the URL back.
4. `BrowserModel`: the poll loop and the state mapping.
5. `PageView`: viewport resize and the placeholder.

## Done when

- `xcodebuild` builds the app.
- A window opens, a tab is created and closed, and the address bar navigates to
  `about:blank` and to a `data:text/html` URL.
- The status row shows the error text for a bad URL, such as
  `ZIP_STATUS_UNSUPPORTED_SCHEME`.
- No Rust crate changed. If one did, the plan and §17 are wrong.
