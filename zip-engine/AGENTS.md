# zip-engine

## Responsibility

The public embedding API and lifecycle core. It owns browser contexts, pages,
navigation state and ordered engine events. It must not know about Swift,
AppKit, the C ABI, browser chrome, CSS, layout or rendering internals.

## Public API

- `Engine`: context/page creation, closing, navigation, viewport changes,
  event polling and shutdown.
- `EngineConfig`, `ContextConfig`, `PageConfig`: explicit limits and inputs.
- `ContextId`, `PageId`, `NavigationId`: non-zero, never reused.
- `Page`, `DocumentLifecycle`: read-only state, document presence, title,
  opener, window name, frame list and session history.
- `Page::history_length`, `Page::history_url`, `Page::history_state`,
  `Page::push_history_state`, `Page::replace_history_state`, `Page::go_history`,
  `Page::go_back`, `Page::go_forward`, `Page::take_popstate`, `Page::reload`,
  `HistoryEntry`: bounded session history, a `popstate` payload for the host
  and a reload of the current entry.
- `Page::opener`, `Page::window_name`, `Page::frame_ids`, `Page::frame_count`:
  the window graph of the engine.
- `Engine::go_history`, `Engine::go_back`, `Engine::go_forward`,
  `Engine::take_popstate`, `Engine::is_page_closed`: the same history and
  window operations by page identifier.
- `Page::render`, `Page::render_at`, `RgbaImage` (re-exported from
  `zip-paint`): the canvas of the viewport, four bytes per pixel in row-major
  sRGB. `render_at(milliseconds)` chooses the frame of an animated image at
  that page time; `render` is `render_at(0)`. Layout boxes and display lists
  stay private.
- `Engine::open_window`: another page in the same context for `about:blank`,
  `data:text/html`, registered `blob:` and `http:` or `https:` URLs, with an
  opener and an optional target name. `Engine::open_frame`: a child browsing context under a page.
  Neither models a tab strip.
- `Page::register_blob_document`, `Page::revoke_blob_document`,
  `Page::blob_store`, `BlobStore`, `BlobDocument`: the text documents behind a
  page's `blob:` URLs, which a navigation and a frame load read.
- `Page::frame_documents`, `FrameDocuments`: the frame loader for the
  addresses that need no socket (`about:blank`, `data:`, `blob:`).
- `EngineEvent`: ordered state changes.
- `EngineError`: typed failures, including `ScriptError`.
- `Page::from_html`: one page without an engine. `Page::from_html_at_url`
  gives that page an absolute address as its first history entry.
- `Page::run_script`, `Page::open_script_realm`, `Page::run_pending_scripts`,
  `Engine::tick_page`, `ScriptOutcome`, `ScriptRealm`, `ScriptEvaluation`,
  `FrameLoader`, `ScriptLoader`, `ScriptSource`: re-exported from `zip-js`,
  which owns the realm and the DOM bindings.   `Page::set_script_loader` gives an external script its text and
  response type, and `Page::set_worker_script_loader` gives a worker script and
  its `importScripts` theirs. A worker without its own loader uses the script
  loader.
- `Page::set_network`, `Network`, `Request`, `Response`, `RequestId`,
  `NetError`, `HttpNetwork`, `SharedNetwork`: the transport under page
  `fetch`. `zip-js` owns the promise; this crate owns the socket.
- `Page::take_window_requests`, `WindowRequest`: the windows a page script
  asked for with `window.open`, each with the proxy identifier it gave back.
- `Page::take_form_submissions`, `FormSubmission`: the form submissions a page
  script asked for. A submission carries its absolute URL, its method, its
  target, its encoding, the urlencoded entry list and the decoded entries.
- `Engine::open_window_requests`: opens one page for each request of a page
  with `Engine::open_window`, links the page to its proxy and returns the new
  page identifiers.

A frame source carries the `Permissions-Policy` response header in
`FrameSource.permissions_policy`, read from the frame response in
`zip-engine/src/navigation.rs`; `zip-js` forwards it to the frame document for
its permissions policy.

The event system is part of the script surface, not of this API: page scripts
see `Event`, `CustomEvent` and `EventTarget`.

`zip-engine` re-exports `ViewportSize` from `zip-base`; no other base type is
part of the embedding API yet. DOM documents stay private to pages.

## Invariants

- The engine owns every page. A context only holds page identifiers.
- Identifiers are never reused during one engine lifetime.
- Context and page counts respect `EngineConfig::max_contexts` and
  `ContextConfig::max_pages`.
