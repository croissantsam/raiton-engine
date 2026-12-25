# The service-workers work plan

This plan brings the `service-workers/` area from its recorded baseline to 100 %
of the in-scope files, one behavior at a time, driven by its WPT cases. The test
rules stay in §16 ([`07-testing.md`](../07-testing.md)): the suite is the test, no
upstream case changes, and every count comes from a run. The engine boundary
stays in [`03-architecture.md`](../03-architecture.md): service workers are engine
and realm state, the shell sees nothing new, and no `zip-ffi` surface is needed.

## Where service-workers stands

At pin `3d7a5a5ccb0373abe7072dab20be08072ac99753`:

- `service-workers/` holds 278 in-scope test files. Phase 0 replaced the stale
  baseline with a real run: **1 pass, 276 fail, 1 skip** (the one pass is
  `data-iframe.html`; the one skip is `svg-target-reftest.https.html`). The
  expectation file now lists only files the harness discovers, plus the
  support resources it records.
- Phase 1 is partly landed.   `zip-js/src/sw/` installs
  the shared per-page cache store and the `CacheStorage`/`Cache` API in the
  page, frame and worker realms; `net.js` exposes the private
  `__zipNetBridge` view. Twelve `cache-storage/` files pass whole, including
  `cache-storage`, `cache-add`, `cache-put`, `cache-delete`, `cache-keys`,
  `cache-match`, `cache-matchAll`, `cache-storage-match`,
  `cache-storage-keys`, `common`, `cache-api-nested-worker` and
  `sandboxed-iframes`. The remaining cache files depend on service worker
  registration (`credentials`, `cache-keys-attributes-for-service-worker`),
  storage buckets, partitioning or abort streaming.
- There is **no service worker lifecycle yet**. `navigator.serviceWorker`,
  `ServiceWorkerRegistration`, `ServiceWorker`, the worker global scope,
  `Clients`, `navigationPreload` and `FetchEvent` do not exist. A probe
  (`--filter registration-basic --details`) still fails at once with
  `TypeError: Cannot read properties of undefined (reading 'register')`.
  `zip-js/src/worker/` runs only dedicated `Worker` scripts in a second V8
  context; it is the starting point, not the feature.
- The harness already has the pieces the area needs: HTTPS origin for
  `.https.` files, `.sub.` `{{...}}` substitution in `http/mod.rs`, subdomain
  hosts mapped to loopback, a frame loader that fetches frames over the page
  network, and the worker script loader. It does **not** yet import test
  results from a worker global (`fetch_tests_from_worker` in
  `resources/testharness.js` calls a port the harness does not provide), and
  it skips `.any.js` files whose `META: global=` is only `serviceworker`.

The tree in scope, counted from the expectation file outside `resources/`:

| Files | Part | What it covers |
|---:|---|---|
| 16 | `cache-storage/` | `caches` and `Cache` API in window and workers: open, keys, add/addAll, put, delete, match/matchAll, query options, abort, clones, Vary, buckets, credentials, cross-partition |
| 246 | `service-worker/` core | registration, update, install/activate lifecycle, state transitions, `ServiceWorkerGlobalScope`, `clients`, `WindowClient`, `postMessage`, fetch interception, claim, `importScripts`, `Service-Worker-Allowed`, redirects, taint, timing, message ports |
| 15 | static routing | `addRoutes()` / `static-router-*` declarations and the router match rules |
| 12 | `ServiceWorkerGlobalScope/` | global scope attributes, events, `close`, `extendable-message-event*`, `unregister`, `update` |
| 11 | `navigation-preload/` | `NavigationPreloadManager` enable/disable/setHeaderValue, preload responses and timing |
| 4 | `multi-globals/` | current/incumbent/relevant realm and URL parsing inside a worker |
| 4 | `tentative/` | partitioned registrations, cookies, `getRegistrations`, `matchAll` |
| 1 | `idlharness.https.any.js` | WebIDL surface of every service worker interface |

