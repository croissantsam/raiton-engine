# The storage 100 % plan

This plan brings the two storage areas, `webstorage/` and `storage/`, to 100 %
of their test files. The test rules stay in §16
([`07-testing.md`](../07-testing.md)): the suite is the test, no upstream case
changes, and every count comes from a fresh run. The engine boundary stays in
[`03-architecture.md`](../03-architecture.md): the origin-keyed storage data,
the per-top-level-browsing-context session store, the quota accounting and the
bucket records belong to the engine, and the page API lives in `zip-js`. No
DOM, CSS or layout structure crosses the embedding API.

The work touches `zip-engine` (a shared bounded storage host handle: origin
and storage-key keyed `localStorage`, tab-scoped `sessionStorage`, storage
events, quota accounting and buckets), `zip-js` (the `Storage` binding rewrite
in `src/storage.rs`, `StorageEvent`, `navigator.storage` / `StorageManager`,
`navigator.storageBuckets` / `StorageBucket`, the `persistent-storage`
permission), the page/frame realm wiring, `tests/tools/wpt-harness` (only the
manual persist page driver if Phase 0 confirms it is needed), and the record
(`tests/zip-expectations/`, `docs/conformance/`, `docs/conformance/gaps.md`,
local `AGENTS.md` files). No `zip-ffi` ABI change, no `zip-shell` change and
no `third-party/` brick is expected.

The last phases also need minimal usage accounting for IndexedDB, Cache
Storage and service worker registrations, because `storage/` estimates the
usage of those stores. Those phases are bounded to the calls the `storage/`
cases make and are named as dependencies on the owning areas.

## Where storage stands

Taken from the record and the expectation files at pin
`3d7a5a5ccb0373abe7072dab20be08072ac99753` on 2026-12-22:

### `webstorage/`

- Area page `docs/conformance/webstorage.md`: **24 test files: 4 pass, 20 fail,
  0 skip, 0 not run**.
- The full result has 26 lines, 4 pass, 20 fail, 2 skip.
  `tests/zip-expectations/wpt.webstorage.expectations` holds 39 lines:
  36 `fail` and 3 `skip` (`inherited-origin.window.js`,
  `storage_local-manual.html`, `storage_session-manual.html`). The
  `.window.js`, `.https.window.js` and `.any.js` lines are script tests; they
  gate `zip-conformance compare --complete` even when they are not scored
  test files.
- Passing today: the 4 scored files and the script lines with no expectation
  line (confirm the exact list in Phase 0).
- Present: `zip-js/src/storage.rs` installs `Storage`, `localStorage` and
  `sessionStorage` as a JS-only `Proxy` over a plain object per realm. The
  engine keeps no store, so a reload starts empty and frames do not share
  data. `StorageEvent` is only an alias of `Event` in
  `zip-js/src/bindings/mod.rs` and `events/js/listeners/event-classes.ts`;
  it has no constructor members and no `initStorageEvent`.
- Missing, by failure group:
  - **Binding shape** (`defineProperty`, `missing_arguments`, `set`,
    `symbol-props`, `storage_builtins`, `storage_key`, `storage_getitem`,
    `storage_string_conversion`, `storage_supported_property_names`,
    `storage_enumerate`, `storage_indexing`, `storage_in`, `missing_arguments`):
    required-argument `TypeError`s, `unsigned long` conversion of `key(index)`
    (index `2^32` wraps to `0`), `defineProperty`/symbol traps on the Proxy,
    WPT-only `Object.defineProperty(storage, key, desc)` behavior, hidden
    prototype members for keys, `QuotaExceededError` on `setItem`, and a
    quota that is not a no-limit JS object.
  - **Storage events** (`event_*`, `document-domain`): no event fires in any
    other document; `StorageEvent` constructor and `initStorageEvent` are
    missing (`event_constructor`, `event_initstorageevent`); the event body
    and `onstorage` attribute cases time out waiting for an event.
  - **Cross-document sharing** (`storage_local_window_open`,
    `storage_session_window_open`, `storage_session_window_noopener`,
    `storage_session_window_reopen`, `event_local_window_open_oldvalue`,
    `localstorage-about-blank-3P-iframe-opens-3P-window.partitioned`):
    localStorage is not shared across same-origin windows/frames, sessionStorage
    is not tied to the top-level browsing context (copy on open, no copy on
    `noopener` and named reopen), and storage partitioning by storage key is
    not modeled.
  - **Quotas** (`storage_local_quota_independent_from_session`,
    `storage_local_setitem_quotaexceedederr`,
    `storage_session_quota_independent_from_local`,
    `storage_session_setitem_quotaexceedederr`): the 22 s runs end with
    `0 tests, 0 passed, 0 failed` because the infinite fill loop never hits a
    quota. Each store needs its own bounded quota and `QuotaExceededError`.

### `storage/`

- Area page `docs/conformance/storage.md`: **5 test files: 0 pass, 5 fail,
  0 skip, 0 not run** (4 in `storage/`, 1 in `storage/buckets/`).
