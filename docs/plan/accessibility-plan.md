# The accessibility work plan

This plan moves the `accessibility/` WPT area from 0 of 1 test file passing
and 59 crashtest skips to an honest record, and makes its single script case
pass. Phases 0 to 3 are done on 2026-12-23: the fresh whole-area run gives
`accessibility/` 1 pass and 0 fail, and the 59 `accessibility/crashtests/`
documents have 57 pass and 2 recorded failure lines. The test rules stay in §16 ([`07-testing.md`](../07-testing.md)): the
suite is the test, no upstream case changes, and every count comes from a run.
The area is small: one `testharness.js` case (`svg-mouse-listener.html`) and 59
documents under `accessibility/crashtests/` that have no testharness script.

## Where accessibility stands

Taken from the area page and expectation file of 2026-12-22 at pin
`3d7a5a5ccb0373abe7072dab20be08072ac99753`; run the scopes again before the
first change and take every new number from that run:

- `accessibility/` holds **1 test file**: `svg-mouse-listener.html`. It is
  recorded as `fail ... 1 timed out`. It waits on a `click` event on an SVG
  `<rect>` after `test_driver.click(document.body)`.
- `accessibility/crashtests/` holds **59 test files**. All are `skip` lines
  with 0 tests, because the document has no `testharness.js` script and the
  harness stops at `not a testharness test`. Four of them use Web IDL
  reflection that Zip may not have (`ariaHidden`, `ariaChecked`), one uses
  `document.execCommand`, and one uses Chromium's
  `accessibilityController.focusedElement`. Most use the WPT crashtest
  convention: `<html class="test-wait">` cleared after two animation frames.
- `docs/conformance/gaps.md` already records that Zip has no accessibility
  tree, no computed role in the engine and no platform mapping. The
  `get_computed_role` bridge in `tests/tools/wpt-harness/src/harness.js` is a
  harness result, not engine accessibility support. This plan does not change
  that and does not add an engine accessibility API.

What the harness already has:

- `requestAnimationFrame`, `test-wait`-style page scripts and the timer queue
  run in the realm, so a crashtest document can load and run its script.
- `test_driver.click` dispatches the press, release and click on the element
  it is given. It has no hit test, so a click on `document.body` never reaches
  the SVG child that covers the viewport.
- A document with no `testharness.js` is a skip (`runner/scripts.rs` returns
  `skipped(path, "not a testharness test")`).

## Decisions, before any code

1. **The crashtest pass means "no crash", not "accessibility support".** Zip
   has no accessibility tree, so these documents cannot exercise an accessible
   object. A pass proves only that the page loads, runs its script and ends
   without an abort, a hang or an uncaught failure that Zip owns. Say this in
   `docs/conformance/gaps.md`; never report the area pass as accessibility
   support.
2. **A crashtest is a document without a testharness.** Do not add a test or
   a script of our own to the pages. Run them in a dedicated mode that waits
   for the page to settle: the `test-wait` class on `<html>` clears, or a
   bounded number of frames/quiescent turns pass. One file limit stays.
3. **A browser-only API is a recorded gap, not a harness stub.** Do not stub
   `accessibilityController` to make a crashtest green. A file that needs it
   keeps a skip or fail line with that exact reason, and the gap is recorded.
4. **No engine change.** `svg-mouse-listener.html` is an interaction and
   harness question, not an accessibility-tree question. No crate under
   `zip-*`, `zip-ffi`, the shell or `third-party/` changes.
5. **No duplication with the AAM areas.** `wai-aria/`, `core-aam/`, `accname/`,
   `html-aam/`, `svg-aam/`, `graphics-a11y` and `dpub-a11y` own the computed
   role and label work. This plan touches none of them; run the fast suites
   and the `accessibility/` scopes as the gates.

## Phase 0: sync the record with a fresh run

No behavior change. Only confirm the baseline.

- Run `tests/tools/run-subdir.sh --list accessibility`, then
  `tests/tools/run-subdir.sh accessibility/` and
  `tests/tools/run-subdir.sh accessibility/crashtests`; each scope compares
  alone with `--scope --complete`, with no whole-area run.
- Record the skip reason of each crashtest family in
  `tests/zip-expectations/wpt.accessibility.expectations` only if it is not
  the `not a testharness test` reason; keep the `fail` line for
  `svg-mouse-listener.html` with its real outcome.
- Regenerate `docs/conformance/accessibility.md` and the global table in
  `docs/conformance/README.md` with `tests/tools/conformance-pages.py` when a
  count moves; take every number from the run.
