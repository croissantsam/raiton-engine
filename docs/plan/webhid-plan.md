# The webhid work plan

This plan brings the `webhid/` area from its recorded baseline to 100 % of the
in-scope test files at the pinned WPT revision. The test rules stay in §16
([`07-testing.md`](../07-testing.md)): the suite is the test, no upstream case
changes, and every count comes from a run. The engine boundary stays in
[`03-architecture.md`](../03-architecture.md): the page API is realm state in
`zip-js`, the frame permissions-policy state is page state in `zip-engine`, and
the shell and `zip-ffi` see nothing new.

## Status

Not started. No WebHID code exists in `zip-js` or `zip-engine` at pin
`3d7a5a5`: there is no `navigator.hid`, no `HID`, `HIDDevice`,
`HIDConnectionEvent` or `HIDInputReportEvent` interface, no `hid`
permissions-policy feature and no `WorkerNavigator.hid`. The plan starts at
Phase 0 (a fresh baseline and prerequisite check). The limit is in
[`conformance/gaps.md`](../conformance/gaps.md).

## Where webhid stands

Taken from `tests/zip-expectations/wpt.webhid.expectations` and
`docs/conformance/webhid.md` at pin
`3d7a5a5ccb0373abe7072dab20be08072ac99753` on 2026-12-22:

- **3 scored `.html` test files: 0 pass, 3 fail, 0 skip, 3 remaining** (0.0 %
  of all remaining). The score counts the three `.https.sub.html` files:
  - `webhid/hid-allowed-by-permissions-policy.https.sub.html`: `6 tests, 0
    passed, 5 failed, 1 timed out`. The file is served with the sidecar
    `Permissions-Policy: hid=*`. It checks that `navigator.hid.getDevices()`
    resolves in the top-level document, in a same-origin iframe, in a worker
    of a same-origin iframe, in a cross-origin iframe with `allow="hid"`, in
    a worker of a cross-origin iframe with `allow="hid"`, and in a top-level
    dedicated worker.
  - `webhid/hid-allowed-by-permissions-policy-attribute.https.sub.html`: `5
    tests, 0 passed, 5 failed`. No header. It sets `allow="hid"` on the iframe
    for the same four frame and worker cases, plus the top-level worker.
  - `webhid/hid-allowed-by-permissions-policy-attribute-redirect-on-load.https.sub.html`:
    `4 tests, 0 passed, 4 failed`. It loads `redirect-on-load.html#URL` in an
    iframe with `allow="hid"`; the loaded document assigns
    `document.location` to the URL in the hash. Same-origin relocation and its
    same-origin worker stay allowed; cross-origin relocation and its worker
    are unavailable.
- **`webhid/idlharness.https.any.js` is not a scored `.html` file** but its
  `fail` line is in the expectation file: `73 tests, 20 passed, 53 failed, 0
  timed out`. It runs `idl_test(['hid'], ['html', 'dom'])` and builds
  `navigator.hid`. The 20 passes come from HTML and DOM checks that already
  exist. The `.any.js` file also runs a worker variant, which needs
  `WorkerNavigator.hid` and the `[Exposed=DedicatedWorker,ServiceWorker]`
  interfaces in a worker realm.
- **`webhid/unload-iframe.https.window.js` passes whole** (2/2, credited as
  `pass` in `target/wpt.webhid.results`). It loads a `srcdoc` iframe that calls
  `navigator.hid.getDevices()` and `navigator.hid.requestDevice({filters: []})`
  and removes the iframe at once. It passes today because the thrown
  `TypeError` inside the `srcdoc` script never settles or fails the test. Once
  `navigator.hid` exists, both promises are created and the frame removal must
  settle them without a crash; keep this file passing.
- `tests/wpt/webhid/resources/common.js` defines `compareDataViews` and
  `oninputreport`, but no pinned scored case uses them.