- `tests/zip-expectations/wpt.storage.expectations` holds 29 lines: 27 `fail`
  and 2 `skip` (`storage/inherited-origin.https.window.js`,
  `storage/storagemanager-persist.https.worker.js`). The 5 scored files are
  the three `partitioned-estimate-usage-details-*.https.sub.html`, the
  `persist-permission-manual.https.html`, and
  `buckets/detached-iframe.https.html`; the other 24 lines are script tests
  that still gate `--complete`.
- Present: nothing of `navigator.storage` or `navigator.storageBuckets`.
  `navigator.permissions` exists in `zip-js/src/permissions.ts` with a fixed
  supported-name list (`push`, `notifications`, `storage-access`, four
  sensors); `persistent-storage` is not in it. `indexedDB` is only an opaque
  origin stub in the worker surface; there is no IndexedDB, CacheStorage or
  service worker registration store, and no `caches`.
- Missing, by failure group:
  - **StorageManager surface** (`storagemanager-estimate`,
    `storagemanager-persisted`, `storagemanager-persist`,
    `storagemanager-persist-persisted-match`, `persisted`, `idlharness`,
    `permission-query`, `inherited-origin`, `opaque-origin`,
    `storagemanager-persist.worker`): `navigator.storage` in window and
    worker, `estimate()`/`persisted()`/`persist()` promises, `persist` absent
    in workers, `StorageManager` and `StorageEstimate` IDL shape,
    `persistent-storage` permission registration, `TypeError` rejection in
    sandboxed/opaque contexts, and `test_driver.set_permission` reaching the
    permission store.
  - **Buckets core** (`buckets_basic`, `bucket_names`,
    `storage_bucket_object`, `bucket-storage-policy`,
    `buckets_storage_policy`, `opaque-origin`, `detached-iframe`,
    `idlharness-worker`): `navigator.storageBuckets` in window and worker,
    `open`/`keys`/`delete` with bucket-name validation and alphabetical
    keys, `StorageBucket` with `persisted`, `estimate`, `durability`,
    `expires`, `setExpires`, `quota` and `durability` policy validation,
    `SecurityError` for opaque origins, `TypeError` for detached iframes, and
    the `storage-buckets.idl` IDL shape.
  - **Usage details** (`estimate-usage-details*`,
    `estimate-indexeddb`, `estimate-parallel`,
    `estimate-usage-details-caches`, `-indexeddb`, `-service-workers`):
    `usageDetails` on the estimate with per-store numbers that increase after
    writes to IndexedDB, Cache Storage and service worker registrations.
  - **Partitioning** (`partitioned-estimate-usage-details-caches`,
    `-indexeddb`, `-service-workers`): estimates, cache/IDB/SW usage and
    cross-site windows must be keyed by the top-level site and origin, with
    cross-site usage reported as 0 and the same-partition frame reporting the
    same usage.

## What 100 % means

- `webstorage/` reads **24 test files: 24 pass, 0 fail, 0 skip** and
  `tests/zip-expectations/wpt.webstorage.expectations` holds no line except
  its header; the two skipped manual pages either pass through an honest
  harness driver or keep a documented skip line with its reason. The
  `inherited-origin.window.js` skip must become a pass or a named fail/skip
  with a reason, not an empty skip.
- `storage/` reads **5 test files: 5 pass, 0 fail, 0 skip** and
  `tests/zip-expectations/wpt.storage.expectations` holds no line except its
  header. Every script-test line in the area also passes or carries a fail or
  skip line whose reason names the missing behavior or owning area.
- A pass comes from the upstream pages' own `testharness.js` assertions. No
  page is edited, no result is forced, and no feature constant is returned
  from a test file name.
- The quota limits are real bounded constants in the engine (the same kind of
  written limit the other stores have), not a test-only branch. The harness
  supplies only the person and OS part: the `persistent-storage` permission
  state set through `test_driver.set_permission`, and, for the manual persist
  page, the granted prompt answer if Phase 0 confirms no automatic path
  exists. Record that limit in `gaps.md`.
- The usage details for IndexedDB, Cache Storage and service workers are real
  byte counts of the stores the tests write, per storage key. If one of those
  stores does not exist yet, the plan builds the minimal store and its usage
  accounting for the calls the cases make, not a hardcoded number; the
  owning area's plan remains responsible for the rest of that API.

## Decisions, before any code

