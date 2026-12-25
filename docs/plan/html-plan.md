# The HTML work plan

This plan continues the HTML work. Each step changes one behavior, runs the
cases that cover it, and updates the record. The rules of
[`07-testing.md`](../07-testing.md) (§16) apply: the suite is the test, no case is
edited, and the numbers come from a run.

## Why the work is slow

Measured from `wpt.html.expectations` on 2026-12-18:

1. **One whole-area run would take about 80 minutes.** The listed test time is
4,745 s and the harness runs one file at a time. 852 files wait out the 20 s
timeout. This plan runs only the affected subfolder scopes; there is no
full-area run.
2. **The big failures are not in this plan.** `html/` has 3,565 fail lines. Of
them 409 are `canvas/`, 298 are `media-elements`, 107 are `editing/dnd` and 250
are `browsers/browsing-the-web`; they need a canvas rasterizer, a media stack or
navigation history. The workstreams here cover about 1,300 files.
3. **Files fail as a block, not as a check.** 5,085 entries declare 0 tests:
the script throws on the first missing API. Work was picked by file count and
done one file at a time, so a shared cause was fixed many times.
4. **There is no triage list.** The expectation file holds counts, not causes.
Each session runs `--failures` and finds the causes again.
5. **Work is serial and bookkeeping is manual.** One session, one crate at a
time, and every scope run is followed by hand edits to the expectations and
the record.

## The faster loop

Do these before the next workstream step:

1. **Parallel harness. Done.** `zip-wpt-harness` runs one worker thread per
   core (`--jobs N`), takes `--timeout SECS`, and repeats `--filter`. A full
   run of one area no longer needs one process per worker.
2. **Triage once. Done on 2026-12-22.** The table under "Triage" groups the
   failing files of the in-plan directories by first failure, largest group
   first. Re-run it with the command below after a batch of fixes.
3. **Separate the score. Done in the triage table.** Each group is marked
   `in-plan` or `out-of-plan` (canvas, media, dnd, popovers, browsing-the-web).
   Report the in-plan remaining number so progress is visible.
4. **Parallel workstreams with agents.** One agent per workstream, each in its
   own files: forms, elements/focus, resource loads. One integration session owns
   the scope runs, the expectations and the tables. No two agents edit one file.
5. **Batch, then verify once.** Finish 3 to 5 independent fixes in a workstream,
check each with a filtered run, then rerun the affected subfolder scopes and
update the record. Never run the full area.
6. **Script the record update. Done.** `zip-conformance update` rewrites one
   expectation file from a results file and keeps existing reasons;
   `zip-conformance baseline` writes a new one.
7. **Fix known never-settling timeouts. Done.** The 286 out-of-plan files that
   wait forever are listed in `tests/tools/wpt-harness/src/short-limits.txt` and
   are stopped after 5 s instead of the run limit. Their `fail` lines in
   `wpt.html.expectations` name the missing capability. Remove an entry when
   the capability arrives.

Then run steps 1 to 8 below in batches of three, with step 1 of workstream A as
the first batch.

## Where HTML stands

Taken from `docs/conformance/README.md` and `tests/zip-expectations/wpt.html.expectations`
on 2026-12-17, at pin `3d7a5a5`. Re-run before you trust a number.

- The parser brick `third-party/html5lib-parser` passes all 1,973 html5lib
  cases through `zip-wpt-html-parser`. Keep that suite green.
- `html/` outside the parser has 8,949 test files in scope: 3,759 pass whole,
  3,318 fail and 1,872 skip. That leaves 5,190 files, 13.7 % of the remaining
  WPT files. A skipped file needs HTTPS, a worker, a variant harness or has no
  testharness script; it is a record, not work.
- The partial-update work is in: `appendHTML`, `prependHTML`, `beforeHTML`,
  `afterHTML`, `replaceWithHTML`, the `Unsafe` twins, `setHTML` and most of
  `<template for>` pass. `template-for-multiple-cases` and the remaining
  template-for files need pagehide, cross-document moves or scoped registries.
- Image source selection (`srcset`, `sizes`, `currentSrc`) is in, and the image
  loader exists in `zip-js/src/connection/`. It still does not tie image loads
  to the document `load` event, and it has no `decode()`, no dimensions from
  pixels and no lazy-load viewport model.
- The link/style/script load events are not tied to the document `load` event
  either: `the-link-element/link-load-event.html` fails because the window
  `load` fires before the stylesheet finishes.
- The failing files below are counted with the in-scope filter of the record, so
  they add up to the 3,381 failing files. The expectation file holds the per-file
  test counts.

The three workstreams this plan takes are forms, HTML elements and resource
loads. Other large groups wait and are listed at the end.

## Triage

Run on 2026-12-22 with the debug harness at that date, pin `3d7a5a5`:

```sh
# The 1,158 failing paths of the in-plan directories of wpt.html.expectations,
# one --filter each, 20 s per file, 6 workers.
target/debug/zip-wpt-harness html --out target/wpt.html.inplan.results \
  --failures --timeout 20 --jobs 6 --filter <path> ...
```

The run records 1,023 failed files. The other 135 already pass in the working
number so progress is visible; the working tree of that date held uncommitted
changes in `zip-js`, `zip-dom` and `zip-layout`, so a scope run after a clean
commit can move those files. The log is `target/wpt.html.inplan.log`; it is not
kept. The table groups files by
directory and gives the most common cause: `mismatch` is a failed assertion,
`never-finished` is a test whose promise never settles, `missing-api` is a
script that reads an undefined API, `no-tests` is a script that throws before
it declares a test, `timeout` is the 20 s wall limit, and `other` is the rest.

All rows below are `in-plan`; the out-of-plan groups are counted in "Recorded,
not this plan". Within the plan, the rows map to the workstream steps:

- Steps 1 to 3 (forms): `forms/*`, `selectors/pseudo-classes`.
- Step 4 (stateful elements and focus): `interactive-elements`, `menu`,
  `the-button-element`, `interaction/focus`.
- Step 5 (metadata and attributes): `document-metadata`, `dom/documents`,
  `dom/elements`, `tabular-data`, `links`.
- Steps 6 to 8 (resource loads): `the-iframe-element`, `the-img-element`,
  `the-embed-element`, `the-object-element`, `the-script-element`,
  `render-blocking`, `speculative-parsing`.

