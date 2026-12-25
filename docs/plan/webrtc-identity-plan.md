# The WebRTC Identity work plan

This plan brings the `webrtc-identity/` area from the recorded baseline to 100 %
of its test files and of the `idlharness` record. The test rules stay in §16
([`07-testing.md`](../07-testing.md)): the suite is the test, no upstream case
changes, and every count comes from a run. The engine boundary stays in
[`03-architecture.md`](../03-architecture.md): the page API lives in `zip-js`,
the network stays behind the `zip-js` host traits, and the shell and `zip-ffi`
see nothing new.

## Where webrtc-identity stands

Taken from the record at pin
`3d7a5a5ccb0373abe7072dab20be08072ac99753` on 2026-12-22:

- `webrtc-identity/` holds **3 in-scope test files: 0 pass, 3 fail, 0 skip,
  0 not run** (0.0 % of all remaining).
- The expectation file `tests/zip-expectations/wpt.webrtc-identity.expectations`
  has four `fail` lines:
  - `webrtc-identity/RTCPeerConnection-constructor.html`
    (`1 tests, 0 passed, 1 failed, 0 timed out, 0.1s`).
  - `webrtc-identity/RTCPeerConnection-getIdentityAssertion.sub.https.html`
    (`12 tests, 0 passed, 12 failed, 0 timed out, 0.2s`).
  - `webrtc-identity/RTCPeerConnection-peerIdentity.https.html`
    (`6 tests, 0 passed, 6 failed, 0 timed out, 0.2s`).
  - `webrtc-identity/idlharness.https.window.js`
    (`49 tests, 21 passed, 28 failed, 0 timed out, 0.3s`).
- The area runs through `tests/tools/run-subdir.sh` one scope at a time
  (`tests/tools/longtail-areas.txt` lists the area).
- The spec is Identity for WebRTC 1.0
  (`https://w3c.github.io/webrtc-identity/`). The IDL in
  `tests/wpt/interfaces/webrtc-identity.idl` has:
  - `RTCPeerConnection` partial: `setIdentityProvider`, `getIdentityAssertion`,
    `peerIdentity`, `idpLoginUrl`, `idpErrorInfo`.
  - `RTCIdentityProviderOptions`, `RTCConfiguration.peerIdentity`.
  - `RTCIdentityAssertion` with a constructor.
  - `RTCError.httpRequestStatusCode` and `RTCErrorInit.httpRequestStatusCode`.
  - `RTCErrorDetailTypeIdp` values (`idp-bad-script-failure`,
    `idp-execution-failure`, `idp-load-failure`, `idp-need-login`,
    `idp-timeout`, `idp-tls-failure`, `idp-token-expired`,
    `idp-token-invalid`).
  - `RTCIdentityProviderGlobalScope`, `RTCIdentityProviderRegistrar`,
    `RTCIdentityProvider`, the two callback types and the result dictionaries.
  - `MediaStreamConstraints.peerIdentity`, `MediaStreamTrack.isolated`,
    `MediaStreamTrack.onisolationchange`.

What the engine already has:

- `zip-js/src/webrtc/` exposes `RTCIceTransport`, `RTCIceCandidate`, the minimal
  `RTCPeerConnection` (`peer.ts`), data channels, transceivers, RTP senders and
  the private loopback SDP (`sdp.ts`) used by `webrtc-priority/`.
- The harness serves the suite over loopback HTTP and HTTPS and resolves
  `web-platform.test`, `www.web-platform.test`, `www1.web-platform.test`,
  `www2.web-platform.test` to loopback. It substitutes `{{domains[www]}}` and
  friends in `.sub.` resources, and trusts `tools/certs/cacert.pem` for the page
  network. The four files already run and report results; the
  `getIdentityAssertion` file must serve `identity-helper.sub.js` and the
  `.well-known/idp-proxy/mock-idp.js` IdP script.
