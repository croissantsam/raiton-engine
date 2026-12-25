# The worklets 100 % work plan

This plan brings the two worklet areas, `worklets/` and `animation-worklet/`,
to 100 % of their test files, then closes the Paint API and Layout API
worklet skips in `css/`. The test rules stay in §16
([`07-testing.md`](../07-testing.md)): the suite is the test, no upstream case
changes, and every count comes from a run. Worklets live in `zip-js`,
`zip-engine`, `zip-net`, `tests/tools/wpt-harness` and `tests/tools/wpt-reftest`;
the shell and `zip-ffi` see nothing new. No brick: a worklet needs a page
realm, a network and a frame clock.

## Goal

- `worklets/`: 19 of 20 in-scope files pass whole in `zip-wpt-harness`.
  `worklets/idlharness.https.any.js` cannot pass at this pin: it fetches
  `/interfaces/worklets.idl`, which WPT removed in commit `c4ed5ee` (2020);
  wpt.live fails it with the same 404. It stays a recorded failure with that
  upstream reason (or an upgrade of the pin if WPT fixes the case).
- `animation-worklet/`: 37 of 37 files pass whole: 22 harness files and the 15
  reftests, which need a reftest runner owner.
- `docs/conformance/worklets.md`, `animation-worklet.md` and `css.md` carry the
  new counts, and the expectation files have no `fail` or `skip` line left for
  an in-scope file.
- Follow-on track (phase 5): the `css-paint-api` and `css-layout-api` reftests
  run their worklets instead of skipping 116 and 135 files.

## Where worklets stands

Counts of 2026-12-22/23 at WPT `3d7a5a5`:

| Area | Files | Pass | Fail | Skip | Not run |
|---|---:|---:|---:|---:|---:|
| `worklets/` | 20 | 3 | 17 | 0 | 0 |
| `animation-worklet/` | 37 | 0 | 22 | 15 | 0 |

`worklets/` holds 97 failing subtests in 17 files (`idlharness` is the
upstream-missing-IDL case above):

| Group | Files | Failures | What the cases check |
|---|---:|---:|---|
| `import` | 4 | 6 (CSS) + 11 (audio) | `addModule` resolves/rejects for nested, cyclic, throwing, missing, `data:`, `blob:`, `file:`, `about:blank`, cross-origin, CORS redirects, syntax errors and bad specifiers. |
| `credentials` | 4 | 5 (CSS) + 8 (audio) | `addModule(url, { credentials })`: default `same-origin`, `omit`, `include`, same and remote origin. |
| `csp` | 4 | 2 (CSS) + 11 (audio) | `script-src` (not `worker-src`), remote allow lists, mixed content, redirect, nested import. |
| `service-worker-interception` | 4 | 3 each | The owner document's service worker serves root and static-import worklet scripts; another registration does not. |
| `referrer` | 4 | 0 (CSS pass) + 15 (audio) | Referrer policy on top-level and descendant worklet fetches; the three CSS files are the only passes. |
| `idlharness` | 1 | 1 | The `Worklet` interface metadata. |

The 15 `animation-worklet/` skips are `<link rel="match">` reftests. The
harness skips them as `not a testharness test` and no runner owns the scope:
`run-subdir.sh` routes reftests only for `css`, `mathml`, `svg`, `webvtt`,
`gif`, `avif`, `apng` and `png`, and `wpt.reftest.expectations` has no
`animation-worklet/` line. They are "not run", not a pass.

What exists:

- `zip-js/src/style/js/values/core/computed-style.ts` has `makeWorklet`: a plain
  object with an `addModule` that fetches a script and runs a regex over its
  imports. It has no `Worklet` prototype, no options, no module map, no second
  realm and no execution of the module. `install-04.ts` assigns it to
  `CSS.paintWorklet`, `CSS.layoutWorklet` and `CSS.animationWorklet`.
- `zip-js/src/audio/core/helpers/worklet-core.ts` has a separate
  `AudioWorklet.addModule` with its own data/blob/eval path and
  `__zipAudioWorkletLoad` (`zip-js/src/audio.rs`, destination `audioworklet`).
  It ignores `options.credentials`, hard-codes `credentials: 'same-origin'`, and
  returns `InvalidStateError` where the generic worklet cases expect
  `AbortError`, `SyntaxError` or `TypeError`.
- `zip-js/src/worker/` runs dedicated and shared workers in a second V8
  context over the page isolate: module scripts, `importScripts`, structured
  clone, timers, error events, service-worker-controlled fetch. It is the model
  for the worklet realm.