| Directory | Failing | Main cause | Example first failure |
|---|---:|---|---|
| `html/semantics/forms/the-select-element/customizable-select` | 84 | mismatch (77) | base appearance should not propagate to nested elements which support appearance.: a |
| `html/semantics/embedded-content/the-iframe-element` | 76 | mismatch (37) | Testing location href of iframe with input src: null: assert_equals: expected "about |
| `html/semantics/scripting-1/the-script-element/execution-timing` | 71 | mismatch (70) |  scheduler: document.write inline in markup : assert_array_equals: expected property |
| `html/dom/render-blocking` | 54 | mismatch (40) | blocking defers until needed element is parsed: assert_false: expected false got tru |
| `html/semantics/embedded-content/the-img-element` | 53 | mismatch (27) | 404 response with actual image data should be rendered and load event is fired: asse |
| `html/syntax/speculative-parsing/generated/document-write` | 38 | never-finished (38) | 1 tests never finished; harness: no message |
| `html/syntax/speculative-parsing/generated/page-load` | 38 | never-finished (38) | 1 tests never finished; harness: no message |
| `html/semantics/scripting-1/the-script-element` | 29 | mismatch (20) | Test 'async' attribute are reflected in the async property with removeAttribute: ass |
| `html/interaction/focus/focusgroup/tentative/sequential-navigation` | 27 | mismatch (27) | Tab enters focusgroup at first item in tree order and exits normally: assert_equals: |
| `html/semantics/menu/tentative` | 25 | mismatch (13) | Button with command=toggle-popover can invoke menulist popover.: assert_true: The me |
| `html/semantics/the-button-element/command-and-commandfor` | 24 | mismatch (18) | oncommand content attribute works: assert_true: invokee has an oncommand function ex |
| `html/semantics/forms/the-input-element` | 23 | mismatch (13) | Checkboxes should clear :active when the user tabs away from them while pressing it  |
| `html/semantics/forms/the-select-element` | 23 | mismatch (15) | Removing a select's multiple attribute keeps the first selected option.: assert_true |
| `html/semantics/selectors/pseudo-classes` | 23 | mismatch (22) | Clicking the label for a disabled button should make the button match the :active se |
| `html/semantics/scripting-1/the-script-element/module/dynamic-import` | 20 | other (13) | harness: no message |
| `html/interaction/focus/focusgroup/tentative` | 18 | mismatch (13) | Valid behavior-first token 'toolbar' enables focusgroup navigation: assert_equals: V |
| `html/interaction/focus/focusgroup/tentative/grid-navigation` | 17 | mismatch (17) | Navigating right should not flow the focus horziontally when not supported by the fo |
| `html/semantics/document-metadata/the-link-element` | 15 | mismatch (12) | No crossorigin attribute: assert_equals: Whether the stylesheet applies expected "rg |
| `html/semantics/forms/constraints` | 14 | no-tests (14) | the file declared no tests |
| `html/semantics/forms/form-submission-0` | 13 | mismatch (11) | `<button>` should have the same double-submit protection as `<input type=submit>`: asser |
| `html/interaction/focus/the-autofocus-attribute` | 12 | mismatch (7) | Autofocus should work if an element with autofocus is inserted into a document which |
| `html/semantics/links/downloading-resources` | 12 | mismatch (9) | Test origin header /html/semantics/links/downloading-resources/resources/: assert_eq |
| `html/interaction/focus` | 10 | mismatch (8) | focus advances with tab key thorough object element: assert_equals: start got focus  |
| `html/semantics/document-metadata/the-style-element` | 10 | mismatch (7) | Mutating the style element: inserting a Comment node: assert_not_equals: got disallo |
| `html/semantics/embedded-content/the-object-element` | 10 | mismatch (8) | object.contentWindow: assert_equals: The contentWindow of the object element should  |
| `html/dom/documents/resource-metadata-management` | 9 | mismatch (6) | document.compatMode: Quirks: assert_equals: expected "BackCompat" but got "CSS1Compa |
| `html/semantics/embedded-content/the-img-element/decode` | 9 | missing-api (7) | SVGImageElement.prototype.decode(), href mutation tests. xlink:href changes fail dec |
| `html/interaction/focus/focusgroup/tentative/forward-navigation` | 8 | mismatch (8) | LTR container: Left (forward in RTL) from item1 moves to item2.: assert_equals: Left |
| `html/semantics/embedded-content/the-embed-element` | 8 | mismatch (7) | The embed element update with new content when the src attribute is set: assert_equa |
| `html/semantics/forms/the-select-element/customizable-select-multiple-popup` | 8 | mismatch (8) | Keyboard behavior for base appearance `<select multiple size=1>`: assert_equals: appea |
| `html/semantics/interactive-elements/commands/legend` | 8 | no-tests (8) | the file declared no tests |
| `html/semantics/scripting-1/the-script-element/module` | 8 | mismatch (5) | Modules should be loaded with or without the credentials based on the same-origin-ne |
| `html/interaction/focus/focusgroup/tentative/backward-navigation` | 7 | mismatch (6) | When the focus is set on a focusgroup item, directional input should move the focus  |
| `html/interaction/focus/focusgroup/tentative/behavior-tokens` | 7 | missing-api (7) | grid: Right moves to next column: promise_test: Unhandled rejection with value: obje |

The largest shared causes behind those rows:

- `forms/constraints` and `interactive-elements/commands/legend`: these 22
  files are manual tests (`-manual.html` or `<meta name=flags
  content=interact>`). They need a person to click, type or press a key, so no
  API fix makes them pass. The harness now skips them with a reason. See
  "Objectif 100 %" at the end of this page.
- `speculative-parsing/generated/*`: 76 files end with one test that never
  finishes because the page waits for a load event or a resource that the
  loader does not settle. This is step 8 (preload scanner) and step 6 (document
  load).
- `the-script-element/execution-timing`: 70 files fail on the order of
  `document.write`, inline and external scripts against the parser; step 8.
- `customizable-select`: `appearance` state computed per element (77 files);
  step 3.
- `the-iframe-element`: 37 files on the initial `location` and 30 that wait on
  a frame load or navigation; step 7 and step 6.
- `render-blocking`: `blocking=render` state and `blocking.supports` (40 + 13
  files); step 6.
- `the-img-element`: 404 responses with image bytes, decode and lazy loads;
  step 7.

## Workstream A: forms (340 failing files)

| Group | Failing files | Owner |
|---|---:|---|
| `the-select-element` (customizable select 86, listbox 6, multiple popup 8, filterable 3, core 43) | 146 | `zip-js`, `zip-dom`, `zip-layout` later |
| `the-input-element` | 60 | `zip-js`, `zip-dom` |
| `form-submission-0` | 19 | `zip-js`, `zip-engine`, `zip-net` |
| `constraints` | 19 | `zip-js` |
| `the-form-element` | 14 | `zip-js`, `zip-dom` |
| `the-option-element` | 11 | `zip-js` |
| `the-label-element` | 9 | `zip-js` |
| `the-button-element` (forms part) | 9 | `zip-js` |
| `form-control-infrastructure` | 8 | `zip-js`, `zip-dom` |
| `form-submission-target` | 7 | `zip-engine` |
| `customizable-combobox` | 7 | `zip-js`, `zip-dom` |
| `the-rangegroup-element` | 6 | `zip-js` |
| `the-textarea-element` | 5 | `zip-js` |
| `the-fieldset-element`, `the-progress-element`, `the-output-element`, `the-meter-element`, `the-datalist-element`, `textfieldselection` | 15 | `zip-js` |
| Remaining singles (`beforeinput`, `setCustomValidity`, `historical`) | 5 | `zip-js` |