Five `.any.js` files (`ServiceWorkerGlobalScope/fetch-on-the-right-interface`,
`global-serviceworker`, `historical`, `no-dynamic-import`, `no-dynamic-import-in-module`)
declare `META: global=serviceworker` only. Two in-scope files
(`resource-timing.sub.https.html`, `windowclient-ancestorOrigins.sub.https.html`)
use `.sub.` templates; the harness already substitutes those, but the
`.sub` document path must be confirmed in phase 0.

What the cases depend on in the page that exists or is missing:

- Existing: `fetch`, `XMLHttpRequest`, `URL`, `Event`/`EventTarget`,
  `MessageChannel`/`MessagePort`, `postMessage` basics, dedicated `Worker`,
  `iframe` documents, `document.cookie`, timers, `Response`/`Request` basics
  for `fetch`.
- Missing on the page side: `BroadcastChannel` (a few messaging files),
  `performance` resource timing entries (timing files), storage buckets and
  storage partitioning (`cache-storage-buckets`, `partitioned-*`),
  WebSocket (`websocket*.https.html`), canvas/image taint checks,
  `WindowClient.navigate/focus` semantics. Each is recorded as a named
  dependency until its own step.

## Continue here (as of 2026-12-22)

The plan below stays the source for the phases and their gates. Work resumes in
this order:

1. **Protect the tree.** The working tree has uncommitted changes from the
   `fetch/` and `zip-net` work. Do not reset or overwrite them; keep service
   worker edits in `zip-js/src/sw/`, `zip-js/src/worker/`, `zip-engine/` and the
   harness files the gate needs, and commit only those.
2. **Close Phase 1.** `cache-abort` now passes whole (9 tests). The cause was
   in the harness: a page timer over 10 ms did not fire while a request was on
   the wire, so the 250 ms abort ran only after the slow response closed.
   Timers up to one second now fire while a request streams. The
   `cache-storage` slice has 13 files passing whole; the four left
   (`credentials`, `cache-keys-attributes-for-service-worker`,
   `cache-storage-buckets`, `cross-partition`) wait for registration, storage
   buckets or partitioning and stay named fail lines until then. The in-scope
   row stays 3 pass / 274 fail / 1 skip because the cache tests are `.any.js`
   files outside the file score.
3. **Finish the Phase 0 harness gaps with the worker global.** Add the
   worker-only `.any.js` wrapper (`META: global=serviceworker` and
   `serviceworker-module`) and `fetch_tests_from_worker` result import once
   the Phase 2 worker global exists; until then those files stay `skip` lines
   with the reason. Confirm `.sub.https.html` discovery and the slowest files.
4. **Phase 2 has started: IDL surface and basic registration.**
   `idlharness.https.any.js` now passes whole (175/175). The new
   `zip-js/src/sw/js/10-container.ts` adds `ServiceWorker`,
   `ServiceWorkerRegistration`, `ServiceWorkerContainer`,
   `NavigationPreloadManager`, `Navigator`/`WorkerNavigator.serviceWorker`,
   and fixes the Cache Storage property descriptors and method lengths.
   `zip-js/src/sw/js/20-global.ts` installs `ServiceWorkerGlobalScope` in a
   service worker realm, and `worker/install.rs` spawns that realm from the
   worker loader. Whole-file passes from focused runs: `registration-basic`,
   `registration-scope`, `registration-mime-types` (37/39 tests),
   `installing`, `waiting` and `active`. `registration-mime-types` now passes
   whole (39/39): a service worker whose initial evaluation throws makes
   `register()` reject with `TypeError`, while a load or MIME failure rejects
   with `SecurityError`. `navigator.serviceWorker` is omitted in insecure or
   opaque-origin documents such as `data:` iframes. All those pass lines are
   removed from `wpt.service-workers.expectations`.
   The registration record and lifecycle currently live in the page realm's
   JS (`10-container.ts`), not in an engine `ServiceWorkerHost`; move them to
   `zip-engine` in Phase 3, and share them across frames and workers (needed
   by `ready.https.window.js`, `clients.claim`, fetch interception and
   `unregister`). Module script registration (`type: 'module'`) and
   `skipWaiting` are not implemented yet.
