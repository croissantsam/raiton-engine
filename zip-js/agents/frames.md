# Frames, frame navigation and frame history — zip-js invariants

[Back to zip-js/AGENTS.md](../AGENTS.md)

- A frame document has its frame's window: `contentDocument.defaultView ===
  contentWindow`, `contentWindow.document === contentDocument` and
  `contentWindow.frameElement === frame`. It runs its `script` elements once
  when it is built, in tree order. A frame document gets a realm of its own:
  `open_frame_realm` builds a second V8 context over the same session, keyed by
  the document root in `FRAME_REALMS`, and `__zipOpenFrameRealm` and
  `__zipEvalInFrame` reach it. The page realm and its frame realms share one
  security token object, so each reads the nodes of the other; V8 compares
  tokens by identity, so a token per realm throws `TypeError: no access` on the
  first cross-realm read. `close_frame_realms` drops every frame realm with the
  page realm.

- An `iframe` builds its document on the first read of `contentDocument`, and
  fires one `load` per source on the element and on its window. The writes of
  `appendChild`, `insertBefore` and `replaceChild` are wrapped on
  `Element.prototype` and `Fragment.prototype`, not on `Node.prototype`,
  because `node::install_node_methods` runs after the modules and would replace
  a wrapper there. A write of `src` or `srcdoc` on an `iframe` starts its
  navigation, through the property, through `setAttribute` or through the HTML
  attribute reflection: the frame module wraps the attribute bridges
  `__zipAttributeSet`, `__zipAttributeSetNS`, `__zipAttributeSetNode` and
  `__zipAttributeRemove`, which are installed before it and read by the
  reflection module after it. `__zipNavigateFrame(name, url)` gives a new
  address to the `src` of a named frame, and the window of a frame answers
  `location` from the URL of its document. The window of a frame carries an own `opener` accessor
  that answers null; the first write replaces it with a data property, and the
  saved setter writes to the window it came from. A frame asks its host for the
  bytes of its `src` through
  `set_frame_loader` (`FrameLoader`): the engine never reads a file or a
  socket itself, and a host that gives `None` leaves the frame empty. A script
  of a frame whose `src` is a `data:` URL is decoded by the realm, and another
  parsed script source comes from the same loader. A `frame`, an `object`
  (`data`) and an `embed` (`src`) are frame contexts too; a `referrerpolicy`
  attribute on `object`, `embed` or `frame` is ignored and the document policy
  applies. A response `Refresh` field or a meta refresh schedules a navigation
  or reload with the document's referrer and policy. A script inserted into a
  connected tree asks `set_script_loader` (`ScriptLoader`, `ScriptSource`) for
  its text and response type, so the realm checks the MIME type. Removing a
  frame runs `pagehide` and `unload` in a queued task, and the active check of
  an event listener accepts a window while that unload runs, even though the
  frame has already left the document. A navigation marks the old frame
  window inactive, and the network drops its late responses without an XHR
  event. History entries of a frame keep a snapshot of its referrer policy and
  `srcdoc` source, and entries of `about:blank` or `about:srcdoc` survive the
  origin filter of an imported history.

- A `<fencedframe>` is a frame element that loads the URL held by its
  `config` (`zip-js/src/fenced_frame.ts`, `zip-js/src/fenced_frame.rs`):
  `FencedFrameConfig(url)`
  accepts a same-origin `http(s)` URL and the element keeps it, `config =
  null` navigates to `about:blank`, and `contentWindow`/`contentDocument`
  return `null` to the embedder. Its document runs in its own realm through
  the normal frame loader (the remote dispatcher works there) and only the
  harness `frameWindowFor` hook reaches its window for trusted actions. Each
  fenced frame starts its own activation tree (`activationTree` in the window
  state: `isActive`, `hasBeenActive`); an ordinary frame shares its parent's
  tree. `navigator.userActivation` reads the tree, and script focus or
  `window.focus()` crosses the fenced boundary only when the tree has
  transient activation and the fenced frame element already has the focus;
  crossing consumes the activation.

- `load` is never fired from inside another `load`: `frame` counts the handlers
  that are running (`FIRING`) and sends the next one to a microtask, so a test
  that sets the source of a second frame inside its handler sees the outer one
  finish first. Removing a frame from the document fires `pagehide` and
  `unload` on its window before the tree write disconnects it.

- A form target opened by `__zipOpenFormTarget` reuses or creates a proxy in
  the top `OPENED` list and remembers the referrer and policy of the
  submission; `WindowProxy` carries the same referrer and policy, and a named
  frame target navigates that frame. `frame/` sets the document referrer
  policy before `__zipNavigationImport`, so a history entry of `about:blank`
  keeps the inherited policy across a traversal.
- The scripts of a frame document run after the parse. While one of them runs,
  the document carries `__zipParsingScripts` so `document.write` inserts into
  the body instead of replacing the document and detaching the scripts that
  follow; after loading, a write replaces the document as before.
- A `srcdoc` or `about:blank` frame with a tuple origin uses the embedding
  page URL as the fallback referrer URL; a navigation of such a frame ignores
  an `about:` referrer URL and an opaque sandbox origin sends no referrer. A
  frame request for an `http:` URL upgrades to `https:` when the embedding
  document has a `Content-Security-Policy` meta or `__zipUpgradeInsecureRequests`
  for `upgrade-insecure-requests`; the referrer policy is applied after the
  upgrade so same-origin and cross-origin checks see the final URL.