### Step 1: form-control core (`the-input-element`, `the-form-element`, `form-control-infrastructure`)

1. **Clone and import state.** `clone.html` fails all 19 checks: a clone loses
   the checkedness, the dirty value flags and the selectedness. Put the control
   state in one place in `zip-js` and copy it in `cloneNode` and `importNode`.
2. **Value sanitization and state transitions.** Start with `color.window.js`
   (182 failed checks), then `color.html`, `type-change-state.html`,
   `type-change-state-weekmonth.html`, `valueMode.html`, `datetime-local.html`
   and `url.html`. Read the value mode from the type, sanitize on every path
   (setter, attribute, reset, type change), and keep `defaultValue` separate
   from the dirty value flag.
3. **Checkedness, radio groups and reset.** Fix
   `checkbox-defaultIndeterminate.tentative.html`, `checkbox.html`,
   `checkable-active-onblur*`, `radio-form-owner*` and `reset.html`: group
   radios by tree and form owner, keep the checked flag and dirtiness, and
   reset through the shared state.
4. **Form owner and reset.** Fix `form-control-infrastructure`: the `form`
   attribute must find its form through the tree (including non-descendants),
   tree mutations must reset the owner, and `form.reset()` must walk the
   controls in tree order.

Gate: `the-input-element` files that do not need a picker or layout pass whole,
and `valueMode.html`, `type-change-state.html`, `clone.html` pass.

### Step 2: form submission and validation (`form-submission-0`, `form-submission-target`, `constraints`)

1. **Form data set and encoders.** `urlencoded2.window.js`,
   `multipart-formdata.window.js`, `text-plain.window.js`, `action-encoding.html`,
   `form-data-set-usv.html`, `form-data-set-empty-file.window.js` and
   `constructing-form-data-set.html`. Build the entry list once (tree order,
   submitter position, `dirname`, disabled and unchecked rules), then encode
   `application/x-www-form-urlencoded`, `multipart/form-data` and `text/plain`
   with the newline rules.
2. **Submit algorithm.** `SubmitEvent.window.js`, `submit-event.html`,
   `submit-event-shadow-host.html`, `form-double-submit*.html`,
   `form-submit-action.html`, `form-submit-invalid.html`,
   `implicit-submission.optional.html` and `submission-checks.window.js`. Fire
   `submit` (cancelable, with `submitter`), then run one submission per form,
   hand the request to the engine, and cover the `javascript:` and frame target
   cases without navigating the test page.
3. **Constraint validation.** `constraints` files: validity flags and messages,
   `tooLong`/`tooShort`, `pattern` on dynamic values, `maxlength` with emoji
   and the infinite-backtracking guard, `setCustomValidity` newline
   normalization, and textarea/input validation after value changes.

Gate: the encoder files pass whole and `form-submission-0` only keeps the files
that need navigation, each with a recorded reason.

### Step 3: select, options and customizable select (`the-select-element`, `the-option-element`, `customizable-combobox`)

1. **Core select model.** Start with `option-selectedness-wrapper.html` (32
   checks, fails on `select.selectedOptions` being iterable) and
   `option-selectedness-script-mutation.html`. Build the option list through
   wrapper elements and descendants, run the parser selection algorithm and the
   selectedness fixup after insertion, removal, attribute change and parser
   adoption. Cover `selectedOptions`, `selectedIndex`, `HTMLOptionsCollection`,
   options named getter, dirtiness, validity, `multiple`, reset and `option`
   `label`/`text`/`value`.
2. **`selectedcontent`.** Follow the selected option on selection change,
   option removal, parser adoption and attribute change. A script cloned into
   `selectedcontent` must not run.
3. **Customizable select and combobox.** `customizable-select`,
   `customizable-select-listbox`, `customizable-select-multiple-popup`,
   `filterable-select` and `customizable-combobox`: `appearance: base-select`,
   `showPicker`, picker open state, keyboard and pointer handling through the
   test driver's action sequence. Split the files that read geometry or paint
   pixels: record them against the layout plan instead of forcing them here.
4. **State pseudo-classes.** `html/semantics/selectors` (27 files) reads the
   state built in steps 1–3: `:defined`, `:enabled`/`:disabled`, `:checked`,
   `:indeterminate`, `:valid`/`:invalid`, `:required`/`:optional`,
   `:read-only`/`:read-write`, `:placeholder-shown` and `:default` in
   `zip-style` and `zip-js`.

Gate: non-popup select files pass, and every customizable-select file either
passes or carries a layout reason.

## Workstream B: HTML elements (the layout-independent part)

| Group | Failing files | Owner |
|---|---:|---|
| `semantics/interactive-elements` (dialog 84, commands 10, details 9, summary 3) | 107 | `zip-js`, `zip-dom` |
| `interaction/focus` (focusgroup 108, autofocus 20, processing 7, focusreset 6, rest 18) | 159 | `zip-js`, `zip-style` |
| `semantics/document-metadata` (link 25, meta 22, style 19, title 4, base 3, rest 5) | 78 | `zip-js`, `zip-dom`, `zip-engine` |
| `semantics/links` (downloading-resources 21, a/area 8, auditing 1) | 30 | `zip-js`, `zip-engine`, `zip-net` |
| `semantics/tabular-data` | 28 | `zip-js` |
| `semantics/the-button-element` | 24 | `zip-js`, `zip-dom` |
| `semantics/menu` | 24 | `zip-js`, `zip-dom` |
| `dom/elements` (global attributes) | 16 | `zip-js`, `zip-dom` |
| `dom/documents` (dom-tree accessors 21, resource metadata 10) | 31 | `zip-js`, `zip-engine` |
| `semantics/permission-element`, `semantics/interestfor` | 81 | new API, wait |

### Step 4: stateful elements — dialog, details, button commands, menu

1. **Dialog.** 84 files. Start with `dialog-requestclose.html` (75 checks),
   `dialog-focus-shadow.html` (50) and the `closedby` files. Implement the
   open/close state machine, `show()`, `showModal()`, `close()`, `requestclose`
   and `closedby` in `zip-js` before any geometry. Top layer, focus trapping
   and `centering.html` wait for the layout plan.
2. **Details, summary and menu.** 36 files. Toggle `open`, the activation of
   `summary`, the `name` accordion group, and the menu element surface.