5. **Full run after the IDL and registration slice.** `service-workers` has
   311 files: 46 pass, 250 fail and 15 skip; 2,024 tests: 717 pass, 626 fail
   and 681 timed out. In scope (278 files): 34 pass, 243 fail and 1 skip
   (12.3 %). `zip-conformance compare --complete` matches 265 expected
   outcomes. The `conformance/README.md` row and the expectation file come
   from this run.
6. **Next gates.** `activation` needs controlled clients and controller
   changes. `skip-waiting*` and `ready.https.window.js` need the registration
   state shared across frames (`zip-engine` host), `postMessage` and
   `skipWaiting`. `ServiceWorkerGlobalScope/unregister` and other worker
   globals need worker-side messaging and lifecycle. Continue Phases 3 to 6
   in order once the host state moves to `zip-engine`.

## Decisions, before any code

1. **No brick.** Service workers need a page, a network and storage, and the
   suite drives them through page scripts. The work stays in `zip-js`,
   `zip-engine`, `zip-net` (client only) and `zip-wpt-harness`, not in
   `third-party/`.

2. **One storage authority per page, in `zip-engine`.** Registrations, the
   current/installing/waiting/active worker records, the cache store, the
   client table and the message queues live in a `ServiceWorkerHost` owned by
   the `Page` (or by the harness job that shares the page). It is keyed by
   origin, and by top-level site for partitioned tests. It is dropped with the
   page so parallel harness files cannot share state and cleanup does not
   depend on a test's `add_cleanup`. `zip-js` holds only object wrappers and
   calls the host through one binding module, like the network binding.

3. **A service worker is a V8 context in the page isolate, like a dedicated
   worker.** Extend the `zip-js/src/worker/` pattern: a separate global with
   no DOM, its own `self`, the shared worker script loader for the script and
   `importScripts`, timers delegated to the page pump, and request routing
   back to the worker context. The host starts and stops worker contexts, and
   dispatches lifecycle and fetch events into them. No second JS engine and no
   thread per worker; events settle on the existing job pump.

4. **The lifecycle state machine is Rust, the binding is thin.** The host owns
   registration matching (longest scope wins), installing → installed/waiting
   → activating → activated → redundant, the update/byte-check algorithm,
   `skipWaiting`, `clients.claim`, `Service-Worker-Allowed`, MIME type checks
   and `updateViaCache`. JS reads state through wrapper attributes and
   `<interface>Event` objects and returns promises that the host resolves.
   Never mirror the state machine in JS.

5. **Interception sits in the engine request path, before the HTTP client.**
   Every request a page or worker starts — frame navigation, `fetch`, XHR,
   script, stylesheet, image, worker script — asks the host for a controller
   for its URL first. If an active worker matches and the request is not
   bypassed (the worker script itself, `importScripts`, `serviceWorker.register`,
   cross-origin without a `Service-Worker` goal check), the host creates a
   `FetchEvent` with the request and lets the worker `respondWith`; no
   `respondWith` falls through to `HttpNetwork`. Navigation preload and static
   routing hook the same decision point, not separate paths. `zip-net` stays a
   plain HTTP client; it learns nothing about service workers.

6. **Tests run over the real HTTPS origin.** Service workers are secure-context
   only. The harness already serves `.https.` documents over the HTTPS listener
   with a trusted test root; do not add a harness-only shortcut that fakes
   `navigator.serviceWorker` for HTTP or injects worker state directly into the
   page. A behavior that works only through an injection is not done.

7. **A pass must mean something.** No stub that resolves promises with empty
   objects, and no skip line without a reason. Each phase is gated by a filtered
   run of the files it owns, before and after, and every remaining fail or skip
   line names the missing behavior or owning area.

## Phase 0: a fresh baseline and the harness bookkeeping

**State:** baseline done; the worker result import and the worker-only
`.any.js` wrapper wait for the worker global scope of phase 2.

No service worker behavior yet. Record the truth and close the two harness gaps
that would otherwise make whole files skip.

