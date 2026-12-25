# The push-api work plan

This plan brings the `push-api/` area from its recorded baseline to its final
state, one behavior at a time, driven by its WPT cases. The test rules stay in
§16 ([`07-testing.md`](../07-testing.md)): the suite is the test, no upstream
case changes, and every count comes from a run. The engine boundary stays in
[`03-architecture.md`](../03-architecture.md): push state, permissions and the
service worker event live inside the engine; the shell and `zip-ffi` see
nothing new.

## Where push-api stands

Taken from `target/wpt.push-api.results` and
`tests/zip-expectations/wpt.push-api.expectations` at pin
`3d7a5a5ccb0373abe7072dab20be08072ac99753` on 2026-12-22:

- The harness discovers **11 lines: 1 pass, 5 fail, 5 skip**. Only **2 of them
  are document tests** and count on the area page
  ([`conformance/push-api.md`](../conformance/push-api.md)): one pass
  (`window-pushManager-non-secure-context.http.html`), one fail
  (`permission.https.html`). The 9 `.any.js` and `.window.js` lines still gate
  `zip-conformance compare --complete`, so they are the real work.
- **No Push API exists.** There is no `PushManager`, `PushSubscription`,
  `PushSubscriptionOptions`, `PushMessageData`, `PushEvent` or
  `PushSubscriptionChangeEvent`; `Window` and `ServiceWorkerRegistration` have
  no `pushManager`; `ServiceWorkerGlobalScope` has no `onpush` or
  `onpushsubscriptionchange`. `idlharness.https.any.js` has 59 tests, 17 pass
  (interfaces of other areas), 42 fail.
- **No Permissions API and no Notification surface.**
  `navigator.permissions` and `PermissionStatus` do not exist anywhere in
  `zip-js`. `Notification` does not exist either. The shared helper
  `notifications/resources/helpers.js` `trySettingPermission()` calls
  `test_driver.set_permission({name: "notifications"}, state)` and then reads
  `Notification.permission`; both are missing, so every file that grants a
  permission through the helper throws before it reaches push code.
- **No test driver permission command.** The page driver and the frame driver
  in `zip-wpt-harness` fill cookies, `click`, `send_keys`, `bless` and
  `set_test_context` only. `set_permission` is missing, and
  `set_test_context(window.top)` is not filled in `testdriver.js`'s command
  object for the top document.
- **The crypto surface is too small for the tests.** `zip-js/src/crypto.ts`
  has only `crypto.subtle.digest` for SHA-256 and no `crypto.getRandomValues`.
  The push helpers (`resources/ece.js`, `resources/vapid.js`,
  `resources/helpers.js`) need `crypto.getRandomValues`, `crypto.subtle
  .generateKey`/`exportKey` for ECDH P-256, and `generateKey`/`sign` for ECDSA
  P-256 ("ES256"). `zip-net` already carries `rustls` with `aws-lc-rs`, which
  has the primitives; expose them through a `zip-js` host binding rather than
  writing another implementation in TypeScript.
- **Service workers are partial.** Registration, scope, installing, waiting,
  active, update, clients, `postMessage` and Cache Storage exist in
  `zip-js/src/sw/` (`10-container.ts`, `20-global.ts`). Fetch interception and
  push are not needed for this area except that the push endpoint request goes
  through the page network. Module workers
  (`new Worker(url, {type: "module"})` with top-level `await`) are needed by
  `worker-subscribe.https.window.js`.
- **Three harness skips hide real tests.**
  - The three `cross-origin-*.tentative.https.sub.window.js` files are skipped
    as `sub test included by another file`, but `discover.rs` applies that
    rule to every `.sub.window.js`. WPT treats every `.window.js` file as a
    test, with `.sub.` only enabling substitution (same finding as
    `storage-access-api-plan.md`).
  - `push-event.https.any.js` is skipped as `needs the WPT variant wrapper`
    because it declares `// META: variant=?includeAppServerKey=true` and
    `false`.
  - `window-pushManager.https.any.js` is skipped as `runs only in a worker`
    because `META: global=window-module` is not recognized as a window module
    global.
