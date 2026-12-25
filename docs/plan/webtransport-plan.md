# The WebTransport work plan

This plan finishes the `webtransport/` area: the area passes whole, the
dependent cases pass, and the run is reproducible in CI. The test rules stay in
§16 ([`07-testing.md`](../07-testing.md)): the suite is the test, no upstream
case changes, and every count comes from a run. The engine boundary stays in
[`03-architecture.md`](../03-architecture.md): WebTransport is network and realm
state, the shell and `zip-ffi` see nothing new.

## Goal

100 % of the area:

- All 47 test files of `webtransport/` pass whole, or carry an expectation
  line that names a concrete missing behavior owned by another plan (the
  BFCache page model is the only expected case).
- `tests/zip-expectations/wpt.webtransport.expectations` holds only such
  lines, each with a reason.
- The dependent cases pass:
  - `content-security-policy/connect-src/connect-src-webtransport-*`
  - `connection-allowlist/tentative/webtransport-*`
  - `fetch/local-network-access/webtransport.tentative.https.html`
  - `infrastructure/server/webtransport-h3.https.sub.any.js`
- A fresh area run and compare is green in CI, with the WebTransport server
  provisioned by the workflow, not by a local cache.

## Where WebTransport stands

State on 2026-12-23 after the plan, from `docs/conformance/webtransport.md`
(run of 2026-12-23 at pin `3d7a5a5`) and `wpt.webtransport.expectations`:

- **47 files: 46 pass, 1 fail, 0 skip.** The whole-suite file score counts the
  two `.html` files: 2 pass (`in-removed-iframe`, `bidirectional-cancel-crash`).
- 384 tests: 382 pass, 2 fail. `idlharness` and `idlharness-writer` pass
  whole; datagrams, datagram sending, keying material, close, BFCache and
  stream stats pass or carry one concrete line.
- The 4 BFCache files pass: Python handlers now give
  `request.url_parts.query` as text, as `urlsplit` does, so the
  `RemoteContextHelper` executor page runs and its dispatcher messages flow.
- Remaining expectation line:
  1. **Stream stats (1 file).** `stream-stats.https.any.js`: 9 pass, 2 fail
     because `stats-data-transfer.py` is absent from upstream
     `webtransport/handlers` at pin `3d7a5a5` (404).
- Server environment: `tests/tools/webtransport-python.sh` builds the pinned
  `aioquic==1.2.0` environment under `target/webtransport-venv` and prints the
  interpreter; `run-subdir.sh` and CI set
  `ZIP_WEBTRANSPORT_PYTHON` for the `webtransport` area.
- Dependent cases: CSP `connect-src` WebTransport files pass (3 files,
  8 tests). `infrastructure/server/webtransport-h3.https.sub.any.js` passes
  and its skip line is removed. `connection-allowlist/tentative/webtransport-*`
  has one line per file: the document file fails 4 of 5 tests (Connection
  Allowlist is not enforced on WebTransport), and the worker/service-worker
  files time out for the missing worker runtimes.
  `fetch/local-network-access/webtransport.tentative.https.html` fails 1 of 4
  tests (Local Network Access permission is not enforced on WebTransport).

## Decisions

1. **Transport stays in `zip-net`.** Add a host command for the TLS exporter
   and real stream/session byte counters there. Do not expose transport types
   outside `zip-net`.
2. **The JS surface stays in `zip-js`.** Fix IDL shape in
   `webtransport*.ts`; keep the host bridge in `zip-js/src/net/webtransport.rs`.
3. **V8 never blocks on QUIC.** New commands (`exportKeyingMaterial`, stats
   queries) go through the existing command channel and event pump.
4. **The server is pinned by the harness.** Add one script that builds a
   virtual environment from `requirements.txt` (for example with `uv`) and
   prints the interpreter path; the harness and CI use it. Do not depend on a
   developer cache.
5. **Classify by the spec, not by test name.** Fix shared validation and
   conversion paths; no per-test branches.
6. **No dependency is added without a measured need.** `quinn` and `qpack`
   are already in `zip-net`; use their existing exporter and stats APIs.

## Phase 0 — Reproducible baseline

- Provision the server environment with a pinned script; run each scope with
  `ZIP_WEBTRANSPORT_PYTHON` pointing at it, and add the same step to the CI
  scope job that runs `tests/tools/run-subdir.sh SCOPE`.
- Run each `webtransport` scope with `tests/tools/run-subdir.sh SCOPE` and
  compare it alone with `--scope SCOPE --complete`.