- `zip-js/src/animations/` has `Animation`, `KeyframeEffect`,
  `DocumentTimeline` and `ScrollTimeline` support from the scroll-animations
  work. It has no `WorkletAnimation`, no `registerAnimator`, no animator global
  scope and no animation-worklet bridge.
- `zip-js/src/host.rs` `ScriptRequest` already carries `credentials`, `referrer`,
  `referrer_policy` and `destination`, so the fetch side can express worklet
  requests without a new shape; it needs the caller to fill them.

## Rules, before any code

1. **One feature, one case.** Run the single failing file with `--filter`
   before and after each change; it is the failing test of §16.
2. **Counts come from a run.** Update `wpt.worklets.expectations`,
   `wpt.animation-worklet.expectations`, a new animation-worklet reftest
   expectation file and the conformance pages together, in the same change.
3. **Reftests only in CI.** Never run `zip-wpt-reftest` locally. Run a manual
   CI workflow with the reftest scope; the plan's reftest gates are CI gates.
4. **No `tests/wpt` edits, no silent skips.** A case that cannot run yet keeps
   a fail or skip line with a reason and an owner.
5. **Keep the two fast suites green** before a commit: `url/` and the html5lib
   tree construction cases.
6. **One writer per file.** Check `git status` first; worklets touch style,
   audio, animations, worker and harness files that other agents may own.

## Work order

| Step | Gate (run before and after) | Exit |
|---|---|---|
| 0. Baseline and runner | `run-subdir.sh worklets/`, `run-subdir.sh animation-worklet/`, manual CI run with `scopes="animation-worklet/"` | Expectations match the record; the 15 reftests run in CI as fail or skip, not as harness skips. |
| 1. Shared Worklet loader | `--filter worklets/paint-worklet-import`, `animation-worklet-import`, `layout-worklet-import`, `audio-worklet-import` | The 4 import files pass whole. `idlharness` stays a documented upstream failure. |
| 2. Credentials, CSP, service workers | `--filter worklet-credentials`, `worklet-csp`, `worklet-service-worker`, `audio-worklet-referrer` | All 20 `worklets/` files pass whole. |
| 3. Animation worklet realm and `WorkletAnimation` | The 22 `animation-worklet/*.https.html` harness files, one group at a time | The 22 harness files pass whole. |
| 4. Animation worklet reftests | CI `zip-wpt-reftest --filter animation-worklet` | The 15 reftests pass whole in CI. |
| 5. Paint and Layout API consumers | CI `zip-wpt-reftest --filter css/css-paint-api`, `css/css-layout-api`; `css` harness for their script cases | Skips drop to named limits; the files run their worklets and compare. |
| 6. Record sync | Full `worklets`, `animation-worklet` runs and `cargo run -p zip-conformance -- check` | Pages, expectations and `AGENTS.md` match the runs. |

## Phase 0 — Confirm the baseline and give the reftests an owner

- Inspect the working tree; do not overwrite other agents' style, audio or
  harness edits.
- Run `tests/tools/run-subdir.sh worklets/` and
  `tests/tools/run-subdir.sh animation-worklet/`. Read the first error of one
  file per group with `--filter ... --details`.
- Add `animation-worklet` to the reftest ownership: a scope branch in
  `tests/tools/run-subdir.sh`, membership in the CI scope list
  (`tests/tools/ci-scopes.py` dedicated areas or `tests/tools/longtail-areas.txt`),
  and `tests/zip-expectations/wpt.animation-worklet-reftest.expectations`.
  The harness must stop classifying those 15 files as testharness skips, or the
  two counts must not double-count them. Decide this with
  `tests/tools/conformance-pages.py` before touching code.
- **Exit:** the expectation files and `docs/conformance/animation-worklet.md`
  show the 22 harness files and 15 reftests separately; the reftest files have
  real outcomes in CI.

## Phase 1 — One shared Worklet interface and loader

Build one worklet implementation that all four worklet types use, modelled on
`zip-js/src/worker/`.

- New `zip-js/src/worklet/` module (Rust host + TS bundle, like `audio` and
  `worker`): a `Worklet` interface object with the right prototype chain and
  `[Symbol.toStringTag]` (`PaintWorklet`, `LayoutWorklet`, `AnimationWorklet`,
  `AudioWorklet`), `addModule(url, options)` on `Worklet.prototype`, and the
  WebIDL metadata the `worklets/idlharness.https.any.js` parser expects.