- **There is no push service.** `subscribe()` must return an HTTPS endpoint;
  `pushMessage()` in `resources/helpers.js` encrypts a message with RFC 8291
  (`aes128gcm`) and `fetch`es it to that endpoint; the service worker must
  then receive a `PushEvent` with the decrypted bytes. WPT assumes a browser
  test push service and forbids an external network; this plan gives the
  engine a per-page local push service endpoint.

The tree in scope:

| Files | Part | What it covers |
|---:|---|---|
| 1 | `permission.https.html` | the only failing document test: Permissions API `push` state, subscribe with grant, reject with deny |
| 1 | `idlharness.https.any.js` | full IDL surface of the push interfaces in window and service worker |
| 1 | `supported-encodings.https.any.js` | `PushManager.supportedContentEncodings` frozen, cached, includes `aes128gcm` |
| 1 | `subscribe-with-faulty-applicationServerKey.https.window.js` | empty string/buffer, invalid P-256 point, invalid base64url |
| 1 | `push-event.https.any.js` (2 variants) | push delivery, `PushEvent`, `PushMessageData`, decrypted payload, constructor name |
| 1 | `window-pushManager.https.any.js` | `window.pushManager` shares a subscription with the scope `/` worker, differs for another scope, message delivery |
| 1 | `worker-subscribe.https.window.js` | subscribe inside a module dedicated worker |
| 1 | `window-pushManager-non-secure-context.http.html` | already passes: `pushManager` absent in an insecure context |
| 3 | `cross-origin-*.tentative.https.sub.window.js` | nested first-party iframe and cross-origin service worker permission/subscription isolation |
| support | `resources/` | `ece.js`, `vapid.js`, `helpers.js`, `permission-helper.js`, `permission-worker.js`, `permission-sw.js`, `push-sw.js`, `noop-sw.js`, cross-origin frames |

What the cases depend on in the page that exists or is missing:

- Existing: service worker container/registration/lifecycle, `clients.matchAll`,
  `client.postMessage`, `fetch`, `URL`, `TextEncoder`/`TextDecoder`, `Blob`,
  `iframe`, HTTPS origin and `{{...}}` substitution in the harness.
- Missing for this area: `PushManager` and friends, `Window.pushManager`,
  `navigator.permissions`/`PermissionStatus`, `Notification.permission`,
  `crypto.getRandomValues` and the ECDH/ECDSA `crypto.subtle` operations,
  `test_driver.set_permission` and `set_test_context` on the top document,
  module workers, variant and `window-module` wrapper support, and the push
  service endpoint.

## Decisions, before any code

1. **No brick.** Push needs a secure page, a network request, a service worker
   realm and permission state. It stays in `zip-engine`, `zip-js` and
   `zip-wpt-harness`, never in `third-party/`.

2. **One push and permission store per page, in `zip-engine`.** The
   subscriptions (per registration scope and one for the window's
   `PushManager`), their key pairs, endpoint tokens, the permission store and
   the push endpoint routing live in the page host next to the service worker
   registry. It is keyed by origin and top-level site, shared by the page,
   its frames and its workers, and dropped with the page so parallel harness
   files never share a subscription. `zip-js` holds only object wrappers and
   calls the host through one binding module. Never mirror the subscription or
   permission state in JavaScript.

3. **A subscription is engine state; its keys never leave the engine as
   private material.** `subscribe()` generates a P-256 ECDH key pair and a
   16-byte auth secret in Rust, stores them with the subscription, and returns
   only the public key (`getKey("p256dh")`, 65-byte uncompressed point) and the
   auth secret (`getKey("auth")`) as `ArrayBuffer`s. `toJSON()` returns
   `endpoint`, `expirationTime` and base64url `keys.p256dh` / `keys.auth`.
   `endpoint` is an HTTPS URL with a unique token; a different scope gets a
   different endpoint.

4. **The push service is a per-page HTTPS endpoint inside the engine.** The
   subscription endpoint uses the page's HTTPS origin with a reserved path,
   e.g. `/__zip-push/<token>`. A `POST` to that path in the page request path
   is answered by the push service, not by the server: unknown token -> 404,
   missing `TTL` -> 400, valid token with `Content-Encoding: aes128gcm` ->
   decrypt with the stored private key and auth secret (RFC 8291: ECDH,
   HKDF-SHA256, AES-128-GCM) and dispatch a `PushEvent` to the owning worker's
   `ServiceWorkerGlobalScope`; an empty body -> `PushEvent` with `data: null`;
   other content encodings are rejected. The response is a plain 201. This is
   an engine test service, not a page-side hook: the only observable interface
   is the HTTPS endpoint URL, exactly as in a browser test environment. It is
   bound to the page that made the subscription and never reaches the network.

