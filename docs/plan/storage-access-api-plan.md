# The storage-access-api work plan

This plan brings the `storage-access-api/` area from its recorded baseline to
its final state, one behavior at a time, driven by its WPT cases. The test rules
stay in §16 ([`07-testing.md`](../07-testing.md)): the suite is the test, no
upstream case changes, and every count comes from a run. The engine boundary
stays in [`03-architecture.md`](../03-architecture.md): storage access is
document, realm, cookie and permission state inside the engine; the shell and
`zip-ffi` see nothing new.

Phases 0–2 of the first version of this plan are done, and phase 3 (cookie
partition and per-frame grants) is done. This version goes on with the
remaining work: WebSocket handshake cookies, request headers, workers and the
`StorageAccessHandle`.

## Where storage-access-api stands

Taken from `target/wpt.storage-access-api.results` and
`tests/zip-expectations/wpt.storage-access-api.expectations` at pin
`3d7a5a5ccb0373abe7072dab20be08072ac99753` after phase 3:

- **42 files: 23 passed, 19 failed, 0 skipped.** The phase 3 gate added 4
  passing files: `requestStorageAccess-cross-origin-iframe-navigation` and its
  `-relax` variant, `requestStorageAccess-cross-site-sibling-iframes` and
  `storageAccess.testdriver.sub.html`.
- The expectation file has **19 fail lines** and matches the results file.
  The document test `storage-access.testdriver.sub.html` passes, so the area
  page ([`conformance/storage-access-api.md`](../conformance/storage-access-api.md))
  shows 1 of 1 and the whole-suite score gains one file. The 19 other lines are
  `.window.js` script tests but still gate `zip-conformance compare
  --complete`.
- Done and green: `idlharness.window.js` (12/12), `hasStorageAccess*`,
  `requestStorageAccess.sub/same-site/cross-site/nested/ABA/non-fully-active/
  sandboxed/insecure/dedicated-worker`, both fetch files and
  `storage-access-permission` (7/7).
- `zip-js/src/storage_access.rs` holds the page realm's document environment
  (origin, site, top-level site, ancestors, secure context, fully active,
  sandbox flags), the permission map per `(top-level site, embedded origin)`
  and the per-document access flag. `zip-js/src/storage_access.ts` exposes
  `hasStorageAccess`, `requestStorageAccess`, `hasUnpartitionedCookieAccess`
  and a `StorageAccessHandle` constructor with no members yet.
  `zip-js/src/permissions.ts` serves `navigator.permissions` and the
  `storage-access` name. `zip-js/src/tokens/classes.ts` knows the
  `allow-storage-access-by-user-activation` sandbox token. The harness page
  and frame drivers fill `set_permission`.
- Done in phase 3: the cookie jar in `zip-net/src/cookie.rs` is partitioned by
  `(top-level origin, target origin)` for third-party reads and writes,
  `StorageAccessPolicy` stores the `set_storage_access` rules, and the document
  storage access context travels on `fetch`/XHR, `document.cookie` and frame
  navigation. The harness `test_driver.set_storage_access` writes the real
  policy.
- Stubs that still hide work:
  - `zip-net/src/http/metadata.rs` always sends
    `Sec-Fetch-Storage-Access: none`; `Activate-Storage-Access` is never read.
  - `SameSite` is not enforced yet.
  - `StorageAccessHandle` has no `localStorage`, `sessionStorage`,
    `indexedDB`, `locks`, `caches`, `getDirectory`, `estimate`, blob storage,
    `BroadcastChannel` or `SharedWorker`. `requestStorageAccess(options)`
    ignores its argument and resolves `undefined`.

The remaining 19 fail lines fall into four groups:

| Group | Files / tests | First failure in the log |
|---|---:|---|
| B. WebSocket handshake cookies | 1 file / 1 test | `WebSocket handshake should include unpartitioned cookie` |
| C. Request and response storage access headers | 1 file / 14 tests | `frame should have storage access because of the load header`; `Sec-Fetch-Storage-Access` expected `inactive`, got `none` |
| D. `StorageAccessHandle` beyond cookies | 15 files / 15 tests (13 timed out) | `Cannot read properties of undefined (reading 'open' / 'getDirectory')`; the others time out with `harness: no message` |
| E. Service and shared worker files | 2 files / 6 tests (all timed out) | `harness: no message` after 0.8 s |

Group D files are the 15 `storage-access-beyond-cookies.*` files.

## Decisions kept from the first plan

