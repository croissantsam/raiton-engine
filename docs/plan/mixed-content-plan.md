# The mixed-content work plan

This plan finishes the `mixed-content/` area from its current record to 100 %
of its in-scope test files. The test rules stay in §16
([`07-testing.md`](../07-testing.md)): the suite is the test, no upstream case
changes, and every count comes from a run. The engine boundary stays in
[`03-architecture.md`](../03-architecture.md): mixed content is engine and realm
state, the shell sees nothing new, and no `zip-ffi` surface is needed.

## Where mixed-content stands

From the recorded run (2026-12-21,
WPT pin `3d7a5a5ccb0373abe7072dab20be08072ac99753`):

- 387 test files in scope: **385 pass, 2 fail, 0 skip**.
- The whole `mixed-content/gen/` matrix (380 files) passes, as do
  `mixed-content/` root files and the audio and video autoupgrades. The
  mixed-content core, secure context, CSP inheritance, workers, worklets,
  iframes, redirects and the harness handlers are in place and green.
- The two failing files are in `mixed-content/tentative/autoupgrades/`:
  - `image-upgrade.https.sub.html`: 2 tests, 0 passed, 2 failed. First
    failure: `Image autoupgraded: assert_equals: Height. expected 64 but got 0`.
  - `mixed-content-cors.https.sub.html`: 3 tests, 2 passed, 1 failed. First
    failure: `Cross-Origin image should get upgraded even if CORS is set:
    assert_equals: Height. expected 64 but got 0`.
- In both files the image `onload` fires (the `onerror` unreached assertion
  does not trigger), then `naturalWidth`/`naturalHeight` read `0`.

### Likely cause

The plain `<img src>` request goes through `fetchCore` in
`zip-js/src/net/js/intro/fetch-core.ts`, which calls the shared
`__zipMixedContentURL` check with destination `image`. In `zip-net/src/mixed.rs`
`image` is optionally blockable, so the request is upgraded to `https:` and
loads.

The failure is in the size read, not in the upgrade:
`naturalWidth` and `naturalHeight` in
`zip-js/src/interfaces/js/helpers/install-02.ts` call `imageNaturalSize()`,
whose reader is registered by the lazy canvas bundle. The `width`/`height`
reflection in `zip-js/src/interfaces/reflect/js/engine/index.ts` calls
`zipHost.__zipCanvasLazy()` and re-reads when the reader is null; the
`naturalWidth`/`naturalHeight` getters do not. A page that never touches
canvas (these tentative tests) therefore reads `0` after a successful load.

The audio and video cases pass because they read `duration` from the decoded
bytes, not from the canvas domain.

## Steps

| Step | Gate (run before and after) | Expected result |
|---|---|---|
| 0. Clean baseline | `tests/tools/run-subdir.sh mixed-content/` and `mixed-content/tentative`, compare each with `--scope --complete` | confirm 385/387 on the branch, record wall time |
| 1. Lazy canvas trigger for image size | `tests/tools/run-subdir.sh mixed-content/tentative` | before: 2 fail; after: 4 files pass |
| 2. Fallback if step 1 is not enough | same scope | see below |
| 3. Scope and record sync | rerun the affected scopes with `--scope --complete` | 387/387, expectation file without the two fail lines |
| 4. Docs and checks | workspace checks + fast suites | fmt, clippy, `url/`, html5lib green |
| 5. Commit and push | manual CI run if needed | `fix:` commit on its own branch |

### Step 0: branch and baseline

The working tree may carry another agent's uncommitted work. Do not touch or
commit it. Start a branch from `main`, run the `mixed-content/` and
`mixed-content/tentative` scopes, and confirm the real counts and the run time
before changing code.

### Step 1: the size getters

In `zip-js/src/interfaces/js/helpers/install-02.ts`, when `imageNaturalSize()`
returns `null`, call `zipHost.__zipCanvasLazy()` once and re-read, the same way
`zip-js/src/interfaces/reflect/js/engine/index.ts` does for `width` and
`height`. Keep the guard so a missing bridge does not throw. Rebuild the
generated JavaScript with `cd zip-js && npm run build`, then run the
`mixed-content/tentative` scope.

### Step 2: if the tests still fail

Check the image request itself, in order:

1. Confirm in the run log that the request upgraded to `https:` on the same
   port and got `200` for `pass.png`.
2. If not, the upgrade is bypassed on this path. Move the image decision into
   `zip-js/src/connection/js/current-script/images.ts` for every image start
   (destination `image`), replacing the `fromSrcset`-only call and the meta
   scan with the shared check.
3. If the request is correct but bytes are not found, check the
   `loadedImages` key in `elementImageEntry` against the stored `url`/`source`
   keys in `startImageLoad`.

Each fallback is a small, focused change; do not widen it.

### Step 3: scope and record sync

- Run the affected scopes (`tests/tools/run-subdir.sh mixed-content/` and
  `tests/tools/run-subdir.sh mixed-content/tentative`), then compare each alone
  with `zip-conformance compare --scope SCOPE --complete`.
- Delete the two `fail` lines from
  `tests/zip-expectations/wpt.mixed-content.expectations` when they pass.
- Run `tests/tools/conformance-pages.py` to regenerate
  `docs/conformance/mixed-content.md` and the global table in
  `docs/conformance/README.md`; do not edit numbers by hand.
- State the new counts in the task report.

### Step 4: docs and checks

- Update the invariant owner in `zip-js/AGENTS.md` or its topic files: reading
  `naturalWidth`/`naturalHeight` must install the lazy canvas bundle.
- Keep this plan's status section current with the final run.
- Run `cargo fmt --all -- --check`, clippy on the touched crate and the two
  fast suites (`url/`, html5lib).
- Regression check for the image getter change:
  `tests/tools/run-subdir.sh html/semantics/embedded-content/the-img-element`
  before and after; report any move instead of hiding it.

### Step 5: commit and push

One Conventional Commit (`fix:`) with the source change, the rebuilt generated
JavaScript, the expectation file and the regenerated conformance pages. Push
to the work branch. No force push, no `main` push.

## Risks

- **The fix is a read path, not a network rule.** If step 1 makes the two files
  pass, the mixed-content decision was already correct; do not add a second
  check in `images.ts` on top of `fetchCore`.
- **Generated JavaScript is committed.** A TypeScript-only edit that is not
  rebuilt fails the harness at run time.
- **The failure masks a real load failure.** `onload` fires before the size
  read; if the fetch ever fails, `onerror` takes the unreached path and the
  failure message changes. Read the actual message, do not assume.
- **Shared helper areas.** `common/security-features` also serves
  `referrer-policy/`, `content-security-policy/` and
  `upgrade-insecure-requests/`. This plan needs no shared helper change; if one
  becomes necessary, check those areas too.

## Done when

- `zip-conformance compare --complete` is green for `mixed-content/` with
  387/387 files passing, and the expectation file carries no fail line.
- `docs/conformance/mixed-content.md` and the global table show the counts
  from that run.
- The touched `AGENTS.md` files state the lazy canvas rule for image sizes.
- Formatting, clippy, the `url/` suite and the html5lib suite pass.
- No upstream case was edited.
