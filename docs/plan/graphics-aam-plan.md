# The graphics-aam work plan

This plan keeps the `graphics-aam/` record honest and decides what, if
anything, can be built for the area now. The test rules stay in §16
([`07-testing.md`](../07-testing.md)): the suite is the test, no upstream case
changes, no test of our own, and every count comes from a run. The related
`graphics-aria/` work is in
[`graphics-aria-plan.md`](graphics-aria-plan.md); the role-token rules are
owned by `wai-aria/`.

## Where graphics-aam stands

Taken from the harness results on 2026-12-22 at pin
`3d7a5a5ccb0373abe7072dab20be08072ac99753`:

- `graphics-aam/` holds **6 test files**, all `*-manual.html`:
  `graphics-document_on_html_element-manual.html`,
  `graphics-document_on_svg_element-manual.html`,
  `graphics-object_on_html_element-manual.html`,
  `graphics-object_on_svg_element-manual.html`,
  `graphics-symbol_on_html_element-manual.html` and
  `graphics-symbol_on_svg_element-manual.html`.
- Every file uses `ATTAcomm` in manual mode. It asks a person, or an external
  accessibility-test driver, to compare the platform mapping of one element
  against a table for ATK, AXAPI, IAccessible2 and UIA. There is no
  script-runnable case in the area.
- The harness skips all 6 files with `manual test: needs a user`
  (`tests/tools/wpt-harness/src/runner/document.rs`). The expectation file
  `tests/zip-expectations/wpt.graphics-aam.expectations` matches: 6 `skip`
  lines, no `fail` line.
- The page [`conformance/graphics-aam.md`](../conformance/graphics-aam.md) and
  the global row in [`conformance/README.md`](../conformance/README.md) were
  regenerated from the fresh run on 2026-12-22 and show 6 test files, 0 pass,
  0 fail, 6 skip. No stale count remains.
- Zip has no accessibility tree, no computed-role surface in the engine and no
  ATK, AXAPI, IAccessible2 or UIA mapping. The
  `test_driver.get_computed_role` bridge in `harness.js` answers only the
  computed ARIA role string for script cases; it does not produce platform
  mappings. The gap is recorded in
  [`conformance/gaps.md`](../conformance/gaps.md).

What the 6 files expect, on both an HTML element and an SVG element:

| Role | ATK | AXAPI | IAccessible2 | UIA |
|---|---|---|---|---|
| `graphics-document` | `ROLE_DOCUMENT_FRAME`, `xml-roles:graphics-document` | `AXGroup` / `AXDocument`, role description `document` | `ROLE_SYSTEM_DOCUMENT`, `xml-roles:graphics-document`, `STATE_SYSTEM_READONLY` | `Document` |
| `graphics-object` | `ROLE_PANEL`, `xml-roles:graphics-object` | `AXGroup`, no subrole, role description `group` | `ROLE_SYSTEM_GROUPING`, `xml-roles:graphics-object` | `Group` |
| `graphics-symbol` | `ROLE_IMAGE`, `xml-roles:graphics-symbol` | `AXImage`, no subrole, role description `image` | `ROLE_SYSTEM_GRAPHIC`, `xml-roles:graphics-symbol` | `Image` |

## Decisions, before any code

1. **The 6 manual files stay skips.** They are not a pass and must never be
   counted as one. The manual skip in the harness is the correct record until a
   real platform accessibility layer exists and can be driven by an external AT
   test driver. Do not remove the skip to turn them into failures.
2. **No engine work for this area alone.** Zip runs level 3 conformance cases
   only. No case in `graphics-aam/` can fail headlessly today, so an engine
   accessibility tree, a computed-role API or a platform mapping built only for
   this area would have no test. Keep the gap, do not invent the layer.
3. **The role names are shared with `wai-aria/` and `graphics-aria/`.**
   `graphics-document`, `graphics-object` and `graphics-symbol` are valid
   concrete ARIA roles. The role-table and fallback-list rules stay in the
   harness role bridge and are owned by the `wai-aria/` work, not duplicated
   here.
4. **No brick and no dependency.** No crate under `zip-*` or `third-party/`
   changes for this plan.
5. **A build is required before any run.** Record updates need a compiling
   workspace. If an unrelated change breaks the build, fix or wait for that
   change first; never copy counts from memory or an old results file.

## Phase 0: sync the record from a fresh run

No behavior change. Only the stale counts.

- Precondition: `cargo build -p zip-wpt-harness` succeeds.
- Run `tests/tools/run-subdir.sh graphics-aam/`; the scope compares alone with
  `--scope graphics-aam/ --complete`, with no whole-area run.
- Confirm the 6 `skip` lines with reason `manual test: needs a user` are in
  `tests/zip-expectations/wpt.graphics-aam.expectations` and that no `fail`
  line remains. Match the format used by another manual-only area (for example
  `wpt.visual-viewport.expectations`).
- Regenerate `docs/conformance/graphics-aam.md` and the global table in
  `docs/conformance/README.md` from the fresh run with
  `tests/tools/conformance-pages.py`. Take every number from the run.
  The page must show 6 test files, 0 pass, 0 fail, 6 skip (0.0 % of all
  remaining).
- Gate: `zip-conformance compare --complete` is green for `graphics-aam/`, the
  page shows 6 skips, and the global table matches. No unexpected pass.

## Phase 1: keep the graphics roles valid in the shared role bridge

This phase belongs to the `wai-aria/` role work; run it here only if that work
lands without it.

- Keep `graphics-document`, `graphics-object` and `graphics-symbol` in the
  concrete ARIA role set beside the other roles. A `role` attribute is a
  whitespace-separated fallback list: skip unknown and abstract tokens, pick the
  first valid concrete token, and fall back to the native role when none is
  valid.