- `zip-js` realm hosts have a network trait and a page script loader
  (`zip-js/AGENTS.md`).

What is missing:

- **`RTCError` does not exist in `zip-js`.** `mock-idp.js` calls
  `new RTCError('idp-need-login')` and sets `idpLoginUrl` and `idpErrorInfo`;
  `identity-helper.sub.js` checks `err instanceof RTCError` and
  `err.errorDetail`. `RTCError` must be a `DOMException` subclass whose
  constructor accepts the detail string used by the IdP script (the spec
  `RTCErrorInit` dictionary is accepted too).
- **No identity API on `RTCPeerConnection`.** No `peerIdentity` config
  validation, no `setIdentityProvider`, `getIdentityAssertion`, `peerIdentity`
  promise, `idpLoginUrl`, `idpErrorInfo`.
- **No `RTCIdentityAssertion` constructor.**
- **No IdP proxy runtime.** Zip cannot load
  `https://<idpHost>/.well-known/idp-proxy/<protocol[?query]>` into a global
  with `rtcIdentityProvider`, capture `register({generateAssertion,
  validateAssertion})`, and call those callbacks with their own origin.
- **No identity assertion.** `getIdentityAssertion` must return a base64 JSON
  `{idp: {domain, protocol}, assertion}` string, and the IdP callbacks must see
  the right `contents`, `origin` and `options` (`protocol`, `usernameHint`,
  `peerIdentity`, with `peerIdentity` falling back to the constructor
  configuration).
- **No `a=identity:` line.** `createOffer` must include
  `\r\na=identity:<assertionResultStr>` when a provider is set, and must reject
  with `OperationError` when assertion generation fails. `createAnswer` must do
  the same.
- **No verification.** `setRemoteDescription` on an offer with `a=identity`
  must decode, load the IdP of the asserted `idp.domain`/`protocol`, call
  `validateAssertion`, compare the validated identity domain with the IdP
  domain, compare the validated `contents` with the remote description, resolve
  `peerIdentity` with an `RTCIdentityAssertion`, reject with `OperationError`
  or `IdpError` where the pinned cases require, and reject with the same error
  when a target peer identity is configured.
- **No WebIDL metadata.** The `idlharness` file still fails 28 of 49 tests.

## Dependency and decisions, before any code

1. **The pinned tests, not the prose spec, decide the errors.** In
   `RTCPeerConnection-peerIdentity.https.html`, a mismatch of the validated
   contents rejects `setRemoteDescription` with a DOMException named
   `IdpError`, while `peerIdentity` rejects with `OperationError`;
   `idp-execution-failure` is an `RTCError` with `errorDetail`. Follow the
   pinned cases exactly and record the difference in the topic file.
2. **The IdP proxy needs a second script realm, not a new engine type.**
   `mock-idp.js` is a classic script that reads `location`, `rtcIdentityProvider`
   and returns promises. Reuse `ScriptRealm` with an internal realm that has no
   DOM, the IdP URL as its location and its own origin. The page side gets a
   handle through a new `IdentityBridge` host trait in `zip-js` (the same shape
   as `IceBridge`): the host opens the realm, feeds the script from its network
   client with the suite certificate, and settles each
   `generateAssertion`/`validateAssertion` promise back into the page realm
   through `ScriptRealm::pump`. The page realm owns no socket and no V8 context
   of its own. No shell or `zip-ffi` surface changes.
3. **The IdP proxy script is not a CORS script.** Load it with a plain network
   request to the asserted host (scheme `https`, path `/.well-known/idp-proxy/`
   plus the protocol, query string kept as written). A non-2xx reply is
   `idp-load-failure` with `httpRequestStatusCode`; a reply that is not
   JavaScript or does not register both callbacks is `idp-bad-script-failure`.
   Parse the protocol value as a URL path suffix, not as a full URL, so a
   query-only protocol (`mock-idp.js?foo=bar`) resolves as in the mock.