- Gate: `zip-conformance compare --complete` is green for `accessibility/`
  with the counts matching the area page.

## Phase 1: make `svg-mouse-listener.html` settle

The case needs no accessibility tree. The page is an SVG `<rect>` that fills a
500 x 500 viewport; the test calls `test_driver.click(document.body)` and
waits for a `click` on `#target`.

- Reproduce first with `tests/tools/run-subdir.sh accessibility/` and read the
  timeout in the details. Confirm it is the click target, not a missing
  script API.
- Give the harness click the same target rule it already uses for wheel and
  touch: with no layout, a click on an ancestor resolves to the deepest
  painted descendant under the point, or to the element that covers the
  viewport. Keep the existing activation and focus behavior on the resolved
  target. Put the rule in `harness.js` beside the existing paint walk so
  wheel, touch and click share one helper.
- Gate, before and after:
  - `accessibility/svg-mouse-listener.html` (failing before: timeout; expected
    after: 1 test, 1 passed),
  - a focused regression run on the pointer and click cases that already pass
    (`pointerevents/`, `uievents/`, `html/semantics/` click cases you touched),
  - `cargo fmt --check` and
    `cargo clippy -p zip-wpt-harness --all-targets -- -D warnings` if Rust
    files change.
- If the click rule cannot be made without layout, stop and record the file as
  a skip/gap with the reason instead of adding a layout dependency to the
  harness.

## Phase 2: run the `accessibility/crashtests/` documents

This is the larger step: 59 documents the harness never loads.

- Add a crashtest mode to the harness:
  - `runner/scripts.rs` must not require `testharness.js` for a document under
    an `accessibility/crashtests/` path (or, more generally, for a document
    with `<html class="test-wait">` and no testharness script). Load the page,
    run its scripts, wait until the `test-wait` class clears or a bounded
    number of turns/frames pass, and record one outcome.
  - A document that ends the wait with no script abort or hang is a pass with
    a reason that says `crashtest: document settled`. A document that never
    clears `test-wait` is a fail with the timeout reason, not a pass. An
    uncaught script error that Zip owns is a fail; a missing browser-only API
    names the API in the reason and is recorded as a skip or fail line.
  - Keep the one-file time limit and the quiet-turn budget; do not add a
    second limit.
- Run the scope, then classify each result:
  - files that use only Web APIs Zip has (`requestAnimationFrame`, DOM, shadow
    DOM, slots) should settle and pass;
  - files that need `ariaHidden`/`ariaChecked` reflection or
    `document.execCommand` are failures or skips with that exact reason;
  - `activedescendant-crash.html`, which needs
    `accessibilityController.focusedElement`, stays a recorded skip with that
    reason and is named in `docs/conformance/gaps.md` as a Chromium-only
    driver API.
- Update `tests/zip-expectations/wpt.accessibility.expectations` to the fresh
  outcomes, regenerate `docs/conformance/accessibility.md` and the global
  table, and add one paragraph to `docs/conformance/gaps.md` that says what a
  crashtest pass does and does not prove.
- Gate: every scope compares green with `--scope --complete`, every crashtest
  has a real outcome line, and no upstream file was edited.

## Phase 3: write down the boundary with the AAM areas

- In `docs/conformance/gaps.md`, next to the existing accessibility entry,
  state that `accessibility/` is crash coverage only: no accessibility tree,
  no computed label or role in the engine, and no ATK/AXAPI/IAccessible2/UIA
  mapping. Point to the areas that own those tests (`wai-aria/`, `accname/`,
  `html-aam/`, `svg-aam/`, `core-aam/`, `graphics-aam/`, `dpub-aam/`) without
  repeating their counts.
- Do not build a computed label, computed properties or accessibility-tree API
  from this plan. If the engine later gains an accessibility tree, that work
  owns its own plan and this area only gains a real tree to crash-test.
- Gate: gaps text matches the final run, and the area page stays at the
  recorded counts.

## Work order

| Step | Gate (run before and after) | Expected result |
|---|---|---|
| 0. Record sync | `accessibility/` and `accessibility/crashtests` scopes + whole-area compare | counts and reasons match the fresh run |
| 1. SVG click | `accessibility/svg-mouse-listener.html` + pointer regression scope | `svg-mouse-listener.html` passes 1/1 |
| 2. Crashtest mode | `accessibility/crashtests` scope + whole-area compare | 59 documents get real outcome lines; no hidden failure |
| 3. Boundary | gaps page + area compare | crash-only meaning written down; AAM areas out of scope |