- Events are queued in order and removed only by `next_event`. Closing a page
  discards its pending events and queues one `PageClosed` event.
- The event queue is bounded by `EngineConfig::max_events`. Operations that
  cannot queue all of their events return `EngineError::EventQueueFull`
  before changing state. Closing a page or context may discard its own pending
  events to make room.
- `shutdown` is idempotent, releases all state and makes fallible operations
  return `EngineError::Shutdown`.
- Navigation to `about:blank`, a `data:text/html` URL in its percent or
  base64 form, and a `blob:` URL that the same page registered is synchronous.
  An `http:` or `https:` navigation starts one worker thread and returns after
  queueing `NavigationStarted` and the `Loading` lifecycle; the remaining
  events arrive when the host calls `Engine::next_event`. The worker sends one
  `GET` through the engine `HttpNetwork`, follows redirects, decodes the body
  with the `charset` of `Content-Type`, inlines the `<link rel="stylesheet">`
  sheets it finds as `<style>` elements, and prefetches the document images
  into the resource cache. A failed fetch gives
  `EngineEvent::NavigationFailed` and `Page::navigation_error`; the previous
  document stays in place. Every page that the engine creates gets the shared
  default network, a resource loader, a frame loader and a script loader
  backed by it; `Page::set_network` still replaces or removes the network of
  page scripts.
- Session history keeps at most 50 entries. A pushed or replaced URL resolves
  against the current entry, and a cross-origin URL returns
  `EngineError::HistorySecurityError`. A history move changes the page URL but
  never reloads the document.
- A history move records one `popstate` payload (`url` and `state`) and leaves
  it for the host: the engine cannot dispatch a page event, because the event
  system belongs to `zip-js`. The payload is delivered in a task of the host
  event loop, not inside the call that moved the history, and a second move
  before delivery replaces it. `history.go(0)` reloads the entry instead and
  leaves no payload.
- `Page::open_script_realm` installs a `WindowHost` bridge, so a realm reads
  `window.history`, `window.name`, `window.length`, `window.opener` and
  `window.closed` from the page. The realm notes its writes
  (`pushState`, `replaceState`, `history.go`) and `Page` applies them when the
  realm closes, in call order. A traversal clears the `popstate` payload,
  because the realm dispatched its own event. A `window.open` cannot create a
  page inside a realm: the bridge gives the proxy an identifier at once and
  keeps the request, and `Page::take_window_requests` gives at most 16 of them
  to the host. The host opens each page with `Engine::open_window_requests`,
  which links the page to its proxy. Closing the page marks the proxy closed,
  and `close()` on the proxy keeps its identifier closed. A `form.submit()` or
  `form.requestSubmit()` that the realm cannot perform alone calls
  `WindowHost::submit_form`, and the bridge keeps the request for
  `Page::take_form_submissions`. A page keeps at most 16 of them.
- `EyeDropper.open()` reaches the host through `WindowHost::open_color_picker`,
  which returns a request identifier, and `WindowHost::dismiss_color_picker`,
  which notes an abort. `Page::take_color_picker_requests` gives at most 16
  open requests to the host; `Page::complete_color_picker` answers one with a
  `#rrggbb` value or `None` for a dismissal, and the realm pump delivers it to
  the page promise. `Page::take_color_picker_dismissals` gives the aborted
  requests to the host. The queue belongs to the `Page` and is shared with the
  realm bridge and the cloneable `ColorPickerHost` handle from
  `Page::color_picker_host`, so a host that drives a realm on the same thread
  can take a request and complete it while the realm holds the page; the
  handle carries only identifiers and `#rrggbb` strings. A host with no picker
  leaves the request pending until the signal aborts. The engine shares no
  screen-sampling code.
- `navigator.setAppBadge()` and `navigator.clearAppBadge()` reach the host
  through `WindowHost::set_app_badge` and `WindowHost::clear_app_badge`. The
  badge state belongs to the `Page` (`app_badge: AppBadgeHost`, shared with
  the realm bridge) and `Page::app_badge` returns the plain `AppBadge`
  (`flag` for the dot mode, `count` for a number). `zip-ffi` exposes it with
  `zip_engine_page_badge`; the Swift shell shows the selected tab's badge on
  the Dock tile.