- The IDL is `tests/wpt/interfaces/hid.idl` (WebHID, `https://hid.spec.whatwg.org/`):
  - `[SecureContext] partial interface Navigator { [SameObject] readonly
    attribute HID hid; }` and the same partial on `WorkerNavigator` for
    `DedicatedWorker` and `ServiceWorker`.
  - `HID : EventTarget` (`Exposed=(DedicatedWorker,ServiceWorker,Window)`),
    `onconnect`, `ondisconnect`, `getDevices()`, and `requestDevice(options)`
    which is `[Exposed=Window]` only.
  - `HIDDevice : EventTarget` with `oninputreport`, `opened`, `vendorId`,
    `productId`, `productName`, `collections`, `open`, `close`, `forget`,
    `sendReport`, `sendFeatureReport`, `receiveFeatureReport` and the device
    dictionaries (`HIDDeviceRequestOptions`, `HIDDeviceFilter`,
    `HIDCollectionInfo`, `HIDReportInfo`, `HIDReportItem`, and the rest of
    `hid.idl`).
  - `HIDConnectionEvent` and `HIDInputReportEvent`, both constructible with
    `(type, eventInitDict)` and required dictionary members.
- The feature name is `hid` for the policy header, the `allow` attribute and
  the default allowlist (`self`). The permission name is `hid`.
- `webhid` runs through `tests/tools/run-subdir.sh` one scope at a time
  (`tests/tools/longtail-areas.txt`, 20 second per file limit).
  `tests/tools/run-subdir.sh --list webhid` shows its scopes.

What the engine already has:

- Every page and frame realm has an `EventTarget` with `addEventListener`,
  `removeEventListener` and `dispatchEvent`.
- The harness serves `.https.` files over its HTTPS listener and has a `www`
  cross-origin host, so `isSecureContext` is true for all `webhid/` files and
  the cross-origin `https://{{domains[www]}}` iframes can load.
- The harness serves `.headers` sidecars next to a test file, so the
  `Permissions-Policy: hid=*` header of
  `hid-allowed-by-permissions-policy.https.sub.html.headers` goes on the wire.
- A secure-context gate exists in `zip-js` (`isSecureContext` in `mixed.ts`),
  used by other `[SecureContext]` interfaces.
- `zip-js/src/netinfo.ts`, `zip-js/src/bluetooth/` and
  `zip-js/src/eyedropper.ts` are templates for an interface module with
  `[SameObject]` navigator attributes, illegal constructors, prototype getters
  and `hide_interfaces` entries.
- A worker realm exists (`zip-js/src/worker/`) with `WorkerGlobalScope` and
  `DedicatedWorkerGlobalScope`, and the harness serves `.any.worker.js`
  wrappers. `new Worker` and `importScripts` exist.
- Frames load documents and run scripts in their own realm; `postMessage`
  between parent and frame works (used by the permissions-policy helper).

What the engine is missing:

- **No WebHID surface.** No `navigator.hid`, no `HID*` interfaces, no
  dictionaries, no `WorkerNavigator.hid`.
- **No permissions-policy model.** `zip-engine` does not parse the
  `Permissions-Policy` response header, does not read the `iframe.allow`
  attribute, and does not inherit a policy into child frames or workers.
  `sensors.ts` has a local `policyAllows` that reads `globalThis.frameElement`
  (same-origin only), and `document.permissionsPolicy` is an `xhr` stub whose
  `features()` returns only `['sync-xhr']`.
- **No policy container on navigation.** A frame load computes no policy, and
  a same-document or frame navigation (the redirect-on-load case assigns
  `document.location` in the frame) does not carry a delegated policy or drop
  it on a cross-origin target.
- **No worker policy inheritance.** A dedicated worker realm has no owner
  document policy and no `WorkerNavigator` object that the policy can gate.
- **Unverified harness prerequisites.** Phase 0 confirms whether
  `fetch_tests_from_worker` resolves the worker's tests into the parent file,
  whether the worker realm has `navigator`/`WorkerNavigator`, whether
  `iframe.allow` is reflected on the element, whether a frame's
  `document.location` assignment navigates, and whether a `.sub.html` file
  gets the templated `{{domains[www]}}` substitution in iframe URLs.

