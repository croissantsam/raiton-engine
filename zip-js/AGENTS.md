# zip-js

## Responsibility

The JavaScript realm and the DOM bindings. It runs a page script in V8 over a
document that a host lends it, and gives the document back when the realm
closes. It must not know about browser contexts, pages, navigation, the C ABI,
CSS layout or the shell.

## Public API

- `ScriptRealm::open`, `ScriptRealm::open_with`, `ScriptRealm::eval`,
  `ScriptEvaluation`: one V8 realm that stays open across evaluations and
  reports one safe summary per evaluation. `open_with` takes a `RealmHost` with
  the host objects of the realm. Several realms can be open on one thread at a
  time; each keeps its own session, document and state.
- `PersistentRealm::open`, `PersistentRealm::eval`,
  `PersistentRealm::run_document_scripts`, `PersistentRealm::tick`,
  `PersistentRealm::close`: a page realm whose host keeps the document between
  calls. The realm lends the document for each call and gives it back, while
  its globals, listeners, timers and microtasks stay alive. `tick` runs
  finished network work, due timers (bounded by its budget) and their
  microtasks in one call. Page timers live in `src/timers.rs` and are installed
  in the page realm before the receiver guards, so `setTimeout`,
  `setInterval`, `clearTimeout`, `clearInterval`, `requestAnimationFrame` and
  `cancelAnimationFrame` work without a harness; frame realms of a persistent
  page install the same timers, each callback remembers its V8 context, and the
  WPT harness still replaces them with its compressed timer queue. The page
  input hooks (`__zipPagePointer`, `__zipPageKey`) dispatch trusted events and
  apply typing, focus and activation; a cross-document navigation calls
  `WindowHost::request_navigation`.
- `ScriptHost`: the document a realm runs over. The realm calls
  `take_document` when it opens and `restore_document` when it closes, so no
  DOM type crosses this interface.
- `ScriptOutcome`: the summary of one script run.
- `ScriptError`: a thrown or unparsable script, with its constructor name and
  message. A host turns it into a failure of its own type.
- `FrameLoader`, `FrameSource`, `RealmHost::frame_loader`: the host function that gives
  a frame the text of its `src`. `FrameSource` carries the text, content type,
  `Referrer-Policy` field, `Refresh` field (`refresh`), final URL and redirect
  chain of the response. Nothing here reads a file or a socket.
- `ScriptLoader`, `ScriptSource`, `RealmHost::script_loader`,
  `RealmHost::worker_script_loader`: the host function that gives an external
  script its text and response type. `worker_script_loader` gives a worker
  script and its `importScripts`
  their source. A `data:` worker script is decoded by this crate, and without a
  loader a worker uses the script loader. A `ScriptRequest` gives the `client`
  URL whose origin decides CORS and the `referrer` URL for the `Referer`
  field. A static module import of a worker uses the outside settings URL as
  its client and the importing module's URL as its referrer; a dynamic import
  uses the worker itself as its client. Nothing here reads a file or a socket.
- `Network`, `RealmHost::network`, `Request`, `Response`, `RequestId`, `NetError`: the
  transport under `fetch`. The host starts a request and reports its response;
  this crate owns the promise. Nothing here opens a socket. A `Request` carries
  the redirect mode, the referrer and its policy, the cache mode
  (`RequestCache`), the credentials mode (`CredentialsMode`) and the request
  mode (`RequestMode`); a `Response` carries its final URL, whether a redirect
  was followed, and the URL list of the chain. `Request::stream_progress` asks
  the host for the response pieces; `ResponsePart` and `Network::take_parts`
  carry them before the finished response, and a head piece carries whether the
  chain followed a redirect and its URL list. `Network::advance_time` lets a host
  move a virtual clock so a test can age a cached entry.
- `ScriptRealm::pump`: one step of the network side of the event loop. It
  drains the response pieces through `__zipNetPart` before the finished queue,
  which it settles through `__zipNetSettle`. A request remembers the realm root
  that started it, and a piece or a finished response is delivered in that
  realm, so a `fetch` of a frame resolves in the frame and not in the page.
- `CookieBridge`, `RealmHost::cookie_bridge`, `RealmHost::document_url`: the
  cookie store that `document.cookie` asks and the committed URL of the page.
  The jar stays in the host; this crate only declares the two calls.
