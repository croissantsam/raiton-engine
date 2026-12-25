# The urlpattern work plan

This plan brings the `urlpattern/` area from its recorded baseline to 100 % of
its harness lines. The test rules stay in §16
([`07-testing.md`](../07-testing.md)): the suite is the test, no upstream case
changes, and every count comes from a run. The engine boundary stays in
[`03-architecture.md`](../03-architecture.md): `URLPattern` is realm state in
`zip-js` over the URL parser; the shell and `zip-ffi` see nothing new.

## Status

Not started. No `URLPattern` symbol exists in `zip-js`, `zip-engine` or
`third-party/`.

## Where urlpattern stands

Taken from `target/wpt.urlpattern.results` and
`tests/zip-expectations/wpt.urlpattern.expectations` at pin
`3d7a5a5ccb0373abe7072dab20be08072ac99753` on 2026-12-22:

- The area page ([`conformance/urlpattern.md`](../conformance/urlpattern.md))
  counts **2 document test files: 0 pass, 2 fail, 0 skip, 2 remaining**, the two
  `.html` files `urlpattern-detached-frame-regexp.html` (4 tests) and
  `urlpattern-empty-regexp-group.html` (2 tests).
- The harness discovers **9 lines in one subfolder** (`urlpattern/`), all
  `fail`, each about 0.2 s because they stop at the first missing global:
  - `urlpattern.any.js` and `urlpattern.https.any.js` (370 tests each): load
    `resources/urlpatterntestdata.json` and check the constructor, the nine
    compiled component getters (`protocol`, `username`, `password`,
    `hostname`, `port`, `pathname`, `search`, `hash`), `test()` and `exec()`
    over a large corpus of patterns, inputs, canonicalized component strings
    and match results.
  - `urlpattern-constructor.any.js` (2 tests): unclosed tokens (`https://example.org/%(`,
    `...%( (`, `(\`), and `new URLPattern(undefined, undefined)`.
  - `urlpattern-empty-regexp-group.html` (2 tests): `new URLPattern({pathname:
    '()'})` throws `TypeError`; `'(a)'` is accepted.
  - `urlpattern-hasregexpgroups.any.js` (1 test): `hasRegExpGroups` on the
    prototype, false for a match-everything pattern, wildcards and named
    `:foo` segments, true for named `:foo(hi)` and anonymous `(hi)` regexp
    groups, for every component.
  - `urlpattern-compare.tentative.any.js` and its `.https` twin (26 tests):
    `URLPattern.compareComponent(component, left, right)` over
    `resources/urlpattern-compare-test-data.json`, order reversal, equality.
  - `urlpattern-generate.tentative.any.js` (20 tests): construction with the
    `ignoreCase` option over `resources/urlpattern-generate-test-data.json`.
  - `urlpattern-detached-frame-regexp.html` (4 tests): a `URLPattern`
    constructor taken from an iframe that is then removed; `hasRegExpGroups`,
    `test()` and `exec()` with named and anonymous regexp groups must still
    work, alone and across several components.
- There is no `idlharness` file in this pin, so the IDL descriptor shapes are
  checked only by what the data tests read.
- `urlpattern` has no dedicated runner: it runs through
  `tests/tools/run-subdir.sh urlpattern/` (it is listed in
  `tests/tools/longtail-areas.txt`).
- The spec is the URL Pattern Standard, `https://urlpattern.spec.whatwg.org/`
  (`META.yml`).

What the engine already has:

- `zip-js/src/url_api.rs` installs the `URL` class in the page, frame and
  worker realms (`realm/session.rs`, `realm/frames.rs`, `worker/install.rs`)
  and bridges `Url::parse_with_base` and the setters from
  `third-party/whatwg-url-parser` (`zip-net` re-exports it). The URL pattern
  algorithm is defined in terms of the same basic URL parser steps.
- `zip-js` has the feature-module contract (`src/lib.rs`,
  `agents/script-modules.md`), the TypeScript fragment build and helpers such
  as `js_modules::host` and `hide_interfaces`.
- The harness serves the JSON data files under `urlpattern/resources/` and
  runs the `.any.js` files, including their `fetch()` of the corpus.

What the engine is missing:

- **No `URLPattern` global, constructor, prototype or static
  `compareComponent`.** Every test fails at `URLPattern is not defined`.
- **No pattern tokenizer, parser, canonicalizer, regexp compiler, match or
  generate algorithm.** The canonicalization rules (component encoding,
  default port and protocol values, wildcard handling, `ignoreCase`) are
  specific to this standard and are not in the URL brick.
- **No host regexp path that survives a detached realm.** The detached-frame
  test requires that a pattern object still matches after the realm that
  built it is gone.

## Decisions, before any code

1. **No new brick yet.** The only suite is `testharness.js`, which needs a
   page script realm and the harness, so the numbers must live in the engine
   (the same finding as the selector matcher in
   [`brick-chain-plan.md`](brick-chain-plan.md)). The algorithm goes in a new
   `zip-js` module, `zip-js/src/urlpattern.rs` next to `url_api.rs`, and may
   move to a brick later if a suite can test it without a page.
2. **Pattern state lives in Rust; the JavaScript object is a thin wrapper.**
   Follow the `url_api.rs` pattern: one bridge function builds a pattern from
   the input and base URL text, one runs `test`/`exec` and one runs
   `compareComponent`. The compiled state (component pattern strings, token
   lists, canonical match regexp sources, `hasRegExpGroups`, `ignoreCase`) is
   kept on the Rust side keyed by the JS object, and the JS prototype reads
   it back. The JS class keeps only the protocol glue: overload resolution,
   `TypeError` for illegal construction, getters and `Symbol.toStringTag`.
   A TS fragment (`src/urlpattern.ts` or a bundle entry) is an option if the
   glue grows past a small class, under the normal fragment rules.
3. **Input URL parsing reuses the URL brick.** Resolve a string input against
   its base with `Url::parse_with_base`; never write a second URL parser.
   Component canonicalization that the URL brick does not expose publicly
   (host parsing, percent-encode sets, opaque paths, default port and
   protocol) belongs either in the `whatwg-url-parser` brick, suite first, or
   in this module as the pattern standard defines it. Check what the brick
   exports before writing any of it, and record the choice in the module doc.
4. **Regexp groups are compiled and run without the creating realm.** The
   detached-frame test fails if the pattern holds a `RegExp` object or calls
   back into the context that constructed it. Keep the regexp source strings
   in Rust and evaluate them with the isolate of the realm that calls
   `test()`/`exec()`, or with a dedicated isolate, never with the stored
   constructing context. Validate this with a probe on the detached-frame
   file in Phase 1 before building the final shape; use V8's regexp engine,
   not a new Rust regex crate, so the JS syntax (`u` flag, named groups,
   escapes) matches the standard.
5. **Keep the change in `zip-js` only.** No `zip-net`, `zip-engine`, `zip-ffi`
   or `zip-shell` change. No host data is read, so no new `__zip*` bridge
   beyond the three pattern functions is needed. If URL canonicalization is
   missing, that is a brick change committed in
   `third-party/whatwg-url-parser`, not a copied parser.
6. **Model the public surface, not just the two HTML files.** `URLPattern` is
   an interface object with two constructor overloads
   (`(input, baseURL, options?)` and `(input?, options?)` with an init
   dictionary or string input), nine enumerable read-only component getters,
   `test(input?, baseURL?)`, `exec(input?, baseURL?)`,
   `hasRegExpGroups`, and the static `compareComponent`. `test(input)` with no
   argument matches everything; a `URLPatternInit` input is coerced per the
   IDL dictionary. Add `"URLPattern"` to the `hide_interfaces` list if it is
   not a global in the interface list, and install it in page, frame and
   worker realms.
7. **Worker exposure is checked by reading, unless the harness runs workers.**
   `META: global=window,worker` is present, but the harness runs `.any.js` in
   a window only (same limit as `netinfo`). Install `URLPattern` in the worker
   realm with the same module, and state in the report that no worker test
   ran. Do not add a worker runner to `zip-wpt-harness` in this plan.

## Phase 0: a fresh baseline

No behavior change. Only honest numbers and the first failure message.

- Run `tests/tools/run-subdir.sh urlpattern/` or
  `cargo run -p zip-wpt-harness -- urlpattern --out target/wpt.urlpattern.results --timeout 20 --details`,
  record wall time, and compare with
  `tests/zip-expectations/wpt.urlpattern.expectations` using `--complete`.
- Confirm every line fails with `URLPattern is not defined`, and keep the
  per-file test counts above so later phases check against the real numbers.
- Gate: `zip-conformance compare --complete` is green on the baseline and the
  two fast suites (`url/`, html5lib) stay green.

## Phase 1: constructor, validation and the compiled components

- Add `zip-js/src/urlpattern.rs` with the pattern tokenizer and parser for
  one component (fixed text, `*` wildcard, `:name`, `:name(regexp)`,
  `(regexp)`, the `?`, `+`, `*` modifiers, escaped characters and braces),
  compiled to the component pattern string the getters return. Reject an
  unclosed token and an empty regexp group `()` with `TypeError`.
- Implement constructor overload resolution and the init dictionary:
  string input with base URL, init with `baseURL` and the nine component
  fields, options `{ignoreCase}`. Resolve and canonicalize per component with
  the inherited-value rules the test data expects (earlier components set in
  the init or string make later components default to `*`; username and
  password are never inherited).
- Install the JS class with the nine getters, prototype `constructor`,
  `Symbol.toStringTag`, and the illegal-construction `TypeError`.
- Install the module after `url_api::install` in `realm/session.rs`,
  `realm/frames.rs` and `worker/install.rs`.
- Probe the detached-frame regexp path early with `urlpattern-detached-frame-regexp.html`:
  build the regexp evaluation with the caller's isolate, not the creator's.
- Gate, before and after: `urlpattern-constructor.any.js` (2/2),
  `urlpattern-empty-regexp-group.html` (2/2), and the component getters of
  `urlpattern.any.js` start matching (the first entries of the corpus).

## Phase 2: `test()` and `exec()` over the corpus

- Implement input parsing for a `URLPatternInput` (string with optional base,
  or init dictionary with all components) into nine component values, the
  component regexp match with groups, and the `URLPatternResult` object:
  `inputs`, and one `{input, groups}` object per component. Use an ordered
  list of group names per component; unmatched optional groups are
  `undefined`, named groups use their name, unnamed ones use `"0"`, `"1"`, ...
- `test()` returns the boolean of `exec() != null`; `exec()` returns `null`
  on a failed match; a non-string, non-object input or an invalid string
  input throws `TypeError` (the `expected_match: "error"` entries).
- Run `urlpattern.any.js` with `--details` and work through the corpus by
  failure group (tokenizer, canonicalization, inheritance, regexp groups,
  modifier groups). Use the data file entries as the oracle; never special-case
  a test entry.
- Gate, before and after: `urlpattern.any.js` and `urlpattern.https.any.js`
  (370 tests each), then the `urlpattern/` scope.

## Phase 3: `compareComponent` and `hasRegExpGroups`

- Add `hasRegExpGroups` on the prototype from a flag set at compile time
  (true only for `(regexp)` and `:name(regexp)` groups, false for wildcards,
  segments and modifiers without regexp parts).
- Add static `URLPattern.compareComponent(component, left, right)` with the
  spec's token comparison over the two compiled patterns: returns -1, 0 or 1
  and is the exact reverse for swapped operands. It does not parse the inputs
  again; it compares the component token lists.
- Gate, before and after: `urlpattern-hasregexpgroups.any.js` (1/1),
  `urlpattern-compare.tentative.any.js` and the `.https` file (26 tests each).

## Phase 4: `ignoreCase` and the generate data

- Apply the `ignoreCase` option where the compiled component strings and
  regexp sources are built (case-insensitive matching without lowercasing the
  returned component pattern string, as the data expects).
- Run `urlpattern-generate.tentative.any.js` and fix the entries that differ,
  then the detached-frame file whole (4/4).
- Gate, before and after: `urlpattern-generate.tentative.any.js` (20 tests),
  `urlpattern-detached-frame-regexp.html` (4 tests).

## Phase 5: convergence and record

- Run `tests/tools/run-subdir.sh urlpattern/` once more and take every number
  from that run. Remove the passing lines from
  `tests/zip-expectations/wpt.urlpattern.expectations`; a remaining line must
  carry a concrete reason and owner.
- Regenerate `docs/conformance/urlpattern.md` with
  `tests/tools/conformance-pages.py` and update the global table in
  `docs/conformance/README.md` only if the whole-suite score moves (the two
  document files do move it; take the numbers from the run).
- Update the `zip-js` topic files that own the invariants: a new
  `agents/urlpattern.md` or entries in `agents/script-modules.md` and
  `agents/interfaces.md` for the module, install order, Rust-resident pattern
  state and the detached-realm regexp rule.
- Record the real limits in `docs/conformance/gaps.md`: `URLPattern` runs in a
  window only in the harness (worker install is checked by reading), the area
  has no `idlharness` file, and service-worker static router integration
  (`condition: {urlPattern}`) is not part of this plan.
- Run `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets
  -- -D warnings`, `npm run build` and `npm run verify` in `zip-js/` if the
  TypeScript fragments changed, the two fast suites, and the `urlpattern`
  scope compare.
- Gate: workspace checks green, fast suites green, no upstream case edited.

## Work order

| Step | Gate (run before and after) | Expected gain |
|---|---|---|
| 0. Fresh baseline | `urlpattern` scope run and compare with `--details` | exact per-file counts and first failure recorded |
| 1. Constructor and components | `urlpattern-constructor.any.js`, `urlpattern-empty-regexp-group.html` | 2/2 and 2/2; getters return canonical patterns |
| 2. `test`/`exec` corpus | `urlpattern.any.js`, `urlpattern.https.any.js` | 370 tests each pass |
| 3. Compare and `hasRegExpGroups` | `urlpattern-hasregexpgroups.any.js`, both compare files | 1/1 and 26 tests each pass |
| 4. `ignoreCase` and detached realm | `urlpattern-generate.tentative.any.js`, `urlpattern-detached-frame-regexp.html` | 20 tests and 4/4 pass |
| 5. Record sync | `urlpattern/` scope run and scoped compare | 2/2 documents, 0 fail lines; limits recorded |

Every step follows the same ritual as the other areas: the filtered run before
the change is the failing test (§16), then the touched crate's checks
(`cargo fmt --check`, `cargo clippy -p zip-js --all-targets -- -D warnings`,
the `zip-js` build and verify when fragments change), the area compare, and
the expectation file and record updated in the same change. The two fast
suites stay green before every commit.

## Risks

- **Detached realm regexp.** A pattern that stores a `RegExp` object or calls
  a helper in the creating context will fail `urlpattern-detached-frame-regexp.html`
  and only that file, late. Probe it in Phase 1; keep the regexp source in
  Rust and evaluate it in the caller's isolate.
- **Regexp dialect.** The standard uses JavaScript regexp syntax with the
  unicode flag and named groups. A Rust regex crate is not a substitute.
  Use V8's regexp engine through the isolate and test the group extraction
  against the corpus entries, including `undefined` for unmatched options.
- **URL canonicalization mismatch.** The URL brick exposes parsing and
  setters; pattern canonicalization needs more (default port, protocol
  aliases, host canonicalization, percent-encoding sets for each component,
  opaque paths). Find the exact needed pieces before coding; if a piece
  belongs to URL parsing, add it in `third-party/whatwg-url-parser` with its
  `url/` suite green, not as a second parser.
- **Corpus size hides regressions.** `urlpattern.any.js` has 370 tests in one
  file; report individual failing entries by group, not just the file count,
  and compare the file whole before removing its expectation line.
- **Worker exposure is untested.** The harness runs `.any.js` in a window
  only. Install `URLPattern` in the worker realm and say in the report that
  no worker test ran; do not claim worker coverage.
- **Scope creep into service workers.** `condition: {urlPattern}` in
  `service-workers/` uses the same object. Finish this area first and treat
  the static router as its own work under
  [`service-workers-plan.md`](service-workers-plan.md).

## Done when

- `zip-conformance compare --complete` is green for `urlpattern/` with both
  document files passing whole (2 pass, 0 fail, 0 skip) and every harness line
  passing or carrying an explained fail line.
- `tests/zip-expectations/wpt.urlpattern.expectations` has no unexplained
  `fail` lines, and `docs/conformance/urlpattern.md` and the global table carry
  counts from the fresh run.
- `zip-js` invariants and `docs/conformance/gaps.md` state the worker and
  `idlharness` limits.
- Workspace checks, the `zip-js` build and verify, and the two fast suites
  pass, and no upstream case was edited.

## Not this plan

- The service worker static router `condition: {urlPattern}` and its tests;
  they belong with the service-workers work.
- A worker-mode harness run for `.any.js` files; record it as a harness gap.
- An `idlharness` run for `urlpattern`; the pinned tree has no such file, so
  descriptor-shape coverage beyond the data tests is a recorded gap.
- Extracting the algorithm into a `third-party/` brick; revisit only if a
  future suite can test it without a page script realm.