3. **Button activation and commands.** 24 files plus the 9 in forms. Activation
   behavior, `disabled`, `command`/`commandfor` and `command` events reuse the
   dialog and popover state machines where the command targets them.
4. **Focus.** `focusgroup` (108 files) first, then autofocus and focusreset.
   Build one focusable-element order over `zip-style` (`tabindex`, disabled,
   inert, hidden) and a focused-element slot in the realm. Sequential focus
   navigation that needs box geometry waits for layout.

Gate: `dialog-requestclose`, the `closedby` files, details/summary and the
command files pass whole, or keep a single recorded reason naming top layer or
layout.

### Step 5: document metadata and global attributes

1. **`dom-tree-accessors`.** 21 files: named properties on `document`,
   `Document.body`, `document.all`-style lookups and the named-item rules.
2. **Global attributes and reflection.** `dom/elements` 16 files:
   `aria-element-reflection`, `dir=auto` directionality and `innerText`/
   `outerText` whitespace. `zip-js/src/interfaces/reflect/reflect_table.rs` is the
   place for new attributes.
3. **Metadata elements.** The element surfaces belong here; their network
   behavior belongs to workstream C. `meta http-equiv=refresh` parsing,
   `title`, `base`, `link.relList`/tokenization and the `style` element surface
   (`disabled`, `media`, `sheet`). Keep each file's resource fetch in step 6.
4. **Tables.** `semantics/tabular-data` 28 files: `HTMLTableElement` and its
   row/cell collections, `insertRow`/`deleteRow`, `cellIndex`, `tHead`/`tFoot`/
   `tBodies` and the table DOM API.

Gate: `dom-tree-accessors`, global attributes and the table DOM files pass
without a resource request; metadata files that need a fetch wait for step 6.

## Workstream C: resource loads

Resource loads are the shared blocker for `img`, `link`, `style`, `script`,
`iframe`, `embed`, `object` and speculative parsing. Build one document
resource model and let each element consume it.

| Group | Failing files | Owner |
|---|---:|---|
| `semantics/scripting-1/the-script-element` | 150 | `zip-js`, `zip-engine`, `zip-net` |
| `semantics/embedded-content/the-img-element` | 82 | `zip-js`, `zip-engine`, `zip-paint` |
| `semantics/document-metadata/the-link-element` | 25 | `zip-js`, `zip-engine` |
| `semantics/document-metadata/the-style-element` | 19 | `zip-js`, `zip-engine` |
| `dom/render-blocking` | 57 | `zip-js`, `zip-dom`, `zip-engine` |
| `syntax/speculative-parsing` | 39 | `html5lib-parser`, `zip-engine` |
| `semantics/embedded-content/the-iframe-element` | 78 | `zip-js`, `zip-engine` |
| `semantics/links/downloading-resources` | 21 | `zip-js`, `zip-net` |
| `semantics/embedded-content/the-embed-element`, `the-object-element`, `the-area-element` | 25 | `zip-js`, `zip-engine` |
| `dom/documents/resource-metadata-management` | 10 | `zip-js`, `zip-engine` |
| `semantics/document-metadata/interactions-of-styling-and-scripting` | 4 | `zip-js`, `zip-engine` |
| `syntax/speculative-parsing/expect-no-linked-resources`, `syntax/speculative-charset` | 2 | `html5lib-parser`, `zip-engine` |

### Step 6: one resource model, then stylesheets and render blocking

1. **Document resource model.** Add one loader in `zip-js` (transport through
   `zip-net`/`zip-engine`) that every element uses: request with destination
   (style, image, script, frame, preload), referrer policy, credentials and
   CORS mode, priority; callbacks for response, error and completion; a
   per-document pending count that holds `window.load` until stylesheets,
   images and scripts settle. It extends the existing `connection/` image
   loader and `__zipLoadScriptSource` instead of adding a third path.
2. **Stylesheets and `link`.** `link-load-event.html`,
   `link-load-error-events.html`, `link-multiple-load-events.html`,
   `link-rel-attribute*.html`, `link-header-stylesheet-crossorigin`,
   `link-style-error-01`, `document.styleSheets`, `CSSStyleSheet`
   `insertRule`/`deleteRule`, alternate and disabled sheets. A stylesheet link
   that finishes must fire `load`/`error` on the element and unblock the
   document `load` event.
3. **Render blocking.** `dom/render-blocking` 57 files: parser-inserted vs
   script-inserted blocking styles and scripts, `blocking="render"`,
   `rel=expect`, removing the attribute or node keeps the block, and the
   document's rendering steps. The harness has no pixels, so the files assert
   event and observable state; the cases that need a painted frame stay
   recorded against the layout plan.
4. **Base URL, refresh and document promises.** `the-base-element`,
   `meta http-equiv=refresh`, `interactions-of-styling-and-scripting` and
   `resource-metadata-management` document promises: `document.readyState`,
   `document.whenLoaded`-style promise ordering, base URL updates.

Gate: `link-load-event.html` and the link load-error sequence pass,
`window.load` waits for pending stylesheets, and `the-base-element` passes.

### Step 7: images and embedded content loads

1. **Image load lifecycle.** `loading=eager` and `loading=lazy` (the existing
   `lazyImageDeferred` model in `connection/` must see a real viewport and
   scroll), the `load` event before `window.load`, `error`, `empty-src`,
   `current-pixel-density`, `environment-changes`, adoption and
   `fetchpriority`.
2. **Decode and dimensions.** `decode()`, `HTMLImageElement` `complete`,
   `naturalWidth`/`naturalHeight`/`width`/`height` from the actual image
   bytes, image documents and the `Image` constructor. The engine decodes no
   image today: add dimension parsing for PNG, GIF, JPEG, WebP and SVG in
   `zip-engine` or `zip-paint`, not in `zip-js`.
3. **Frames and embedded elements.** `the-iframe-element` 78 files, plus
   `embed`, `object` and `area` 25 files: reuse the frame loader for resource
   loads and errors, finish the load event ordering, the error document, the
   `srcdoc`/`src` replacement rules and the `contentWindow` lifecycle.
4. **Downloading resources.** `semantics/links/downloading-resources` 21
   files: `download` attribute, `ping`, link types, and the link navigation
   handoff to the engine.

Gate: `image-loading-eager.html` passes, the lazy-loading directory has no
timeouts, and the iframe files that need no navigation history pass.

### Step 8: scripts, modules and speculative parsing

1. **Classic script loads.** From `the-script-element` (150 files): external
   script fetch, MIME and `nosniff` blocking, `crossorigin`, `async`/`defer`
   ordering, parser-blocking timing, `load`/`error` events and the dynamic
   insertion cases. Reuse step 6's resource model.