4. **Keep the private loopback SDP and add the standard line.** Insert
   `a=identity:<assertionResultStr>` in offers generated with a provider. Parse
   the line in `sdp.ts` with a small typed reader; do not build a JSEP parser.
   The assertion string is base64 of `JSON.stringify({idp, assertion})` where
   `assertion` is the IdP's `assertion` string.
5. **Promise and state rules are observable.** `peerIdentity` returns the same
   promise object until identity changes; after a failure with no target peer
   identity, `setRemoteDescription` succeeds and `peerIdentity` becomes a new
   unresolved promise. `setIdentityProvider` that changes any value discards
   the stored assertion. `setRemoteDescription` without a target peer identity
   must not await validation. `idpLoginUrl` and `idpErrorInfo` start `null` and
   are updated on the matching IdP errors.
6. **Keep the change in `zip-js` and its host bridge.** No `zip-net`, `zip-ffi`
   or `zip-shell` change for identity. If the internal realm needs a seam, it
   follows the `EngineIce` pattern (`zip-engine/src/ice.rs`) and stays in
   `zip-engine`.
7. **Secure context and realm exposure.** The identity members are exposed on
   `RTCPeerConnection` in the same realms as today (`webrtc-identity.idl`
   exposes them to `Window`, and the test files are `.https.`). The IdP global
   scope (`rtcIdentityProvider`) exists only inside the internal IdP realm.

## Phase 0 — Fresh baseline

No behavior change. Confirm the numbers and the first failure.

- Run `tests/tools/run-subdir.sh webrtc-identity/` (or
  `cargo run -p zip-wpt-harness -- webrtc-identity --out
  target/wpt.webrtc-identity.results --details`) and compare with
  `tests/zip-expectations/wpt.webrtc-identity.expectations` using `--complete`.
- Confirm 3 in-scope files fail, the four expectation lines match, and record
  the first failure of each file and the wall time.
- Confirm that `/.well-known/idp-proxy/mock-idp.js` is reachable from the
  harness over each `www*` host (`cargo run -p zip-wpt-harness -- --serve` plus
  `curl --cacert tests/wpt/tools/certs/cacert.pem`).
- **Exit:** the expectation file matches the run; the failure list above is
  confirmed.

## Phase 1 — IDL surface, errors and constructor

- Add `RTCError` (extends `DOMException`, `.name` the error detail, writable
  `idpLoginUrl`/`idpErrorInfo`/`httpRequestStatusCode`, constructor accepting
  the detail string or an init dictionary), in the WebRTC bundle and in the
  shared interface table if the interface helper needs it.
- Add `RTCIdentityAssertion` (`constructor(idp, name)`, writable `idp`, `name`).
- Add `RTCIdentityProviderOptions` conversion with `protocol` default
  `"default"`, `usernameHint`, `peerIdentity`; DOMString conversion must throw
  when `toString` throws.
- Extend `RTCPeerConnection`:
  - constructor reads `configuration.peerIdentity` (DOMString conversion
    triggers a getter throw), stores the target peer identity;
  - `getConfiguration()` includes `peerIdentity` when set;
  - `setIdentityProvider(provider, options)` validates, stores the provider
    and discards any stored assertion when a value changed;
  - getters `peerIdentity` (promise), `idpLoginUrl` (`null`), `idpErrorInfo`
    (`null`).
- Register the WebIDL metadata of `webrtc-identity.idl` (partial interface and
  dictionary members, the enum values, the two new interfaces).
- Gate: `RTCPeerConnection-constructor.html` passes whole (1/1 test);
  `idlharness.https.window.js` passes the identity surface checks and only the
  missing-behaviour/object checks remain.
- **Exit:** the constructor test passes; its expectation line is removed.

## Phase 2 — IdP proxy realm