Every step follows the same ritual as the other areas: the filtered run before
the change is the failing test (§16), then the harness checks when
`harness.js` or the runner changes, the area compare, and the expectation file
and record updated in the same change. The two fast suites (`url/`, html5lib)
stay green before every commit.

## Risks

- **A crashtest pass can be mistaken for accessibility support.** Zip has no
  accessibility tree. A green crashtest means the page did not crash; write
  that in the record and do not move an AAM area count because of it.
- **Hiding a missing API behind a stub.** Stubbing `accessibilityController`
  would turn a real gap into a false pass. Keep the skip/fail reason and the
  gaps entry instead.
- **Click target changes can regress pointer cases.** The click rule touches
  the shared event path. Run a focused pointer scope after the harness edit,
  not only the one accessibility file.
- **Timeouts are expensive.** A document that never clears `test-wait` must
  stop at the existing per-file limit or the quiet-turn budget; do not wait
  indefinitely.

## Done when

- `accessibility/svg-mouse-listener.html` passes whole (1/1 tests) and its
  `fail` line is gone from `wpt.accessibility.expectations`.
- All 59 `accessibility/crashtests/` documents have a real outcome line from a
  fresh run, with the browser-only ones recorded as skips with their reason.
- `zip-conformance compare --complete` is green for `accessibility/`, and
  `docs/conformance/accessibility.md`, the global table and the expectation
  file carry counts from the same run.
- `docs/conformance/gaps.md` states that a crashtest pass is crash coverage
  only and names the missing accessibility tree and platform mappings.
- Workspace checks pass and no upstream case was edited.

## Not this plan

- An accessibility tree, a computed role or label API in the engine, and
  ATK/AXAPI/IAccessible2/UIA mappings; they need a platform accessibility
  layer.
- The AAM script areas (`wai-aria/`, `core-aam/`, `accname/`, `html-aam/`,
  `svg-aam/`) and the manual AAM files (`graphics-aam/`, `dpub-aam/`); they
  own their own plans and their harness bridges.
- Any engine crate, `zip-ffi`, the shell or a brick under `third-party/`.

---

## Continuation: The accessibility 100 % plan

This part continues the first part of this plan (phases 0 to 3
are done) to bring every **automated** WPT test file of the accessibility areas to
pass. The test rules stay in §16 ([`07-testing.md`](../07-testing.md)): the suite is
the test, no upstream case changes, and every count comes from a fresh run.

### What "100 %" means here

- **Target**: every non-manual test file of the accessibility areas passes whole
  (every test in it passes). That is the only achievement this plan claims.
- **Out of target**: manual files stay `skip` with the `manual test: needs a user`
  reason. No plan can automate a page that waits for a screen reader and a person.
  The 10 `core-aam/arianotify/` files are the same kind: they wait for a screen
  reader announcement and stay skipped with that exact reason.
- **Honesty rule**: Zip has no engine accessibility tree and no platform mapping
  (ATK, AXAPI, IAccessible2, UIA). The `test_driver` accessibility bridges live in
  the WPT harness (`tests/tools/wpt-harness/src/harness.js`) and compute role, label
  and properties in page script over the DOM and computed styles. A pass proves the
  bridge agrees with the spec, not that Zip exposes an accessible object. State
  this in `docs/conformance/gaps.md` and never move an AAM count as engine support.

### Baseline (2026-12-22 run at pin `3d7a5a5`)

Run each scope again before the first change and take every new number from that
run.

| Area | Automated files | Pass | Fail | Manual skip | API the failures need |
|---|---:|---:|---:|---:|---|
| `accessibility/` | 60 | 58 | 2 | 0 | `accessibilityController`, Web Animations `finish` |
| `graphics-aria/` | 1 | 1 | 0 | 0 | done |
| `dpub-aam/` | 1 | 1 | 0 | 39 | done (automated) |
| `dpub-aria/` | 0 | 0 | 0 | 1 | manual only |
| `graphics-aam/` | 0 | 0 | 0 | 6 | manual only |
| `accname/` | 22 | 0 | 22 | 159 | `get_computed_label` |
| `wai-aria/` | 37 | 23 | 14 | 233 | role, label, properties, ARIA IDL |
| `core-aam/` | 1 | 0 | 1 | 168 (+10 arianotify) | `get_accessibility_properties_for_element` |
| `html-aam/` | 36 | 1 | 35 | 0 | `get_computed_role`, `get_computed_label` |
| `svg-aam/` | 7 | 0 | 7 | 0 | `get_computed_role`, `get_computed_label` |
| **Total** | **164** | **83** | **81** | **606 (+10)** | 81 files remaining |