2. **Modules and import maps.** `type=module`, static and dynamic import,
   import maps, `modulepreload`, top-level await and the module loader in the
   realm. Keep modules in their own directory gate; if the loader needs more
   than one step, record the remaining files with a module reason.
3. **Speculative parsing.** `syntax/speculative-parsing` 39 files: a preload
   scanner that reads ahead while a parser-blocking script loads. The scanner
   belongs in `third-party/html5lib-parser` behind a callback trait (as
   `TreeSink` is), with the host `zip-engine`/`zip-js` recording the discovered
   resources. Keep the html5lib suite green in the brick's own `cargo test`.

Gate: the classic external-script files pass, the preload scanner cases pass
and `zip-wpt-html-parser` still passes all 1,973 cases.

## Recorded, not this plan

- **Skipped files (1,872).** HTTPS, workers, variant harnesses and support
  documents. They need a runner capability, not an HTML fix.
- **Layout and paint (`first-paint-plan.md`):** `rendering/` 112,
  `canvas/` 329, dialog/popover geometry, `image-maps`, customizable-select
  rendering cases.
- **Media:** `semantics/embedded-content/media-elements` 288, `video` 17,
  `audio` 9, plus tracks and image decoding of video frames. Needs a media
  stack.
- **Popovers:** 90 files. Needs top layer and layout from the paint plan.
- **Navigation history, frames across documents, origin and sandboxing:**
  `browsers/` 418 and `editing/dnd` 138. Separate browsing-context work.
- **Scripting model and markup insertion:** `webappapis/scripting` 88,
  `webappapis/dynamic-markup-insertion` 61. The document stream and
  job-queue cases need their own plan.
- **New APIs:** `semantics/permission-element` 46 and `semantics/interestfor`
  35.

## The rhythm of one batch

1. Take the largest in-plan group from the triage table. Pick 3 to 5 files that
   share one cause. The expectation line gives their failed and timed-out counts.
2. Reproduce it alone:

   ```sh
   cargo run -p zip-wpt-harness -- html --filter <path-part> \
     --out target/wpt.one.results --details --failures
   ```

3. Read the first failure. It names the missing API, the throwing script or the
   wrong state.
4. Fix the cause in the crate that owns it. A parser change goes in
   `third-party/html5lib-parser`, suite first, and is committed in the brick.
   A `dom-tree` change follows the same rule.
5. Run each filtered group again. When the batch is green, rerun each affected
   subfolder scope and compare it alone with `--scope SCOPE --complete`:

   ```sh
   tests/tools/run-subdir.sh html/semantics
   ```

6. Write the record in the same change: remove the entries that now pass, add
   limits as `fail` lines with an owner and a reason, and update the two tables
   of [`conformance/README.md`](../conformance/README.md) from the run. No other
   page holds a count. Do this once per batch, not once per fix.
7. Run the workspace checks: `cargo fmt --all -- --check`,
   `cargo clippy --workspace --all-targets -- -D warnings`,
   `cargo test --workspace`, and the checks of any brick touched. Keep the two
   fast suites (`url/` and html5lib) green before every commit.
8. Commit with one short message that says why.

## Done when

- `html/` outside the parser drops from 5,253 remaining to the files that need
  a subsystem named above; each of those carries a fail line whose reason names
  the missing subsystem.
- Steps 1–8 each show their gate passing in `wpt.html.expectations` and the
  counts in `conformance/README.md` come from the recorded scope runs.
- No upstream case is edited, the parser suite stays green in its brick, and
  the workspace checks pass.

## Objectif 100 %

The current roadmap to 100 %, with the files, waves and gates, is
the continuation at the end of this plan. The section below is the original
analysis that led to it.

The steps above cover the three in-plan workstreams. To pass every in-scope
file of `html/` (8,949 files: 3,676 pass, 3,401 fail, 1,872 skipped at pin
`3d7a5a5`), the work goes on in phases after workstream C.

### Triage of the failing files (2026-12-22)

Every in-scope `fail` line of `wpt.html.expectations` (3,336; the record counts
3,401 with its own path filter) was classed by what the document carries:

| Kind | In-scope failing files | What it needs |
|---|---:|---|
| Automatic testharness | 2,713 | the workstreams and phases below |
| Names `testdriver` | 527 | a driver bridge in `zip-wpt-harness`: pointer, mouse, key and click actions |
| Manual (`-manual.html` or `<meta name=flags content=...interact...>`) | 96 | a person; skipped, never passed |

The `testdriver` group is about one failing file in five. Its largest
directories are `customizable-select` (51), `user-activation` (51), `popovers`
(46), `focusgroup` and its subdirectories (44), `interestfor` (25), `menu`
(20), `editing/dnd` (26) and `forms/the-select-element` (13). The harness
serves `testdriver.js` today, but every action command throws because no
browser executes it.

The 96 manual tests are skipped by the harness now with the reason `manual
test: needs a user`, instead of failing with `the file declared no tests`.
Their expectation lines changed from `fail` to `skip`. They stay in the
remaining count: a skip is not a pass.

The skip lines of `html/` are mostly three groups: reftests that carry a
`match` or `mismatch` link and that `zip-wpt-harness` does not paint; files
that load `testharness.js` only from a module or from another document; and
support documents with no harness, which the record's scope rule already
excludes.

### The phases

Do workstream A to C of this page first, in batches of three fixes. Then:

| Phase | Scope | Files | Needs |
|---|---|---:|---|
| D | `testdriver` bridge | 527 fail lines across all phases | A command channel from `testdriver.js` to the harness: `click`, `send_keys`, pointer and key actions, `action_sequence`, `get_top_layer_elements`; delivers events to the page as trusted input |
| E | Scripting model | `webappapis/scripting` 98, `dynamic-markup-insertion` 88, `syntax/parsing` 29, `the-xhtml-syntax` 13, `dom/partial-updates` 13 | Document stream and `document.open`/`write`/`close`, job queue, custom element upgrade and scoped registries, flattened tree |
| F | Layout and paint | `rendering` 112, `interaction` rest of 153, `dialog`/`popover`/`details` geometry, `editing` 131, `user-activation` 52 | Box geometry in `zip-layout`, top layer, `getBoundingClientRect`, sequential focus with visible boxes, scroll, `contenteditable` |
| G | Canvas | `canvas/element` 318, `canvas/offscreen` 86 | A 2D context over `zip-paint`, then `OffscreenCanvas` with the worker model |
| H | Media | `media-elements` ~288, `video` 24, `audio` 9, tracks | Decoder, playback state machine, tracks; own plan as for `webaudio/` |
| I | Browsing contexts | `browsers` 512, `editing/dnd` 107, `cross-origin-opener-policy` 112, `cross-origin-embedder-policy` 71, `document-isolation-policy` 44, `anonymous-iframe` 14 | Several documents per page, history traversal, named windows, origins, sandboxing, then the COOP/COEP reporting suites |
| J | Workers and runner | the `.worker.js` skips and the runner skips of `html/` | A worker runtime, and a runner for the HTML reftests (`match`/`mismatch` through `zip-wpt-reftest` or a paint-capable harness) |
| K | New APIs | `permission-element` 66, `interestfor` 33, `capability-delegation` 7, `obsolete` 7, `links` 2, `meta` 1, small groups | Implement when stable at the pin; otherwise record the gap in `conformance/gaps.md` |