- Add the `IdentityBridge` host trait to `zip-js` (`RealmHost::identity_bridge`
  or the existing host object, following `IceBridge`) with typed request and
  event types: load the IdP script for `(url, origin)`, call
  `generateAssertion(contents, origin, options)` and
  `validateAssertion(assertion, origin)`, settle or reject with a typed
  failure (`load`, `execution`, `need-login`, `bad-script`).
- Implement the bridge host side in `zip-engine`/`zip-wpt-harness` with an
  internal `ScriptRealm` (no DOM, `location` set to the full well-known URL,
  origin derived from scheme/host/port, `rtcIdentityProvider` registrar,
  `RTCError` visible). Reuse the host network client and its certificate trust;
  deliver results through the realm pump.
- Handle every failure path the cases assert:
  - HTTP error / unreachable host -> `RTCError` with `errorDetail`
    `idp-load-failure` and `httpRequestStatusCode` set when a reply exists;
  - script error or missing `register(...)` -> `idp-bad-script-failure`;
  - callback throws a plain `Error` -> `idp-execution-failure`, copying
    `err.idpErrorInfo` to `pc.idpErrorInfo`;
  - callback throws `RTCError('idp-need-login')` -> `RTCError` with
    `idp-need-login`, `idpLoginUrl` on the error and on the connection, and
    `idpErrorInfo` on the connection.
- Gate: `--details` on `RTCPeerConnection-getIdentityAssertion.sub.https.html`
  shows the IdP script load, registration and callback invocation happen;
  failures are in the assertion shape or the error mapping, not the load.
- **Exit:** the mock IdP script loads and runs in its own realm over HTTPS from
  the `www*` hosts.

## Phase 3 — Assertion generation and `a=identity:`

- `getIdentityAssertion()`:
  - reject with `InvalidStateError` when closed; require a provider;
  - call `generateAssertion` with the certificate-independent `contents`
    string, the page origin and the merged options (`peerIdentity` from the
    options, else from the constructor configuration);
  - validate the result dictionary (`idp.domain`, `idp.protocol`, string
    `assertion`), rejecting an invalid result with `OperationError`;
  - return base64 of `JSON.stringify({idp, assertion})` and cache the assertion
    until the provider changes;
  - map callback failures as in phase 2.
- `createOffer()` / `createAnswer()`: when a provider is set, generate the
  assertion and insert `a=identity:<result>` in the offer; a failed generation
  rejects the promise with `OperationError`.
- `createAnswer()` still requires a remote offer and rejects an offer carrying
  an invalid `a=identity` with the same rules as phase 4 where the cases need
  it.
- Gate: `RTCPeerConnection-getIdentityAssertion.sub.https.html` passes whole
  (12/12 tests).
- **Exit:** the file passes; its expectation line is removed.

## Phase 4 — Verification and `peerIdentity`

- Parse `a=identity:` from a remote offer, decode the base64 JSON, load the IdP
  from `idp.domain` and `idp.protocol` and call `validateAssertion(assertion,
  remoteOrigin)`.
- Validate the result: the identity's domain part after `@` must equal the IdP
  domain (else validation fails with `OperationError`); the validated `contents`
  must equal the remote description's contents (else the pinned case expects
  `IdpError` from `setRemoteDescription` and `OperationError` on
  `peerIdentity`).
- Resolve `peerIdentity` with `RTCIdentityAssertion(idp.domain, identity)` when
  validation succeeds; reject it with the mapped error otherwise.
- Target peer identity semantics:
  - if a target exists, `setRemoteDescription` awaits validation and rejects
    with the same error as `peerIdentity`; a mismatch of the validated identity
    with the target rejects with `OperationError`;
  - if no target exists, `setRemoteDescription` does not await validation and
    succeeds; on failure `peerIdentity` is replaced by a new unresolved promise
    that a later successful offer can resolve, and `peerIdentity` keeps that
    promise once resolved.
- Gate: `RTCPeerConnection-peerIdentity.https.html` passes whole (6/6 tests).
- **Exit:** the file passes; its expectation line is removed.

