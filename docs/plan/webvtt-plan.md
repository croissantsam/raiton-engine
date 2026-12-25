# The WebVTT work plan

This plan brings the `webvtt/` area from its recorded baseline to 100 % of the
in-scope files, one behavior at a time, driven by its WPT cases. The test rules
stay in §16 ([`07-testing.md`](../07-testing.md)): the suite is the test, no
upstream case changes, and every count comes from a run. The engine boundary
stays in [`03-architecture.md`](../03-architecture.md): WebVTT is page API, parsing,
layout and paint inside the engine; the shell and `zip-ffi` see nothing new.

## Where WebVTT stands

At pin `3d7a5a5ccb0373abe7072dab20be08072ac99753`, `webvtt/` holds 328
in-scope test files, and the record in
[`conformance/README.md`](../conformance/README.md) shows 74 pass, 0 fail and
254 skip. Take new counts from a new run.

The 328 files split into two groups that need different runners:

| Part | Files | Current state | Needs |
|---|---:|---|---|
| `api/` testharness HTML | 25 | 25 pass, 0 fail | done: media playback time and `::cue(...)` selector parsing |
| `parsing/file-parsing/` testharness HTML | 43 | 43 pass, 0 fail | done in phase 2 |
| `parsing/cue-text-parsing/` testharness HTML | 6 | 6 pass, 0 fail | done in phase 3 |
| `rendering/` reftests | 254 | skip | reftest scope, video frame paint, `::cue` |

`webvtt/api/idlharness.window.js` and 10 non-testharness documents (crashtests
and helpers) also produce expectation lines; they are outside the test-file
score. `idlharness.window.js` passes after phase 1. The harness reports the 254
reftests as `skip` because it does not compare pixels, so that line does not
decide the reftest file's final state — the same rule as `mathml/` and `svg/`.

Phase 1 added the WebVTT module under `zip-js/src/webvtt/` (TypeScript
fragments built by `npm run build`): `VTTCue`, `VTTRegion`, `TextTrackCue`,
`TextTrack`, `TextTrackList`, `TextTrackCueList`, `HTMLTrackElement` and
`video.textTracks`/`addTextTrack`; the `.vtt` file parser; the cue text parser
and `getCueAsHTML`; and `track` loading through `__zipFetchMedia`. The module
installs in page and frame realms after `events::install`, and the connection
post-connection path starts a load for a connected `track` element. What
remains is media playback time for cues and regions, `::cue` selectors and
layout, and the parser edge cases recorded in the remaining expectation lines.

## Decisions, before any code

1. **No brick.** The WPT suite tests WebVTT through `video`, `track`, `VTTCue`
   and the DOM, so it needs a page, a realm and a layout box. The brick rule
   excludes it. The file parser and the cue text parser stay separate Rust/JS
   pieces with no DOM dependency inside the module, so they can become a brick
   later if a suite ever tests them without a page.

2. **One feature module in `zip-js`, in TypeScript fragments.** New code is
   written under `zip-js/src` and built with `npm run build` in `zip-js/`, as
   `zip-js/AGENTS.md` requires. Keep the file parser, the cue text parser, the
   track model and the API classes in separate files near 200–400 lines.
   `zip-js` forbids `unsafe`.

3. **The parser is the spec parser, not a harness shortcut.** `.vtt` files are
   fetched through the page's normal network path with the `text/vtt` MIME type
   and decoded by the HTML byte decoder (UTF-8, BOM). Tests that fail on a
   missing resource, a MIME type or a CORS path are fixed in the engine, never
   in the runner.

4. **`getCueAsHTML` uses the existing DOM and HTML fragment parser.** Cue text
   tags (`c`, `i`, `b`, `u`, `ruby`, `rt`, `v`, `lang`, timestamps, entities)
   build a tree in a `DocumentFragment`, and `getCueAsHTML` returns a
   `DocumentFragment`. Do not duplicate entity decoding or tree dumping that
   the tester helpers (`template.js`, `common.js`) already compare against.

5. **Reftests belong to `zip-wpt-reftest`, with a `webvtt` scope.** Give the
   area its own expectation file (`wpt.webvtt-reftest.expectations`), drop the
   reftest skip lines from `wpt.webvtt.expectations`, and state the merge rule
   in the record like `mathml/` and `svg/`. A blank or identical-both-sides
   comparison stays a skip.