Order: D in parallel with A to C (it unblocks `customizable-select`,
`user-activation`, `popovers`, `focusgroup` and `menu`); then E and F in
parallel on disjoint files; then G and I in parallel; H with its own plan;
J and K at the end.

Phase D has started. The harness bridge now sends `keyup` and `keypress`,
activates a control on Enter keydown and Space keyup, gives transient user
activation on a keydown except Escape and on the pointer events of the spec,
focuses a click target, skips `hidden` subtrees in the Tab order, and runs
every command on a later microtask so a listener registered before the await
sees the events. Seven files started to pass: `button-activate-keyup-prevented`,
`click-behavior-optional`, `activation-trigger-keyboard-escape`,
`no-activation-thru-escape-key`, `hidden-until-found-002`,
`historical-search-event` and `focus-02`. Then `activation-trigger-keyboard-enter`,
`activation-trigger-mouse-left` and `activation-trigger-mouse-right` passed
with a small Fullscreen API in `zip-js`
(`src/bindings/document/js/core/fullscreen.ts`): `requestFullscreen`,
`exitFullscreen`, `fullscreenElement`, `fullscreenEnabled`, the
`fullscreenchange` event and the activation consumed by a request. Two
`fullscreen/` files pass with it. The full command set of WebDriver (actions
with multiple sources, BiDi), the inactive-document check of
`fullscreenEnabled` and the pen/touch pointer activation order are still
missing.

### Gates

- Phase D: one file that calls `test_driver.click` or `send_keys` passes whole,
  and the `testdriver` fail lines move down by directory.
- Phase E: `webappapis/scripting` keeps only cross-document `document.open`
  cases with a recorded reason.
- Phase F: each `rendering/` directory either passes or has a fail line that
  names the missing paint feature.
- Phase G: the `canvas/element` files that need no worker and no system font
  pass.
- Phase I: `browsers/` keeps only files that need WebDriver or a second
  process, each with a precise reason.
- Phase J: every remaining skip line names the runner capability it waits for.
- End: every `html` subfolder scope compares green with `--scope SCOPE
  --complete`, the counts in `docs/conformance/README.md` come from those runs,
  and every remaining file is a skip with a reason that names a subsystem.

---

## Continuation: HTML 100 % plan

This plan continues the HTML work to the objective of 100 %. It replaces the
"Objectif 100 %" section of the first part of this plan as the roadmap; the
batch rhythm, triage method and workstream details of that page still apply.
The rules of [`07-testing.md`](../07-testing.md) (§16) apply: the suite is the
test, no upstream case is edited, and every number comes from a run.

### Goal and definition of done

The goal is the `html/` row of [`conformance/README.md`](../conformance/README.md):

- No in-scope file is `fail`, and no file is `Not run`.
- Every remaining `skip` is either a manual test (a person must click, type or
  press a key) or an explicitly named missing runner capability that has its
  own work item in this plan. A skip is never counted as a pass.
- The parser brick `third-party/html5lib-parser` keeps all 1,973 html5lib cases
  green in its own `cargo test`.
- Every expectation line that stays carries a reason and an owner.
- The counts in `docs/conformance/html.md` and `docs/conformance/README.md`
  come from the recorded `html` run.

### Where HTML stands

From the record of 2026-12-23 and the recorded run of 2026-12-22 at pin `3d7a5a5`
(`docs/conformance/html.md`):

- 8,949 in-scope files: **3,714 pass (41.5 %), 3,269 fail, 1,966 skip**.
- Remaining: **5,235 files = 15.3 % of all remaining WPT files**.
- The parser cases (`html/syntax/parsing/resources/*.dat`) pass outside the
  test-file score.

By root subfolder (`fail` / `skip` from the run):

| Subfolder | Fail | Skip | Main blocker |
|---|---:|---:|---|
| `semantics/` | 1,381 | 876 | select, iframe/img/script, dialog, permission-element |
| `webappapis/` | 185 | 28 | scripting, `document.write`, input stream, events |
| `syntax/` | 177 | 45 | speculative parsing, xhtml syntax |
| `interaction/` | 153 | 10 | focusgroup, autofocus, focus order |
| `editing/` | 136 | 825 | dnd, contenteditable, editing geometry |
| `rendering/` | 114 | 393 | layout and paint |
| `browsers/` | 446 | 285 | navigation, history, popups, frames |
| `canvas/` | 402 | 631 | 2D context, OffscreenCanvas and workers, manual cases |
| `dom/` | 93 | 140 | render-blocking, partial updates, global attributes |
| `cross-origin-opener-policy/` | 112 | 0 | cross-origin policies and reporting |
| `cross-origin-embedder-policy/` | 46 | 2 | cross-origin policies and reporting |
| `document-isolation-policy/` | 32 | 0 | cross-origin policies and reporting |
| `user-activation/` | 52 | 0 | activation timing with input |
| `infrastructure/` | 42 | 3 | structured data, encoding |
| `the-xhtml-syntax/` | 13 | 3 | XML entry points |
| `capability-delegation/`, `obsolete/`, `links/`, `meta/` | 17 | 12 | new APIs at the pin |

The largest single cause groups in the current expectation file: media-elements
295 fail lines, canvas manual draw-element-image 172, script element 218,
customizable select 85 fail + 96 skip, speculative parsing 124, navigating
across documents 44 (plus 40 in `replace-before-load`), iframe 79, img 56,
popovers 73, render-blocking 55, focusgroup 108. The 96 manual files are
skipped with the reason `manual test: needs a user`; they stay skips.

Work that is already in and must not regress: form-control core and partial
updates (`setHTML`, `appendHTML`, ...), image source selection, the
`testdriver` click and key bridge, Fullscreen API basics, and the resource
loader in `zip-js/src/connection/`.

### Strategy

1. **One cause per batch.** A batch picks 3 to 5 files that fail for the same
   reason, reproduces them with `--filter`, fixes the cause in the owning crate,
   and reruns the filter. The affected subfolder scopes rerun once per 3 to 5
   batches, not per fix; the whole area never runs.
2. **Fix the shared blocker before the directory.** `testdriver` and the
   script/document lifecycle unlock files in every other wave, so they run
   first and in parallel.