## Phase 5 — `idlharness` convergence

- Register every member of `tests/wpt/interfaces/webrtc-identity.idl` with the
  bindings/interface metadata so `idlharness` finds:
  - `RTCPeerConnection` partial members and `RTCConfiguration.peerIdentity`;
  - `RTCIdentityAssertion` constructor and attributes;
  - `RTCError.httpRequestStatusCode`, `RTCErrorInit.httpRequestStatusCode` and
    all eight `RTCErrorDetailTypeIdp` values;
  - `RTCIdentityProviderOptions`;
  - `MediaStreamConstraints.peerIdentity`, `MediaStreamTrack.isolated` and
    `onisolationchange`;
  - the worker IDL declarations (`RTCIdentityProviderGlobalScope`,
    `RTCIdentityProviderRegistrar`, callback/result dictionaries), which
    `idl_test` checks by parsing even though the file adds no object for them.
- Gate: `idlharness.https.window.js` reports 49 passed, 0 failed.
- **Exit:** the file passes; its expectation line is removed.

## Phase 6 — Convergence and record

- Run `tests/tools/run-subdir.sh webrtc-identity/`; take the counts from the
  results file. Remove every passing line from
  `tests/zip-expectations/wpt.webrtc-identity.expectations` (keep the header).
- Regenerate `docs/conformance/webrtc-identity.md` with
  `tests/tools/conformance-pages.py` from the results file, and update the
  global table in `docs/conformance/README.md` when the whole score moves.
- Update the owning files: `zip-js/agents/webrtc.md` for the identity module,
  the IdP bridge and its limits; `docs/conformance/gaps.md` for the identity
  limits (mock-level verification, loopback SDP `a=identity`, no real
  cryptography, no `idp-timeout`/TLS clocks outside the pinned cases) and for
  the remaining WebRTC areas.
- Run `cargo fmt --all -- --check`,
  `cargo clippy --workspace --all-targets -- -D warnings`,
  `cargo test --workspace`, `npm run verify` in `zip-js/`, and the two fast
  suites (`url/`, html5lib). Confirm `tests/wpt` is unchanged.
- Commit and push with a Conventional Commits message.
- **Exit:** `webrtc-identity/` is 3 pass, 0 fail, 0 skip; `idlharness` has no
  failed test; the expectation file has no `fail` line; the page and the global
  table match the run; `webrtc-ice/` and `webrtc-priority/` are still green.

## Work order

| Step | Gate (run before and after) | Expected gain |
|---|---|---|
| 0. Fresh baseline | `webrtc-identity/` compare with `--details` | exact counts and first failures |
| 1. IDL surface and constructor | `RTCPeerConnection-constructor.html`; `idlharness` | 1/1 test, 1 file pass |
| 2. IdP proxy realm | `--details` on `getIdentityAssertion` | IdP script loads and runs |
| 3. Assertion and `a=identity:` | `getIdentityAssertion.sub.https.html` | 12/12 tests, 1 file pass |
| 4. Verification and `peerIdentity` | `peerIdentity.https.html` | 6/6 tests, 1 file pass |
| 5. IDL convergence | `idlharness.https.window.js` | 49/49 tests |
| 6. Convergence | scope runs and workspace checks | record matches the runs |

Every step keeps the same ritual: the filtered run before the change is the
failing test (§16), then the touched crate's checks (`cargo fmt --check`,
`cargo clippy -p zip-js --all-targets -- -D warnings`, `npm run verify` in
`zip-js/`), the filtered run after, and the expectation file, the area page and
the touched `AGENTS.md` updated in the same change. The two fast suites stay
green before every commit.

## Risks

- **Second realm lifecycle.** The IdP realm must be created, pumped and dropped
  with the page realm; a leaked realm or a promise that settles into a closed
  page realm hangs the case. Settle through the same pump and event pattern as
  `IceBridge`, and close the IdP realm on `close()`.