- The Window Management host belongs to the engine and one cloneable
  `WindowManagerHost` shares it with every page and realm bridge. It holds the
  host screen list (`Engine::set_screens`, `Engine::screens`,
  `Page::set_screens`, at most 64 screens) and one window geometry per page
  (`Page::window_geometry`, `Page::set_window_geometry`).
  `WindowHost::screens`, `WindowHost::window_geometry` and
  `WindowHost::set_window_geometry` read and write it; `zip-ffi` exposes the
  same through `zip_engine_set_screens`, `zip_engine_page_window_geometry` and
  `zip_engine_set_page_window_geometry`.
- The virtual keyboard state belongs to the `Page` and is shared with the
  realm bridge and the cloneable `VirtualKeyboardHost` handle from
  `Page::virtual_keyboard_host`. `WindowHost::virtual_keyboard_show` and
  `virtual_keyboard_hide` change a hidden/shown state that only a host-enabled
  keyboard answers, and every geometry change advances the generation that
  the realm pump turns into a `geometrychange` event. The handle carries only
  plain numbers and booleans, never a DOM type; a host with no keyboard leaves
  the handle disabled so show and hide do nothing.
- `Page::reload` prepares the entry URL again through `prepare_navigation`, so
  it reloads `about:blank`, a `data:text/html` address and a `blob:` address the
  page still holds at once. An `http:` or `https:` reload starts one worker
  thread, returns with the lifecycle at `Loading`, and delivers the document
  (or its failure) when the host calls `Engine::next_event`. A reload keeps
  the history entry and drops the changes a script made to the document.
- After a finished navigation commits a top-level document that holds a
  `script` element, the page runs its scripts once, in tree order, and keeps
  the realm open: inline scripts and synchronous external scripts run, and the
  realm keeps its globals, event listeners, timers and promise jobs until the
  next navigation, reload or close. The document moves into the realm for the
  duration of each call and back to the page between calls. A document without
  a script element costs no realm. Frame documents run their scripts inside the
  realm of the parent page. A navigation, reload or `history.go(0)` closes the
  old realm before it replaces the document. `Page::run_script` uses the live
  realm when one exists. `Page::open_script_realm` closes the live realm first,
  because two realms over one document would share node wrappers.
- `Page::run_pending_scripts` and `Engine::tick_page` run one bounded turn of a
  page's live realm: finished network responses settle, the timers whose delay
  passed run (at most 64 callbacks), and their microtasks run. The turn
  returns `true` when it did work so the host copies a new frame;
  `zip_engine_tick_page` exposes it to the shell, which calls it for every tab
  on each poll tick. Page timers (`setTimeout`, `setInterval`, `clearTimeout`,
  `clearInterval`, `requestAnimationFrame`, `cancelAnimationFrame`) are
  installed in the page realm of `zip-js`; the WPT harness still installs its
  own timer queue for the test scripts. Persistent page realms install these
  timers in frame realms too, and each timer remembers its V8 context so a
  frame callback runs with the frame global; a non-persistent realm (the WPT
  harness) keeps its compressed timer queue. Page input goes through
  `Page::pointer_input`/`pointer_press`/`pointer_release`/`key_input`: a layout
  hit test finds the node, the live realm dispatches trusted DOM events, and a
  committed cross-document navigation is loaded through
  `WindowHost::request_navigation` on the next engine turn. Every loaded
  top-level page opens a persistent realm so links and controls work without a
  page script. The hit test covers HTML boxes, text runs and inline controls;
  transforms, SVG shapes and child frames are not crossed yet.
- `Engine::open_window` creates its page in the opener's context and notes the
  opener and the target name. A name that an open page of that context already
  has reuses the page and navigates it; a reserved name (`_blank`, `_self`,
  `_parent`, `_top`) always makes a new page and gives it no name. A name such
  as `_current` is not reserved: it names a window like any other name. It is
  atomic: a failed navigation closes the page it created.
- `Engine::open_frame` creates a page of the parent's context and records it in
  `Page::frame_ids`. Closing the frame removes it from the list. `frame_count`
  is the length of the list; while the list is empty it falls back to the
  `iframe` and `frame` elements of the document, because the frame builder has
  not registered a frame yet.
- A page holds at most 64 `blob:` documents and drops the oldest first. A frame
  and a window opened by a page share its store, so the object URLs of the page
  resolve there too. A `blob:` URL with no document gives
  `EngineError::UnknownBlob`, and a media type other than `text/html` gives
  `EngineError::UnsupportedUrl`.
- A frame load reads `about:blank`, `data:` and `blob:` through
  `FrameDocuments`, which never opens a socket: a network `src` gives `None` and
  the host loads it on its own asynchronous path. The frame loader of `zip-js`
  is synchronous, so a load over a socket on that thread stays the host's job.