- Run the 10 failing lines with `--details` to read the first real failure of
  each group; correct the grouping above if needed.
- **Exit:** the expectation file matches the run; CI without a local cache
  gets the same result; every group has its first confirmed failure.

## Phase 1 — IDL and API shape

- Run `idlharness.https.sub.any.js` and `idlharness-writer.https.sub.any.js`
  with `--details`; list each failing assertion.
- Fix constructors (`WebTransport`, `WebTransportError`), prototypes and
  prototype chains, `Symbol.toStringTag`, member names and lengths, attribute
  enumerability, exposure (`Window`, worker), and the partial interfaces
  (`WebTransportSendStream`, `WebTransportReceiveStream`,
  `WebTransportDatagramsWritable`, `WebTransportWriter`,
  `WebTransportDatagramDuplexStream`).
- `WebTransportWriter`: inherit from `WritableStreamDefaultWriter`; implement
  `atomicWrite()` and `commit()`; `getWriter()` on send streams returns it.
- Keep the class names and types installed in `webtransport-state.ts`.
- Gate: both idlharness files.
- **Exit:** both idlharness files pass whole; any remaining IDL line names one
  concrete missing member with its spec reference.

## Phase 2 — Datagrams writable

- Run `datagrams-writable.https.any.js` with `--details`; the current failure
  is a timeout with 0 tests, so find the first assertion or hang.
- Implement `WebTransportDatagramsWritable` correctly: constructor throws
  `Illegal constructor`; extends `WritableStream`; `createWritable(options)`
  checks `sendGroup` before transport state; distinct writables; defaults
  `sendOrder = 0`, `sendGroup = null`; get/set rules; writer `ready`.
- Fix `maxDatagramSize`: report the size the session can send (QUIC max
  datagram payload, bounded by the negotiated value), and make the
  `echo_datagram_length.py` round trip return the same size.
- Gate: `datagrams-writable.https.any.js`, plus `datagrams`,
  `datagrams-cleanup`, `datagram-bad-chunk` for regression.
- **Exit:** the datagram group passes with bounded buffers.

## Phase 3 — `exportKeyingMaterial`

- Add a host command and reply in `zip-net`: perform the TLS exporter with
  the label and context (RFC 8446 exporter, from the `quinn`/`rustls`
  connection), return the bytes to the realm.
- JS: `exportKeyingMaterial(label, context, length)` validates argument count
  (`TypeError`), label/context length over 255 bytes (`RangeError`), length 0
  or over 4096 (`RangeError`), accepts `ArrayBuffer` and views with offsets,
  works before `ready`, rejects after close with `InvalidStateError`, and
  returns identical bytes for the same inputs and different bytes for a
  different label, context or session.
- Keep the response queue bounded.
- Gate: `export-keying-material.https.any.js`.
- **Exit:** all 15 tests pass.

## Phase 4 — Stream and group stats

- Report real counters from `zip-net`:
  - send stream: `bytesWritten` (application writes), `bytesSent` (handed to
    QUIC), `bytesAcknowledged` (acknowledged by the peer);
  - receive stream: `bytesReceived` (arrived from QUIC), `bytesRead`
    (consumed by the application);
  - `WebTransportSendGroup`: sum of its member streams at the last snapshot.