1. **One storage state, owned by the engine and keyed like the cookie
   partition.** Add a shared, cloneable `StorageHost` handle in `zip-engine`
   (like `WindowManagerHost` and `CookieBridge`), created per browser context
   and shared by `Page`, the realm bridge, workers and the harness handle.
   Its plain data is bounded and has written limits:
   - a `localStorage` map keyed by **storage key** (top-level site, origin,
     and the existing third-party partition of `storage-access-api`), so
     same-origin frames and windows share it, a cross-site third party gets
     its own partition, and a reload keeps it for the page lifetime;
   - a `sessionStorage` map per **top-level browsing context**: same-origin
     frames read and write the top-level store; a new top-level window opened
     with an opener gets a copy at open time; `noopener` gets an empty one; a
     named reopen reuses the existing window and its store; frames do not get
     their own copy;
   - per-store quota constants (for example 5 MiB each for `localStorage` and
     each `sessionStorage`, counted in UTF-16 code units or the same written
     rule for keys + values) with `QuotaExceededError` on overflow, and
     separate counters so exhausting one does not shrink the other;
   - a bounded event queue of storage mutations (storage key, source
     document URL, key/oldValue/newValue, whether it was the initial clear or
     a no-op update) for delivery as tasks to other same-origin documents of
     the same store. No DOM type crosses the handle; the realm turns the
     record into a `StorageEvent`.
2. **The JS `Storage` binding is rebuilt over the engine store, not kept as a
   JS-only object.** Keep the `Proxy` for the named-property surface, but
   back it with host calls (`getItem`, `setItem`, `removeItem`, `clear`,
   `key`, `length`) and fix the binding shape the cases test:
   - `Storage` methods require their arguments (`missing_arguments`): missing
     key/value throws the realm `TypeError`; `key()` index missing throws
     `TypeError`.
   - `key(index)` converts with WebIDL `unsigned long`: `2^32` wraps to `0`
     (`storage_key` checks `index + 0x100000000`); negative and out-of-range
     return `null`.
   - `setItem`/named assignment convert key and value as the IDL says
     (`undefined` → `"undefined"`, `null` → `"null"`, objects through
     `toString`, a throwing `toString` leaves the store unchanged), and the
     assignment expression still returns the original value
     (`set.window.js`).
   - The Proxy traps cover `get`, `set`, `has`, `deleteProperty`, `ownKeys`,
     `getOwnPropertyDescriptor` and `defineProperty`: string keys behave as
     items; symbol keys go to the target as ordinary properties (including
     non-configurable delete rules in `symbol-props`); a data property on
     `Storage.prototype` hides an item (`set.window.js`: no
     `[LegacyOverrideBuiltIns]`); built-in members are never overwritten by
     items (`storage_builtins`).
   - `QuotaExceededError` is thrown from the engine quota check, with the
     name and code the tests check.
3. **`StorageEvent` is a real event class.** Implement `StorageEvent` as an
   `Event` subclass in `zip-js` with `constructor(DOMString type, optional
   StorageEventInit eventInitDict = {})` (length 1), `key`, `oldValue`,
   `newValue`, `url`, `storageArea` getters and
   `initStorageEvent(type, bubbles, cancelable, key, oldValue, newValue, url,
   storageArea)` (length 1, missing type throws `TypeError`). Follow the
   `event_constructor.window.js` and `event_initstorageevent.window.js`
   defaults (`key`/`oldValue`/`newValue` null, `url` `""`, `storageArea`
   null; `null`/undefined arguments follow the cases). `storageArea` must be
   the receiver window's own `localStorage`/`sessionStorage` object, and the
   event `url` is the source document's URL (including a frame's or popup's
   URL). Dispatch events as tasks to every other same-origin document of the
   same store, never to the document that made the change; `clear()` fires
   one event with null key/oldValue/newValue; a no-op write does not fire
   (`event_no_duplicates`); `document.domain` does not change the store and
   the event still crosses to the frame (`document-domain.html`). Do not
   duplicate an event when both a frame and its parent match.
4. **`navigator.storage` and permissions.** Add `StorageManager` in a new
   `zip-js` module, exposed in window and worker realms (window gets
   `persist`, worker does not: `storagemanager-persist.https.worker.js`
   asserts `'persist' in navigator.storage` is false).
   - `estimate()` resolves `{usage: number, quota: number}` with
     `usage` >= 0 and `quota` > 0, and with `usageDetails` when the tentative
     cases run: an object with `caches`, `indexedDB`,
     `serviceWorkerRegistrations` entries present only when non-zero (the
     indexeddb case reads `|| 0` when absent). Parallel calls resolve
     independently (`estimate-parallel`). The numbers come from the storage
     handle's per-storage-key usage accounting.
   - `persisted()` resolves a boolean (false unless the storage key is marked
     persistent). `persist()` resolves that boolean and sets it only when the
     `persistent-storage` permission is `granted`; `denied` resolves false;
     `prompt` follows the host (headless host answers as the manual page
     expects; confirm in Phase 0 with the cases). `persist-persisted-match`
     requires both results to agree.
   - Add `persistent-storage` to the accepted permission query names and to
     the store used by `test_driver.set_permission`
     (`permission-query.https.any.js` checks the query result is a
     `PermissionStatus` with a valid state).
   - In a sandboxed/opaque iframe, `persisted()`, `estimate()` and `persist()`
     reject with that realm's `TypeError`; in a non-sandboxed iframe they
     must not reject (`opaque-origin.https.window.js`). In frames that inherit
     the origin (`srcdoc`, `about:blank`, same-origin URL), the manager works
     and reads the inherited origin's usage (`inherited-origin`).