- **Origin and location fidelity.** `mock-idp.js` reads `location.host`,
  `location.href`, `location.origin` and `location.searchParams`; the tests
  assert the full well-known URL, including the query string. Build the IdP URL
  from `provider`, `protocol` and query string exactly once and keep it as the
  IdP realm's location.
- **Error identity.** `assert_rtcerror_rejection` requires
  `err instanceof RTCError`; a plain `DOMException` with the right name fails.
  `err.errorDetail` and the connection attributes must be set on the error
  before the promise rejects.
- **Error detail for bad contents.** The pinned file expects the DOMException
  name `IdpError` from `setRemoteDescription` on a contents mismatch, not
  `OperationError`. Follow the suite and record it in the topic file.
- **Promise replacement timing.** Without a target peer identity,
  `setRemoteDescription` resolves before validation settles and the old
  `peerIdentity` promise rejects; the next getter returns a new promise. Keep
  the promise in a private field and replace it only on failure/success as the
  spec steps say.
- **Base64 encoding.** Use the realm's `btoa` path (UTF-8 safe) or a small
  encoder; `parseAssertionResult` calls `atob` on the whole result and
  `JSON.parse` on the inner `assertion` string.
- **Harness timing.** The 0.1–0.3 s baseline is tight; the IdP load and
  callback must be non-blocking and resolve through the harness pump, not by
  blocking the script thread.
- **Build needs Node.js.** `zip-js/build.rs` runs `node scripts/build.mjs`; if
  the workspace was moved after a build, run `cargo clean -p zip-js` first, and
  if Node or `npm ci` is missing, use a manual CI workflow with the scopes you
  need.

## Not this plan

- Real cryptographic identity assertions, IdP HTTP APIs, user login UI, and
  `idp-timeout`/`idp-tls-failure`/token errors beyond what the pinned cases
  drive.
- The full `webrtc/` base (media tracks, DTLS, SRTP, RTCP, ICE restart, stats,
  full JSEP).
- `webrtc-extensions/`, `webrtc-stats/`, `webrtc-svc/` and
  `webrtc-encoded-transform/`; each area keeps its own expectation file.
- The Swift shell, `zip-ffi` or any native WebRTC stack.
- A new brick under `third-party/`: these tests need page objects, not a
  standalone spec crate.

## Outcome

- `webrtc-identity/`: 4 files seen, 3 pass, 1 fail; 68 tests, 66 pass, 2 fail.
  `RTCPeerConnection-constructor.html` passes 1/1,
  `RTCPeerConnection-getIdentityAssertion.sub.https.html` passes 12/12 and
  `idlharness.https.window.js` passes 49/49.
- `RTCPeerConnection-peerIdentity.https.html` passes 4/6. The two failures are
  pinned upstream test defects that no implementation can pass without editing
  the tests: one test expects the DOMException name `IdpError`, which the pinned
  `testharness.js` rejects as an unrecognized name, and the success test loads
  the missing fixture `idp-test.js` and compares the lowercase typo
  `pc2.peeridentity` against the promise. The expectation file records the file
  with the reason; the other three lines were removed.
- `docs/conformance/webrtc-identity.md`, the global table in
  `docs/conformance/README.md`, `docs/conformance/gaps.md` and
  `zip-js/agents/webrtc.md` record the new counts and the mock-level limits.

## Continuation toward 100 %

Status on 2026-12-23 after `3706d7c`: 3 of 4 test files pass; 66 of 68 tests
pass. The one remaining file, `RTCPeerConnection-peerIdentity.https.html`,
passes 4 of 6 tests. The implementation work of phases 1 to 5 is done.

### What blocks the last two tests

Both failures are defects of the pinned upstream test, not of Zip. The checks
below were read from the pinned checkout and from upstream `master` on
2026-12-23; upstream has the same code.