## Decisions, before any code

1. **Model the IDL surface, not test stubs.** Add the full `hid.idl` surface
   (prototype chain, `Symbol.toStringTag`, constructor `name`/`length`,
   attribute descriptors, dictionaries conversion) so `idlharness` passes
   whole, with `requestDevice` on `HID` present only in a window realm.
2. **Gate on the secure context.** All WebHID interfaces and `navigator.hid`
   are `[SecureContext, Exposed=...]`. Install them only when
   `isSecureContext === true`. The harness files are `.https.`, so this must
   not hide the API from them.
3. **No device source, no prompt, no invented events.** `getDevices()`
   resolves with an empty sequence when the `hid` policy allows the call, and
   rejects with `SecurityError` when the policy disallows it. That is the
   spec-consistent answer for a host with no HID devices and no permission
   grant. Do not invent devices, `connect`/`disconnect` events or input
   reports. `open`, `close`, `forget`, `sendReport`, `sendFeatureReport` and
   `receiveFeatureReport` keep the spec exception for a missing device or
   closed device; the pinned scored files do not exercise them, so record the
   untested parts in `docs/conformance/gaps.md`.
4. **One real permissions-policy path, shared, not a WebHID check.** Read the
   `Permissions-Policy` response header in `zip-engine`, read `iframe.allow`,
   compute the inherited policy for a child frame document and its workers,
   and carry it across frame navigation. The `hid` feature is one entry in
   that table. Do not add a WebHID-only boolean to the engine, and do not
   build the full `document.permissionsPolicy` API unless a pinned WebHID case
   needs it. Keep the `permissions-policy/` area's expectation file and page
   untouched unless its own scope runs move; use its cases only as checks.
5. **Follow the allowlist rules the tests express.** Default allowlist `self`;
   `Permissions-Policy: hid=*` allows the top-level document and same-origin
   frames and delegates to cross-origin frames only through `allow="hid"`; a
   cross-origin frame without `allow="hid"` is disallowed even under a `*`
   header; a worker inherits its owner document's policy; a same-origin
   relocation keeps the delegated policy while a cross-origin relocation
   loses it. Encode the HTML/Permissions Policy policy-container rules once,
   not branch by test URL.
6. **Keep the change in `zip-js` and `zip-engine`.** No `zip-net`, `zip-ffi`
   or `zip-shell` change is expected. No brick under `third-party/` is
   involved. The harness changes only if Phase 0 finds a missing bridge that
   the tester itself needs (for example `fetch_tests_from_worker` or a
   cross-origin `postMessage` shape), and any harness change gets its own note
   in `tests/tools/wpt-harness/AGENTS.md`.
7. **Respect module install order.** Follow the feature-module contract in
   `zip-js/src/lib.rs` and `zip-js/agents/script-modules.md`: one small
   fragment module in `zip-js/src/webhid/` installed after the event setup and
   before `hide_interfaces`, its bundle added to `scripts/bundles.json`, then
   `npm run build` and `npm run verify`. Add every new interface name to
   `hide_interfaces`. Record the invariants in `zip-js/agents/webhid.md` and
   update the index in `zip-js/agents/interfaces.md`.
8. **Do not touch the `permissions-policy/` record, `webusb/`, `serial/` or
   `bluetooth/` expectations.** They share the policy code and the `Worker`
   realm. Use them as regression gates, and update an area only from its own
   scope runs.

## Phase 0: a fresh baseline and prerequisite check

No behavior change. Only honest numbers and the first failure messages.

- Run `tests/tools/run-subdir.sh webhid` (or
  `cargo run -p zip-wpt-harness -- webhid --out target/wpt.webhid.results
  --timeout 20 --details`), record wall time, and compare with
  `tests/zip-expectations/wpt.webhid.expectations --complete`.