5. **`navigator.storageBuckets` is a real manager over the same handle.**
   New module in `zip-js`, exposed in window and worker realms, with the
   `storage-buckets.idl` shape (`StorageBucketManager`, `StorageBucket`,
   `StorageBucketOptions`, `StorageBucketDurability`):
   - bucket names are validated (1–64 chars, lowercase ASCII
     `a-z0-9_-`, first char alphanumeric); invalid names reject `open()` and
     `delete()` with `TypeError` (`bucket_names`);
   - `open(name, options)` creates or returns the bucket record for the
     storage key, with `quota` (finite safe integer 1..`Number.MAX_SAFE_INTEGER`,
     values outside reject `TypeError`), `durability` (`relaxed` by default),
     `expires` (default null, epoch ms), `persisted` (default false); `keys()`
     returns stored names sorted alphabetically; `delete(name)` removes the
     record and makes existing handles reject `UnknownError`, and reopening the
     name creates a fresh record (`storage_bucket_object`);
   - `StorageBucket` exposes `name`, `indexedDB`, `caches`, `estimate()`,
     `persisted()`, `durability()`, `expires()`, `setExpires()`; `estimate()`
     returns a quota equal to the requested bucket quota (clamped by the
     storage key quota for `buckets_storage_policy`) and usage from the
     bucket's own stores, so a Cache write increases it; deleting the bucket
     makes `persisted`/`durability`/`expires`/`setExpires` reject
     `UnknownError`;
   - in an opaque origin, `open`, `keys` and `delete` reject `SecurityError`
     without throwing synchronously (`opaque-origin` and the sandbox page);
   - in a detached iframe, calling through a cached manager rejects with the
     iframe realm's `TypeError` (`detached-iframe.https.html`), even after
     the frame is removed;
   - `bucket-storage-policy` rejects quota 0, negative and above
     `Number.MAX_SAFE_INTEGER`.
6. **Usage accounting is shared by the stores that own the bytes.** The
   storage handle keeps a small usage map per storage key (and per bucket):
   bytes for caches, IndexedDB and service worker registrations. The minimal
   stores needed by the `storage/` cases are:
   - an IndexedDB surface sufficient for `estimate-indexeddb`,
     `estimate-usage-details-indexeddb`, `bucket-quota-indexeddb` and the
     partitioned helper: `indexedDB.open`/`deleteDatabase`, database with
     `createObjectStore`, `transaction`, `objectStore.add`/`put`, request
     `onsuccess`/`onerror`/`onupgradeneeded`, storing values including `Blob`
     and counting their bytes; enforce the bucket quota with a transaction
     abort whose error is `QuotaExceededError`;
   - a CacheStorage surface sufficient for `estimate-usage-details-caches`,
     `partitioned-estimate-usage-details-caches` and `bucket.estimate`:
     `caches.open`/`delete`, `cache.put(key, Response)` counting response
     bytes, `cache.delete`;
   - a service worker registration surface sufficient for
     `estimate-usage-details-service-workers` and the matching partitioned
     case: `navigator.serviceWorker.register(url)` resolving a registration
     with `installing`/`waiting`/`active` and `statechange`/`activated`,
     `unregister()`, with a stored registration counted in usage. Bound these
     to the calls the storage cases make; the owning `IndexedDB/`,
     `service-workers/` and `fs/` plans still own the rest. Use the existing
     `zip-net` storage-access partition state so estimates are keyed by the
     same top-level site + origin pair, and a cross-site window reports 0
     usage (`partitioned-*`).
7. **The harness stays honest.** Only the permission state for
   `persistent-storage` and, if needed, the manual persist page's granted
   answer come from the harness. No test-only bypass of names, quotas,
   partitioning, events or detached-frame errors. If the manual page can be
   satisfied by the normal API and the permission granted through
   `test_driver.set_permission`, use that; else add a narrow manual driver
   and record the synthetic prompt in `gaps.md`.
8. **The record changes only after the real run.** Expectation lines are
   removed only for files the fresh run reports as `pass`. Regenerate
   `docs/conformance/webstorage.md` and `docs/conformance/storage.md` (and
   any other page that moves) with `tests/tools/conformance-pages.py` from
   the fresh results; update the global table in
   `docs/conformance/README.md` when the whole score moves. Never edit a
   number by hand.
9. **Honest limits stay written down.**
   - `docs/conformance/gaps.md`: quotas are fixed engine limits, not the
     browser's disk-based adaptive quota; the persistent-storage prompt is
     headless; the minimal IDB/Cache/SW stores only cover the storage cases.
   - `zip-engine/AGENTS.md` (or its topic file): the shared `StorageHost`
     handle, its bounded state, storage-key and top-level-context rules, quota
     limits and usage accounting.
   - `zip-js/AGENTS.md` / `zip-js/agents/window.md`: the rebuilt `Storage`
     binding, `StorageEvent`, `StorageManager`, `StorageBucket*`, and the
     `persistent-storage` permission.
   - `tests/tools/wpt-harness/AGENTS.md`: any manual-page driver and the
     permission setup for the persist page.