1. **`IdpError` is not a DOMException name.** The mismatch-contents test calls
   `promise_rejects_dom(t, 'IdpError', pc2.setRemoteDescription(offer))`.
   `tests/wpt/resources/testharness.js` has a closed `name_code_map` without
   `IdpError` and throws `AssertionError: Test bug: unrecognized DOMException
   code name or name "IdpError"` (lines 2414-2419). No rejection value from the
   engine can pass this test. The spec step 9.4 and the test title both say
   `OperationError`.
2. **The success test needs a missing fixture and has a typo.** It sets the IdP
   protocol to `idp-test.js`, a file that does not exist in
   `tests/wpt/webrtc-identity/` nor in the well-known IdP proxy tree. It then
   asserts `pc2.peeridentity` (lowercase) equals `peerIdentityPromise2`; the
   interface has `peerIdentity` only, so the left side is `undefined`.

A 100 % file score under the current pin would require a workaround in Zip:
accepting the nonstandard name (still rejected by `testharness.js`), inventing
an IdP for an absent file, or adding a lowercase `peeridentity` property. All
three break the spec or hide a test defect, so they are excluded.

### Work order

| Step | Action | Gate |
|---|---|---|
| 0. Record repair | Run `tests/tools/run-subdir.sh webrtc-identity/` fresh; compare with `--complete`; run `tests/tools/conformance-pages.py` so `docs/conformance/webrtc-identity.md` matches the result. The page still says 0 pass, 3 fail while the results file and the expectation file say 3 pass, 1 fail. Check the same in `docs/conformance/README.md` and `gaps.md`. | Page, global table, results file and expectation file agree on 3 pass, 1 fail, 66/68 tests. |
| 1. Upstream fix request | Propose the three test edits upstream (one PR): `IdpError` to `OperationError`; add `idp-test.js` or use `mock-idp.js`; `pc2.peeridentity` to `pc2.peerIdentity`. This edits a repository outside the project and needs the owner's approval. | User chooses to open or not to open the upstream PR. |
| 2. Pin bump when merged | Update the pinned WPT checkout to a revision that holds the fix, rerun the area, remove the `fail` line, regenerate the page and global table. | `RTCPeerConnection-peerIdentity.https.html` passes 6/6; 4/4 files pass. |
| 3. If no upstream merge | Keep the single expectation line, tighten its reason with the line references above, and state in `gaps.md` that 100 % of the passable tests is reached. | Expectation file matches the run; no stale number in any conformance page. |

### 100 % of the suite means 4/4 files

The suite score cannot reach 4/4 while the pin carries these two defects.
Without an upstream merge the honest target is: 4/4 files once the two test
defects are accepted as blocked, 66/68 tests, and no failing test that an
implementation can fix. Do not report 100 % files while the file expectation
line is present.

### Full-spec work that the suite does not score

These gaps stay recorded in `docs/conformance/gaps.md`. They are not needed
for 100 % of `webrtc-identity/` and there is no suite case for them, so they do
not enter this plan without one:

- the IdP proxy runs in a function scope of the page realm, not in a worker
  global with `RTCIdentityProviderGlobalScope` and its own `location` object
  built from the `URL` parser;
- `RTCError` carries plain writable fields instead of full WebIDL metadata;
- `a=identity:` always carries empty contents because the loopback SDP has no
  certificate fingerprints; `MediaStreamTrack.isolated` is always false;
- no real cryptography, no IdP HTTP API, no login UI, no `idp-timeout` or
  `idp-tls-failure` clock.

### Risks

- **Stale record.** The area page currently shows the pre-change counts. Take
  new counts from a run and regenerate, never edit a number by hand.
- **Upstream latency.** A WPT fix can take months or never merge. Keep the
  expectation line current until a real merge happens.
- **Temptation to work around.** A lowercase alias or a built-in `idp-test.js`
  would turn the score green and violate the spec. Reject such changes.