5. **Permissions are one explicit store.** `navigator.permissions.query({name:
   "push"})` returns a `PermissionStatus` with `name` and `state` (`prompt`
   default, `granted`, `denied`), and `Notification.permission` reads the same
   store for the `notifications` name (`default` for `prompt`). A `change`
   event fires when the state changes. `test_driver.set_permission` writes the
   store for the target context; the harness fills it, the realm does not fake
   it. `subscribe()` requires the `push` permission (or the notification
   permission set by the shared helper, whichever the case sets): `denied`
   rejects with `NotAllowedError`, `granted` proceeds. With no prompt UI in
   Zip, `prompt` also rejects with `NotAllowedError` unless a user gesture
   path is blessed; record that choice in the code and the expectation line if
   a case disagrees.

6. **Push IDL lives in the existing interfaces.** `PushManagerAttribute` is a
   mixin on `Window` and `ServiceWorkerRegistration` in a secure context; it
   must not appear in an insecure context (`window-pushManager-non-secure-
   context.http.html` stays green). `PushManager.supportedContentEncodings` is
   one cached frozen `FrozenArray` `["aes128gcm"]` per realm (SameObject).
   `PushSubscriptionOptions` and the JSON dictionary are plain WebIDL shapes;
   `getKey()` returns a fresh `ArrayBuffer` or `null` for an unknown name.
   `PushEvent` and `PushSubscriptionChangeEvent` extend `ExtendableEvent` and
   are constructible from the worker realm; `PushMessageData` methods
   (`arrayBuffer`, `blob`, `bytes`, `json`, `text`) read the decrypted bytes.

7. **Key validation follows the spec order that the tests assert.**
   `applicationServerKey`: a DOMString that is not valid base64url rejects
   with `InvalidCharacterError`; an empty `ArrayBuffer`/view or a decoded key
   that is not a valid uncompressed P-256 point rejects with
   `InvalidAccessError`. Permission and active worker checks may come before
   or after key validation, as the test comment notes; the gate grants
   permission and installs the active worker before checking keys.

8. **The harness stays honest.** Fix `META: global=window-module` to build a
   module script wrapper, add the WPT variant wrapper for script tests, run
   `.sub.window.js` files with `.sub.` substitution, fill
   `test_driver.set_permission` and `test_driver.set_test_context` in the page
   driver, and support module dedicated workers with top-level `await`. No
   test-only shortcut in the realm fakes a subscription, permission or push
   delivery.

## Phase 0: a fresh baseline and the harness gaps

No push behavior yet. Record the truth and make the skipped files runnable so
their failures are visible.

- Re-run `tests/tools/run-subdir.sh push-api/ --timeout 20 --details`,
  record the wall time and first failure per file,
  and replace the expectation lines from the run. Keep the area page's 2-file
  score: it counts documents only.
- Fix `tests/tools/wpt-harness/src/scripts.rs`: treat `window-module` as a
  window global and emit a `<script type="module">` wrapper for it; build the
  variant wrapper for `META: variant=` lines (run each variant, or merge its
  test results into the file record as WPT does). Gate:
  `window-pushManager.https.any.js` and `push-event.https.any.js` run and fail
  on missing APIs, not skip.
- Fix `.sub.window.js` discovery in `discover.rs` (or add the substitution
  path for script tests) after checking WPT's manifest rule: the three
  `cross-origin-*.sub.window.js` files must run with `{{hosts[...]}}` filled.
  Gate: their fail lines replace the `sub test included by another file`
  skip lines.
- Fill `test_driver.set_permission` and a top-document `set_test_context` in
  the harness driver (`harness.js` / `runner.rs`). Do it together with the
  engine permission store of Phase 2, so the command writes real state.
- Check module dedicated worker support with a probe on
  `worker-subscribe.https.window.js`; if V8 module workers and top-level
  `await` need loader work, record it as an explicit step of Phase 4.
- Gate: `zip-conformance compare --complete` is green on the fresh baseline,
  `cargo run -p zip-conformance -- check` passes, and the two fast suites
  (`url/`, html5lib) stay green.