- Run `tests/tools/baseline-areas.sh service-workers` with `FORCE=1` (or the
  equivalent two commands), record the wall time, and replace
  `tests/zip-expectations/wpt.service-workers.expectations` with the real
  result. The stale 275 `skip` lines with `0 tests` disappear or get real
  counts. Update the `service-workers/` row and totals in
  [`conformance/README.md`](../conformance/README.md) from that run.
- Check discovery of `.sub.https.html` and of the 5 worker-only `.any.js` files.
  `.sub` documents must load with substituted URLs; a worker-only `.any.js`
  must run in a `ServiceWorkerGlobalScope` wrapper (the WPT server builds the
  `serviceworker` variant for it), not be skipped as "runs only in a worker".
- Add worker test result import to the harness: `fetch_tests_from_worker(worker)`
  in `testharness.js` sends tests over a `MessagePort` from the worker global.
  Make the harness collect those results into the document report, so
  `service_worker_test()` files count their tests instead of reporting zero.
  Until the worker global exists, these files stay a named fail line, not a
  skip.
- Confirm the per-file timeout is enough for the large registration/update
  files and record the slowest files. Keep `--filter` slices for iteration.
- Make every skip line carry a concrete reason and owner, and keep support
  files outside `resources/` (e.g. `common.https.window.js` if it is support)
  classified so expectation and record agree on 278 in-scope files.

Gate: `zip-conformance compare --complete` is green on the fresh baseline,
`cargo run -p zip-conformance -- check` passes, and the two fast suites
(`url/`, html5lib) stay green.

## Phase 1: Cache Storage (`caches` and `Cache`)

**State:** in progress. The store, the classes and the window/worker API are
landed and 12 files pass whole (the sandbox origin check is also in). Left:
abort during a streaming body, partitioned stores, storage buckets, and the
two files that need service worker registration.

The 16 `cache-storage/` files use only page APIs and a store, so they pass
before any service worker lifecycle exists. This also builds the storage layer
the fetch phases need.

- `ServiceWorkerHost` cache store: origin-scoped named caches, ordered entries,
  each entry a request (method, URL, headers, body) and a stored response
  (status, status text, headers, body bytes, type). Drop or keep per page; the
  tests manage their own names.
- `CacheStorage` (`caches` on window and worker globals): `open`, `has`,
  `delete`, `keys`, `match`; `Cache`: `match`, `matchAll`, `add`, `addAll`,
  `put`, `delete`, `keys`. Methods return promises in the calling realm and
  reject with `TypeError`/`QuotaExceededError` as the spec says.
- `QueryOptions`: `ignoreSearch`, `ignoreMethod`, `ignoreVary`; Vary header
  matching; URL normalization; `Request`/`Response` clones and body streaming
  or buffering; abort signals during `add`/`put`; `addAll` atomic failure.
- Batch operations and the request/response clone rules (`cache-put`,
  `cache-add`), `cache-abort`, `cache-match`/`cache-matchAll` query options,
  `cache-keys`, `cache-keys-attributes-for-service-worker`.
- Dependencies that get their own named lines if not ready: nested dedicated
  workers (`cache-api-nested-worker` uses the existing worker runtime),
  `cache-storage-buckets` (storage bucket API), `cross-partition` and
  `credentials` (partitioned storage and credential inclusion), sandboxed
  iframes.

Gate, before and after, per file or family:
`--filter cache-storage/cache-storage.https.any.js`, `cache-add`, `cache-put`,
`cache-delete`, `cache-keys`, `cache-match`, `cache-matchAll`, `cache-abort`,
`cache-storage-match`, `cache-storage-keys`, `cache-api-nested-worker`.
Do not count a file whose tests fail before reaching the cache logic; name the
missing page API in its expectation line.

## Phase 2: interfaces, registration and the worker global

The first service worker exists here: a page can register a script, the script
runs in a worker global, and its lifecycle events fire.