6. **A pass means a painted cue.** Every rendering reftest compares a real
   `<video>` with a `<track>` against a CSS-only reference page. Before a
   reftest family counts as passing, verify a sample with `--chromium auto`,
   and never drop the missing-video or missing-paint skip to make a line go
   away.

Reftests run only in CI, never locally.

## Phase 0: runner scope and record bookkeeping

**State:** done. `zip-wpt-reftest --filter webvtt` already discovers the 254
reftests; all 254 are skipped with the reason `a page holds an element the
engine cannot paint: <video>`, recorded in
`wpt.webvtt-reftest.expectations`. `wpt.webvtt.expectations` keeps the 74
failing testharness files and the 10 out-of-scope documents. The commands,
the merge rule and the record are updated; the next step is phase 1.

No WebVTT behavior. Make both runners see their half of the scope and record
the truth before any fix.

- Add `--filter webvtt` to `zip-wpt-reftest` (the `include_svg` pattern) so it
  discovers the 254 `rel="match"` / `rel="mismatch"` files under
  `webvtt/rendering/`, and write `tests/zip-expectations/wpt.webvtt-reftest.expectations`
  from that run with `--details`.
- Remove the 254 reftest `skip` lines from `wpt.webvtt.expectations`; keep the
  out-of-scope lines (10 non-testharness documents, `idlharness.window.js`) only
  if the harness still emits them, each with a reason naming the gap.
- Add `webvtt` to the CI scope list (`tests/tools/ci-scopes.py` dedicated
  areas or `tests/tools/longtail-areas.txt`) and note in the root `AGENTS.md`
  and in [`conformance/reproduce.md`](../conformance/reproduce.md) that its
  reftests run only in CI, add the merge rule to the record, and update
  `webvtt/` counts from the two runs.
- Record the first failure cause per file (`--details`): today all 43 file
  parsing files time out, and the API files fail with 0 tests because `VTTCue`
  is undefined.
- Gate: `zip-conformance compare --complete` is green for both webvtt
  expectation files, and the fast suites (`url/`, html5lib) stay green.

## Phase 1: the WebVTT API surface

**State:** done. `VTTCue`, `VTTRegion`, `TextTrack*`, `track` loading and
`getCueAsHTML` are in `zip-js/src/webvtt/`; all 25 `api/` HTML files and
`idlharness.window.js` pass. Media playback time and `::cue(...)` selector
parsing landed with the phase 4 work. The parser and cue text work that grew
with phase 1 already passes 31 of 43 file-parsing and 2 of 6 cue-text files;
their remaining cases stay recorded in `wpt.webvtt.expectations` for phases 2
and 3.

Unblocks the 25 `api/` files and gives the parser a target type.

- **Interfaces (`zip-js`):** `VTTCue`, `VTTRegion`, `TextTrackCue`,
  `TextTrack`, `TextTrackList`, `TextTrackCueList`, and the constants asserted
  by `webvtt.idl`; `idlharness.window.js` passes on interface and attribute
  metadata (`zip-js/src/bindings/` metadata, `__idlDefineInterface`).
- **`VTTCue`:** constructor validation and WebIDL conversions for `startTime`,
  `endTime`, `text`; `id`, `region`, `pauseOnExit`; the aligned/line/position/
  size/snapToLines/vertical getters and setters with range and enum validation
  (`align`, `line`, `lineAlign`, `position`, `positionAlign`, `size`,
  `snapToLines`, `vertical`); 0/0 defaults (`line: auto`, `position: auto`,
  `size: 100`, `align: center`, `vertical: ""`).
- **`VTTRegion`:** constructor, `id`, `width`, `lines`, `regionAnchorX`/`Y`,
  `viewportAnchorX`/`Y`, `scroll`, and the validation and clamping rules in
  `webvtt.idl` and `VTTRegion/*.html`.
- **`getCueAsHTML` and pseudo parsing:** the method exists and returns the
  fragment from phase 3; `cue-pseudo-parsing.html` covers parsing the cue into
  CSS `::cue` parts (it may wait for the selector side in phase 4).
- **Historical aliases:** `historical.html` names old `TextTrackCue` surface
  and removed properties; keep only what the spec keeps.
- Gate, before and after: `webvtt/api/` (25 files), then `idlharness.window.js`
  as a separate check. A failing check must name the next missing attribute, not
  "VTTCue is not defined".

## Phase 2: WebVTT file parsing and `track` loading