## Phase 1: IDL surface and `supportedContentEncodings`

- Add the push IDL to `zip-js`: `PushManagerAttribute` mixin on `Window` and
  `ServiceWorkerRegistration`, `PushManager`, `PushSubscriptionOptions`,
  `PushSubscription`, `PushSubscriptionJSON`, `PushMessageData`, `PushEvent`,
  `PushSubscriptionChangeEvent`, `PushEncryptionKeyName` values, and the
  `ServiceWorkerGlobalScope` `onpush`/`onpushsubscriptionchange` handlers.
  Use the existing `installInterface`/`defineGetter`/`defineMethod` helpers
  in `zip-js/src/sw/js/`; a new `zip-js/src/sw/js/30-push.ts` keeps the file
  near 200–400 lines.
- `PushManager.supportedContentEncodings`: one frozen array `["aes128gcm"]`
  per realm, cached on the constructor (`SameObject`); assigning an index
  throws `TypeError` in strict mode. `PushManager` and `PushSubscription` are
  `[Exposed=(Window,Worker), SecureContext]`; constructors throw illegal
  constructor as the other interfaces do.
- The `pushManager` getter returns the same `PushManager` wrapper object per
  `ServiceWorkerRegistration` wrapper and one per window; in a worker it is
  the worker realm's wrapper.
- Gate, before and after: `supported-encodings.https.any.js`,
  `window-pushManager-non-secure-context.http.html`, `idlharness.https.any.js`
  (the push-interface assertions pass; worker objects still wait for Phase 4).
  Run `npm run build` in `zip-js/` after the fragments change.

## Phase 2: permissions, `Notification.permission` and the test driver

- Add the permission store to the page host in `zip-engine`: per origin (and
  top-level site for partitioned checks) states `prompt`, `granted`, `denied`
  for at least `push` and `notifications`; readers and a setter the host
  exposes to `zip-js` and the harness driver.
- Add `navigator.permissions` with `query({name})` and `PermissionStatus`
  (`name`, `state`, `onchange`/`change` event). Unknown names reject with
  `TypeError`; a supported name returns the store state. Read the store at
  read time, and fire `change` in the observing realms when it is written.
- Add a minimal `Notification` class: the static `permission` getter over the
  `notifications` permission (`default`, `granted`, `denied`). Do not build
  the notification UI or `showNotification` here; the `notifications/` area
  has its own work.
- Fill `test_driver.set_permission({name, userVisibleOnly?}, state)` in the
  harness page and frame drivers, writing the engine store. Keep
  `set_test_context` as the harness understands it: the target window is the
  top document for these files.
- Gate, before and after: `permission.https.html` (first test passes: `push`
  permission `prompt` via `navigator.permissions.query`) and the shared
  helper `trySettingPermission("granted")` / `("denied")` runs without
  throwing in `subscribe-with-faulty-applicationServerKey` and
  `worker-subscribe`.

## Phase 3: subscriptions, subscription options and key validation

- Engine host subscription model: a `PushSubscriptionHost` per page holding,
  per owning registration scope and one for the window, the subscription
  record (endpoint token, P-256 private key, auth secret, `userVisibleOnly`,
  `applicationServerKey` bytes or null, expiration `null`) and the scope owner
  worker key. A registration has at most one subscription; `getSubscription()`
  returns it or `null`; `unsubscribe()` deletes it and resolves `true` (or
  `false` when there was none).
- Rust crypto: P-256 key pair generation (65-byte uncompressed public point),
  16-byte random auth secret, and base64url encode/decode for the endpoint
  and `toJSON`. Validate `applicationServerKey`: base64url decode errors ->
  `InvalidCharacterError`, empty input -> `InvalidAccessError`, point not on
  P-256 (not 65 bytes, wrong prefix, not on curve) -> `InvalidAccessError`.
  Use the primitives already in the workspace (`aws-lc-rs` through `rustls`
  or a workspace crate) and avoid a new dependency unless none exposes P-256
  point validation.
- `PushManager`: `subscribe(options = {})` returns a new `PushSubscription`,
  `getSubscription()`, `permissionState(options = {})` (resolves the store
  state). `subscribe()` checks the permission, generates the keys, stores the
  record, returns the wrapper. It works in window, dedicated worker and
  service worker realms, using the same host store and the realm's own
  `PushSubscription` prototype.