- **IDL surface (`zip-js`):** `ServiceWorkerContainer`,
  `ServiceWorkerRegistration`, `ServiceWorker`, `ServiceWorkerGlobalScope`,
  `ServiceWorkerClient`/`WindowClient`/`Clients` (minimal, expanded in phase 3),
  `CacheStorage`/`Cache` (phase 1), `NavigationPreloadManager` (stub interface
  for IDL, behavior in phase 5), `ExtendableEvent`, `FetchEvent`,
  `ExtendableMessageEvent`, `Client`, `WindowClient`, `ServiceWorkerMessageEvent`
  where the IDL lists it. Correct prototypes, constructor illegal-constructor
  behavior, constants (`ServiceWorkerState`, `ServiceWorkerUpdateViaCache`,
  `RequestDestination` values used), and `idlharness.https.any.js` gate.
- **`navigator.serviceWorker` (`zip-js`):** one container per window and per
  worker global; `register`, `unregister`, `getRegistration`,
  `getRegistrations`, `ready`, `controller`, `startMessages`, `updatefound`,
  `controllerchange`, `message`. Promise realm identity and identity of `ready`
  across accesses (`ready.https.window.js`).
- **Worker registration (`zip-engine` host + `zip-js`):** `register(scriptURL,
  {scope, type, updateViaCache})` resolves the scope (default script directory,
  fragments stripped), checks same-origin and secure context, fetches the
  script through the worker loader, checks the MIME type, and starts the
  installing worker; `Service-Worker-Allowed` widens the max scope; `update`,
  `unregister`, `getRegistration`, `getRegistrations`; longest-scope match.
- **Worker global (`zip-js`):** the `ServiceWorkerGlobalScope` realm with
  `self`, `registration`, `clients` stub, `caches`, `skipWaiting`, `fetch`,
  `importScripts` (worker loader, MIME check, nested import checks), timers,
  `postMessage` to clients, `oninstall`/`onactivate`/`onmessage`/`onfetch`
  handler properties and `addEventListener`. The host dispatches `install`
  with `ExtendableEvent.waitUntil` and tracks pending work before moving to
  installed; dispatch `activate` similarly; support `skipWaiting` during
  waiting.
- **Lifecycle state machine:** registration's installing/waiting/active slots,
  state transitions and `statechange` events, `updatefound`, byte-for-byte
  update check, `updateViaCache` modes, update on navigation (`update.https*`,
  `update-result`, `update-registration-with-type`, `multiple-update`,
  `multiple-register`, `registration-*`, `installing`, `active`, `waiting`,
  `activation*`, `activate-event-after-install-state-change`, `ready`,
  `ServiceWorkerGlobalScope/*`, `global-serviceworker`, `historical`,
  `interface-requirements-sw`, `rejections`, `registration-end-to-end`,
  `no-dynamic-import*`, `immutable-prototype-serviceworker`,
  `mime-sniffing`, `invalid-blobtype`).

Gate, before and after: `idlharness`, `registration-basic`, `registration-scope`,
`registration-script`, `registration-service-worker-attributes`, `ready`,
`installing`, `active`, `waiting`, `activation`, `multiple-register`,
`ServiceWorkerGlobalScope/unregister`, `ServiceWorkerGlobalScope/registration-attribute`,
`global-serviceworker`, `historical`.

## Phase 3: clients, control and messaging

- **Client table (`zip-engine` host):** every top-level document, iframe
  document and dedicated worker that can be controlled has a client record:
  id (stable per document, `resultingClientId` on navigation), URL, creation
  URL, frame type, `ancestorOrigins`, type (`window`/`worker`), and the
  controller worker. `windowclient-ancestorOrigins.sub.https.html` and
  `client-url-creation-url` gate the fields.
- **`Clients` (`zip-js`):** `get(id)`, `matchAll(options)`
  (`includeUncontrolled`, `type`), `openWindow(url)`, `claim()`;
  `WindowClient` `focus`, `navigate`, `url`, `id`, `frameType`,
  `ancestorOrigins`, `visibilityState`, `focused`. Claims act on the host's
  controller map for matching clients and fire `controllerchange`.