**State:** done. The full WebVTT block parser and cue/region setting parsers
are in `zip-js/src/webvtt/parser.ts` and `parser-settings.ts`; all 43
`parsing/file-parsing/` HTML files pass, and invalid signatures fail the track
load with an `error` event. The two `api/` files and the four cue-text parser
files stay recorded for phases 3 and 4.

The largest block: 43 files, all timing out today.

- **Byte layer:** decode with the existing HTML byte decoder (UTF-8, BOM, null
  replacement, CR/LF normalisation). Signature rules: `WEBVTT` followed by
  tab/space/end-of-line; missing newline at EOF; `signature-invalid.html`.
- **Block parser:** header lines and header metadata; `STYLE` blocks; `REGION`
  blocks and their settings; `NOTE` comments; cue identifier lines; cue timing
  lines (hours optional, minutes and seconds two digits, milliseconds three,
  `60` bounds, negative, overflow, EOF, garbage); cue settings `align`, `line`,
  `position`, `region`, `size`, `vertical`, duplicates and bad values;
  recovery rules (bad timings, interspersed non-cue text, header garbage).
- **Cue list:** cues sorted by start time, stable for equal start times, ids
  across region and style blocks, empty and degenerate cues, `WebVTT` block
  state across files.
- **Track model (`zip-js`):** `HTMLTrackElement` (`src`, `kind`, `srclang`,
  `label`, `default`, `readyState`, `track`), loading `.vtt` through the page
  network path, `error` on a missing or invalid resource, `load` after the
  parser finishes; `video.textTracks` with one `TextTrack` per `track` child,
  `mode` (`disabled`/`hidden`/`showing`), `cues`, `activeCues`,
  `cuechange`; `addTextTrack`.
- **Time:** cue activity follows media `currentTime`; in the harness the media
  clock is virtual and driven by the existing page timers, so a test that waits
  for `load` or `cuechange` settles without wall-clock waiting. Do not fake the
  parse result for a missing media file; the parser runs on the fetched bytes.
- **Network:** confirm the harness serves `.vtt` with `text/vtt` and resolves
  relative `/webvtt/...` URLs; fix the server if a case names the MIME type.
- Gate, in order: `signature-*`, `header-*`, `timings-*`, `settings-*`,
  `ids*`, `regions-*`, `stylesheets`, `whitespace-chars`, `nulls`,
  `newlines`, `arrows`, `comment-in-cue-text`, then the rest of
  `parsing/file-parsing/`. Run `timings-60.html` as the first smoke case.

## Phase 3: cue text parsing and `getCueAsHTML`

**State:** done. The cue text tokenizer and tree builder are in
`zip-js/src/webvtt/cue-html.ts`, with HTML character reference matching in
`cue-entities.ts` through the engine's HTML fragment parser; all 6
`parsing/cue-text-parsing/` files and 79 checks pass, including Trusted Types.
The two remaining `api/` files are now covered by phase 4 work.

Six files, 79 checks, and the last dependency of `getCueAsHTML`.

- **Cue text parser:** tokenise the cue payload; tags `c` (class), `i`, `b`,
  `u`, `ruby`, `rt`, `v` (voice, class and annotation), `lang` (annotation);
  timestamp tags and timestamp token rules; end tags; unknown, malformed and
  nested tags; class and annotation splitting; entities decoded per the HTML
  rules; `<` followed by space, tab, newline or `.`; newline handling.
- **Tree building:** build a DOM tree in a `DocumentFragment` with the indented
  dump that `template.js`/`common.js` expect (`#document-fragment`, element
  boxes, attributes, text nodes); text nodes split on tag boundaries as the
  spec's tree construction says.
- **`getCueAsHTML`:** returns a new `DocumentFragment` each call, detached from
  the document; cue tags map to the same elements the parser builds (including
  the `span` for `v`/`lang` with the right `title`/`lang`/`class`).
- **Trusted Types:** `entities-trusted-types.html` needs the `TrustedHTML`
  sink path; if Trusted Types enforcement is missing, record a fail line whose
  reason names that gap and revisit under the Trusted Types work.
- Gate, before and after: `webvtt/parsing/cue-text-parsing/tests/` (6 files);
  the three tree-dumping helpers must stay untouched.

## Phase 4: cue layout, `::cue` styling and painting

**State:** in progress. `::cue(...)` parsing, media playback time and cue
enter/exit events pass all 25 `api/` files (74 of 74 testharness files in
scope, 251 checks). Cue selectors in the matcher/cascade, cue box layout and
painting, and the 254 rendering reftests remain.

