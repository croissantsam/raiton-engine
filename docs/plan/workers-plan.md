# The workers work plan

This plan brings the `workers/` area to 100 % of its in-scope test files, one
behavior at a time, driven by its WPT cases. The test rules stay in §16
([`07-testing.md`](../07-testing.md)): the suite is the test, no upstream case
changes, and every count comes from a run. Workers stay in `zip-js`,
`zip-engine`, `zip-net` and `tests/tools/wpt-harness`; the shell and `zip-ffi`
see nothing new. No brick: workers need a page realm, a network and timers.

## Goal

All 232 in-scope `workers/` files pass whole in `zip-wpt-harness`, and
`tests/zip-expectations/wpt.workers.expectations` has no `fail` or `skip`
line for an in-scope file. The 70 `skip` lines and the remaining `fail` lines
outside the file score (`.any.js`, `.window.js`, `.worker.js`, `support/`)
are cleaned up in phase 5 so the expectation file only names real missing
behavior.

## Where workers stands

The record in [`conformance/README.md`](../conformance/README.md) gives 232
in-scope files in `workers/`: **224 pass, 8 fail, 0 skip** after phase 1.
The working tree still has uncommitted worker, harness and expectation
changes from the earlier phases, so protect that work before any fix.

What exists:

- `zip-js/src/worker/` runs dedicated and shared workers in a second V8
  context over the page isolate: classic and module scripts, `importScripts`,
  `postMessage` with transfer, timers, error events, nested workers, the
  shared-worker registry and `BroadcastChannel`/`navigator.locks`. The Rust
  host is `state.rs`, `install.rs`, `messaging.rs`; the JS is
  `js/page.ts`, `js/surface.ts`, `js/preamble.ts`, `js/transfer.ts`.
- Structured clone, shared-worker lifecycle, module credentials and most small
  semantics already pass (phases 1-4 of the earlier plan).
- The harness serves `.any.worker.js` wrappers from `http/handlers/worker.rs`
  and gives the page a worker script loader in `runner/scripts.rs`.
- `discover.rs` still skips every `.worker.js` file ("needs a worker runtime"),
  and `fetch_tests_from_worker` does not reach the page report.

## The 8 in-scope failures

| Group | Files | What the cases check |
|---|---|---|
| Parallelism and termination | 5 | `Worker-creation-happens-in-parallel.https.html`, `Worker-postMessage-happens-in-parallel.https.html`, `Worker-terminate-forever.html`, `Worker-terminate-forever-during-evaluation.html`, `postMessage_block.https.html`: a worker runs while the page blocks, starts and sends in parallel with the page, and stops a forever loop in bounded time. |
| Frame history navigation | 2 | `semantics/navigation/001.html` and `002.html`: iframe link click navigation, `history.back()` in the frame, the old document's title and message timestamps. Needs the joint frame/page history. |
| Partitioned cookies | 1 | `shared-worker-partitioned-cookies.tentative.https.html`: `Partitioned` cookie visible in a shared worker through `fetch` and `importScripts`, plus the third-party window and frame support pages. |

Outside the file score but the same root causes: the
`same-site-cookies/*.window.js` files (cookie partitioning), the
shared-worker in-flight and teardown window files, and the `support/`
partition pages. They move with the group that owns the cause.

## Rules, before any code

1. **One feature, one case.** Run the single failing file with `--filter`
   before and after each change; it is the failing test of §16.
2. **Counts come from a run.** Update `wpt.workers.expectations` and the
   `workers/` row and totals in `docs/conformance/README.md` together, in the
   same change, from the run output.
3. **Protect existing uncommitted work.** Inspect `git status` and
   `git diff` for the worker files first; never reset or overwrite changes
   that belong to another agent.
4. **No CSS crates, no `tests/wpt` edits.** An agent on workers owns
   `zip-js/src/worker/`, `zip-js/src/es_modules.rs`, `tests/tools/wpt-harness/`
   and `zip-net/` cookie code only when a gate needs it.
5. **Keep the two fast suites green** before a commit: `url/` and the html5lib
   tree construction cases.

## Phases

Each phase ends with a filtered run of its gate, the expectation file
updated, and the new numbers in the report.

### Phase 0 — Confirm the baseline

- Inspect the working tree and the uncommitted worker, harness and
  expectation changes; list what is already done versus what is still
  pending.
- Run the `workers/` subfolder scopes with `tests/tools/run-subdir.sh SCOPE`
  and reconcile the results with the record: 10 in-scope `fail` lines and the
  out-of-scope `fail`/`skip` lines.
- Run `--filter` with `--details` on one file per group to read the real
  error.
- **Exit:** the expectation file matches the run; the failure groups above
  are confirmed or corrected.

### Phase 1 — Module data URL cross-origin imports (2 files)

- Status: **done** on 2026-12-22. All 24 `workers/modules/` files pass whole
  (218 tests). `ScriptRequest` now carries a `client` URL whose origin decides
  CORS separately from the `referrer` URL for `Referer`. Static module
  imports use the worker's outside settings URL as the client and the
  importing module's URL as the referrer; root module scripts pass the
  creator URL as the outside settings, so a `data:` worker's static imports
  use the creator origin. Dynamic imports use the worker itself as the client,
  so a non-`data:` cross-origin import from an opaque worker is blocked by the
  network CORS check.