- `addModule` steps in order:
  1. Convert the URL against the document base; an unparsable URL rejects with
     `SyntaxError` (the cases assert `SyntaxError`, not `TypeError`).
  2. Read `options.credentials` (`omit`, `same-origin`, `include`; default
     `same-origin`) and convert it before any fetch.
  3. Check the module map for the resolved URL; a loaded URL resolves at once.
  4. Fetch with destination `paintworklet`, `layoutworklet`, `animationworklet`
     or `audioworklet`, `mode: 'cors'`, the chosen credentials, the document
     referrer and its referrer policy. Reject with `AbortError` for network
     errors, non-2xx, CORS failure, `file:` and `about:blank`.
  5. Evaluate the module in the worklet global scope: a real ECMAScript module,
     not `with (scope)`. Walk static imports, resolve them against the module
     URL, detect cycles, and reject `SyntaxError` for a parse error or a
     `TypeError` for an unresolved specifier. Support `data:`, `blob:` and
     nested, cyclic and throwing modules; a throwing module still resolves the
     `addModule` promise, as the import cases require.
  6. Add the URL to the module map only after it completes.
- Unify `AudioWorklet` with this loader: keep `worklet-core.ts`'s global scope,
  processors, ports and parameter validation, but route `addModule` through the
  shared fetch/credentials/referrer/module graph. Map its error names to the
  spec (`AbortError` for a load failure, `SyntaxError`/`TypeError` for module
  errors, `InvalidStateError` only where the audio cases require it).
- Fill `ScriptRequest.client` (owner document origin), `referrer`,
  `referrer_policy`, `credentials` and `destination` in
  `tests/tools/wpt-harness/src/runner/scripts.rs` and in the engine host so the
  network and service-worker layers receive them.
- **Gates:** `--filter paint-worklet-import` (and the other three import files)
  and `worklets/idlharness.https.any.js`.
- **Exit:** all 18 tests in each CSS import file pass; the audio import file
  passes; `idlharness` passes.
- **Status (2026-12-23):** done on branch `agent/worklets-100`. All four
  import files pass 18/18; the shared loader also brings the 12 credentials,
  CSP and referrer files to 100 %. `idlharness` stays blocked upstream (no
  `/interfaces/worklets.idl` in WPT).

## Phase 2 — Credentials, CSP and service-worker interception

- Pass the chosen credentials mode to the network layer for worklet script
  fetches and their static imports; apply the default `same-origin`, `omit`
  and `include` against the cookie jar. The failing audio referrer file points
  at the same request fields.
- Apply `script-src` (never `worker-src`) to the root and every static import,
  with the document's CSP and mixed-content rules; work out the two remaining
  CSS CSP failures from a filtered run (likely redirects or inline/remote
  origin handling).
- Let a worklet root fetch and its static imports be intercepted by the service
  worker that controls the owner document, and not by another registration.
  Reuse the worker fetch path; add the controlled-document check to the
  `ScriptRequest`.
- **Gates:** `--filter worklet-credentials`, `--filter worklet-csp`,
  `--filter worklet-service-worker`, `--filter audio-worklet-referrer`.
- **Exit:** `worklets/` has 21 of 21 files passing whole; the expectation file
  has no `fail` line.
- **Status (2026-12-23):** credentials are done (plus a harness cookie fix: the
  driver `Morsel` had no `__eq__`), CSP is done (module evaluation uses
  `evalTrusted` so a page without `'unsafe-eval'` can run worklet modules), and
  the referrer fix keeps a cross-origin importer URL in `Request`. Service
  worker interception is not implemented in the engine at all (see
  `docs/plan/service-workers-plan.md`, phase 4), so the 4 interception files
  stay at 1/3 until that phase lands. `worklets/` is at 16/21 files
  (276/285 tests).

## Phase 3 — Animation worklet realm and `WorkletAnimation`

- Add `registerAnimator(name, constructor)` to the animation worklet global
  scope and `AnimationWorkletGlobalScope` with `currentTime`, `currentFrame`,
  `frameRate` and the `effect` API the cases use. Share the worklet realm from
  phase 1; do not start a thread per animator unless a case needs parallelism.