1. **One storage-access state, owned by the engine and carried by the realm.**
   The permission store and the per-document access flag live in `zip-engine`
   or `zip-js` (the page/context) so frames, workers and the network see the
   same state. `zip-net` owns the cookie partition key, the
   `Sec-Fetch-Storage-Access` field and the `Activate-Storage-Access` retry
   rule, called through the page request path. No rule is copied into
   test-only JavaScript.
2. **A blocked pair gets no unpartitioned cookies without a grant.** When the
   `set_storage_access` policy blocks the pair, a document without a grant gets
   no unpartitioned cookies through `document.cookie`, `fetch`/XHR, frame
   requests or a WebSocket handshake. The partitioned store stays separate.
   With no rule, the policy allows cookies as the `cookies/` tests expect; the
   storage-access tests call `set_storage_access("*", "*", "blocked")`
   themselves. The tests' `CanAccessCookiesViaJS()` early returns must hide
   nothing.
3. **A grant has per-frame scope.** A grant for one frame does not give a
   sibling frame access (`requestStorageAccess-cross-site-sibling-iframes`).
   The access flag is per document, tested per request.
4. **The headers are part of the network request.** `Sec-Fetch-Storage-Access`
   carries `none`, `inactive` or `active` from the source document;
   `Activate-Storage-Access: load` grants the frame; `retry` with a matching
   `allowed-origin` (or `*`) retries once in `active`, before redirects are
   followed, and keeps or drops the value across redirects as the test expects.
5. **Non-cookie storage becomes per-origin first, handle second.**
   `StorageAccessHandle` is a thin object over the unpartitioned origin store
   and the origin-keyed APIs. Build each member only when its beyond-cookies
   case is the gate; the others stay named expectation lines.
6. **The harness stays honest.** `set_storage_access` writes the real partition
   policy. No test-only shortcut bypasses the cookie partition or the
   permission store.

## Phase 3: third-party cookie partition and per-frame grants (group A) — done

Result: the four gate files pass (see "Where storage-access-api stands").
A self-initiated or same-site-initiated same-origin frame navigation keeps
its storage access and its unpartitioned cookies; other navigations start
without a grant. `cookies/` still matches its expectations.

- Move the cookie jar to a partitioned model in `zip-net`: an unpartitioned
  jar for first-party documents, a partitioned jar keyed by `(top-level site,
  embedded origin)`, and an explicit `SameSite` rule. Add the policy store that
  `test_driver.set_storage_access(origin, embedding_origin, blocked)` writes
  (`blocked` / `allowed`), shared with the engine request path; a document
  without a grant reads and writes only the partitioned jar.
- Carry the document environment on every request the page starts:
  `document.cookie` (through `CookieBridge`), `fetch`/XHR with credentials,
  frame navigation and subresource requests. Check the per-document access flag
  at request time, not only at navigation, so a sibling frame stays blocked.
  Keep the `Sec-Fetch-Site`/`same_site_hosts` rule already in `zip-net`.
- Fill `set_storage_access` in `harness.js` and `frame_driver.rs` with a call
  that writes the engine policy store.
- Gate, before and after: `storageAccess.testdriver.sub.html`,
  `requestStorageAccess-cross-origin-iframe-navigation.sub.https.window.js`,
  `requestStorageAccess-cross-origin-iframe-navigation-relax.sub.https.window.js`,
  `requestStorageAccess-cross-site-sibling-iframes.sub.https.window.js`.
  Then re-run the currently passing fetch/iframe/grant files: a permissive jar
  made some of them pass vacuously, so confirm they still pass when cookies are
  actually blocked. Check `cookies/` for regressions.

## Phase 4: WebSocket handshake cookies (group B)

- Send the unpartitioned cookies in the WebSocket handshake only when the
  document has storage access; otherwise send the partitioned cookies only.
  Route the handshake through the same document state as `fetch`.
- Gate: `requestStorageAccess-web-socket.sub.https.window.js` (the failing
  test is `WebSocket inherits storage access`).

## Phase 5: `Sec-Fetch-Storage-Access` and `Activate-Storage-Access` (group C)

- Replace the fixed `none` in `zip-net/src/http/metadata.rs` with the source
  document's state: `none` when unpartitioned cookies are unavailable,
  `inactive` when available but not in use, `active` when in use or granted by
  a retry. Omit the field when credentials are omitted, keep it on a
  same-origin redirect, drop it on a cross-site redirect, and do not keep
  `active` across a cross-origin same-site redirect.