- `IceBridge`, `RealmHost::ice_bridge`, `IceCandidate`, `IceParameters`,
  `IceEvent`: the host side of `RTCIceTransport`. The host owns the UDP
  sockets and STUN checks; this crate owns the classes, candidate parsing,
  state checks and event dispatch, and opens no socket. `ScriptRealm::pump`
  drains the bridge events through `__zipIceEvent`. The details are in
  [`agents/webrtc.md`](agents/webrtc.md).
- A feature module installs through `install` and `install_document`. Those
  helpers stay `pub(crate)`, and a host uses only the items above.

## Invariants

The invariants live in topic files under [`agents/`](agents/). Read the file of
the area you change, and update only that file. The scripts modules and their
install order are in [`agents/script-modules.md`](agents/script-modules.md).

| Topic | File |
|---|---|
| Network, fetch, URLs and encodings | [`agents/net.md`](agents/net.md) |
| XMLHttpRequest | [`agents/xhr.md`](agents/xhr.md) |
| DOM core, nodes, queries and collections | [`agents/dom.md`](agents/dom.md) |
| Forms, controls and FormData | [`agents/forms.md`](agents/forms.md) |
| Ranges, Selection and moveBefore | [`agents/ranges.md`](agents/ranges.md) |
| Shadow trees and slots | [`agents/shadow.md`](agents/shadow.md) |
| Events and event dispatch | [`agents/events.md`](agents/events.md) |
| Frames, frame navigation and frame history | [`agents/frames.md`](agents/frames.md) |
| Window, history, cookies, storage and named access | [`agents/window.md`](agents/window.md) |
| Geometry, computed style, editing commands and canvas | [`agents/layout-api.md`](agents/layout-api.md) |
| Interfaces, namespaces and DOM mutation checks | [`agents/interfaces.md`](agents/interfaces.md) |
| Realm, document roots and ES modules | [`agents/realm-modules.md`](agents/realm-modules.md) |
| Web Audio | [`agents/audio.md`](agents/audio.md) |
| WebRTC ICE | [`agents/webrtc.md`](agents/webrtc.md) |
| Web Bluetooth | [`agents/bluetooth.md`](agents/bluetooth.md) |
| WebHID | [`agents/webhid.md`](agents/webhid.md) |
| Global Privacy Control | [`agents/gpc.md`](agents/gpc.md) |
| Device Posture | [`agents/device-posture.md`](agents/device-posture.md) |
| Captured Mouse Events | [`agents/captured-mouse.md`](agents/captured-mouse.md) |
| CSS integration | [`agents/style.md`](agents/style.md) |
| Script modules and install order | [`agents/script-modules.md`](agents/script-modules.md) |
| TypeScript fragments, build and typecheck | [`agents/typescript.md`](agents/typescript.md) |

## Performance and memory

The realm and its bindings are a hot path for most WPT cases. Keep lazy module
installation, per-realm module caches and the code cache bounded and reuse
them. Avoid copying DOM strings, buffers and binary data more than the binding
needs, and release per-realm state on close. Measure a binding, bundling or
loading change with the related WPT subset before and after it, and report time
and memory.

## Dependencies

`zip-dom`, `zip-style`, `zip-net`, `html5lib-parser` and `v8`. `zip-net` is
used only for the URL parser of `URL`: it is pure parsing, so it crosses no
I/O boundary and opens no socket. A page request still reaches the network
only through the `Network` trait that the engine implements, so this crate
owns no socket, no cache and no cookie. `zip-style` is used only
for the selector queries of the page scripts, so the DOM API and the cascade
share one matcher. V8 is a cross-platform C++ dependency and brings no platform
UI type. `html5lib-parser` is a brick of the project, so a parser change goes
into the brick and not into this crate. Never depend on `zip-engine`, `zip-ffi`,
`zip-cli` or shell code.

## Build