3. **Runner capabilities are work too.** A skip that waits for a runner (worker,
   reftest paint, variant harness, second origin) gets a runner step, not a
   code fix in the engine. Audit the skip lines first.
4. **No subsystem is hidden behind a file count.** A directory that needs a
   new subsystem (media, canvas, cross-origin browsing contexts) is a named
   wave with its own plan and gates, never a fail line without a reason.
5. **Keep the two fast suites green** (`url/` and html5lib) before each commit.

### Wave 0: skip triage (1 day)

Classify every in-scope `skip` line of `wpt.html.expectations` into:

- **manual**: a person is needed; keep the skip, per rule.
- **runner**: worker, module-only loading, reftest link, variant harness,
  second origin, HTTPS/port capability.
- **support**: an in-scope file that is not a test; fix the scope filter or the
  expectation, not the engine.

Write the counts into a table in this page. Each `runner` group becomes a work
item in Wave 8 (workers and reftests). This turns the 1,966 skips from a
number into a checklist.

Gate: no skip line is unclassified.

### Wave 1: testdriver bridge (parallel with Waves 2 and 3)

527 failing files call `testdriver`, one in five of the remaining files. The
bridge in `tests/tools/wpt-harness` already runs `click`, `send_keys` and some
keyboard and pointer events. It must cover the WebDriver action model:

- `pointerAction`, `actionSequence` with several sources (mouse, pen, touch,
  keyboard), key down/up, pointer move/up/cancel, implicit release.
- Trusted event flags, `isPrimary`, pointer id and type, coordinate mapping
  against layout boxes and scroll, focus and activation order, pointer capture.
- `get_top_layer_elements`, `minimize_window`/window commands that a test needs,
  and `bidi` commands actually used by `html/` files.

Order by directory: `interaction/focus/focusgroup` (108 fail), `popovers` (73),
`user-activation` (52), `customizable-select` (51), `menu`, `interestfor`,
`editing/dnd`.

Gate: every failing file that names `testdriver` either passes or its new
failure no longer comes from the driver.

### Wave 2: forms, select and validation

Owner: `zip-js`, `zip-dom`, `zip-style`; `zip-layout` only where geometry is
observed.

1. **Select model**: option list through wrappers, selectedness fixup after
   insertion/removal/attribute change/parser adoption, `selectedOptions`,
   `selectedIndex`, `HTMLOptionsCollection`, named getter, dirtiness, reset,
   `label`/`text`/`value`. Start with `option-selectedness-wrapper.html` and
   `option-selectedness-script-mutation.html`.
2. **Customizable select and combobox** (`customizable-select` 85 + 96 skip,
   listbox, multiple popup, filterable): `appearance: base-select`, `showPicker`,
   open state, keyboard and pointer paths through Wave 1. Record files that
   observe paint or geometry against `first-paint-plan.md` with that reason.
3. **Input value modes**: sanitization and state transitions (clone/import
   state, `color`, `url`, `datetime-local`, type-change state, checkedness,
   radio groups, form owner, reset). Start with `clone.html` and
   `type-change-state.html`.
4. **Submission and validation**: data-set entry list and the three encoders,
   `SubmitEvent`, `submitter`, double-submit protection, constraint validity
   flags and messages, `pattern`/`maxlength` edge cases.
5. **State pseudo-classes**: `html/semantics/selectors` 26 files over the state
   built above (`:checked`, `:indeterminate`, `:valid`, `:invalid`, `:required`,
   `:placeholder-shown`, `:default`), split with `zip-style`.

Gate: `the-select-element` non-popup files pass; `the-input-element` files
without a picker pass; encoder files pass whole.

### Wave 3: elements, focus and document metadata

Owner: `zip-js`, `zip-dom`, `zip-style`, `zip-engine`.

1. **Focus**: `focusgroup` (108 fail) once Wave 1 delivers directional input,
   then autofocus (14), focus order, `focusreset`. One focusable-element order
   over `tabindex`, disabled, inert, hidden; geometry-dependent navigation waits
   for Wave 6.
2. **Dialog, details, menu, button commands**: open/close state machine,
   `show`/`showModal`/`close`/`requestclose`/`closedby`, `name` accordion,
   `command`/`commandfor` and the `command` event. Top-layer geometry and
   `centering.html` go to Wave 6 with a reason.
3. **Metadata and global attributes**: `dom-tree-accessors` named properties,
   `dir=auto`, `innerText` whitespace, `meta refresh` parsing, `title`, `base`,
   `link.relList` tokenization, `style` element surface. The fetch side of each
   element is Wave 4.
4. **Tables and links**: `HTMLTableElement` collections, `insertRow`/
   `deleteRow`, `cellIndex`, `tHead`/`tFoot`/`tBodies`; `download`, `ping` and
   link types.

Gate: dialog state files, details/summary and command files pass; the focus
files that need no box geometry pass.

### Wave 4: resource model, scripts and speculative parsing

Owner: `zip-js`, `zip-engine`, `zip-net`, `zip-paint`, and
`third-party/html5lib-parser` for the preload scanner.

1. **One document resource loader**: destination, referrer policy, credentials,
   CORS mode, error and completion callbacks, and a pending count that holds
   `window.load` until stylesheets, images and scripts settle. Extend the
   existing image loader and script hook; do not add a third path.
2. **Stylesheets and render blocking**: `the-link-element` 17, `the-style-element`
   12, `dom/render-blocking` 55, `document.styleSheets`, `blocking="render"`,
   parser-inserted vs script-inserted blocking.
3. **Scripts**: `the-script-element` 218 fail + 169 skip. Classic loads, MIME
   and `nosniff`, `crossorigin`, `async`/`defer` order, parser-blocking timing,
   `load`/`error`, execution timing (72), moving between documents (56),
   modules and import maps (32 + 97 skip).
4. **Speculative parsing** (124 fail): preload scanner in the parser brick
   behind a callback trait, host records discovered resources. Keep the brick's
   `cargo test` green and commit the brick change in its own repository.
5. **Images, frames, embedded content**: `the-img-element` 56 + 22 skip
   (`load` ordering, lazy loading against a viewport, `decode()`, natural
   dimensions from bytes in `zip-paint`), `the-iframe-element` 79 + 42 skip,
   `embed`, `object`, `area`, `srcdoc`/`src` replacement and `contentWindow`
   lifecycle.

Gate: `link-load-event.html` passes, `window.load` waits for pending sheets,
image eager loading passes, and the classic external-script files pass.

### Wave 5: scripting model and document lifecycle

Owner: `zip-js`, `zip-engine`.

- `webappapis/scripting` 185 fail: events, `processing-model-2`, unhandled
  promise rejections, event handler attributes and ordering.