`aria/` and `mathml-aam/` hold only `aamtests` Python support files, so they have no
test-file record and no target.

What the harness already has: `get_computed_role` (explicit role, native HTML role,
focusgroup inference, menu-tree fallback, hidden and closed popover as `none`), and
the test helpers `/wai-aria/scripts/aria-utils.js` call
`get_computed_role`, `get_computed_label`,
`get_accessibility_properties_for_element` and
`get_accessibility_properties_for_accessibility_node`. Only the first exists today.

### Work order

Work by subfolder scope (`tests/tools/run-subdir.sh SCOPE`) and take the failing
case as the test before each change. Every step updates, in the same change, the
expectation file, `docs/conformance/<area>.md` and the global table when the score
moves; generate the pages with `tests/tools/conformance-pages.py`.

#### Phase 1: `get_computed_role` to the full HTML-AAM and SVG-AAM tables

Touches `harness.js` only (plus `AGENTS.md` for the bridge contract).

1. **`html-aam/` (35 files)**. Start with `html-aam/roles.html` and
   `roles-generic.html`, then `html-aam/accname-computation-by-element/` and
   `html-aam/heading/`. Fill the native role table for every HTML element, the
   `role` attribute parsing and fallback (invalid role, first valid token,
   abstract roles), the presentational conflict resolution (focusable, tabindex,
   global ARIA), and contextual roles (table cells, list items, headings, links
   with and without `href`). Keep one table in `harness.js`, not per-file special
   cases.
2. **`svg-aam/` (4 role files)**. Map SVG elements: `<a href>` and
   `<a xlink:href>` to `link`, `<title>`/`<desc>` rules, graphics elements with
   and without `role`, `aria-label` giving tree inclusion, `role-img`,
   `roles-generic` and the tentative variants.
3. **`wai-aria/role/`, `heading/`, `checked/`, `pressed/`, `subtree/` (5 files)**.
   Role conflict resolution (`role_none_conflict_resolution`), heading nesting,
   `aria-checked`/`aria-pressed` default and mixed states, and `tablist` subtree
   structure. These are role/property answers, not new APIs.

Gates: each area scope before and after; the two fast suites (`url/`, html5lib)
before the commit; `fmt` and `clippy -p zip-wpt-harness --all-targets -- -D warnings`.

#### Phase 2: `get_computed_label` (accname 2.1)

Touches `harness.js` only. Gate: `accname/basic.html` first, then one
`accname/name/` file at a time.

1. **Author and host language**: `aria-label`, `aria-labelledby`, `title`, HTML
   `<label for>`, wrapping `<label>`, `alt`, `<figcaption>`, `<caption>`,
   `<legend>`, input `value`/`placeholder` (`comp_label`, `comp_labelledby`,
   `comp_host_language_label`, `comp_name_from_heading`).
2. **Name from content**: text nodes, whitespace collapse, block vs inline
   separation, nested elements, `display: contents`, CSS generated content
   markers (`comp_name_from_content`, `comp_text_node`,
   `comp_name_from_content_display_contents`, `comp_content_visibility`,
   `comp_name_from_pseudo_content_marker`).
3. **Hidden and referenced nodes**: hidden subtree inclusion only when directly
   referenced, `aria-labelledby` loops and missing ids, multiple ids
   (`comp_labelledby_hidden_nodes`, `comp_name_from_content_alt_counter_*`).
4. **Embedded controls and tooltip**: range value text for inputs, embedded
   combobox/listbox, `comp_embedded_control`, `comp_tooltip`.
5. **Shadow DOM**: slots and composed tree (`accname/name/shadowdom/basic.html`,
   `slot.html`).

Gates: `accname/` scope, then the label consumers: `html-aam/` name files,
`svg-aam/name/`, `wai-aria/aria-actions/*accname*`.

#### Phase 3: accessibility properties and `aria-actions`

Touches `harness.js` only. Build one small tree summary in page script:
element -> { role, name, description, properties, nodeId, children }.

1. `get_accessibility_properties_for_element` and
   `get_accessibility_properties_for_accessibility_node` with the exact shape
   `aria-utils.js` expects (see `tests/wpt/wai-aria/scripts/aria-utils.js` lines
   204-300).