## Phase 0: fresh baseline and page reading

No behaviour change. Only honest numbers and the facts the phases depend on.

- Check `git status` and do not overwrite other agents' uncommitted work.
- Run the two scopes and compares:
  `tests/tools/run-subdir.sh webstorage/` and
  `tests/tools/run-subdir.sh storage/`; record the result lines and compare
  lines; confirm the baselines
  above (webstorage 26 lines, 4 pass, 20 fail, 2 skip, 39 expectation lines;
  storage 29 lines, 27 fail, 2 skip, 5 scored files).
- Run both with `--details` and list the exact first failure per file; confirm
  which 4 `webstorage/` files pass and why `inherited-origin.window.js` is
  skipped, why the two `-manual.html` pages are skipped, and whether
  `persist-permission-manual.https.html` runs or is skipped.
- Read `zip-js/src/storage.rs`, `zip-js/src/permissions.ts`, the `StorageEvent`
  alias, `zip-js/src/window/js/receivers.ts`, `zip-js/src/realm/session.rs`,
  `zip-js/src/realm/frames.rs`, `zip-js/src/js_modules.rs` and
  `zip-js/scripts/bundles.json` to decide the module install order (window
  and worker) and the host bridge shape.
- Check `tests/tools/wpt-harness` for: `.any.js` globals (window only or
  worker too), the `[SecureContext]` HTTPS listener for `.https.` files,
  `test_driver.set_permission` names reaching the store, and the popup /
  `noopener` / named-window behavior of the harness `window.open` wrapper
  (the `window-management` plan and `zip-js/agents/window.md` describe the
  current proxy/hidden-iframe split).
- Check `zip-net` / `zip-js` storage partition state (`StorageAccessContext`,
  cookie partition keys) to reuse one key for localStorage partition and
  estimates; confirm whether `document.domain` changes any origin key today
  (it must not change storage).
- Gate: baselines recorded; passers, skips and manual-page behavior confirmed;
  fast suites (`url/`, html5lib) green.

## Phase 1: engine storage core

- In `zip-engine`, add the shared `StorageHost` handle (Decision 1): plain
  data, bounded, per browser context; origin-keyed `localStorage` partition,
  top-level-context `sessionStorage` with copy-on-open for a popup with an
  opener and no copy for `noopener`/named reopen, quota constants and
  `QuotaExceededError` result, mutation queue for events with source URL and
  old/new values, and per-origin/per-bucket usage counters.
- Wire it to the realm lifecycle: `Page`/frame realms read and write the
  handle through host functions installed by `zip-js`; a popup or frame gets
  the storage context of its creator/top-level context; a reload keeps
  `localStorage` and drops the document's `sessionStorage` view but keeps the
  tab store when the top-level context stays.
- Keep the handle free of DOM/realm types and out of `zip-ffi`; the existing
  `StorageAccessContext` partition key is shared, not duplicated.
- Gate: scratch probes show a frame reads a parent's `localStorage` write, a
  cross-site frame does not, a reload keeps `localStorage`, and a
  `QuotaExceededError` appears once the bounded quota is filled; `cookies/`
  and `storage-access-api/` subsets that share the partition state do not
  move; fast suites green.

## Phase 2: storage binding and `StorageEvent` in `zip-js`

- Rebuild `zip-js/src/storage.rs` over host calls (Decision 2): argument
  checks, WebIDL conversions (`unsigned long` key index, string conversions),
  Proxy traps for string and symbol keys, hidden prototype members,
  built-in protection, quota error propagation, named get/set/delete/enumerate
  and `Object.getOwnPropertyNames`/`Object.keys`/`in`.
- Add `StorageEvent` (Decision 3) as a real class, installed in window
  realms; connect event delivery to the engine mutation queue so a mutation in
  one document queues `StorageEvent`s for other same-origin documents of the
  same store as tasks, with the receiver's `storageArea` object, source URL,
  key/old/new values, one event for `clear()` and none for a no-op write.
- Do not regress `storage-access-api/`, `webmessaging/` or other areas that
  read `StorageEvent`, `localStorage` or `sessionStorage`.
- Gate, before and after:
  - `defineProperty`, `missing_arguments`, `set`, `symbol-props`,
    `storage_builtins`, `storage_key`, `storage_string_conversion`,
    `storage_supported_property_names`, `storage_getitem`, `storage_enumerate`,
    `storage_in`, `storage_indexing`, `storage_clear`, `storage_removeitem`,
    `storage_length`, `storage_set_value_enumerate`;
  - `event_constructor`, `event_initstorageevent`;
  - the already passing `webstorage/` files stay green; `npm run build` in
    `zip-js/`; fast suites green.