- **Messaging:** `ServiceWorker.postMessage`, `Client.postMessage` and
  `ServiceWorkerGlobalScope` `message` events with `ExtendableMessageEvent`,
  `ports` and transfer lists; `MessageChannel`/`MessagePort` transfer in both
  directions; queued messages before activation
  (`postmessage-to-client-message-queue`, `enable-client-message-queue`);
  `startMessages` and the message event queue on the container. Add
  `BroadcastChannel` only if a gated file names it.
- **Control without fetch:** `controller-on-load`, `controller-on-reload`,
  `controller-on-disconnect`, `claim-*` (the claim files also need phase 4
  interception), `controlled-iframe-postMessage`,
  `controlled-dedicatedworker-postMessage`, `focus`, `client-id`.

Gate, before and after: `clients-matchall`, `clients-get`, `clients-matchall-order`,
`clients-matchall-client-types`, `clients-get-client-types`, `client-id`,
`client-url-creation-url`, `windowclient-ancestorOrigins`,
`controller-on-load`, `controller-on-reload`, `postmessage`,
`ServiceWorkerGlobalScope/postmessage`, `ServiceWorkerGlobalScope/message-event-ports`,
`extendable-message-event*`, `messageport-transfer-crash`.

## Phase 4: fetch interception, controller and responses

This phase makes the worker control requests; it unlocks the largest block of
the area (`fetch-event*`, `fetch-request*`, `fetch-response*`, `claim-*`,
`worker-interception*`, `navigation-preload` behavior).

- **Controller selection and routing:** the host decides for each request
  whether a document is controlled (by the active worker matched to its URL at
  creation time, unless a `Service-Worker` response header or registration
  changed it) and which worker handles it. Requests from a controlled client
  go to its controller; requests from an uncontrolled client bypass the
  worker. Bypass the worker's own script and `importScripts` where the spec
  says so.
- **`FetchEvent` path:** create the `Request` with method, URL, headers, body,
  mode, credentials, redirect, integrity, destination and referrer; dispatch
  `fetch` to the worker global; `respondWith` accepts a `Response` or promise
  and marks the event handled; `waitUntil` extends the event lifetime; an
  unhandled event falls through to `HttpNetwork`; an invalid or throwing
  response becomes a network error; `respondWith` after the event ends throws.
  Streams, partial bodies and chunked responses in the response body.
- **Response semantics:** redirects from `respondWith` (`Response.redirect`),
  `opaqueredirect`/`opaque`/`error` types, CORS checks for cross-origin
  requests, header visibility, taint rules (`fetch-response-taint`,
  `fetch-header-visibility`, `fetch-cors-*`), `fetch-request-body-cancel`,
  `fetch-with-body`, `xhr-content-length`, `fetch-request-xhr-sync*`,
  `fetch-error`, `fetch-event-throws-after-respond-with`.
- **Coverage across request types:** frame navigation (`fetch-frame-resource`,
  `client-navigate`, `navigate-window`, `navigation-headers`), subresources
  (script, CSS, images, `embed`/`object` not intercepted), XHR and fetch from
  page, frames and dedicated workers (`worker-interception`,
  `nested-blob-url-workers`, `dedicated-worker-service-worker-interception`).
  Each request type gets a focused file in the gate; a gap that remains is a
  named expectation line, not a timeout.
- **Claim and controller events:** `claim-fetch`, `claim-using-registration`,
  `claim-not-using-registration`, `claim-affect-other-registration`,
  `claim-with-redirect`, `claim-worker-fetch`, `claim-shared-worker-fetch`
  (shared worker is a dependency line if the API is missing).
- **Navigation preload:** `NavigationPreloadManager` `enable`/`disable`,
  `setHeaderValue`, `getState`, `Service-Worker-Navigation-Preload` header on
  the preload request, the preload response in `FetchEvent.preloadResponse`,
  and the navigation-preload directory (`get-state`, `navigationPreload`,
  `request-headers`, `redirect`, `content-encoding`, `chunked-encoding`,
  `broken-chunked-encoding`, `empty-preload-response-body`, `samesite-*`,
  `resource-timing` if that runner supports it).
