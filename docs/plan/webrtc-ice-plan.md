# The WebRTC ICE work plan (continuation)

This plan continues the `webrtc-ice/` work after its first pass. The test rules
stay in §16 ([`07-testing.md`](../07-testing.md)): the suite is the test, no
upstream case changes, and every count comes from a run. The engine boundary
stays in [`03-architecture.md`](../03-architecture.md): the ICE agent is Rust
code in the engine, it opens no platform UI, and `zip-js` owns no socket.

## Where WebRTC ICE stands

At pin `3d7a5a5ccb0373abe7072dab20be08072ac99753`, `webrtc-ice/` holds one
test file, `RTCIceTransport-extension.https.html`. The direct harness run of
2026-12-22 reports 1 file, 1 passed, 0 failed and 31 tests, 31 passed, 0 failed,
0 timed out, 0.3 s. The expectation file
`tests/zip-expectations/wpt.webrtc-ice.expectations` has no line for the area.

The implementation exists in three layers:

| Path | Responsibility |
|---|---|
| `zip-js/src/webrtc/` (`ice.ts`, `candidate.ts`, `support.ts`, `bridge.rs`, `types.rs`) | `RTCIceTransport` and `RTCIceCandidate` surface, option conversion, candidate parsing, handler attributes, host bridge trait |
| `zip-net/src/ice/` (`mod.rs`, `agent.rs`, `stun.rs`) | UDP host socket, STUN Binding request/response codec with HMAC-SHA1 and FINGERPRINT, check scheduling, role conflict, selected pair |
| `zip-engine/src/ice.rs` | `EngineIce`, the `IceBridge` adapter over `zip_net::ice::IceNetwork`, polled by `ScriptRealm::pump` |

## What is still open

- **The record is stale.** `docs/conformance/webrtc-ice.md` still shows 0 pass,
  1 fail and the `README.md` record reflects the old run. The plan text below
  the old status was written before the implementation landed.
- **The AGENTS files do not name the ICE module.** `zip-net/AGENTS.md`,
  `zip-js/AGENTS.md` (and its topic files) and `zip-engine/AGENTS.md` have no
  entry for `ice/`, the bridge or its limits.
- **Implementation limits recorded in `zip-net/src/ice/mod.rs`:** one IPv4
  loopback host candidate, no STUN or TURN server gathering (no `srflx` or
  `relay` candidate), no peer-reflexive candidate, no media transport, no
  retransmission timer, real-time polling from the realm pump. The module
  header also says a worker thread polls; there is no worker thread.
- **API surface limits:** `RTCIceParameters`, `RTCIceCandidatePair` and the
  extension `RTCIceGatherOptions`/`iceLite` details are plain objects rather
  than WebIDL types with interface metadata, so `idlharness` in `webrtc/` will
  reject them later. `iceServers` URLs are type-checked but not scheme-checked,
  and `credentialType` is not read.
- **State machine limits:** only `new`, `gathering`, `checking`, `connected`,
  `complete` and `closed` are produced. `failed`, `disconnected`, check
  timeouts, retransmission and candidate-pair ordering rules have no code path
  yet.
- **Build environment:** if the workspace folder was moved after a build, the
  compiled `zip-js/build.rs` keeps the old `CARGO_MANIFEST_DIR` and panics with
  "could not run node (No such file or directory)". Run `cargo clean -p zip-js`
  (or rebuild the build script) once, then the normal commands work.

## Phase 0: close the record and the documentation

No behavior change; make the repository say what the run measured.

- Run `tests/tools/run-subdir.sh webrtc-ice/` (needs `node` on `PATH` and
  `npm ci` in `zip-js/`). Keep the results file and command in the record.
- Regenerate `docs/conformance/webrtc-ice.md` and the global table in
  `docs/conformance/README.md` with `tests/tools/conformance-pages.py` from the
  results file. Do not edit a number by hand.
- Add an ICE section to `zip-net/AGENTS.md` (module layout, socket and STUN
  limits, bounded queues), `zip-js/AGENTS.md` plus the owning topic file (the
  `RTCIceTransport` surface and the `IceBridge` boundary), and
  `zip-engine/AGENTS.md` (`EngineIce` and the realm pump).
- Record the deliberate limits in `docs/conformance/gaps.md`: loopback-only
  host candidate, no STUN/TURN gathering, no peer-reflexive candidate, no
  retransmission.
- Gate: the compare command for `wpt.webrtc-ice.expectations` is green, the
  fast suites (`url/`, html5lib) stay green, and no `tests/wpt` file changed.

## Phase 1: make the API surface spec-complete

Small, suite-first steps in `zip-js/src/webrtc/`. Each change keeps the current
31 tests green and names the next missing behavior in `--details`.

- Give `RTCIceParameters`, `RTCIceCandidatePair`, `RTCIceGatherOptions`,
  `RTCIceServer` and the `RTC*` enums WebIDL metadata from the existing
  bindings helper, with values and defaults from
  `tests/wpt/interfaces/webrtc-ice.idl` and `webrtc.idl`.
- Validate `iceServers` entries fully: `urls` syntax and schemes (`stun:`,
  `stuns:`, `turn:`, `turns:`), required `username` when a credential is set,
  `credentialType`, `gatherPolicy`; keep `TypeError` for invalid input and
  `InvalidStateError` for closed or repeated `gather()`.
- Expose `iceLite` in `getLocalParameters()` and `getRemoteParameters()` only
  when set, as the extension defines.