## Phase 3: cross-document storage, session scope and quotas

- Complete the event and sharing rules for frames and popups: events cross
  same-origin child/parent frames and opener/popup windows (the `event_local_*`
  and `event_session_*` HTML cases, `event_basic`, `event_body_attribute`,
  `event_case_sensitive`, `event_setattribute`, `event_no_duplicates`,
  `document-domain`), `sessionStorage` is copied to a popup with an opener,
  closed on `noopener`, reused on a named reopen, and shared by same-origin
  frames; `localStorage` follows the storage key partition including the
  `about:blank` third-party popup case; quotas are enforced independently for
  local and session stores.
- Exercise the quota cases with the real loop; do not add a test-only shortcut
  for the 22 s runs: the store must fill the bounded quota quickly enough to
  finish inside the per-file limit (measure the two quota files; if the 20 s
  limit is too close, choose a smaller written quota that still satisfies the
  upward-saturation assertions, or keep a faster key/value accounting; do not
  change the runner limit without a baseline measurement).
- Gate, before and after:
  - all remaining `webstorage/` `.html` files and the script lines:
    `event_basic`, `event_body_attribute`, `event_case_sensitive`,
    `event_local_*`, `event_no_duplicates`, `event_session_*`,
    `event_setattribute`, `event_local_window_open_oldvalue`,
    `document-domain`, `storage_local_window_open`,
    `storage_session_window_open`, `storage_session_window_noopener`,
    `storage_session_window_reopen`,
    `localstorage-about-blank-3P-iframe-opens-3P-window.partitioned`,
    the four quota files, and `inherited-origin.window.js`;
  - `webstorage/` scope compare reaches its target, or every remaining line
    has a named reason in the expectation file;
  - `storage-access-api/`, `cookies/`, `webmessaging/` subsets do not move;
    fast suites green.

## Phase 4: `StorageManager`, permission and worker exposure

- Add `navigator.storage` and `StorageManager` (Decision 4) in window and
  worker realms, with the `storage.idl` shape (`estimate`, `persisted`,
  `persist` in window only, `StorageEstimate` dictionary) and real numbers
  from the storage handle: usage, positive quota, `usageDetails` object with
  per-store entries when non-zero; parallel calls; `persisted` default false;
  `persist`/`persisted` agreement and permission behavior; `TypeError`
  rejection in sandboxed/opaque frames; working inherited-origin frames.
- Add `persistent-storage` to the permission store and query names; wire
  `test_driver.set_permission`; add the `StorageManager`/`StorageEstimate`
  idlharness shape; expose in workers without `persist`.
- Gate, before and after:
  - `storagemanager-estimate`, `storagemanager-persisted`,
    `storagemanager-persist`, `storagemanager-persist-persisted-match`,
    `persisted`, `permission-query`, `idlharness`, `opaque-origin`,
    `inherited-origin`, `storagemanager-persist.worker`;
  - `permissions/` cases that query permissions do not move;
  - fast suites green.

## Phase 5: Storage Buckets core

- Add `navigator.storageBuckets` and `StorageBucketManager`/`StorageBucket`
  (Decision 5) in window and worker realms over the storage handle: bucket
  records per storage key with quota, durability, expires, persisted; name
  validation; sorted `keys()`; delete semantics and `UnknownError` on stale
  handles; `estimate`/`persisted`/`durability`/`expires`/`setExpires`;
  `open` quota policy validation; opaque-origin `SecurityError`; detached
  iframe `TypeError`; `storage-buckets.idl` idlharness shape in window and
  worker.
- Add the `caches` and `indexedDB` handle attributes only when their stores
  exist (Phase 6); keep them present and functional for the bucket object
  cases.
- Gate, before and after:
  - `buckets_basic`, `bucket_names`, `storage_bucket_object` (except the
    Cache/IDB parts until Phase 6), `bucket-storage-policy`,
    `buckets_storage_policy`, `opaque-origin`, `detached-iframe`,
    `idlharness-worker`;
  - `IndexedDB/storage-buckets.https.any.js` probe recorded for Phase 6;
  - fast suites green.

## Phase 6: usage details and the bounded backing stores

- Add the per-storage-key usage accounting and the minimal IndexedDB,
  CacheStorage and service worker registration surfaces named in Decision 6,
  bounded to the calls the `storage/` cases make, partitioned by the same
  top-level site + origin key, and counted in bytes:
  - IndexedDB: `indexedDB.open`/`deleteDatabase`, `createObjectStore`,
    `transaction`, `add`/`put`, request success/error/upgrade events, `Blob`
    values, quota-abort with `QuotaExceededError` per bucket;
  - CacheStorage: `caches.open`/`delete`, `cache.put(String|Request,
    Response)` and `cache.delete`; `bucket.caches` shares the bucket store;
  - service worker registrations: `navigator.serviceWorker.register` /
    `unregister`, registration lifecycle states and `statechange` to
    `activated`, counted in usage.