- **Origins and redirects:** `Service-Worker-Allowed-header`,
  `redirected-response`, `navigation-redirect*`, `http-to-https-redirect-and-register`,
  `fetch-event-referrer-policy`, `intercepted-referrer`, `referer`,
  `referrer-policy-header`, `service-worker/referrer-toplevel-script-fetch`,
  `opaque-script`, `opaque-response-preloaded`.

Gate, before and after, directory by directory: `fetch-event`, `fetch-request`,
`fetch-response`, `claim-`, `controller-with-no-fetch-event-handler`,
`worker-interception`, `fetch-header-visibility`, `navigation-redirect`,
`navigation-preload`. Run the Cache Storage gate too, since `respondWith` and
stored responses share the body types.

## Phase 5: static routing, partitions and the remaining page dependencies

- **Static routing (`add-routes` and 15 `static-router-*` files):** the
  `addRoutes` rules installed during `install`, rule matching (URL pattern,
  condition method/header/destination, source), `Router`/`ServiceWorkerRouting`
  resolution order relative to `fetch`, `no-fetch-handler` and race cases,
  matching on main resource and subresources, multiple caches and multiple
  registrations, cross-origin navigation. Gate with the `static-router` filter
  and `add-routes.https.html`.
- **Partitions and buckets:** partitioned registrations, `clients.matchAll`,
  `getRegistrations`, cookies and `claim` (`partitioned-*`, `tentative/`),
  storage buckets for `cache-storage-buckets`, credential inclusion. The host
  key must include top-level site for these; do not fake a partition flag in
  the test.
- **Remaining global-scope and integration files:** `data-iframe`,
  `about-blank-replacement` and `about-blank-replacement-*`,
  `about:blank`/`srcdoc`/`data` frames, `register-closed-window`,
  `register-wait-forever-in-install-worker`, `registering-document-gone-*`,
  `detached-context`, `detached-register-crash`, `data-transfer-files`,
  `local-url-inherit-controller`, `update-on-navigation`, `fetch-canvas-tainting*`,
  `multipart-image`, `webvtt-cross-origin`, `xsl-base-url`,
  `css-sw-same-origin-substitution`, `performance-timeline`,
  `resource-timing*`, `navigation-timing*`.
- **Named page dependencies:** `WebSocket` for `websocket*.https.html`,
  `performance` resource timing entries for timing files, `BroadcastChannel`
  for `registering-document-gone-broadcastchannel`,
  `indexeddb` only if its file stays in scope, canvas/image tainting for
  `fetch-canvas-tainting*`. Implement each only up to what the gated case
  checks, or leave the file as a fail line naming the missing API.

Gate: `--filter static-router`, `--filter navigation-preload`,
`--filter partitioned`, the `multi-globals/` directory, and each named
dependency file before and after its supporting change.

## Phase 6: convergence to 100 %

- Run each `service-workers/` scope with `tests/tools/run-subdir.sh SCOPE` and
  compare each alone with `--scope --complete`; take counts from those scope
  runs, remove every passing line from `wpt.service-workers.expectations`, and
  keep only lines whose reason names a concrete missing behavior. The target is no `fail` and no `skip` line for
  `service-workers/` in scope.
- Update the `service-workers/` row and the totals in
  [`conformance/README.md`](../conformance/README.md) from the final runs; name the
  expectation file and the command. Update the root `AGENTS.md` if a new
  invariant (service worker host per page, storage isolation, interception
  point) belongs there, and the touched crate `AGENTS.md` files.
- Run the workspace checks and the fast suites; confirm no `tests/wpt` file was
  edited.

## Work order

| Step | Gate (run before and after) | Result |
|---|---|---|
| 0. Fresh baseline, harness | `service-workers/` scope run, scoped compare | real counts, worker test result import, `.sub` and worker-only `.any.js` classified |
| 1. Cache Storage | `--filter cache-storage` per family | `caches`/`Cache` pass in window and worker; store exists |
| 2. IDL, registration, lifecycle | idlharness, registration/ready/update/global scope files | worker registers, installs, activates, updates, unregisters |
| 3. Clients and messaging | clients-*, postmessage*, controller-on-* | client table, claims, ports and messages work |
| 4. Fetch interception | fetch-event*, fetch-request*, claim-*, navigation-preload | controlled requests are answered by the worker |
| 5. Static routing and tail | static-router, partitioned, remaining files | every file passes or names its missing API |
| 6. Convergence | scope runs, record | 278 of 278 pass, 100 % |