- The engine remembers the last 256 closed page identifiers, so
  `Engine::is_page_closed` answers for a window handle that a script kept. Older
  identifiers leave the list first and the memory stays bounded.
- A page owns its parsed `zip-dom::Document`. Only safe summaries such as
  `Page::title` and `Page::has_document` are public; never expose DOM internals.
- Page scripts run in the `zip-js` crate, which owns the V8 realm and the
  DOM bindings. Its invariants are in `zip-js/AGENTS.md`.
- Navigation runs the top-level scripts in a persistent realm; a host calls
  `run_script` for one script or `tick_page` for one turn of the live realm.
- Page `fetch` and asynchronous `XMLHttpRequest` run off the script thread.
  `HttpNetwork` starts one worker on its first request and pushes each finished
  response, and each piece of a request that asked for progress, into a queue
  that `ScriptRealm::pump` drains, so V8 never blocks on a socket. A cancelled
  request pushes one error into the queue too, so `pending` counts every
  started request once. One network serves many pages: create one and lend it
  with `SharedNetwork`. A network
  with a base URL resolves a relative page URL against it, and a network
  without one accepts absolute `http:` and `https:` URLs. `HttpNetwork::with_base_and_client`
  takes a client with its own TLS roots or host mappings, and a page with no
  network rejects every request. `HttpNetwork::fetch_frame` and its
  `SharedNetwork` twin send one request with the client of the page and return
  the raw response, so a frame navigation shares the cookie jar of the page.
  `HttpNetwork::set_global_privacy_control(true)` (the `Network` trait method)
  makes every request it starts send `Sec-GPC: 1`, unless the page already set
  that header; script, frame and frame-submission requests add it too.
- The `zip-layout` crate keeps the `body` box and its block children. Width, height,
  `margin-*` and `padding-*` come from the cascade when they are pixel lengths;
  otherwise the body is inset by 8px and as wide as the viewport leaves, and a
  child has no margin. A `div` is block, and any other child needs a declared
  `display: block`. A body with `height: auto` has a content height of zero.
  `zip-style` has no user agent origin, so a zero margin counts as undeclared.
  Layout types stay private.
- `Page::render` hands the layout to `zip-paint`, which records the page into a
  display list and executes it on CPU, with the direct painter as fallback for
  features the list cannot express yet. See `zip-paint/AGENTS.md`. The render cache keeps the decoded
  still images and the GIF, AVIF and APNG animations of the document; each render
  composes or decodes the animated frame for the requested time, so a later
  time never reuses an earlier frame. There is no wall-clock time and no
  real-time animation loop.
- `EngineIce` (in `ice.rs`) implements the `IceBridge` trait over
  `zip_net::ice::IceNetwork`. One bridge belongs to one realm; the page pump
  drains its events one per step. It owns no public API and never crosses
  `zip-ffi`. The agent limits (IPv4 loopback host candidate only, no
  STUN/TURN gathering, no retransmission) are recorded in `zip-net/AGENTS.md`
  and `docs/conformance/gaps.md`.

## Script modules

Page scripts live in `zip-js`, one module per page API area. See
`zip-js/AGENTS.md`.

## Performance and memory

Pages dominate RAM. Keep the event queue, session history, blob store, frame
list, closed-page list and resource caches at their documented bounds. Avoid
copying documents, styles, layout trees or rendered frames across the public
API; worker threads must release request and response buffers promptly. Measure
a navigation, rendering or page-lifecycle change before and after it and report
time and memory.

## Dependencies

`zip-base`, `zip-dom`, `zip-js`, `zip-layout`, `zip-net` and `zip-paint`.
`zip-js` owns the V8 realm and the DOM bindings, so the engine talks to it only
through `ScriptRealm`, `ScriptHost` and `ScriptError`. `zip-layout` supplies the
block boxes of `Page::render`, and `zip-paint` turns them into an image; the
types of both stay private. Never depend on `zip-ffi`, `zip-cli` or shell code.

## Tests: level 3 only

```sh
cargo test -p zip-engine
cargo clippy -p zip-engine --all-targets -- -D warnings
```

`cargo test` runs no Rust test: this crate has no unit or integration test
file. Its conformance comes from the WPT `dom/` cases through
`zip-wpt-harness`, and `docs/conformance/README.md` records what runs.

Track passed, failed, skipped and timed-out tests separately; never count a
skipped or unexecuted test as passed. Run the smallest affected harness case
first, then the related `dom/` or `fetch/` regression subset; full WPT runs
stay in CI/nightly. Do not change a harness time limit without a measured
baseline.