- Read `Activate-Storage-Access` on responses in the page request path:
  `load` grants the frame (no-op when it has no storage access); `retry` with
  a matching explicit `allowed-origin` or `*` retries the request once in the
  `active` state before following any redirect; `retry` without
  `allowed-origin`, with a non-matching origin, or with state `none` is a
  no-op. The harness Python handlers
  (`resources/handle-headers-retry.py`, `handle-headers-non-retry.py`,
  `header-helpers.py`, `nested-handle-storage-access-headers.py`) already send
  the fields.
- Gate, before and after: `storage-access-headers.tentative.https.sub.window.js`
  (17 tests, currently 3 pass). Run `fetch/metadata` to confirm the existing
  metadata cases do not change.

## Phase 6: `StorageAccessHandle` and non-cookie storage (group D)

- First make the handle exist: `requestStorageAccess({all: true})` and
  `{cookies: true}` resolve a `StorageAccessHandle` with the IDL members;
  `{cookies: true}` also grants unpartitioned cookie access, rejects with
  `NotAllowedError` when the `storage-access` permission is `denied`, and
  `hasUnpartitionedCookieAccess()` reflects the grant. Make
  `requestStorageAccess({all: true})` reject on a non-fully-active document
  as the plain call does.
- Make the `saa-non-cookie-storage.idl` surface pass in `idlharness`:
  `StorageAccessHandle` attributes `sessionStorage`, `localStorage`,
  `indexedDB`, `locks`, `caches`, `estimate`, `getDirectory`, and the methods
  `BroadcastChannel(name)`, `SharedWorker(url, options)`, with
  `[SecureContext]` and `SameObject` rules.
- Move `localStorage` and `sessionStorage` to an origin-keyed store in the
  engine: same-origin frames and the top-level document share it, `storage`
  events cross same-origin frames, and third-party contexts get a partitioned
  view. The handle's `localStorage`/`sessionStorage` read the unpartitioned
  origin store and are observably different from `window.localStorage` in a
  cross-site frame.
- Then add each handle member only when its case is the gate:
  `indexedDB` (`IDBFactory.databases()`), `locks` (`navigator.locks.query()`
  over `zip-js/src/locks.rs`), `caches` (`CacheStorage.has`),
  `getDirectory` (OPFS root with `getFileHandle`), `estimate`
  (`navigator.storage.estimate`), blob URL storage, `BroadcastChannel` and
  `SharedWorker` handle factories with their relay worker
  (`resources/shared-worker-relay.js`).
- Gate, one member at a time, before and after: `storage-access-beyond-cookies.none`,
  `.cookies`, `.localStorage`, `.sessionStorage`, then `.indexedDB`, `.locks`,
  `.caches`, `.getDirectory`, `.estimate`, `.blobStorage`,
  `.thirdPartyBlobStorage`, `.BroadcastChannel`, `.SharedWorker`,
  `.BlobURLDedicatedWorker`, `.BlobURLSharedWorker`.
- The 13 timeouts in this group (all but `indexedDB` and `getDirectory`) fire
  on `harness: no message` after about 0.5 s. Check the flow first: the
  iframe opens `bless_cross_site_permissions.html` with `window.open`, gets
  `"blessed"` by `postMessage`, and `test_driver.bless` must run inside the
  cross-site frame. If the frame's popup or `bless` never runs, fix that path
  before writing handle members; otherwise every member stays hidden behind a
  timeout.

## Phase 7: service and shared worker cases (group E)

- `requestStorageAccess-service-worker.sub.https.tentative.window.js` and
  `requestStorageAccess-shared-worker.sub.https.tentative.window.js` time out
  with `harness: no message`. Probe one file with `--details 9` to find where
  it stops (worker script load credentials, worker `fetch`, or the harness
  script being fetched).
- Make the worker script load carry the frame's storage access while the
  worker's own `fetch` never inherits it, and a worker created before a grant
  never gains it. Shared worker: the script request and the worker's fetch are
  governed by the document that created it.
- Gate: both files before and after. Check `service-workers/` for regressions.

## Phase 8: recorded tail and completion

- Every one of the 42 expectation lines either passes or carries a fail or
  skip line whose reason names the missing behavior or owning area. A timeout
  with no message is not an acceptable final line. For files that depend on
  broader areas (service workers, WebSocket, IndexedDB, file system access,
  storage manager, Web Locks), decide per case whether the missing surface
  belongs to this plan or to the owning area's plan, and record that in the
  expectation line.
- Regenerate the baseline from the scope runs (`tests/tools/run-subdir.sh
  --list storage-access-api`, then `run-subdir.sh SCOPE` for each scope with
  `--timeout 20 --details`), compare each with `--scope SCOPE --complete`, and
  update the `storage-access-api/` page, the
  global table in [`conformance/README.md`](../conformance/README.md) when the
  whole score moves, and the expectation file from that run. State the counts
  in the task report.