Every step keeps the same ritual: the filtered run before the change is the
failing test (§16), then the touched crate's checks (`cargo fmt --check`,
`cargo clippy -p <crate> --all-targets -- -D warnings`, `cargo test` for the
touched crate), a filtered run after, and the expectation file, the record and
the touched `AGENTS.md` updated in the same change. The two fast suites
(`url/`, html5lib) stay green before every commit.

## Risks

- **State leaks between files.** Registrations, caches and clients persist by
  origin in a browser. In the harness, parallel files share the server and the
  same loopback origins, so a global store would make one file's worker control
  another file's page. Keep the host per page/job, and gate with parallel runs
  (`--jobs`) as well as sequential ones.
- **Async hops vs the compressed clock.** Service worker lifecycle adds
  promise and event hops, and many tests wait with `step_timeout` or
  `wait_for_state`. The harness's timer compression and file timeout can turn
  a slow-but-correct worker into a timeout; measure the slow files and keep
  the pump draining host tasks before timers fire.
- **Fetch interception is cross-cutting.** Every request path in
  `zip-engine`/`zip-js` must reach one decision point, and navigation needs the
  frame loader to carry the controlled response. A path that skips the
  interceptor looks like a worker bug. Gate each request type separately.
- **Navigation and document replacement.** `client-navigate`, `navigate-window`
  and `fetch-request-*` need real frame/top-level navigation with the new
  document controlled by the worker and client IDs preserved. The harness has
  a frame loader; top-level navigation may need harness support.
- **Worker-only variants.** Five `.any.js` files and the 15 files using
  `service_worker_test()` report through a worker global. Without result
  import they read `0 tests` or fail as unreachable even when the worker
  behavior is right. Finish the harness import in phase 0 and test it on one
  file before judging worker failures.
- **Response/body semantics are deep.** `Request`/`Response` clones, streams,
  abort, opaque and CORS responses, redirects and Vary matching drive many of
  the cache and fetch files. Implement them once in the shared body layer and
  check both `cache-storage` and `fetch-*` gates when that layer changes.
- **Out-of-scope dependencies can swallow the phase.** Storage buckets,
  partitioned cookies, WebSocket, resource timing, canvas taint and shared
  workers each belong to another area. Bound each to the cases that ask for it
  and leave an honest fail line rather than widening the change.
- **The stale baseline hides both passes and failures.** Always regenerate
  before comparing a slice. A recorded skip with `0 tests` says nothing about
  current behavior, and `compare` tolerates unexpected passes.

## Done when

- 278 of 278 in-scope `service-workers/` files pass whole in `zip-wpt-harness`,
  and `wpt.service-workers.expectations` has no `fail` or `skip` line for the
  area.
- `zip-conformance compare --complete` is green, and the record's
  `service-workers/` row reads 278 pass, 0 fail, 0 skip, 0 remaining, with
  counts taken from the final runs.
- The root `AGENTS.md`, `docs/conformance/README.md` and the touched crate
  `AGENTS.md` files state the service worker invariants (host per page, storage
  isolation, worker realm, interception point) and the command.
- `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets -- -D
  warnings` and the fast suites pass, and no upstream case was edited.

## Not this plan

- Service workers in `zip-shell`, `zip-ffi` or a non-harness browser profile;
  persistence across browser sessions (the harness store is per page).
- Other areas that share helpers or dependencies: `workers/`, `cookies/`,
  `fetch/`, `resource-timing/`, `storage/`, `content-security-policy/` and
  `mixed-content/`.
- Writing a service worker brick; the feature needs a page, network and storage.
- Web push, notifications, periodic/background sync and PaymentRequest beyond
  the files that the pinned suite actually runs here; each stays a named line
  if a case reaches it.
