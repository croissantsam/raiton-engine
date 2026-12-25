# The graphics-aria work plan

This plan keeps the `graphics-aria/` area at 100 % of its in-scope test files
and makes its record honest. Phases 0 and 2 are done on 2026-12-22: the
expectation files and area pages are synced, and the accessibility-tree gap is
recorded in [`conformance/gaps.md`](../conformance/gaps.md). Phase 1 stays with
the `wai-aria/` role-token work. The test rules stay in §16
([`07-testing.md`](../07-testing.md)): the suite is the test, no upstream case
changes, and every count comes from a run. The ARIA Graphics Module adds three
concrete roles to ARIA (`graphics-document`, `graphics-object`,
`graphics-symbol`). The case needs no engine, layout or accessibility tree: it
reads the computed role of three elements through the harness `test_driver`
bridge, the same bridge the `wai-aria/role/` cases use.

## Where graphics-aria stands

Taken from a fresh run on 2026-12-22 at pin
`3d7a5a5ccb0373abe7072dab20be08072ac99753`:

- `graphics-aria/` holds **1 in-scope test file**: `graphics-roles.html`
  (`3 tests, 3 passed`). It declares one `<div role="…">` for each of the three
  graphics roles and calls `AriaUtils.verifyRolesBySelector(".ex")`.
- **The expectation file is stale.** `tests/zip-expectations/wpt.graphics-aria.expectations`
  still carries `fail graphics-aria/graphics-roles.html`, so
  `tests/tools/run-subdir.sh graphics-aria/` reports an unexpected pass. The
  area page [`conformance/graphics-aria.md`](../conformance/graphics-aria.md)
  and the global table in [`conformance/README.md`](../conformance/README.md)
  show the old 0 pass / 1 fail score.
- The pass comes from `computedRole` in `tests/tools/wpt-harness/src/harness.js`:
  an explicit `role` attribute returns its first token in lower case. The
  bridge already accepts the three graphics role names because it does not
  check role tokens at all.
- Related area `graphics-aam/` holds **6 `*-manual.html` files** (one per
  graphics role on an HTML element and on an SVG element). A fresh
  `tests/tools/run-subdir.sh graphics-aam/` records all 6 as
  `skip … manual test: needs a user`, while
  `tests/zip-expectations/wpt.graphics-aam.expectations` still carries 6 `fail`
  lines with `0 tests`. Its page
  [`conformance/graphics-aam.md`](../conformance/graphics-aam.md) is stale in
  the same way.
- The role token rules are owned by the `wai-aria/` area and already exist as
  cases there: `wai-aria/role/fallback-roles.html` and
  `wai-aria/role/invalid-roles.html` require an unknown token to fall through
  to the next token and then to the native role. `computedRole` does neither:
  it returns the first token unconditionally. A future role-list check must
  include the three graphics roles in the concrete, non-abstract set, or
  `graphics-roles.html` regresses.

What the engine already has:

- `tests/tools/wpt-harness/src/harness.js` builds `test_driver.get_computed_role`
  from the explicit role, the native role of an HTML element, hidden and
  popover state, focusgroup roles and the menu tags. It is a harness bridge,
  not an engine accessibility surface.
- `zip-js` has no accessibility tree, no computed-role API and no platform
  accessibility mapping; `zip-engine` has none either.
- `AriaUtils.verifyRolesBySelector` reads `data-expectedrole` and compares it
  with `get_computed_role(el)`, so the case checks only the computed role
  string.

## Decisions, before any code

1. **The role computation stays in the harness bridge for now.** Zip has no
   accessibility tree and no browser-facing API that exposes a computed role.
   The `wai-aria/`, `graphics-aria/` and `html-aam/` cases are gated by the
   `test_driver.get_computed_role` bridge. Do not invent an engine API for
   this area; move role computation into the engine only with the
   accessibility-tree work that owns it.
2. **The graphics role names are part of the ARIA role set.** When the bridge
   gains role-token validation (the `wai-aria/role/fallback-roles.html` and
   `invalid-roles.html` work), `graphics-document`, `graphics-object` and
   `graphics-symbol` are valid concrete roles. They must never fall through to
   the native `generic` role.
3. **`graphics-aria/` and `graphics-aam/` are separate scopes.** This plan
   keeps the one script-runnable file green and the record true. The six
   `graphics-aam/` files are manual AT mapping tests (ATK, AXAPI, IAccessible2,
   UIA) and stay skips with the manual reason; the missing platform
   accessibility mapping is recorded as a gap, not built here.
4. **No brick and no engine change.** The case needs only the page realm, the
   `test_driver` bridge and the served `wai-aria/scripts/aria-utils.js`. No
   crate under `zip-*` or `third-party/` changes.

## Phase 0: sync the record with a fresh run

No behavior change. Only the stale counts and expectation lines.

- Run `tests/tools/run-subdir.sh graphics-aria/` and
  `tests/tools/run-subdir.sh graphics-aam/`; each scope compares alone with
  `--scope --complete`, with no whole-area run.
- Remove the `fail` line for `graphics-aria/graphics-roles.html` from
  `tests/zip-expectations/wpt.graphics-aria.expectations` (leave the header
  lines). Replace the 6 `fail` lines in
  `tests/zip-expectations/wpt.graphics-aam.expectations` with the `skip` lines
  and their `manual test: needs a user` reason, or leave them out if the
  compare treats manual skips the same way as the other longtail areas; check
  how another manual-only expectation file records them and match it.
- Regenerate `docs/conformance/graphics-aria.md`,
  `docs/conformance/graphics-aam.md` and the global table in
  `docs/conformance/README.md` from the fresh runs with
  `tests/tools/conformance-pages.py`; take every number from the run.