- Update the invariants in `zip-js/AGENTS.md`, `zip-net/AGENTS.md` and
  `tests/tools/wpt-harness/AGENTS.md`: document context and per-frame grant,
  cookie partition rule and `set_storage_access`, the storage access header
  state machine, and the handle.
- Confirm the fast suites (`url/`, html5lib), the `cookies/` area, the
  `fetch/metadata` area and the other areas that share the cookie jar have no
  regression, and that no upstream case was edited.

## Work order

| Step | Gate (run before and after) | Expected result |
|---|---|---|
| 3. Cookie partition + `set_storage_access` | `storageAccess.testdriver.sub.html`, iframe navigation ×2, sibling iframes | cross-site frames cannot read or send unpartitioned cookies; passing grant files stay green |
| 4. WebSocket handshake | `requestStorageAccess-web-socket` | handshake carries unpartitioned cookies only with access |
| 5. Storage access headers | `storage-access-headers` (17 tests) + `fetch/metadata` | field state machine, `load` grant, `retry` and redirect rules pass |
| 6. `StorageAccessHandle` | `storage-access-beyond-cookies.*` one member family at a time, then `idlharness` | handle exists, each member exposes the unpartitioned origin store; timeouts diagnosed first |
| 7. Worker files | `requestStorageAccess-service-worker`, `requestStorageAccess-shared-worker` | worker script load and worker fetch follow the creating document's state |
| 8. Completion | scope runs + compares, record sync | all 42 lines pass or carry an explained fail/skip |

Every step keeps the same ritual as the other areas: the filtered run before
the change is the failing test (§16), then the touched crate's checks
(`cargo fmt --check`, `cargo clippy -p <crate> --all-targets -- -D warnings`,
`cargo test` for the touched crate, `npm run build` in `zip-js/` when its
fragments change), the affected `storage-access-api` scope runs, and the
expectation file and record updated in the same change. The two fast suites stay green before
every commit.

## Risks

- **A permissive cookie jar already gave green lines.** Several grant and
  fetch files pass today with cookies unblocked. Phase 3 can turn them red;
  that is honest, and each such failure is fixed in the engine, never by
  loosening the partition.
- **A grant must reach every request path.** A fix that covers only
  `document.cookie` or only `fetch` leaves frame navigation, worker loads,
  WebSocket handshakes and redirects wrong. Route all of them through the same
  document state and request metadata.
- **The area page hides the work.** Only `storageAccess.testdriver.sub.html`
  is on the area page; the 22 script-test lines are the real work.
- **The beyond-cookies timeouts hide the API work.** Diagnose the
  `window.open`/`bless` flow before adding handle members, or every member
  stays untested behind a 0.5 s timeout.
- **Page API work can sprawl.** `StorageAccessHandle` names IndexedDB, Cache
  Storage, OPFS, StorageManager, Web Locks, SharedWorker and BroadcastChannel.
  Each belongs to a wider area; bound each step to the case that asks for it
  and keep the rest as named expectation lines.
- **Cross-area shared state.** The cookie jar change touches `cookies/` and
  `fetch/metadata`; the origin-keyed storage change touches `webstorage/`,
  `IndexedDB/`, `web-locks/` and `service-workers/`. Check those areas when a
  shared helper changes.

## Done when

- `zip-conformance compare --complete` is green for `storage-access-api/`, and
  every one of its 42 lines either passes or carries a fail or skip line whose
  reason names the missing behavior or owning area.
- `docs/conformance/storage-access-api.md` and the whole-suite record are
  updated from the last run; no count is copied from memory.
- The touched `AGENTS.md` files state the storage-access invariants
  (per-frame grant, cookie partition, request fields, handle).
- `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets --
  -D warnings` and the two fast suites pass, and the `cookies/` area shows no
  regression.
- No upstream case was edited, and no expectation line lacks a reason.

## Not this plan

- Full IndexedDB, Cache Storage, OPFS, StorageManager and Web Locks
  implementations beyond the `StorageAccessHandle` cases that name them; each
  stays a named dependency until its own plan.
- Service worker, SharedWorker and WebSocket features beyond what the
  storage-access cases read from them.
- The `fedcm/` storage-access autogrant case and `html/anonymous-iframe/`
  storage-access cases; they belong to their own areas and only share the
  engine store.
- Any brick under `third-party/`: this suite needs a page, a frame, cookies,
  permissions, workers and a network stack, not a standalone parser or tree.