- Make `navigator.storage.estimate()` report `usage`, `quota` and
  `usageDetails` (`caches`, `indexedDB`, `serviceWorkerRegistrations`) from
  these stores, and make `bucket.estimate()` use the bucket quota and usage;
  the partitioned helper frames read the same handle through the cross-site
  window partition, so cross-site usage is 0.
- Gate, before and after:
  - `estimate-parallel`, `estimate-usage-details`,
    `estimate-usage-details-caches`, `estimate-usage-details-indexeddb`,
    `estimate-usage-details-service-workers`, `estimate-indexeddb`,
    `bucket-quota-indexeddb`, the Cache part of `storage_bucket_object`,
    and the three `partitioned-estimate-usage-details-*` files;
  - prove the accounting is real: a write of 1 MiB to a cache or a database
    moves the reported usage and a cross-site window stays at 0;
  - record the `IndexedDB/`, `service-workers/` and `fs/` probe lines that
    move, without claiming their areas;
  - fast suites green.

## Phase 7: manual persist page, record, docs and completion

- Run the `webstorage/` and `storage/` scopes with `run-subdir.sh`, compare
  each with `--scope SCOPE --complete`, and remove expectation lines only for
  files the fresh scope runs pass. For the two
  skipped `webstorage` manual pages (`storage_local-manual.html`,
  `storage_session-manual.html`), either leave a skip line whose reason names
  the manual check, or drive them honestly if the suite already expects it;
  do not claim them as passes unless the run reports pass.
- If `persist-permission-manual.https.html` still fails after the
  `persistent-storage` grant path, add a narrow manual-page driver in
  `tests/tools/wpt-harness` that supplies the granted prompt answer through
  the documented manual hook; keep the page's own assertions deciding the
  result and record the synthetic prompt in `gaps.md`.
- Regenerate `docs/conformance/webstorage.md`, `docs/conformance/storage.md`
  and any other moved page with `tests/tools/conformance-pages.py`; update
  the global table in `docs/conformance/README.md` from the fresh run. State
  the counts in the task report.
- Update the owning docs (`gaps.md`, `zip-engine/AGENTS.md` or its topic
  file, `zip-js/AGENTS.md` / `agents/window.md`,
  `tests/tools/wpt-harness/AGENTS.md`) with the storage, event, quota,
  bucket, usage and manual-driver invariants.
- Run the workspace checks: `cargo fmt --all -- --check`,
  `cargo clippy --workspace --all-targets -- -D warnings`,
  `cargo test --workspace`, the two fast suites (`url/`, html5lib), the two
  area scope compares, `npm run build` (plus verify) in `zip-js/`, and the
  touched crate checks for `zip-engine` and `zip-wpt-harness`. No `zip-ffi`
  ABI change, so the C smoke test is only needed if the ABI changes.
- Confirm no upstream case was edited, every remaining expectation line has
  a reason, and the diff stages only this plan's files.

## Work order

| Step | Gate (run before and after) | Expected result |
|---|---|---|
| 0. Baseline and page reading | `run-subdir.sh webstorage/`, `run-subdir.sh storage/` with details; fast suites; harness probes | baseline, passers, skips, manual and popup facts recorded |
| 1. Engine storage core | scratch sharing/quota/reload probes; `cookies/`, `storage-access-api/` subsets; fast suites | origin-keyed local, tab-scoped session, quota error, mutation queue, usage counters work |
| 2. `Storage` binding and `StorageEvent` | binding + event constructor files; `npm run build`; fast suites | the JS-only binding failures and `StorageEvent` lines pass; passers stay green |
| 3. Cross-document events, session scope, quotas | all remaining `webstorage/` files + `set.window.js`, quota files; regression subsets | `webstorage/` reaches its target or each remaining line has a named reason |
| 4. `StorageManager` + permission + worker | manager, permission, idlharness, opaque and inherited files; `permissions/` probe | manager lines pass in window and worker; permission store works |
| 5. Storage Buckets core | bucket basic/names/object/policy/opaque/detached/idlharness-worker | bucket core lines pass; Cache/IDB parts wait for step 6 |
| 6. Usage details + minimal backing stores | estimate, caches, indexeddb, service-workers, bucket IDB quota, three partitioned files; IndexedDB/service-workers probes | usage numbers move with real writes and partition correctly |
| 7. Record, docs and checks | scope runs, `conformance-pages.py`, workspace checks, fast suites | area pages 100 %, expectation files header-only (or documented skips), docs and gaps updated |

Every step keeps the same ritual as the other areas: the filtered run before
the change is the failing test (§16), then the touched crate's checks
(`npm run build` in `zip-js/`, `cargo fmt --check`,
`cargo clippy -p zip-engine --all-targets -- -D warnings`, the same for
`zip-wpt-harness`), the scope run, and the expectation file, record and topic
docs updated in the same change. The two fast suites stay green before every
commit.

