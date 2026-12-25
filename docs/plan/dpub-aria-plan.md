# The dpub-aria work plan

This plan finishes the `dpub-aria/` and `dpub-aam/` areas that are still
recorded as failures when the harness already passes or skips them, and closes
the two real failures in the DPUB computed-role case. The test rules stay in §16
([`07-testing.md`](../07-testing.md)): the suite is the test, no upstream case
changes, and every count comes from a run. The DPUB ARIA Recommendation adds
the "doc-*" authoring roles (`doc-abstract` through `doc-toc`, with
`doc-pagefooter` and `doc-pageheader`) to ARIA. The cases
need no engine, layout or accessibility tree: they read the computed role of
one element through the harness `test_driver.get_computed_role` bridge, the
same bridge `graphics-aria/` and `wai-aria/role/` use.

Phases 0, 1 and 2 are done on 2026-12-23. Fresh runs give `dpub-aria/` 1 skip,
`dpub-aam/role/roles.html` 39 tests, 39 passed, and `dpub-aam/manual/` 39
skips. The two expectation files, both area pages, the global table and
[`conformance/gaps.md`](../conformance/gaps.md) match those runs.

## Where dpub-aria stood before this plan

Taken from fresh scope runs on 2026-12-23 at pin
`3d7a5a5ccb0373abe7072dab20be08072ac99753`:

- `dpub-aria/` holds **1 in-scope test file**: `inuse-manual.html`. It shows a
  textarea, waits for a person to paste markup and click "Run Test", and then
  calls `querySelectorAll('[role~="…"]')` over that markup. The harness now
  skips it as `manual test: needs a user` because the file name ends in
  `-manual.html`, but `tests/zip-expectations/wpt.dpub-aria.expectations`
  still carries `fail dpub-aria/inuse-manual.html` and the area page
  [`conformance/dpub-aria.md`](../conformance/dpub-aria.md) still shows 0 pass,
  1 fail.
- `dpub-aam/` holds **40 test files**:
  - `manual/` has 39 `doc-*-manual.html` files (one per DPUB role, ATK/AXAPI/
    IAccessible2/UIA mapping checks). The harness skips them as
    `manual test: needs a user`, but `wpt.dpub-aam.expectations` still carries
    39 `fail … 0 tests` lines and the area page shows 39 fail.
  - `role/roles.html` calls
    `AriaUtils.assignAndVerifyRolesByRoleNames([...])` with 39 role names
    (`doc-biblioentry` and `doc-endnote` are commented out as deprecated). A
    fresh `tests/tools/run-subdir.sh dpub-aam/role` gives
    **39 tests, 37 passed, 2 failed**. The two failures are `doc-pagefooter`
    and `doc-pageheader`: they are the only roles in that list missing from
    `ARIA_CONCRETE_ROLES` in `tests/tools/wpt-harness/src/harness.js`, so
    `computedRole` falls back to `generic`.
  - The expectation file records `roles.html` as 0 passed, 39 failed, so it is
    stale in the other direction too.
- The 38 roles in `inuse-manual.html` (it omits `doc-pagefooter` and
  `doc-pageheader`) are all present in `ARIA_CONCRETE_ROLES` already, so the
  bridge knows every current DPUB role except the two that fail.
- `docs/conformance/gaps.md` records the missing accessibility tree and
  platform mappings for `graphics-aam/`, but not for `dpub-aam/`.

What the engine already has:

- `tests/tools/wpt-harness/src/harness.js` builds `test_driver.get_computed_role`
  from the explicit role list (`ARIA_CONCRETE_ROLES`, alias table and fallback
  token rules), the native role of an HTML element, hidden and popover state.
  It is a harness bridge, not an engine accessibility surface.
- `zip-js` and `zip-engine` have no accessibility tree, no computed-role API
  and no platform accessibility mapping.
- `AriaUtils.assignAndVerifyRolesByRoleNames` creates one `div[role]` per role,
  waits for `test_driver.get_computed_role`, and compares the result with the
  role in lower case. Only that string is tested.