Now the engine can draw a cue in a video box. This phase feeds the 254
reftests and its last step depends on the video element paint of phase 5.

- **Cue box model:** resolve cue settings into a box in the video viewport:
  `line` (number or percentage) and `snapToLines`, `lineAlign`, `position`,
  `positionAlign`, `size`, `align`, `vertical` (`rl`/`lr`) and `writing-mode`,
  the default position rules, and the maximum size rules. Regions: viewport and
  region anchors, `width`, `lines`, `scroll` and region cue stacking.
- **Paint:** cue boxes on top of the video viewport with Ahem metrics and the
  existing text painter; line wrapping at the cue width; cue background box;
  cue text fragments from the phase 3 tree; direction and ruby only where a
  reftest names them.
- **CSS `::cue`:** teach the selector matcher and cascade in `zip-css`/
  `zip-style` the `::cue` and `::cue(selector)` pseudo-elements, the cue
  pseudo-element tree (`::cue(b)`, `::cue(i)`, `::cue(u)`, `::cue(v[voice])`,
  `::cue(.class)`, `::cue(lang)`), inheritance from the media element, and the
  default WebVTT style sheet. `embedded_style_*` reftests also need `@import`
  blocking, `@media` queries and layer cascade inside `STYLE` blocks; keep
  those with the CSS cascade work and name them in the expectation line.
- **Gate:** the non-selector families first (`align_*`, `basic*`, `line_*`,
  `evil/*`, `regions/*`, `bidi/*`), then `selectors/cue/`,
  `selectors/cue_function/*`, `selectors/cue-region*`. A family is verified on
  a sample with `--chromium auto`.

## Phase 5: video element paint and reftest enablement

Every rendering reftest puts a `<video>` with `white.webm` and a `<track>`
beside a CSS-only reference page, so this phase is the prerequisite for phase
4's gates and the largest unknown.

- **Video box and frame:** give `video` its replaced-element layout box
  (default 300×150, `width`/`height` CSS, `outline`, `object-fit` behaviour as
  the cases need) and paint its first decoded frame. The fixtures use
  `/media/white.webm` (VP8) and `/media/white.mp4`; decide the decoder scope
  from a count of the files: either a minimal pure-Rust WebM/VP8 frame path
  behind the media module, or keep a recorded skip naming the missing codec
  and run the reftests that can use a poster/image fallback. Do not add a
  third-party decoder dependency without a measured need.
- **Scripted waits:** the pages set `track.mode = 'showing'`, wait for an
  active cue (`waitForActiveCueAndTakeScreenshot`), pause the video, wait one
  animation frame and remove `reftest-wait`. The reftest runner must support
  `requestAnimationFrame`, the `cuechange`/`pause` events and media time on its
  virtual clock; add a missing piece in the engine, not in `reftest-wait.js`.
- **Controls and styles:** hidden default video controls; `::cue` styles in
  page stylesheets and support CSS; `/fonts/ahem.css` already registers Ahem.
  `embedded_style_imports_blocked` and `media_404_omit_subtitles` keep fail or
  skip lines naming the missing part.
- **Runner:** `zip-wpt-reftest --filter webvtt` discovers the 254 files,
  renders each with its support CSS, and reports a named reason for every
  skip/fail; no "unsupported area" blanket skip remains.
- Gate: run `webvtt/rendering/` by directory after each supporting change and
  keep the phase 4 families green.
- **Status (phase 4–5 bridge):** active cues are snapped from the script realm
  into the engine (`WebVttSnapshot`) and painted as synthetic `.zip-cue`
  boxes; `<track>` loading works in the reftest runner through the local suite
  network. Current `processing-model` run: **167 pass, 32 fail, 55 skip** of
  254 cases. The remaining failures are named in
  `wpt.webvtt-reftest.expectations` (vertical/bidi cues, mixed explicit line
  overlap, wrapped-cue line counts, white-space wrapped cases, `::cue-region`,
  inherited media values, one region anchor pixel, `cue_too_long`,
  `media_404_omit_subtitles`, `media_height_19`, `size_99`, and
  `cue-region` selectors). The 55 skips are mostly scripted pages (timed cues,
  DOM overrides, animations) plus `<audio>`, `iframe` and `url()` cases.

## Phase 6: convergence to 100 %

- Run both suites whole, take the counts from the runs, remove every passing
  line from both expectation files, and keep only lines whose reason names a
  concrete missing behavior.