- Gate, before and after:
  `graphics-aria/graphics-roles.html` (3/3 tests) and
  `wai-aria/role/fallback-roles.html`, `wai-aria/role/invalid-roles.html` and
  `wai-aria/role/roles.html`. A regression in `wai-aria/` stops the change.
- If no upstream case covers a graphics role inside a fallback list, do not
  add a test. Record the gap in `docs/conformance/gaps.md`.

## Phase 2: the accessibility-tree boundary

The boundary is a gap, not code, until a suite can test the layer.

- Keep the `docs/conformance/gaps.md` entry: no accessibility tree, no
  computed role in the engine, no ATK/AXAPI/IAccessible2/UIA mapping, and the
  6 `graphics-aam/` files cannot be verified by a headless run.
- Do not build an engine accessibility API from these 6 files. The trigger for
  an accessibility layer is a script-runnable WPT area that needs it (for
  example the `html-aam/`, `core-aam/`, `accname/` or `wai-aria/` script cases
  owned by their own plans), not this manual-only scope.
- When such a layer is planned, it must expose a neutral accessible role in the
  engine and keep platform mappings in the platform layer. The graphics roles
  are `graphics-document`, `graphics-object` and `graphics-symbol`, and the
  XML role attribute `xml-roles:<role>` is part of the mapping table above.
- Gate: none headlessly. The scope compare stays at 6 skips.

## Phase 3: platform mappings and manual verification (deferred)

Only start when a platform accessibility layer exists and a test route can
check it. On macOS the shell uses AXAPI; ATK, IAccessible2 and UIA belong to
platforms Zip does not target today.

- Implement the table above for HTML and SVG elements. `graphics-document`
  also needs the IAccessible2 `STATE_SYSTEM_READONLY` state and the role
  description strings for AXAPI.
- Verification: the 6 manual files through a real accessibility test driver
  (ATTAcomm manual mode) on a supported platform, or a future script-runnable
  WPT case that reads the same mapping through a harness bridge. Without one of
  those, the files stay skips and the work stays a gap.
- Do not claim `graphics-aam/` passes from a bridge pass or from a headless
  run.

## Status

Phase 0 is done on 2026-12-22. A fresh scope run and whole-area run record
`graphics-aam/` at 6 files, 0 pass, 0 fail, 6 skip, and `zip-conformance compare
--complete` matches the 6 `skip` lines in the expectation file. The area page
and the global table were regenerated from that run. Phase 1 is done on 2026-12-22: `computedRole` in `harness.js` now reads a
concrete-role table that includes `graphics-document`, `graphics-object` and
`graphics-symbol`, skips unknown and abstract tokens, applies fallback lists,
and keeps the graphics roles concrete. `wai-aria/role/` now passes 23 of 24
files (404 of 409 tests); the remaining file is
`role_none_conflict_resolution.tentative.html` with 5 failing ambiguous cases.
Phase 2 is recorded in `gaps.md`. Phase 3 is deferred.

## Work order

| Step | Gate (run before and after) | Expected result |
|---|---|---|
| 0. Record sync | graphics-aam scope run + whole-area compare | 6 skips with reason; page and global table match the run |
| 1. Role bridge guard | `graphics-roles.html` + `wai-aria/role/` cases | graphics roles stay concrete; no `wai-aria/` regression |
| 2. Gap boundary | scope compare + `gaps.md` review | 6 manual skips recorded; no engine work invented |
| 3. Platform mapping | deferred: manual AT driver or future script case | only then implement and verify the mapping table |

Steps 0 and 1 follow the usual ritual: the filtered run is the check, the
touched tool's checks run when `harness.js` changes
(`cargo fmt --check`,
`cargo clippy -p zip-wpt-harness --all-targets -- -D warnings`), the area
compare is green, and the expectation file and record change together. Keep
`url/` and the html5lib cases green before every commit.

## Risks

- **Counting skips as passes.** All 6 files are manual skips. The area score
  stays 0 pass; do not present the record sync as an improvement in behavior.
- **Stale record.** A stale `fail` line or page shows 6 fail while the harness
  writes 6 skip. Always sync the expectation file, the area page and the global
  table from the same run.
- **Role-table drift.** A role table built from the ARIA core list can drop the
  graphics roles; `graphics-aria/graphics-roles.html` and
  `wai-aria/role/roles.html` catch that.
- **Speculative engine work.** Building an accessibility tree with no
  script-runnable suite would break the level 3 rule and could not be
  validated.
- **Build breakage from unrelated work.** A fresh run needs a compiling
  workspace; report a build failure instead of reusing old results.

## Done when

- `graphics-aam/` expectations and results match: 6 manual skips with reason
  `manual test: needs a user`, no `fail` line.
- `docs/conformance/graphics-aam.md` and the global table carry counts from
  the same fresh run (6 test files, 0 pass, 0 fail, 6 skip).
- `docs/conformance/gaps.md` records the missing accessibility tree and
  platform mappings.
- The three graphics roles are in the shared concrete role set in the harness
  role bridge, with `graphics-aria/` and `wai-aria/role/` green.
- No engine crate, shell, FFI or brick changed for this area, and no upstream
  case was edited.

## Not this plan

- An accessibility tree, computed-role engine API and ATK, AXAPI,
  IAccessible2 or UIA mappings; they need a platform accessibility layer and a
  suite that can test it.
- Running the 6 manual files without a user or an AT driver.
- `graphics-aria/` script cases; see
  [`graphics-aria-plan.md`](graphics-aria-plan.md).
- `svg-aam/`, `html-aam/`, `core-aam/`, `accname/` and the rest of `wai-aria/`;
  they own their plans and the shared role bridge.