## Decisions, before any code

1. **The role computation stays in the harness bridge.** Zip has no
   accessibility tree and no browser-facing computed-role API. Do not invent an
   engine API here; move role computation into the engine only with the
   accessibility-tree work that owns it.
2. **`doc-pagefooter` and `doc-pageheader` are part of the ARIA role set.**
   They belong in `ARIA_CONCRETE_ROLES` beside the other `doc-*` roles. Do not
   add a dpub-specific branch; the table is shared with `wai-aria/` and
   `graphics-aria/`.
3. **`dpub-aria/` has no automateable case.** `inuse-manual.html` needs a person
   to supply markup through a textarea. Keep it as a skip with the manual
   reason and do not try to synthesize a click through the bridge. No WPT case
   in the pinned tree checks a DPUB role outside that manual file and
   `dpub-aam/role/roles.html`.
4. **No brick and no engine change.** The work touches only
   `tests/tools/wpt-harness/src/harness.js`, the two expectation files, the two
   area pages, the global table and the conformance gaps page. No crate under
   `zip-*` or `third-party/` changes.

## Phase 0: sync the record with a fresh run

No behavior change. Only the stale counts and expectation lines.

- Run `tests/tools/run-subdir.sh dpub-aria/` and
  `tests/tools/run-subdir.sh dpub-aam/role` and
  `tests/tools/run-subdir.sh dpub-aam/manual`; each scope compares alone with
  `--scope --complete`, with no whole-area run.
- Replace the `fail` lines in `tests/zip-expectations/wpt.dpub-aria.expectations`
  with `skip dpub-aria/inuse-manual.html @wpt.dpub-aria manual test: needs a user`.
- In `tests/zip-expectations/wpt.dpub-aam.expectations`, replace the 39
  `manual/doc-*-manual.html` `fail` lines with `skip … manual test: needs a user`
  lines (match the `wpt.graphics-aam.expectations` style), and replace the
  `role/roles.html` line with the fresh outcome.
- Regenerate `docs/conformance/dpub-aria.md`, `docs/conformance/dpub-aam.md`
  and the global table in `docs/conformance/README.md` with
  `tests/tools/conformance-pages.py`; take every number from the run.
- Gate: `zip-conformance compare --complete` is green for both areas with no
  unexpected pass, `dpub-aria/` shows 1 skip, and `dpub-aam/manual` shows 39
  skips.

## Phase 1: add the missing DPUB roles to the bridge

- Add `'doc-pagefooter': true` and `'doc-pageheader': true` to
  `ARIA_CONCRETE_ROLES` in `tests/tools/wpt-harness/src/harness.js` beside the
  other `doc-*` entries.
- Gate, before and after:
  - `dpub-aam/role/roles.html` (failing before: 2 failed; expected after:
    39 tests, 39 passed),
  - `graphics-aria/graphics-roles.html` (must stay 3/3),
  - `wai-aria/role/roles.html`, `wai-aria/role/fallback-roles.html` and
    `wai-aria/role/invalid-roles.html` (the token rules are shared).
- If the `wai-aria/` case set has no test for a DPUB role in a fallback list
  (for example `role="foo doc-chapter"`), do not add a test; record the gap in
  [`conformance/gaps.md`](../conformance/gaps.md) and keep the role in the
  shared concrete set.
- Update `dpub-aam/role/roles.html`'s expectation line from `fail` to pass
  (remove the line), then rerun the `dpub-aam` scopes and regenerate the
  area page and global table.
- After this phase `dpub-aam/` passes its 1 automateable file and
  `dpub-aria/` stays 1 skip.

## Phase 2: the `dpub-aria/` and `dpub-aam/manual` boundary

- Keep `dpub-aria/inuse-manual.html` and the 39 `dpub-aam/manual/*-manual.html`
  files as skips with `manual test: needs a user`. Do not remove the manual
  skip to turn them into failures.