## Risks

- **A vacuous pass from a JS-only store or fixed numbers.** The storage tests
  inspect cross-document visibility, events and byte accounting. If the handle
  still keeps per-realm maps or returns fixed `usage`/`quota`, the frames and
  estimate-increase cases fail or pass vacuously. Prove with a scratch probe
  that a frame write is visible to the parent, a cross-site frame sees a
  separate partition, and a 1 MiB write moves `usage` and `usageDetails`.
- **The quota loop and the 20 s limit.** The current quota files time out
  after 22 s because the loop never throws. With a bounded quota the loop
  ends quickly; measure wall time before choosing the limit and key/value
  sizing. Do not weaken the assertions or change the runner limit without a
  measured baseline.
- **Event delivery duplicates or misses.** `event_no_duplicates` checks a
  single event per mutation across a frame; `document-domain` checks an event
  across a `document.domain` frame. The delivery key is the storage key plus
  "other document", not a broadcast that includes the writer or sends twice
  through a parent/child link. Cancel queued events for a document that is
  gone, and bound the queue.
- **Session scope is not localStorage scope.** A popup with an opener gets a
  copy of sessionStorage; `noopener` and named reopen must not share or copy
  it; same-origin frames always share the top-level store. Getting this wrong
  passes some event tests and fails the popup/noopener/reopen cases.
- **Storage partitioning and `document.domain`.** The existing cookie
  partition key is reused, not re-derived. `document.domain` changes the
  document's domain but not its storage key, and the frame must still receive
  the event. Check `storage-access-api/` and `cookies/` when the shared key
  changes.
- **Popup and window plumbing.** The harness `window.open` wrapper creates
  hidden iframes or proxies depending on the URL. The storage handle must
  attach to the popup's realm and make `opener.localStorage`/
  `popup.sessionStorage` reads point at the right store through the wrapper,
  without changing the existing `window-management` behavior. Phase 0 maps
  this path first.
- **Detached iframe error realm.** `detached-iframe.https.html` compares the
  rejection with the iframe's own `TypeError` constructor after removal. The
  cached manager must reject with the realm's error, not the parent's or a
  host error object, and must not panic when the realm/frame is gone.
- **Minimal IDB/Cache/SW surfaces can sprawl.** `estimate-usage-details-*`,
  `bucket-quota-indexeddb` and `storage_bucket_object` need real writes and
  quota failures. Bound each store to the calls the `storage/` cases make,
  keep the rest in the owning area plans, and record the probe lines that
  move in `IndexedDB/`, `service-workers/` and `fs/` without claiming their
  areas.
- **The worker/`any.js` lines.** `storagemanager-estimate`, `persisted`,
  `estimate-*`, `buckets_*` and the idlharness files run in a worker global
  too. Install the manager and bucket manager in worker realms (without
  `persist`), and make the tests choose their own global as WPT does; do not
  special-case the harness.
- **Unrelated uncommitted work.** The tree holds many changes from other
  agents. Stage only this plan's files and do not overwrite their changes.

## Done when

- A fresh `webstorage/` run reports **24 test files: 24 pass, 0 fail, 0 skip**
  (or every remaining skipped manual page carries a documented skip line with
  its reason) and `tests/zip-expectations/wpt.webstorage.expectations` holds
  no unexplained line; every script-test line passes or carries a named
  reason.
- A fresh `storage/` run reports **5 test files: 5 pass, 0 fail, 0 skip** and
  `tests/zip-expectations/wpt.storage.expectations` holds no unexplained line;
  the `webstorage/` and `storage/` pages and the global table carry the
  numbers from that run.
- The storage handle owns the origin-keyed local store, tab-scoped session
  store, quota, mutation queue and per-storage-key usage; the `Storage`
  binding, `StorageEvent`, `StorageManager` and buckets pass their IDL and
  behavior cases; the minimal IDB/Cache/SW stores are bounded and documented.
- The invariants are in the owning `AGENTS.md` / topic docs, `gaps.md` states
  the quota, headless-prompt and minimal-store limits, and no upstream file
  under `tests/wpt` was edited.
- Workspace checks, the two fast suites, the touched crate checks and both
  area compares pass.

## Not this plan

- Full IndexedDB, Cache Storage, service worker or file system access
  implementations beyond the calls the `storage/` cases make; their own
  areas keep their plans and records.
- The `storage-access-access` cookie partition, `Sec-Fetch-Storage-Access`
  headers or `StorageAccessHandle` beyond the localStorage partition and
  `StorageAccessContext` reuse this plan needs; those stay in
  [`storage-access-api-plan.md`](storage-access-api-plan.md).
- Real disk persistence across browser sessions, real user prompts for
  `persist()`, adaptive disk-based quotas, or a `zip-ffi`/`zip-shell` storage
  API.
- A new suite runner, CI scope list or `longtail-areas.txt` change; both
  areas run through the existing long-tail harness.