- Gate: `zip-conformance compare --complete` is green for both areas with no
  unexpected pass, and the pages show `graphics-aria/` at 1 pass, 0 fail and
  `graphics-aam/` at 6 skip.

## Phase 1: keep the graphics roles valid in the role bridge

This phase is small and mostly a guard around work owned by `wai-aria/`.

- When `computedRole` gains role-token validation for the
  `wai-aria/role/fallback-roles.html` and `invalid-roles.html` cases, list
  `graphics-document`, `graphics-object` and `graphics-symbol` in the concrete
  role set beside the other ARIA roles. A role attribute is a
  whitespace-separated fallback list: skip unknown and abstract tokens, use the
  first valid concrete token, and fall back to the native role when none is
  valid.
- If the `wai-aria/` work lands first, this phase only checks the table and
  the gate; do not duplicate the role parsing in a graphics-specific branch.
- If no upstream case covers a graphics role in a fallback list (for example
  `role="foo graphics-object"`), do not add a test of your own; record the gap
  in [`conformance/gaps.md`](../conformance/gaps.md) and keep the role in the
  shared concrete set.
- Gate, before and after: `graphics-aria/graphics-roles.html` and the
  `wai-aria/role/fallback-roles.html` / `wai-aria/role/invalid-roles.html`
  files that own the token rule. A regression in the `wai-aria/` files stops
  the change even if `graphics-aria/` passes.

## Phase 2: the `graphics-aam/` boundary

- Keep the 6 manual files as skips with the reason `manual test: needs a user`
  and their expectation lines in sync with the harness output. Do not turn
  them into failures by removing the manual skip.
- Record in `docs/conformance/gaps.md` that Zip has no accessibility tree and
  no ATK/AXAPI/IAccessible2/UIA mapping, so the `graphics-aam/` role mappings
  (for example `graphics-document` → `ROLE_DOCUMENT_FRAME` or `AXSubrole:
  AXDocument`) cannot be verified by a headless run. That gap belongs to a
  future accessibility area, not to this plan.
- Gate: the `graphics-aam/` compare matches its expectation file, and the
  `graphics-aria/` scope stays green.

## Work order

| Step | Gate (run before and after) | Expected result |
|---|---|---|
| 0. Record sync | `graphics-aria/` and `graphics-aam/` scopes + whole-area compare | no stale fail lines; pages and global table updated from the run |
| 1. Role bridge guard | `graphics-roles.html` + `wai-aria/role/fallback-roles.html` + `invalid-roles.html` | graphics roles stay concrete when token validation lands; no `wai-aria/` regression |
| 2. AAM boundary | `graphics-aam/` compare + gap entry | 6 manual skips recorded with reason; platform mapping gap written down |

Every step follows the same ritual as the other areas: the filtered run before
the change is the failing test (§16), then the touched tool's checks
(`cargo fmt --check`, `cargo clippy -p zip-wpt-harness --all-targets --
-D warnings` when `harness.js` changes), the area compare, and the expectation
file and record updated in the same change. The two fast suites (`url/`, html5lib)
stay green before every commit.

## Risks

- **Unexpected passes hide stale expectations.** `zip-conformance compare`
  treats an unexpected pass as a note, not a failure, so a stale `fail` line
  can sit in the expectation file while the area page shows 0 pass. Always
  sync all three records (expectation, area page, global table) from the same
  run.
- **Token validation can drop non-core roles.** A role table built only from
  the ARIA 1.2 core list omits the graphics roles and the `dpub-*` roles;
  `graphics-roles.html` would then read `generic` for all three elements.
  Check `graphics-aria/` and `wai-aria/role/roles.html` after any change to the
  role list.
- **The pass is a bridge pass, not engine behavior.** A browser engine that
  claims the role without an accessibility tree does not satisfy
  `graphics-aam/`; do not report the scope pass as accessibility support.
- **Manual files are not tested behavior.** The 6 `graphics-aam/` files are
  skips; they are not a pass and must not be counted as one.
- **Cross-area dependency.** The `wai-aria/` role work owns the parsing rules
  and the `dpub-aria/` area shares the same bridge; run a quick check on
  `wai-aria/role/` when the bridge changes and do not fork role parsing for
  graphics roles.

## Done when

- `zip-conformance compare --complete` is green for `graphics-aria/` with
  `graphics-roles.html` passing whole (3/3 tests) and no `fail` line in
  `tests/zip-expectations/wpt.graphics-aria.expectations`.
- `graphics-aam/` records 6 manual skips with their reason and no stale `fail`
  lines; the platform accessibility mapping gap is in
  `docs/conformance/gaps.md`.
- `docs/conformance/graphics-aria.md`, `docs/conformance/graphics-aam.md` and
  the global table in `docs/conformance/README.md` carry counts from the same
  run; no count is copied from memory.
- The three graphics role names are in the shared concrete role set in the
  harness role bridge.
- Workspace checks and the two fast suites pass, and no upstream case was
  edited.

## Not this plan

- An accessibility tree, platform AT mappings (ATK, AXAPI, IAccessible2, UIA)
  and the `graphics-aam/` manual test execution; they need a platform
  accessibility layer.
- Native SVG-to-graphics-role mapping and the `svg-aam/` role cases; they
  belong to the SVG and `svg-aam/` areas.
- The rest of `wai-aria/` (checked, pressed, actions, subtree, manual) and
  `core-aam/`, `accname/`; they share the computed-role bridge and own their
  own plans.
- Any engine crate, `zip-ffi`, the shell or a brick under `third-party/`.