- **Exit:** met. Both in-scope files and both module variants pass.

### Phase 2 — Parallelism and termination (5 files)

- Decide the execution model before writing code: a real V8 isolate per
  worker on its own thread, or termination through
  `Isolate::terminate_execution` plus a watchdog for the forever loops.
  Creation and `postMessage` in parallel need the page to keep running while
  the worker starts or blocks; a forever loop needs termination during
  evaluation.
- Gate: `--filter Worker-terminate-forever`,
  `--filter Worker-creation-happens-in-parallel`,
  `--filter Worker-postMessage-happens-in-parallel`,
  `--filter postMessage_block`, then the shared-worker in-flight and teardown
  window files.
- Measure the time to stop a terminated worker and keep it bounded.
- **Exit:** all 5 files pass whole without a 305 s hang.

### Phase 3 — Frame history navigation (2 files)

- Make a link click inside an iframe navigate that frame, record it in the
  joint frame/page history, let `history.back()` restore the previous
  document, and keep `window[0].document` and message timestamps consistent.
- Gate: `--filter semantics/navigation/001.html`,
  `--filter semantics/navigation/002.html`; recheck the `frames/` history
  subset if the change touches shared code.
- **Exit:** both files pass whole.

### Phase 4 — Partitioned cookies (1 file plus support)

- Add partitioning to the cookie jar: a key of top-level site plus cookie
  attributes, and the `Partitioned` attribute. The worker cookie bridge uses
  the partition of the top-level site, for `fetch` and for `importScripts`.
- Gate: `--filter shared-worker-partitioned-cookies`, the
  `same-site-cookies/` files, and `--filter partitioned-cookies` in
  `cookies/` to check for regressions.
- **Exit:** the in-scope file and its third-party support pages pass.

### Phase 5 — Harness skips (70 skip lines)

- Run `.worker.js` files as tests in a worker global instead of skipping them
  in `discover.rs`; build the worker wrapper for `.any.worker.js`.
- Add `fetch_tests_from_worker` to `testharness.js` so worker results reach the
  window report.
- Classify worker-only `.any.js` files with a worker global wrapper.
- Gate: one `.worker.js` file, `interfaces/WorkerGlobalScope/self.any.js`,
  then the affected `workers/` scope runs.
- **Exit:** the in-scope counts stay at 232 and the skip lines for real
  worker tests are gone; out-of-scope lines that remain name a concrete
  missing behavior.

### Phase 6 — Convergence to 100 %

- Run the `workers/` subfolder scopes with `tests/tools/run-subdir.sh SCOPE`
  and take the counts from those scope runs.
- Remove every passing line from `wpt.workers.expectations`; keep only lines
  whose reason names a concrete missing behavior or a support file outside
  the score.
- Update the `workers/` row and totals in `docs/conformance/README.md`;
  update `AGENTS.md` if a worker invariant changed.
- Run `cargo fmt --all -- --check`,
  `cargo clippy --workspace --all-targets -- -D warnings`,
  `cargo test --workspace`, the fast suites, and confirm `tests/wpt` is
  unchanged.
- Commit and push with a Conventional Commits message.
- **Exit:** 232 of 232 in-scope `workers/` files pass whole, 0 fail, 0 skip,
  0 remaining in the record.

## Work order

| Step | Gate (run before and after) | Result |
|---|---|---|
| 0. Baseline | `workers/` scope runs, scoped compares | confirmed 222 pass / 10 fail |
| 1. Module data URL | two cross-origin html files + module variants | 2 files pass |
| 2. Parallelism and termination | terminate-forever, parallel, postMessage_block | 5 files pass |
| 3. Frame history navigation | navigation/001, navigation/002 | 2 files pass |
| 4. Partitioned cookies | shared-worker-partitioned-cookies, same-site-cookies | 1 file passes |
| 5. Harness skips | `.worker.js`, worker-only `.any.js` | skip lines drop |
| 6. Convergence | scope runs, compares, checks | 232/232 pass, 100 % |

Lanes: phase 1 (`zip-js/src/worker/`, `es_modules.rs`) and phase 5
(`tests/tools/wpt-harness/`) are independent. Phases 2 and 4 touch the worker
runtime and the cookie jar; run them one at a time. One integrator owns
`wpt.workers.expectations` and `docs/conformance/README.md`, and runs the full
area at the end.

## Risks

- **State leaks between files.** The harness shares loopback origins between
  parallel files; keep worker registries and cookie partitions per page/job
  and gate with parallel runs.
- **Timeout vs behavior.** The 20 s limit and the compressed clock can turn a
  correct but slow worker into a timeout. Measure and fix the behavior; do not
  raise the limit to hide a hang.
- **Threads and isolates cost memory.** A real isolate per worker changes
  memory use and V8 startup; measure the area with and without the change.
- **Cross-area dependency.** Partitioned cookies also move `cookies/` and the
  `same-site-cookies` files. Check that area for regressions, and keep the
  change scoped to what the gate needs.
- **Stale baseline hides passes and failures.** Regenerate before comparing a
  slice; a recorded skip with 0 tests says nothing about current behavior.

## Not this plan

- Service workers, which have their own plan in
  [`service-workers-plan.md`](service-workers-plan.md).
- Worklets and other worker-shaped APIs outside `workers/`.
- Worker support in `zip-shell`, `zip-ffi` or a persistent browser profile.