- Harden candidate handling: duplicate remote candidates, candidate
  `usernameFragment` matching, extension attribute parsing, `OperationError`
  on malformed lines, order of `getRemoteCandidates()`.
- Gate: `webrtc-ice/` still 31 of 31; a focused `webrtc/idlharness.https.window.js`
  smoke run names only the WebRTC interfaces not yet added, not missing ICE
  metadata.

## Phase 2: finish the connectivity core in `zip-net/src/ice/`

- Add the check timers to the realm pump: retransmission with backoff, check
  timeout, `failed` state, keepalive, and a bounded pending list. No blocking
  receive on the script thread; keep the poll budget measured against the
  0.3 s baseline.
- Add one IPv6 loopback host candidate beside IPv4, with the foundation and
  priority from the ICE formulas, and a documented cap on candidates per
  family.
- Role conflict: handle both `controlling`/`controlling` and
  `controlled`/`controlled` when the tie-breakers meet in either direction,
  including a peer that switches after the first check.
- Decide and record the server-gathering question: implement minimal STUN
  Binding over UDP for `srflx` candidates only if a WPT case needs it; do not
  add TURN without a case.
- Fix the stale module comment about a worker thread (the pump polls).
- Gate: filtered `webrtc/RTCIceTransport.html`, `webrtc/RTCIceCandidate-constructor.html`,
  `webrtc/RTCPeerConnection-iceGatheringState.html` runs before and after;
  `webrtc-ice/` stays green; measure the file time.

## Phase 3: reuse the transport in `webrtc/`

The `webrtc/` area owns `RTCPeerConnection`, SDP, data channels and media. The
transport must be composable without changing its page contract.

- Create the ICE transport inside the `RTCPeerConnection` skeleton, feed
  candidates through SDP and the ICE handlers, and keep the `webrtc/` lines in
  `tests/zip-expectations/wpt.webrtc.expectations` under that area's plan.
- Do not add `RTCPeerConnection`, SDP, DTLS or SRTP to this plan; only the
  transport hooks belong here.

## Phase 4: convergence

- Full `tests/tools/run-subdir.sh webrtc-ice/` run, take the counts from the
  results file, regenerate the area page and the global table, keep the
  expectation file empty for this area.
- Workspace checks: `cargo fmt --all -- --check`,
  `cargo clippy --workspace --all-targets -- -D warnings`,
  `cargo test --workspace`; in `zip-js/`: `npm run verify`; fast suites
  (`url/`, html5lib).
- Done when `webrtc-ice/` stays 1 pass, 0 fail, 0 skip and the touched AGENTS
  and gap files match the code.

## Work order

| Step | Gate (run before and after) | Result |
|---|---|---|
| 0. Record and docs | `webrtc-ice/` direct run, compare, page regeneration | page and README show 1 pass, 0 fail; AGENTS and gaps updated |
| 1. API surface | `webrtc-ice/` (31 tests), `idlharness` smoke | WebIDL metadata and server validation in place |
| 2. Connectivity core | ICE transport cases in `webrtc/`, timing measurement | timers, IPv6, role conflict, `failed` state |
| 3. Reuse in `webrtc/` | `webrtc/` owned cases | transport composed under `RTCPeerConnection` |
| 4. Convergence | `webrtc-ice/` scope run and workspace checks | record matches a real run |

Every step keeps the same ritual: the filtered run before the change is the
failing test (§16), then `cargo fmt --check` and
`cargo clippy -p zip-js --all-targets -- -D warnings` (and the changed crate),
a filtered run after, and the expectation file, the area page and the touched
`AGENTS.md` updated in the same change. Keep the two fast suites green before
every commit.

## Risks

- **Stale build path.** A moved workspace breaks the `zip-js` build script with
  an "node not found" error that is really a missing current directory. Clear
  the `zip-js` build script with `cargo clean -p zip-js` before debugging node.
- **Sockets in the harness.** The harness runs cases over loopback HTTP in a
  worker thread and drives a virtual clock. UDP receives must stay non-blocking
  and be drained by the pump; a blocking receive freezes the page and times out
  the file. Measure each change against the 0.3 s baseline.
- **Role conflict.** Both sides can start with the same role; in-band
  tie-breaker resolution is required, and a "same role is an error" shortcut
  fails those cases.
- **TEST-NET candidate.** `203.0.113.100` in the fixture asserts state
  transitions only; never try to reach it or wait for its check to succeed.
- **Event ordering.** `selectedcandidatepairchange` must fire before
  `statechange` to `connected`, and `gatheringstatechange` after the `null`
  candidate. Queue events in spec order, never emit synchronously from the
  socket poll.
- **`stop()` must be quiet.** The tests expect no event after the synchronous
  close and a cleared selected pair. Cancel the agent before clearing the pair.
- **Crypto dependencies.** HMAC-SHA1 and CRC-32 stay in the small codec; do not
  pull in a heavy dependency without a measured need.
- **Scope creep toward `webrtc/`.** Only the transport hooks belong here; the
  rest of `webrtc/` keeps its own plan and expectation lines.

## Not this plan

- `RTCPeerConnection`, SDP offer/answer, data channels, media tracks, DTLS and
  SRTP; those belong to `webrtc/` and its own plan.
- TURN relaying and STUN/TURN server reachability, which no test in
  `webrtc-ice/` asserts.
- The Swift shell, `zip-ffi` or any native WebRTC stack; the API stays inside
  the engine and the page realm.
- `webrtc-extensions/`, `webrtc-stats/`, `webrtc-svc/`, `webrtc-identity/` and
  `webrtc-priority/`; each area keeps its own expectation file.