- Capture with `--details` the first failure of each scored file and of
  `idlharness.https.any.js`, including which of the 20 IDL checks pass today
  and the exact missing-interface errors.
- Confirm in the harness and realm code:
  - the `Permissions-Policy: hid=*` sidecar reaches the top-level document
    response and is visible to the engine (`zip-engine` navigation);
  - `iframe.allow` is reflected on the element and readable when a frame
    loads;
  - `redirect-on-load.html#URL` loads in a frame, fires `load`, and its
    `document.location` assignment navigates the frame (same-origin and
    cross-origin `www`);
  - `new Worker(...)` in a page and in an iframe works, with
    `importScripts('/resources/testharness.js')`, and
    `fetch_tests_from_worker` merges the worker's tests into the parent
    result count;
  - the worker realm exposes `navigator` and `WorkerNavigator`, and the
    `idlharness.https.any.js` worker variant runs.
  Write down any missing bridge as a Phase 5 task or a separate harness
  note. Do not add a stub that hides it.
- Gate: `zip-conformance compare --complete` is green on the baseline and the
  two fast suites (`url/`, html5lib) stay green.

## Phase 1: the WebHID IDL surface in `zip-js`

Add `zip-js/src/webhid/` (TypeScript classes in the bundle, like
`zip-js/src/bluetooth/`), secure context only:

- `Navigator.hid`: `[SameObject] readonly attribute HID hid`, one `HID`
  instance per window realm, absent in an insecure context and in a worker.
- `HID : EventTarget` with `onconnect` and `ondisconnect` event-handler
  accessors (dispatch to listeners when set), `getDevices()` and
  `requestDevice(options)` in a window realm. In a worker realm `HID` has no
  `requestDevice`.
- `HIDDevice : EventTarget` with `oninputreport`, the read-only attributes
  (`opened` false, `vendorId`, `productId`, `productName`, `collections`) and
  the six promise methods. No constructor (the IDL has none): the global is
  not constructible, and internal construction builds device objects only if
  a device exists. With no device source, no device objects are created.
- `HIDConnectionEvent` and `HIDInputReportEvent` with constructors that
  convert `HIDConnectionEventInit` and `HIDInputReportEventInit` (required
  `device`, `reportId`, `data`) and throw `TypeError` on a missing required
  member; `[SameObject] device` and the other read-only attributes.
- The dictionaries (`HIDDeviceRequestOptions`, `HIDDeviceFilter`,
  `HIDCollectionInfo`, `HIDReportInfo`, `HIDReportItem` and the remaining
  members of `hid.idl`): conversion at the boundary of every method that
  takes them, so `requestDevice()` validates `filters` as a required sequence
  and rejects with `TypeError` when it is missing.
- `Symbol.toStringTag`, constructor `name`/`length`, and prototype getters
  with the descriptor shape the receiver pass expects (see the proximity
  Phase 5 regression: accessor guards must keep getter/setter `name` and
  `length`).
- Add the interface names to `hide_interfaces`.

Gate: `webhid/idlharness.https.any.js` moves from `20 passed, 53 failed`
toward every window check, and `webhid/unload-iframe.https.window.js` stays
passing (both promises now exist; frame removal must not crash).

## Phase 2: worker exposure and the worker variant of idlharness

- Give a dedicated worker realm `WorkerNavigator` (if the realm lacks it) and
  a `[SameObject]` `hid` attribute on it, secure context only.
- Expose `HID`, `HIDDevice`, `HIDConnectionEvent` and `HIDInputReportEvent`
  in the worker realm as `[Exposed=(DedicatedWorker,ServiceWorker)]` says, and
  do not expose `requestDevice` there.
- Confirm `idlharness.https.any.js`'s worker variant runs in the harness and
  passes its worker checks.

Gate: `webhid/idlharness.https.any.js` is green whole in both its window and
worker runs. `webhid/unload-iframe.https.window.js` stays passing.