- `PushSubscription`: `endpoint`, `expirationTime` (`null`), `options`
  (`userVisibleOnly`, `applicationServerKey` as a fresh `ArrayBuffer` or
  `null`, same object per access), `getKey("p256dh"|"auth")` (fresh
  `ArrayBuffer`, `null` for other names), `unsubscribe()`, `toJSON()` (keys
  base64url encoded, no padding).
- `window.pushManager`: the window owns a subscription keyed by the document
  origin; a service worker registration with scope `/` resolves the same
  subscription through `registration.pushManager.getSubscription()`, a
  registration with another scope gets a different one and a different
  endpoint. Record the exact scope-match rule in the code: the window
  subscription is found by the registration whose scope is the document URL's
  origin root, as `window-pushManager.https.any.js` expects.
- Gate, before and after: `subscribe-with-faulty-applicationServerKey` (5
  tests), `permission.https.html` (subscribe/grant/deny), `idlharness`
  (`PushSubscription`, `PushSubscriptionOptions`, `PushManager` methods).
  `supported-encodings` and the two fast suites stay green.

## Phase 4: worker subscribe and `window.pushManager` sharing

- Ensure `navigator.serviceWorker` inside a dedicated module worker resolves
  the shared registration registry (`permission-worker.js` calls
  `navigator.serviceWorker.getRegistration()` then
  `registration.pushManager.subscribe({applicationServerKey})`).
- Ensure module dedicated workers (`new Worker(url, {type: "module"})`) load,
  run top-level `await`, and run `import.meta.url`; fix the worker script
  loader if needed.
- Ensure service worker messaging used by `push-sw.js`: `clients.matchAll({
  includeUncontrolled: true })` returns the page client, `client.postMessage`
  reaches `navigator.serviceWorker`'s `message` event on the page, and
  `navigator.serviceWorker.addEventListener("message", ...)` receives it.
  These exist in `10-container.ts`; the gate confirms them end to end.
- Confirm `registration.pushManager` in the service worker global shares the
  same host store and returns wrappers from the service worker realm;
  `idlharness` runs its test both as a window and as a service worker.
- Gate, before and after: `worker-subscribe.https.window.js`,
  `window-pushManager.https.any.js` (the two `getSubscription`/endpoint tests;
  the push message part waits for Phase 5), `idlharness.https.any.js` whole.

## Phase 5: WebCrypto helpers, the push endpoint and `PushEvent`

- Extend the realm `crypto` global (`zip-js/src/crypto.ts` plus a host binding)
  with what the test helpers call: `crypto.getRandomValues` (returns the same
  view filled from the host RNG), `crypto.subtle.generateKey`/`exportKey`
  (`raw`) for ECDH P-256 with `deriveBits` usage, `generateKey`/`exportKey`
  (`raw`) and `sign` for ECDSA P-256 with SHA-256, returning the 64-byte
  `r||s` signature WebCrypto specifies. Check `ecdh_keys`/`ecdsa` naming
  against the helpers: `generateKey({name: "ECDSA", namedCurve: "P-256"}, true,
  ["sign"])` and `sign({name: "ECDSA", namedCurve: "P-256", hash: {name:
  "SHA-256"}}, key, data)`. Keep the implementation in the existing Rust
  crypto layer; do not reimplement P-256 in JS. `crypto.subtle.digest` SHA-256
  and every other existing crypto case stay unchanged.
- Implement the per-page push service at the engine request boundary: the
  page network sees a request to the reserved HTTPS endpoint path with the
  subscription token; route it to the push host instead of `HttpNetwork`.
  Validate method, token and `Content-Encoding: aes128gcm`; decrypt RFC 8291
  with the stored private key and auth secret (ephemeral P-256 public key,
  HKDF-SHA256, AES-128-GCM, the 16-byte salt and record size); report a 400
  or 404 as the spec test environment would, never a network error.