2. Run `wai-aria/accessibility_properties_basic.tentative.html`,
   `wai-aria/aria-actions/` (7 files), `wai-aria/subtree/tablist.tentative.html`
   and `core-aam/role/roles-contextual.html`.
3. Record in `gaps.md` that this is a DOM-derived summary in the harness, not an
   engine accessible tree, and that it is not exposed to pages.

Gates: the three scopes above, then the `wai-aria/` scopes one at a time.

#### Phase 4: ARIA IDL reflection in `zip-js`

Not a harness bridge. This is the ARIA reflection API of the DOM.

1. `wai-aria/idlharness.window.js` and
   `wai-aria/aria-actions/idl-reflection.tentative.html`: the `ARIAMixin`
   `aria*` attributes on `Element`, `id` references (`ariaLabelledByElements`,
   `ariaOwnsElements`, ...), and role/state value reflection (`ariaChecked`,
   `ariaPressed`, `ariaHidden`).
2. Run the IDL scope, then the reflection consumers in `html-aam/`, `accname/`
   and `svg-aam/` that already pass once the bridges exist.

Gates: `wai-aria/` scope, the `dom/` reflection cases touched, `url/` and html5lib
fast suites.

#### Phase 5: the last two `accessibility/crashtests/`

1. **`animated-textarea.html`**: add the Web Animations `finish` event and
   `Animation` completion in `zip-js` (or record it as the blocker if the needed
   subset is too large; the crashtest must clear `test-wait` on its own, never by
   a longer wait).
2. **`activedescendant-crash.html`**: it uses Chromium's
   `accessibilityController.focusedElement`. Decide once, in the plan's log:
   either the harness answers `focusedElement` from the page's real focused node
   (an honest answer for the crash page, not a stub), or the file keeps its
   recorded failure with the Chromium-only reason. Do not fake the command.

Gate: the `accessibility/crashtests` and `accessibility/` scopes.

#### Phase 6: close the record

- Regenerate every affected area page and the global table from a fresh run.
- Update `tests/zip-expectations/wpt.<area>.expectations` to the fresh outcomes:
  no `fail` line in any of the 8 automated areas; manual files keep
  `skip ... manual test: needs a user`; the 10 `arianotify` files get that same
  reason when they are reclassified as manual.
- Add one `gaps.md` paragraph: 100 % of automated accessibility files pass
  through harness bridges and DOM reflection; Zip still has no accessibility
  tree, no computed role or label in the engine and no platform mapping.
- Update this plan with the final counts, the run date and the pin.

### Step table

| Step | Scope gate | Remaining after |
|---|---|---|
| 0. Record sync | all 10 areas, fresh baseline | 81 |
| 1a. HTML-AAM roles | `html-aam/`, `html-aam/accname-computation-by-element`, `html-aam/heading` | 46 |
| 1b. SVG-AAM roles | `svg-aam/role` | 42 |
| 1c. WAI-ARIA roles | `wai-aria/role`, `heading`, `checked`, `pressed`, `subtree` | 37 |
| 2. `get_computed_label` | `accname/` (5 name groups), `svg-aam/name` | 6 |
| 3. Properties and aria-actions | `wai-aria/aria-actions`, `wai-aria/` whole, `core-aam/` | 0 |
| 4. ARIA IDL reflection | `wai-aria/` (idlharness, idl-reflection) | 0 |
| 5. Last two crashtests | `accessibility/` | 0 |
| 6. Record close | all areas `--complete` | 0 |

### Risks and limits

- **A bridge pass can be mistaken for accessibility support.** It is not. The
  record and `gaps.md` must say so at each step.
- **One table, not per-case fixes.** A special case per test file would pass a
  file and fail the next sibling. Each phase extends the shared model.
- **Label computation depends on CSS computed styles and shadow DOM.** If a
  visibility or generated-content rule is missing in the engine, fix the cause or
  record the gap; do not approximate it in the bridge silently.
- **Scope budget.** Do not run the whole WPT suite locally per step. Use the
  subfolder scopes, the two fast suites, and a manual CI workflow for the same
  scopes.
- **Manual files stay manual.** Reaching 100 % never includes the 606 manual
  files (and the 10 `arianotify` ones). Any claim of "100 %" must say
  "100 % of automated files".
- **Concurrent work.** Other agents may have uncommitted changes in the tree;
  stage only the files of the step.