The JavaScript side lives in TypeScript under `src/**/*.ts`. The sources are
real ES modules with `import` and `export`. Each bundle in
`scripts/bundles.json` is one entry module (`entry`, for example
`src/observable/index.ts`) of one ES module graph. Rolldown emits one ES module
per chunk under `src/generated/esm/` and a generated Rust table
`src/generated/js_modules.rs`; `src/js_modules.rs` embeds the modules with
`include_str!` and loads them with `v8::Module`. Shared modules are emitted once
and cached per realm, so page scripts never see the module graph. Engine
modules share a private per-realm host object through the synthetic module
`zip:host` instead of `globalThis.__zip*`. Each Rust module runs its entry with
`js_modules::run(scope, out)`. Do not add new `globalThis.__zip*` bridges between
modules: use `zip:host` or import a shared module under `src/shared/` and
register a hook from the module that owns the state. Cross-realm window state
and the WPT harness bridge use `src/shared/window-state.ts`
(`Symbol.for('zip.window.state')` on each window) instead of string properties
on `globalThis`. The first compile of each embedded module creates a V8 code
cache, reused in process and stored on disk. Audio, XPath, canvas, Observable,
SVG geometry, SMIL, WebAssembly streaming, `navigator.mediaDevices`,
`XMLSerializer`, storage, crypto and service-worker caches install lazily on
first access in page, frame and worker realms. Worker realms use the same named
property template as the page, so a lazy global lookup works there too. See
[`agents/typescript.md`](agents/typescript.md). Typechecking uses `tsrs`, the
Rust port of TypeScript 7. The generated `.js` files are not committed:
`build.rs` runs `node scripts/build.mjs` before the crate compiles, so
`cargo build` regenerates them when a `.ts` source or a build script changes.
Node.js and `npm ci` in `zip-js/` are therefore required to build the crate.

No `.ts` file under `src/` or `scripts/` may exceed 1000 lines. `npm run size`
enforces the rule; files that were already larger are listed in
`scripts/file-size-baseline.json` and may not grow. Split a large area into
modules under its folder and import them from the area's `index.ts`.

After editing a `.ts` bundle, run the build, the lint and the typecheck:

```sh
cd zip-js
npm install      # once, installs tsrs and Oxc
npm run types    # once per clone or WebIDL change: write generated-types/
npm run build    # build the generated ES modules
npm run dev      # watch src/, WebIDL and generators; rebuild and refresh types
npm run check    # fails if a generated module file is missing or out of date
npm run lint     # lint every bundle with Oxc (correctness + perf, no any) and tsrs-lint
npm run format   # format src and scripts with Oxc (oxfmt)
npm run typecheck # semantic check of every bundle
npm run size     # fail when a TypeScript source exceeds 1000 lines
npm run verify   # run format:check, lint, typecheck, check and size in order
```

For an editor or language server, open `zip-js/tsconfig.json`. It includes the
source files and `generated-types/*.d.ts` (WebIDL browser types and `__zip*`
host bridges), so `tsrs --lsp` and other TypeScript servers see the same types
as `npm run typecheck`. `npm run build`, `lint`, `typecheck` and `dev`
regenerate `generated-types/` when it is missing or older than a `.ts` source, a
WPT `.idl` file or the generator; `build.rs` watches those inputs so
`cargo build` refreshes them too. `npm run types` forces a rewrite. The details and the rules for type-only fixes live in
[`agents/typescript.md`](agents/typescript.md). Do not edit a generated `.js`
file by hand. CI runs `npm ci`, `npm run build`, `npm run check`, `npm run
lint`, `npm run format:check` and `npm run typecheck` in `zip-js/` in the
`typescript` job of `.github/workflows/ci.yml`; the Rust jobs install Node
through `.github/actions/setup-node` before they build. Stage 1 runs the
`typescript` job on pull requests and manual runs. Pull requests and
`scopes=auto` then use `tests/tools/scope-map.json` to pick scopes from the
diff, for example `zip-js/src/worker*` selects the worker scopes. A manual
run can also list scopes:
`gh workflow run ci.yml --ref <branch> -f scopes="dom/nodes html/semantics"`.

## Tests: level 3 only

```sh
cargo fmt --check
cargo clippy -p zip-js --all-targets -- -D warnings
```

A host runs the behavior through `zip-wpt-harness`, which drives
`Page::open_script_realm` on the WPT `dom/` cases. This crate holds no test of
its own; `docs/conformance/README.md` records what runs.

Track passed, failed, skipped and timed-out tests separately; never consider a
skipped or unexecuted test as passed. Run the smallest affected WPT case first,
then the related `dom/` or `fetch/` regression subset; full runs stay in CI and
nightly. Do not change a harness time limit without measuring the current
baseline.