- Keep stats monotonic, zero before traffic, bounded per session (drop a
  closed stream's entry only after its final snapshot is no longer needed).
- Gate: `stream-stats.https.any.js`, `send-stream-stats`,
  `receive-stream-stats` for regression.
- **Exit:** all 11 tests pass; no unbounded map of closed stream stats.

## Phase 5 — Crash file and BFCache

- `bidirectional-cancel-crash.https.html`: run it as a crash page (load the
  page, run its module script, wait for `test-wait` to clear, catch page
  errors). Check that the reader's `closed` promise rejects when the server
  aborts the stream with the mapped error code.
- BFCache files: first check whether the harness supports the remote-context
  and BFCache eligibility helpers (`RemoteContextHelper`,
  `assertBFCacheEligibility`). If it does, close open WebTransport sessions
  on freeze, reject `closed` with a session `WebTransportError`, and keep the
  object accessible after restore. If it does not, record one expectation
  line per file with the missing page-lifecycle capability and owner.
- Gate: the crash file alone, then the four BFCache files with `--details`.
- **Exit:** `bidirectional-cancel-crash.https.html` passes; each BFCache file
  passes or has a reason line owned by the page-lifecycle plan.

## Phase 6 — Dependent areas

- CSP: run `content-security-policy/connect-src/connect-src-webtransport-*`
  and confirm they pass; fix the `'unsafe-webtransport-hashes'` path if not.
- `infrastructure/server/webtransport-h3.https.sub.any.js`: run with
  `--details`; teach the harness the server test it needs (or record the
  missing harness capability).
- `connection-allowlist/tentative/webtransport-*`: the three skips need the
  worker variants; the service-worker file needs service workers. Pass what
  the harness can run; record the rest with a reason.
- `fetch/local-network-access/webtransport.tentative.https.html`: run with
  `--details`; implement the local-network-access checks on WebTransport
  connections, or record the missing permission prompt.
- Gate: one scope at a time with `run-subdir.sh`.
- **Exit:** each dependent file passes or has a line naming the missing
  behavior.

## Phase 7 — Convergence

- Run each `webtransport` scope with `tests/tools/run-subdir.sh SCOPE` and
  compare it alone with `--scope SCOPE --complete`; remove every passing line
  from `wpt.webtransport.expectations`.
- Regenerate `docs/conformance/webtransport.md` with
  `tests/tools/conformance-pages.py` from the run; update the global table in
  `docs/conformance/README.md` if it moves; remove any stale plan note in
  `docs/conformance/gaps.md`.
- Update `tests/tools/wpt-harness/AGENTS.md` (server environment and port
  substitution), `zip-net/AGENTS.md`, `zip-js/AGENTS.md` and
  `zip-engine/AGENTS.md` for new invariants.
- Run `cargo fmt --all -- --check`,
  `cargo clippy --workspace --all-targets -- -D warnings`,
  `cargo test --workspace`, the two fast suites (`url/` and html5lib), and
  confirm `tests/wpt` is unchanged.
- Commit and push with a Conventional Commits message.
- **Exit:** every scope run is green against the expectation file, CI
  reproduces it with the pinned server environment, and the conformance page
  matches the runs.

## Work order

| Step | Gate (run before and after) | Expected gain |
|---|---|---|
| 0. Reproducible baseline | `webtransport` scope runs, CI shards | exact counts, server in CI |
| 1. IDL and API shape | 2 idlharness files | 92 failing tests |
| 2. Datagrams writable | `datagrams-writable` | 1 file, datagram regression |
| 3. Keying material | `export-keying-material` | 15 tests |
| 4. Stats | `stream-stats` | 11 tests |
| 5. Crash and BFCache | crash file, 4 BFCache files | 1 skip + 4 timeouts |
| 6. Dependent areas | each scope alone | CSP, allowlist, LNA, infra |
| 7. Convergence | scope runs, checks, page regen | area done |

Lanes: the `zip-net` transport parts (phases 2-4 host side, phase 6),
the `zip-js` surface (phases 1-4), and the harness environment and crash
runner (phases 0 and 5) touch separate files and can proceed in parallel.
One integrator owns `wpt.webtransport.expectations` and the conformance page
and runs the scope checks at the end.

## Risks

- **Server dependency.** `aioquic` is not installed in the local `python3` and
  CI does not provision it. A missing server turns every connection test into
  a timeout. Pin it in one script and set `ZIP_WEBTRANSPORT_PYTHON` in CI.
- **Timeouts hide behavior.** The 20 s limit turns an unfinished promise into
  a failure with 0 tests (`datagrams-writable`, BFCache). Fix the behavior;
  do not raise the limit.
- **Exporter and stats APIs.** Check `quinn` and `rustls` for the TLS
  exporter and acknowledged-byte counters before designing the host
  commands; if acknowledged bytes are not exposed, derive them from QUIC
  stream events, not from local writes.
- **Memory.** Stats per stream and event queues must stay bounded; remove
  closed stream entries after their final report.
- **BFCache crosses plans.** It touches the page model; keep the WebTransport
  close correct and record a reason line for the part that belongs to the
  page-lifecycle plan.
- **Stale baseline.** Readings with 0 tests and 0.0 s say nothing about
  current behavior. Regenerate with the server provisioned before comparing a
  slice.

## Not this plan

- WebSocket, WebRTC or HTTP/3 general navigation.
- WebTransport for dedicated or shared workers and service workers beyond the
  connection-allowlist cases.
- WebTransport in `zip-shell`, `zip-ffi` or a persistent profile.