- Dispatch `PushEvent` on the owning service worker global: `ExtendableEvent`
  with `waitUntil`, `data` = `PushMessageData` over the decrypted bytes (or
  `null` for an empty body), `constructor.name === "PushEvent"`. `PushEvent`
  can be constructed in a worker with `new PushEvent("type", {data})` where
  `data` is a `BufferSource` or a string (string -> UTF-8 bytes).
  `PushMessageData.json()` throws `SyntaxError` on invalid JSON and parses
  otherwise; `text()` decodes UTF-8, `arrayBuffer()` is a copy, `blob()` is a
  `Blob` of type `application/octet-stream`.
- Implement `PushSubscriptionChangeEvent` constructor and attributes for the
  IDL harness (`newSubscription`/`oldSubscription`, default `null`); it does
  not need a dispatch path for the pinned files.
- Gate, before and after: both variants of `push-event.https.any.js` (through
  the variant wrapper from Phase 0), and the message part of
  `window-pushManager.https.any.js`. Run `npm run build` in `zip-js/`.

## Phase 6: cross-origin isolation and the tail

- Make the three `cross-origin-*.tentative.https.sub.window.js` files run with
  substitution and drive them:
  - `cross-origin-nested.tentative.https.sub.window.js`: a first-party parent
    and a first-party child inside a cross-origin iframe; each `subscribe()`
    result is reported to `window.top`. The permission is written with
    `set_test_context(window.top)`, so a subscription in the child must read
    the top-level permission, while the child's document is a third-party
    context. The test asserts that the nested first-party child is granted
    (its origin matches the top site) and the parent too; the harness's
    `set_test_context` must target the top document's permission store, and
    the frame must run its module script and `postMessage` to the top.
  - `cross-origin-same-site-request`: the page's `http` same-site request to
    the nested child goes to the HTTPS origin; the subscription result is
    posted to the top page and must match what the same-site child got.
  - `cross-origin-serviceworker`: a cross-origin iframe registers
    `permission-sw.js`; its `getRegistration()` then `subscribe()` result goes
    through the iframe's `navigator.serviceWorker` `message` listener to
    `window.top`. Partitioned by top-level site, a subscripton made inside the
    cross-origin iframe must not inherit the top page's permission or
    subscription.
- Keep the storage partition key of the host store (origin, top-level site)
  consistent with the storage-access plan; do not add a test-only partition
  flag. If a cross-origin case needs partitioned permission state, put the
  top-level site in the key and let the same store serve both areas.
- Gate: each of the three files before and after, then
  `tests/tools/run-subdir.sh push-api/` if needed, and
  `zip-conformance compare --scope push-api/ --complete`.

## Phase 7: convergence and record

- Run `tests/tools/run-subdir.sh push-api/` once more, compare with
  `--scope push-api/ --complete`, take every number from that run, and remove
  passing lines from
  `tests/zip-expectations/wpt.push-api.expectations`. Any remaining fail or
  skip line names a concrete missing behavior or owning area; a bare timeout
  is not acceptable.
- Update [`conformance/push-api.md`](../conformance/push-api.md) from the
  run, the global table in
  [`conformance/README.md`](../conformance/README.md) when the whole score
  moves, and the expectation file in the same change. State the counts in the
  task report: the area page's 2 document files first, then the 11 harness
  lines.
- Update the invariants in `zip-js/AGENTS.md`, `zip-engine/AGENTS.md` and
  `tests/tools/wpt-harness/AGENTS.md`: push store per page (origin and
  top-level site), permission store shared by `permissions`, `Notification`
  and `test_driver.set_permission`, the local HTTPS push endpoint and RFC 8291
  decryption, and the `window-module`/variant/module-worker harness support.
- Confirm the fast suites (`url/`, html5lib), `permissions/` and
  `service-workers/` show no regression, and that no upstream case was edited.

## Work order

| Step | Gate (run before and after) | Expected result |
|---|---|---|
| 0. Baseline + harness | `push-api/` scope run, scoped compare | fresh lines; `window-module`, variant and `.sub.window.js` files run instead of skip |
| 1. IDL + encodings | `supported-encodings`, non-secure page, `idlharness` | interfaces and frozen array exist, non-secure page still passes |
| 2. Permissions + driver | `permission.https.html`, helper `trySettingPermission` | `permissions.query({name:"push"})` and `Notification.permission` read the store; driver writes it |
| 3. Subscription + keys | `subscribe-with-faulty-applicationServerKey`, `permission` subscribe tests | subscribe/get/unsubscribe/toJSON/getKey work; bad keys reject with the right DOMException |
| 4. Worker + window sharing | `worker-subscribe`, `window-pushManager` (subscription part), `idlharness` | module worker subscribes; window and scope `/` worker share one subscription |
| 5. Push endpoint + event | `push-event` both variants, `window-pushManager` message | encrypted POST decrypts and fires `PushEvent` with `PushMessageData` |
| 6. Cross-origin tail | three `cross-origin-*` files | nested/same-site/cross-origin subscriptions report the right result |
| 7. Convergence | scope run + compare, record sync | all 11 lines pass or carry an explained fail/skip |