- Update the `webvtt/` row in [`conformance/README.md`](../conformance/README.md)
  to 328 pass, 0 fail, 0 skip with counts from the final runs; update the
  totals, the merge rule and the expectation-file list in the same change.
- Update the root `AGENTS.md` commands and the `zip-js`, `zip-css`,
  `zip-style`, `zip-layout`, `zip-paint` invariants that the work changed.
- Run the workspace checks and the fast suites; confirm no `tests/wpt` file was
  edited.

## Work order

| Step | Gate (run before and after) | Result |
|---|---|---|
| 0. Scope and record | both webvtt runs, compare | one owning runner per file, reasons recorded, record and AGENTS updated |
| 1. API surface | `webvtt/api/` 25 files, idlharness | done: 23 of 25 API HTML pass, `idlharness` passes; two API files wait for phase 4 and media time |
| 2. File parser and tracks | `parsing/file-parsing/` 43 files | done: all 43 pass; invalid signatures fire `error` |
| 3. Cue text | `parsing/cue-text-parsing/` 6 files | done: 6 files, 79 checks pass |
| 4. Cue layout and `::cue` | rendering families by directory, Chromium sample | cue boxes match their references |
| 5. Video paint and reftests | `--filter webvtt` full mapping | reftest scope runs with named reasons, no blanket skip |
| 6. Convergence | scope runs, record | 328 of 328 pass, 100 % |

Every step keeps the same ritual: the filtered run before the change is the
failing test (§16), then `cargo fmt --check` and
`cargo clippy -p zip-js --all-targets -- -D warnings`, a filtered run after,
and the expectation files, the record and the touched `AGENTS.md` updated in
the same change. The two fast suites (`url/`, html5lib) stay green before every
commit.

## Risks

- **Video paint is the hidden dependency of the reftest half.** All 254
  reftests compare a real `<video>` against a CSS-only reference. Measure how
  many need a decoded WebM frame before building a decoder; a recorded skip
  that names the codec is better than a half decoder that paints grey.
- **Zero-test failures hide the next error.** Almost every API and parsing file
  shows 0 tests passing until one missing object exists. Read `--details` and
  fix the first error before counting checks, as with MathML.
- **Timeouts are load errors.** All 43 file-parsing files time out today
  because no track loads. Do not extend the timeout; find the first missing
  event (`track.load`, `track.error`, `cuechange`).
- **Entity and tree-dump drift.** `getCueAsHTML` is compared against
  `template.js`'s exact indented dump. Reuse the HTML entity decoder and DOM
  tree; a second decoder will disagree on obscure entities.
- **Media time and waits.** `waitForActiveCueAndTakeScreenshot` waits for
  `cuechange`, `pause` and a frame. If the harness clock does not advance media
  time, every rendering test times out; add the virtual media clock first.
- **CSS pseudo-element scope.** `::cue` selectors and the default style sheet
  touch the selector matcher and cascade used by all `css/` tests. Keep the
  change gated on the webvtt selectors and re-run `css/selectors` and the fast
  suites.
- **Trusted Types and HTML fragment parse.** `entities-trusted-types.html` and
  the `getCueAsHTML` fragment path touch shared DOM and sanitizer code; keep
  their fail lines named until the owner area lands.
- **File size.** The parser, cue text tree, track model and `::cue` rules are
  each a 300–600 line topic. Split by responsibility before the file passes 400
  lines.

## Done when

- 328 of 328 in-scope `webvtt/` files pass: 74 testharness files in
  `zip-wpt-harness` and 254 reftests in `zip-wpt-reftest`, with both
  expectation files carrying no `fail` or `skip` line for the area.
- `zip-conformance compare --complete` is green for both files, and the record's
  `webvtt/` row reads 328 pass, 0 fail, 0 skip with counts from the final runs.
- The root `AGENTS.md` and `docs/conformance/README.md` carry the webvtt
  commands and merge rule; the touched `AGENTS.md` files state the WebVTT
  invariants.
- `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets -- -D
  warnings` and the fast suites pass, and no upstream case was edited.

## Not this plan

- `<track>` rendering in the Swift shell (`zip-shell`/`zip-ffi`), a native
  caption overlay or accessibility exposure of cues.
- `WebVTT` streaming, live cues, or media decoding beyond what the reftest
  fixtures need.
- The `webvtt/tools/` runner page and categorisation script; they carry no
  suite link.
- Audio or video playback timing in the shell; the virtual clock stays a
  harness concern.