- Implement `WorkletAnimation` on the existing `animations` model:
  - constructor: animator name, one effect or an array, optional timeline
    (default: the current global object's document timeline), options bag;
    reject an empty effect list with `NotSupportedError` and an unregistered
    animator with `InvalidStateError`;
  - attributes and methods: `animatorName`, `timeline`, `effect`, `playState`,
    `currentTime`, `startTime`, `playbackRate`, `play()`, `pause()`, `cancel()`,
    `setTiming`, `setKeyframes`, `updatePlaybackRate`;
  - on each animation frame: sample `currentTime`, call `animate(currentTime,
    effect)` on the animator in the worklet realm, write `effect.localTime`, and
    use the existing effect model to compute styles so `getComputedStyle`
    returns the animator's result on the main thread. Keep the
    `waitForAnimationFrameWithCondition` / `waitForDocumentTimelineAdvance`
    timing from the harness frame clock.
- Add the missing main-thread fallback paths the cases name
  (`animate-*-via-main-thread`, `*-non-accelerated-property`).
- Add the `css-animation-worklet` interfaces to the bindings and IDL surface so
  `animation-worklet/idlharness.any.js` passes.
- Order the harness files by group: creation and animator name, current time
  and playback rate, play/pause/cancel and fill mode, timing and keyframes,
  stateful animator and options, iframe and scroll timelines.
- **Gates:** each group with `--filter` before and after, then the 22-file
  `animation-worklet` harness scope.
- **Exit:** the 22 harness files pass whole.

## Phase 4 — The 15 animation-worklet reftests (CI only)

- After phase 3, run a manual CI workflow with `scopes="animation-worklet/"`.
  The reftests check that a worklet effect is rendered: translated boxes,
  paused and cancelled effects, fill modes, start delay, scroll timelines and
  iframe cases.
- Fix the rendering and sampling gaps the comparison reports, one case at a
  time, using the `--details` and first-difference output from CI.
- **Exit:** 15 of 15 reftests pass in CI; `animation-worklet/` is 37 of 37 and
  the reftest expectation file has no `fail` line.

## Phase 5 — Paint API and Layout API consumer track

The `css/css-paint-api` and `css/css-layout-api` reftests are skipped today:
130 by Layout API worklets, 2 by Paint API worklets, plus 116 and 135 files in
their own directories. This is a separate track because it needs painting and
layout results, not only `addModule`:

- `registerPaint(name, class)` and `registerLayout(name, class)` in the shared
  worklet realm; `CSS.paintWorklet` and `CSS.layoutWorklet` already exist.
- A `paint(ctx, size, properties)` context backed by the software 2D canvas
  work, and a layout child/fragment result fed into `zip-layout`.
- Re-run the `css/css-paint-api` and `css/css-layout-api` scopes in CI and
  move their expectation lines by case cluster.

## Done when

- `worklets/` is 20 of 20 pass whole and `animation-worklet/` is 37 of 37
  (22 harness plus 15 reftests) with a green `--complete` compare.
- `wpt.worklets.expectations`, `wpt.animation-worklet.expectations` and the
  animation-worklet reftest expectation file have no line left for work.
- `docs/conformance/worklets.md`, `animation-worklet.md`, `css.md` and the
  global table in `docs/conformance/README.md` match real runs.
- `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets -- -D warnings`,
  `cargo test --workspace`, `cargo run -p zip-conformance -- check`, the `url/`
  suite and the html5lib parser cases pass.
- No upstream case was edited, and no skip reason hides a missing feature.

## Risks

- **A second worklet realm is the hidden cost.** Module evaluation, static
  imports and exceptions must happen outside the page realm without breaking
  the page's `CSS` object or the worker isolate. Reuse `zip-js/src/worker/`
  before writing a new realm.
- **Error names decide whole files.** The import cases distinguish `SyntaxError`,
  `TypeError` and `AbortError`; one wrong name fails several files. Gate on one
  error class at a time.
- **Credentials and CSP touch shared fetch code.** Changing `ScriptRequest`
  fields can move `workers/`, `fetch/` and `content-security-policy/`. Re-run
  those scopes after phase 1 and 2, and fill new fields at every caller.
- **Service workers add a control lookup.** The interception cases need the
  owner document's controlling registration at the moment of `addModule`; do
  not cache it across navigations.
- **The animation worklet and the main-thread model must agree.** The reftests
  compare pixels, and the harness compares `getComputedStyle`; sampling and
  sync must use the harness frame clock so the two agree with a browser sample.
- **Reftests cannot be checked locally.** Every reftest gate is a manual CI
  workflow with its scope; budget CI round trips in phases 0, 4 and 5.
- **The layout and paint tracks are larger than the worklet API.** Phase 5 can
  start after phase 4, but it must not block the two worklet areas from 100 %.