## Phase 3: the permissions-policy container for frames and workers

Add the smallest shared policy state that the `hid` cases need.

- In `zip-engine`, read the `Permissions-Policy` header of a document
  response (and the sidecar header the harness serves) and build the
  document's policy container: one parsed entry per feature name, with the
  allowable origins; the header may name several features separated by `,`,
  and a feature may be `*`, `self`, `()` or a quoted origin list. Treat a
  missing header as the default allowlist for each known feature (for `hid`,
  `self`).
- Read the `allow` attribute of an `iframe` element when its content
  document loads and delegate the listed features to the child document
  according to the iframe allowlist rules: a feature equals the top-level
  policy intersected with the iframe's own policy; same-origin child frames
  inherit the parent's policy without the attribute, and a cross-origin child
  gets a feature only when the parent has it and the `allow` attribute
  delegates it to that origin.
- Give a dedicated worker the policy of its owner document (intersected with
  any `Permissions-Policy` header of the worker script response if present).
- Expose the computed policy to the realm through the host object (for
  example a `zipHost` query "does this policy allow feature `hid` for this
  realm"), so `zip-js` reads it without touching DOM, CSS or frame internals
  from the embedding API. Keep the policy state on the page, not in a global.
- Do not add the public `document.permissionsPolicy` API in this phase unless
  a pinned WebHID case needs it; note the remaining gap in
  `docs/conformance/gaps.md`.

Gate: the three `webhid/` files now reach their test bodies instead of timing
out on missing policy/frame state; the shared bridge is checked with one
sibling case that already exists on the built code (`permissions-policy`
scope compared on its own, no expectation change) and `zip-wpt-harness --fetch`
stays green if the policy parse touches response headers.

## Phase 4: `getDevices`, `requestDevice` and frame unload

- `getDevices()`: reject with `SecurityError` if the realm's policy for `hid`
  disallows it; otherwise resolve with a fresh empty sequence (one promise,
  no device source, no permission prompt). A non-secure realm has no `hid`
  object at all.
- `requestDevice(options)`: validate the dictionary first, then apply the
  policy check (`SecurityError`), the user-activation check
  (`NotAllowedError`, as WebHID requires a gesture), and with no device
  source reject with `NotFoundError` for no matching device. The pinned cases
  only call it from `unload-iframe`, so this behavior is spec-aligned and
  untested; record it in `docs/conformance/gaps.md` rather than adding a
  test.
- Pending promises on a detached frame: when a frame realm is removed, its
  pending `getDevices`/`requestDevice` promises must settle or be dropped
  without a crash or a panic, and the `unload-iframe` file must remain 2/2.

Gate: `webhid/hid-allowed-by-permissions-policy-attribute.https.sub.html`
passes whole (5/5) and `webhid/unload-iframe.https.window.js` stays passing.
The header file's top-level and same-origin checks pass; cross-origin checks
wait for Phase 5 or 6 if the delegation or frame bridge is not complete yet.

## Phase 5: workers inside iframes

- Make `permissions-policy-hid-worker.html` load its worker, receive the
  `ready` message, call `navigator.hid.getDevices()` in the worker, and post
  the `availability-result` back through the page to the parent so
  `fetch_tests_from_worker` and the parent's message listener resolve.
- Confirm the worker inherits its owner document's policy, so the worker in a
  same-origin iframe is allowed under header `*` and under a delegated `allow`
  attribute, and a cross-origin iframe's worker needs `allow="hid"`.
- Fix only the harness or engine bridge that breaks this path (worker owner
  policy, `postMessage` forwarding, or `fetch_tests_from_worker`); record any
  new harness bridge in `tests/tools/wpt-harness/AGENTS.md`.

Gate: `hid-allowed-by-permissions-policy.https.sub.html` and
`hid-allowed-by-permissions-policy-attribute.https.sub.html` pass whole
(6/6 and 5/5), and the worker findings are covered by the same cases.

## Phase 6: redirect-on-load and policy on frame navigation

- Make a frame's `document.location` assignment navigate the frame, load the
  target in the frame realm, fire `load`, and apply the policy rules the
  redirect case expects: same-origin relocation keeps the delegated `hid`
  policy (and its worker), while a cross-origin relocation and its worker
  lose it even when the iframe has `allow="hid"`.
- Model this as policy-container computation on navigation, not a special
  case for `redirect-on-load.html`. Check whether the frame's origin change
  or the delegation must be reset; the tests are the authority. If the
  engine cannot encode the rule without a spec reference, record the decision
  next to the policy code.
- Gate: `hid-allowed-by-permissions-policy-attribute-redirect-on-load.https.sub.html`
  passes whole (4/4). Cross-check one redirect navigation case from
  `permissions-policy/` or `screen-wake-lock/` if frame navigation changes.

## Phase 7: record and completion

- After the recorded `webhid` runs, the area has **3 pass, 0 fail, 0 skip, 0
  remaining** (100 %), and `idlharness.https.any.js` passes whole. Remove the
  four `fail` lines from `tests/zip-expectations/wpt.webhid.expectations` and
  keep `unload-iframe.https.window.js` as a passing file in the results.
- Regenerate `docs/conformance/webhid.md` from the fresh run with
  `tests/tools/conformance-pages.py`, and update the global table in
  `docs/conformance/README.md` only if the whole-suite score moves (take the
  numbers from the run).
- Add `zip-js/agents/webhid.md`, add WebHID to the module list in
  `zip-js/agents/script-modules.md`, update `zip-js/agents/interfaces.md`, and
  update `zip-engine/AGENTS.md` (or the local topic file) for the
  permissions-policy container and iframe `allow` delegation.
- Record the real limits in `docs/conformance/gaps.md`: no HID device source,
  no permission prompt, no `connect`/`disconnect`/input-report events, no
  `document.permissionsPolicy` API unless Phase 3 adds it, and no tested
  report or feature-report path.
- Run `cargo fmt --all -- --check`,
  `cargo clippy --workspace --all-targets -- -D warnings`, `npm run verify`
  in `zip-js/`, the `webhid` scope compare, the two fast suites (`url/` and
  html5lib), and the sibling regression scopes (`permissions-policy` compared
  alone without changing its record, `bluetooth/idl`).
- Gate: workspace checks green, fast suites green, `webhid` 100 %, and no
  upstream case edited.

## Work order

| Step | Gate (run before and after) | Expected gain |
|---|---|---|
| 0. Fresh baseline and prerequisites | `webhid` scope run `--details` and compare `--complete` | exact counts, first failures, missing bridges recorded |
| 1. IDL surface in `zip-js` | `webhid/idlharness.https.any.js`, `unload-iframe` | window IDL checks pass |
| 2. Worker exposure | `idlharness` worker variant | worker IDL checks pass |
| 3. Policy container for frames and workers | `webhid` test bodies register; sibling policy check | `hid` policy computed per realm |
| 4. `getDevices`, `requestDevice`, unload | `hid-allowed-...-attribute.https.sub.html`, `unload-iframe` | 1 scored file passes |
| 5. Workers inside iframes | both `hid-allowed-...` header and attribute files | 2 scored files pass, 6/6 and 5/5 |
| 6. Redirect-on-load policy | `hid-allowed-...-attribute-redirect-on-load.https.sub.html` | 3 of 3 pass, 100 % |
| 7. Record sync and checks | `webhid` scope runs, fast suites, workspace checks | 3 pass, 0 fail; gaps recorded |

Every step follows the same ritual as the other areas: the filtered run before
the change is the failing test (§16), then the touched crate's checks
(`cargo fmt --check`, `cargo clippy -p zip-js --all-targets -- -D warnings`,
the `zip-js` TypeScript build and verify), the area compare, and the
expectation file and record updated in the same change. The two fast suites
stay green before every commit.

## Risks

- **Faking the policy result.** Making `getDevices()` resolve or reject on an
  ad-hoc condition would pass one file and break the other two. Keep one
  policy container per realm, computed from the response header, the iframe
  `allow` attribute and the parent policy, and gate it with the redirect case
  too.
- **A WebHID-only policy flag.** A boolean on the page set from the test URL
  would hide the missing policy model and break `permissions-policy` and
  sibling APIs later. Put the feature table in the engine and share it.
- **Scope creep into `permissions-policy/`.** Building the full
  `document.permissionsPolicy` API, reporting or all features is a separate
  area. Add only the parse, inheritance and query that `hid` needs, and keep
  the   `permissions-policy/` expectation file and page untouched unless its own
  scope runs move.
- **Inventing devices or events.** `HIDDevice` has no constructor and no
  device exists. Do not create fake devices to satisfy IDL checks. Only the
  object list in `idlharness` (`navigator.hid`) is built; the commented-out
  `HIDDevice` object lines are not.
- **Worker exposure details.** `HID` is exposed in workers but `requestDevice`
  is window-only. Do not install the window-only method in a worker, and do
  not claim a worker test that the harness does not actually run. Check
  whether the `.any.js` worker variant is executed by `run-subdir.sh` before
  counting it.
- **Frame navigation and unload.** Changing `document.location` in a frame or
  removing a frame with pending promises can regress unrelated frame cases.
  Re-run the frame-related fast checks and `unload-iframe` after Phase 4 and
  Phase 6, and never leave a panic in the realm teardown path.
- **Receiver descriptor shape.** The proximity regression showed the receiver
  pass breaks IDL accessor checks when getters or setters lose `name` and
  `length`. Check `idlharness` after every interface change, not only at the
  end.
- **HTTPS and cross-origin frames.** The cross-origin `www` iframe needs the
  HTTPS listener, the templated sub origin and working `postMessage`. If the
  harness does not serve `{{domains[www]}}` in the `.sub.html` iframe URLs,
  fix the harness template substitution, not the test.

## Done when

- `zip-conformance compare --complete` is green for `webhid/` with all three
  scored `.html` files passing whole and `idlharness.https.any.js` whole; the
  area is **3 pass, 0 fail, 0 skip, 0 not run**.
- `docs/conformance/webhid.md` and the global table carry counts from the
  fresh run, and `tests/zip-expectations/wpt.webhid.expectations` matches
  (no `fail` line left for `webhid/`).
- `zip-js` and `zip-engine` topic files state the WebHID surface and the
  permissions-policy container invariant; `docs/conformance/gaps.md` states
  the missing device source, prompt, events and untested report paths.
- Workspace checks, the `zip-js` build and verify, the two fast suites and the
  sibling regression scopes pass, and no upstream case was edited.

## Not this plan

- A real HID device backend (macOS IOHIDManager through a host boundary): the
  pinned cases need no device, and the engine has no hardware host hook. A
  device source would need its own plan and a `WindowHost`/page host boundary.
- Permission prompt UI, persistent permission storage, device chooser,
  `connect`/`disconnect`/input-report delivery, and report/feature-report
  transfer: no pinned case asserts them; record the gap.
- The browser harness's BiDi or WebDriver HID commands: no pinned `webhid/`
  file uses them.
- The full `document.permissionsPolicy` API and the `permissions-policy/`
  record, unless a WebHID case asks for them.
- Service worker exposure beyond what `idlharness` checks, if the harness
  runs no service worker variant for this area.
- Any brick under `third-party/`, `zip-ffi` or the shell.

## Commands

```sh
tests/tools/run-subdir.sh --list webhid
tests/tools/run-subdir.sh webhid
cargo run -p zip-wpt-harness -- webhid --out target/wpt.webhid.results --timeout 20 --details
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.webhid.expectations \
  --results target/wpt.webhid.results --complete
(cd zip-js && npm run build && npm run verify)
tests/tools/conformance-pages.py
```