Every step keeps the same ritual as the other areas: the filtered run before
the change is the failing test (§16), then the touched crate's checks
(`cargo fmt --check`, `cargo clippy -p <crate> --all-targets -- -D warnings`,
`cargo test` for the touched crate, `npm run build` in `zip-js/` when its
fragments change), a `push-api/` scope run, and the expectation file and record
updated in the same change. The two fast suites stay green before every
commit.

## Risks

- **The area page hides the work.** Only `permission.https.html` is a recorded
  document fail; the other 9 harness lines are script tests. Do not treat the
  area page's 2-file row as the plan's size, and do not change the record scope
  to count `.window.js` files.
- **The test helpers need a real crypto surface.** `ece.js` and `vapid.js` do
  ECDH, ECDSA and HKDF in the test itself, using `crypto.subtle` and
  `crypto.getRandomValues`. Missing or wrong WebCrypto shapes (raw export,
  `r||s` signature, ECDH usage list) fail every push-event case before push
  code runs. Test the crypto helpers first with one probe.
- **The push service is the hard part of the engine.** RFC 8291 decryption
  (ephemeral ECDH, salt, record size, HKDF info string, AES-128-GCM tag) has
  details that break easily. Keep the implementation in one Rust module with
  the vector from the test helper; check it against a known ciphertext
  generated by `ece.js` before wiring the event dispatch.
- **Harness wrapper work changes other areas.** `window-module`, variant
  scripts and `.sub.window.js` discovery affect every area that has those
  files (`storage-access-api`, `service-workers`, `notifications`). Compare
  those areas after the harness change, and keep the changes narrow.
- **Permissions and notifications share state with other areas.** The
  `notifications/` and `permissions/` areas also need the permission store,
  `Notification` and `set_permission`. Build the store in `zip-engine` once
  and let both plans use it; do not add a push-only permission mock in
  `push-api`.
- **Cross-origin cases need the top-level context and partitioning.** An
  iframe's permission must follow the top-level document where the test sets
  it, but a cross-origin service worker's subscription must stay partitioned.
  Test both directions; a global permission flag would make the nested case
  pass and the cross-origin case wrong.
- **Module workers are a separate loader path.** `worker-subscribe` uses a
  module worker with top-level `await` and `import.meta.url`. If the worker
  loader cannot do that, the file stays a named fail line and the loader work
  is recorded as its own step, not faked.

## Done when

- All 11 `push-api/` harness lines pass, or a remaining line carries a fail
  or skip reason naming a concrete missing behavior or owning area;
  `zip-conformance compare --complete` is green for the area.
- `docs/conformance/push-api.md`, the whole-suite record and
  `tests/zip-expectations/wpt.push-api.expectations` come from the final run.
- The touched `AGENTS.md` files state the push invariants (store per page,
  permission store, local HTTPS push endpoint and RFC 8291, harness wrappers).
- `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets -- -D
  warnings`, the `zip-js/` build and the two fast suites pass, and no upstream
  case was edited.

## Not this plan

- Full Notifications UI (`showNotification`, `getNotifications`, click/close
  events, icons, tags); only `Notification.permission` is in scope here.
- Full WebCryptoAPI beyond the operations the push helpers call; the
  `WebCryptoAPI/` area has its own plan.
- Real remote push services, VAPID signature verification, persistence across
  browser sessions; the harness endpoint is per page and the subscription dies
  with the page, as the service worker host does.
- Fetch interception, static routing and the rest of the service worker area;
  they belong to `service-workers-plan.md`.
- Push permission policy, prerender deferral and fenced-frame push cases in
  other areas (`speculation-rules/`, `fenced-frame/`); those stay with their
  own areas.