- `webappapis/dynamic-markup-insertion`: `document.write` 44, opening the input
  stream 31, document stream and `document.open`/`write`/`close` job queue.
- `syntax/parsing` and `the-xhtml-syntax` 13: document assembly, XML entry
  points, encoding.
- `dom/partial-updates` 12: fragment and template cases.
- Custom element upgrade, scoped registries and flattened tree where a file
  needs them.

Gate: `document-write` files that use one document pass; the remaining
cross-document `open` files carry a Wave 7 reason.

### Wave 6: layout, paint and top layer

Owner: `zip-layout`, `zip-paint`, `zip-style`, `zip-js`; plan details in
[`first-paint-plan.md`](first-paint-plan.md).

- `rendering/` 114 fail + 393 skip: non-replaced elements (fieldset/legend 24,
  tables 12, lists, the page), replaced element attributes 17.
- Box geometry, `getBoundingClientRect`, hit testing, scroll, top layer and
  modal dialog geometry, popovers 73, sequential focus with visible boxes,
  editing geometry and `contenteditable`.

Gate: each `rendering/` directory either passes or has a fail line naming the
missing paint feature; dialog/popover files pass or name top layer.

### Wave 7: browsing contexts, history and cross-origin policies

Owner: `zip-engine`, `zip-js`, `zip-net`.

- `browsers/` 446 fail + 285 skip: navigating across documents 44, location 47,
  history 37, initial empty document 14, scroll to fragment 20, window
  open/close 27, browsing-context names 13, remote-context-helper tests 24,
  unloading, back/forward cache, origin-keyed agent clusters.
- Cross-origin suites: COOP 112, COEP 71, document-isolation-policy 44,
  anonymous-iframe 14, plus their reporting directories. This needs several
  origins served by the harness, per-document realms, history traversal,
  sandboxing and the policy report queue.
- `editing/dnd` 136 fail + 825 skip: drag-and-drop data model, events, selection
  and platform behaviour.

Gate: `browsers/` keeps only files that need WebDriver or a separate process,
each with a precise reason; COOP/COEP reporting files pass or name the missing
report type.

### Wave 8: canvas

Owner: `zip-paint`, `zip-js`, `zip-engine`.

1. **2D context** over `zip-paint`: state, paths, fill/stroke styles, text with
   system font metrics, `drawImage` (169 manual draw-element-image files need
   image decoding and drawing), compositing, shadows, filters, layers,
   `color-type`, `imageData`, `toDataURL`/`toBlob`. Start with the
   `canvas/element` files that need no worker and no system font.
2. **`OffscreenCanvas`**: after the worker runtime of Wave 9; `canvas/offscreen`
   is the largest skip block (2D context parity plus worker transfer).

Gate: `canvas/element` files without a worker pass; the remaining ones name
the missing paint or font feature.

### Wave 9: media

Owner: new media stack, with its own plan like [`webaudio-plan.md`](webaudio-plan.md).

`media-elements` 295 fail: track 142, loading the media resource 39,
interfaces 33, plus `video` 24 and `audio` 9. Needs a decoder, demuxer for the
codecs the suite serves, playback state machine and text tracks. This is the
largest single fail directory and does not block any other wave.

### Wave 10: workers, reftests and runners

Owner: `tests/tools/wpt-harness`, `zip-wpt-reftest`, `zip-engine`, `zip-js`.

- **Workers**: `.worker.js` files, module workers, `OffscreenCanvas` transfer,
  `SharedArrayBuffer` (structured data 21). Unblocks Wave 8's skip block and
  the module skips.
- **Reftests**: `html/` reftests stay skipped by the harness; add them to a
  reftest scope through `zip-wpt-reftest` or a paint-capable harness. Reftests
  run only in CI.
- **Variants and origins**: `.sub.*` variants and files that need a second
  origin, driven by the harness.

Gate: every skip line names a manual test or a runner capability that the plan
has an item for; no unclassified skips remain.

### Wave 11: new APIs at the pin

`permission-element` (install 16, geolocation-element 13, usermedia 13),
`interestfor`, `capability-delegation` 7, `obsolete` 7, `links` 2, `meta` 1.
Implement when the API is stable at the pin; otherwise record the gap in
[`conformance/gaps.md`](../conformance/gaps.md) with the pinned revision.

### Order and parallelism

```
Wave 0 (skip triage)
Wave 1 (testdriver)  ||  Wave 2 (forms)     [agents on disjoint files]
Wave 3 (elements)    ||  Wave 4 (resources) || Wave 5 (scripting)
Wave 6 (layout)      ||  Wave 7 (browsing contexts)
Wave 8 (canvas)      ||  Wave 9 (media)     || Wave 10 (workers/reftests)
Wave 11 (new APIs)
```

One integration session owns scope runs, the expectation file and the
conformance pages. Each worker owns its files and its crates; no two workers
edit the same file.

### First ten batches

1. **D1**: `action_sequence` with mouse and keyboard sources in the harness,
   proven on one `focusgroup/tentative` file.
2. **D2**: pointer actions (move, down, up, cancel), capture and coordinates,
   proven on one `customizable-select` file.
3. **A1**: option list and selectedness fixup, `option-selectedness-wrapper` and
   `option-selectedness-script-mutation`.
4. **A2**: clone/import state and value modes in `the-input-element`.
5. **A3**: select state pseudo-classes in `zip-style`.
6. **B1**: dialog open/close/requestclose/closedby state machine.
7. **C1**: one document resource loader and `link-load-event.html`.
8. **C2**: `render-blocking` parser-inserted flags.
9. **C3**: preload scanner trait in `third-party/html5lib-parser` and one
   speculative-parsing file.
10. **E1**: `document.write` inside one document and `document-write` files.

For each batch: pick 3 to 5 files with one cause, run
`cargo run -p zip-wpt-harness -- html --filter <part> --out target/wpt.one.results --details --failures`,
fix the cause, rerun, then after the fourth or fifth batch rerun the affected
subfolder scopes, compare each with `--scope --complete`, and update the
expectation file and pages from those runs.

### Risks and limits

- **A whole-area run would take about 80 minutes.** Run only the affected
  subfolder scopes with `--jobs` and the short limits for known timeouts; never
  run the whole area.
- **Manual tests cannot pass.** The 96 manual files stay skips; reaching
  "100 %" means no fail and no unexplained skip, not counting a skip as a pass.
- **Out-of-scope work is large.** Media, canvas, workers and cross-origin
  browsing contexts are subsystems of their own; the plan names them so they
  do not hide behind directory counts.
- **Parser brick rule**: the parser change goes in
  `third-party/html5lib-parser`, suite first, committed in its own repository;
  never copy brick code into the engine.
- **Numbers drift**: take every count from a new run, never from this page.