- Record in `docs/conformance/gaps.md`, next to the existing accessibility
  entry, that:
  - Zip has no accessibility tree and no ATK/AXAPI/IAccessible2/UIA mapping, so
    the 39 `dpub-aam/manual/` DPUB role mappings cannot be verified by a
    headless run;
  - `dpub-aria/inuse-manual.html` needs a person to paste markup, and the
    pinned suite has no automated DPUB-ARIA role-usage case outside the
    computed-role bridge.
- Mention `dpub-a11y`/`dpub-aria` in the same gap entry that already names
  `graphics-aam/`, without repeating counts (the area pages own those).
- Gate: both areas compare green against their updated expectation files, and
  the gap text names both manual scopes.

## Work order

| Step | Gate (run before and after) | Expected result | Status |
|---|---|---|---|
| 0. Record sync | `dpub-aria/`, `dpub-aam/role`, `dpub-aam/manual` scopes + whole-area compare | stale `fail` lines replaced; pages and global table updated from the run | done 2026-12-23 |
| 1. Bridge roles | `dpub-aam/role/roles.html` + `graphics-aria/graphics-roles.html` + `wai-aria/role/` files | `roles.html` 39/39; graphics and wai-aria role files unchanged | done 2026-12-23 |
| 2. Manual boundary | both area compares + gaps page | 40 manual skips recorded with reason; accessibility gap written down | done 2026-12-23 |

Every step follows the same ritual as the other areas: the filtered run before
the change is the failing test (§16), then the touched tool's checks
(`cargo fmt --check`, `cargo clippy -p zip-wpt-harness --all-targets -- -D warnings`
when `harness.js` changes), the area compare, and the expectation file and
record updated in the same change. The two fast suites (`url/`, html5lib) stay
green before every commit.

## Risks

- **Unexpected passes hide stale expectations.** `zip-conformance compare`
  treats an unexpected pass as a note, not a failure, so stale lines can sit in
  an expectation file while the page shows old numbers. Sync all three records
  (expectation, area page, global table) from the same run.
- **The pass is a bridge pass, not engine behavior.** A browser engine that
  claims a role without an accessibility tree does not satisfy `dpub-aam/`; do
  not report `dpub-aam/role/roles.html` passing as accessibility support.
- **Manual files are not tested behavior.** The 39 `dpub-aam/manual/` files and
  `dpub-aria/inuse-manual.html` are skips; they must never be counted as passes.
- **Shared role table.** Adding two `doc-*` entries touches the bridge used by
  `wai-aria/`, `graphics-aria/`, `html-aam/` and some `html/` and `dom/` cases.
  Run `wai-aria/role/` and `graphics-aria/` after any edit to the table.

## Done when

- `tests/zip-expectations/wpt.dpub-aria.expectations` holds the skip line for
  `inuse-manual.html`, and the area page shows 1 skip.
- `tests/zip-expectations/wpt.dpub-aam.expectations` holds the 39 manual skip
  lines, and `dpub-aam/role/roles.html` passes whole (39/39 tests) with no
  expectation line.
- `doc-pagefooter` and `doc-pageheader` are in `ARIA_CONCRETE_ROLES`, and the
  `wai-aria/role/` and `graphics-aria/` scope runs show no regression.
- `docs/conformance/dpub-aria.md`, `docs/conformance/dpub-aam.md` and the
  global table carry counts from the same fresh run; no count is copied from
  memory.
- The accessibility gap for the DPUB manual files is in
  `docs/conformance/gaps.md`.
- Workspace checks and the two fast suites pass, and no upstream case was
  edited.

## Not this plan

- An accessibility tree, platform AT mappings (ATK, AXAPI, IAccessible2, UIA)
  and running the manual test cases or `inuse-manual.html` automation; they
  need a platform accessibility layer and a test adapter. `dpub-aria/inuse-manual.html`
  stays a skip until the pinned suite has an automated case: do not automate
  the manual page and do not reopen this area for it.
- The rest of `wai-aria/`, `core-aam/`, `accname/` and `graphics-aam/`; they
  share the computed-role bridge and own their own plans.
- Any engine crate, `zip-ffi`, the shell or a brick under `third-party/`.
