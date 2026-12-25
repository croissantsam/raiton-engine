# The JavaScript work plan

This plan moves the JavaScript side of Zip forward with the two WPT areas that
test it directly, `js/` and `webidl/`, plus the binding work that they share
with `dom/`. The test rules stay in §16
([`07-testing.md`](../07-testing.md)): the suite is the test, no upstream case
changes, and every count comes from a run. All work stays in `zip-js` (and in
`tests/tools/wpt-harness` when the harness lacks a capability the suite needs).
No engine, shell or brick change is planned.

## Goal

- `js/` passes 100 % of its in-scope test files.
- `webidl/` passes 100 % of its 28 in-scope test files (today 2).
- The binding fixes also raise the `dom/` suites that fail on the same
  mechanism (receiver checks, DOMException, named properties, iterators).
- `tests/zip-expectations/wpt.js.expectations` and
  `tests/zip-expectations/wpt.webidl.expectations` keep only lines that name a
  real missing behavior.

## Where JavaScript stands

From the record in [`conformance/README.md`](../conformance/README.md) at WPT
`3d7a5a5`:

| Area | Test files | Pass | Fail | Skip | Remaining |
|---|---:|---:|---:|---:|---:|
| `js/` | 14 | 13 | 1 | 0 | 1 |
| `webidl/` | 28 | 2 | 26 | 0 | 26 |

What exists:

- `zip-js` runs page, frame and worker realms on V8 through `rusty_v8`
  (`zip-js/src/realm/`, `worker/`, `bindings/`, TS bundles under `src/`).
- ECMAScript itself is V8: V8 features are never reimplemented. The 13 passing
  `js/builtins/` files confirm it.
- The WebIDL surface is handwritten in TypeScript and Rust, with generated
  `.d.ts` files from `tests/wpt/interfaces` for typechecking only. There is no
  generated WebIDL binding layer, so each binding repeats the ECMAScript
  binding rules by hand.

What fails in `js/` (outside and inside the score):

| Group | Files | Root cause |
|---|---|---|
| WeakRef / FinalizationRegistry | 9 `weakrefs/*.optional.*.js` | The suite calls `/common/gc.js`, which falls back to `self.gc`, `TestUtils.gc` or heavy allocation. The realm exposes none, so the callback never runs in the expected microtask turn. |
| Incumbent global | `Promise-incumbent-global.sub.html` | V8 asks the embedder for the incumbent realm of a promise callback; the realm does not provide it (no `SetHostPromiseRejectCallback`-style incumbent hook / context embedder data). |
| Host private-element hook | `HostEnsureCanAddPrivateElement.window.js` | The HTML host hook that refuses private fields on `WindowProxy` and `Location` is not installed. The cases need a frame window; the test also times out 9 of 13 tests. |
| Out-of-score skips | `frame.html`, two `.sub.html` | Support and variant documents, not tests. |

What fails in `webidl/` (26 files, grouped):

| Group | Files | What the cases check |
|---|---|---|
| `DOMException` (7) | `es-exceptions/*`, `exceptions.html` | `DOMException` is an `Error` subclass, constructor/prototype descriptors, `stack` accessor, custom bindings, `Error` capture in a second realm |
| Receiver and callable rules (7) | `attributes-accessors-unique-function-objects`, `constructors`, `interface-object*`, `interface-prototype*`, `global-immutable-prototype`, `invalid-this-value-cross-realm` | Unique accessor functions per prototype, `this` checks with `TypeError`, illegal constructor `new` and prototype reassignment, object set-receiver order |
| Implicit `this` and cross-realm global (3) | `global-object-implicit-this-value*`, `default-toJSON-cross-realm` | The global's `this` for a method called as a bare function, across realms |
| Legacy platform object (6) | `legacy-platform-object/*`, `window-named-properties-object`, `class-string-named-properties-object` | Indexed/named property get/set/define/ownKeys on `Window` and collections via the named property object |
| Iterators (4) | `iterator-prototype-object`, `default-iterator-object`, `iterator-invalidation-foreach`, `class-string-iterator-prototype-object` | `%IteratorPrototype%` chain, default iterator object, invalidation during `forEach`, string iterator prototype |
| Conversions and setters (4) | `sequence-conversion`, `setter-argument`, `replaceable-setter-throws-if-defineownproperty-fails`, `put-forwards` | WebIDL argument conversion order, setter `this`/value order, `PutForwards` and `[Replaceable]` on `defineProperty` failure |
| Callback / constructor (2) | `legacy-callback-interface-object`, `legacy-factor-function-subclass` | Old-style callback interface and `[LegacyFactoryFunction]` subclassing |
| Current realm (2) | `current-realm.html`, `idlharness.any.js` | Interface objects and prototypes belong to the realm of the call; 22 `idlharness` checks left |
| WebAssembly (2) | `allow-resizable`, `allow-shared` | `WebAssembly.Memory` growable/shared backing buffer rules |
| Observable array (2) | `observable-array-no-leak-of-internals`, `observable-array-ownkeys` | ObservableArray's ownKeys and hidden internals |
| Misc (1) | `no-regexp-special-casing` | `RegExp` brand check must not special-case platform objects |

## Rules, before any code

1. **One behavior, one failing file.** Run the single file with
   `tests/tools/run-subdir.sh webidl/ecmascript-binding` or
   `cargo run -p zip-wpt-harness -- <area> --filter <file> --details` before and
   after each change. It is the failing test of §16.
2. **Counts come from a run.** Update the expectation file and the area page
   (`docs/conformance/js.md`, `docs/conformance/webidl.md`) and the global
   table in `docs/conformance/README.md` in the same change, with
   `tests/tools/conformance-pages.py` when it regenerates the pages.
3. **TypeScript build stays green.** After a `.ts` change run
   `cd zip-js && npm run build && npm run verify`. No `.ts` file grows past
   1000 lines; split into the owning folder. No `any`, no `@ts-ignore`.
4. **Rust invariants move with the code.** Update the owning topic file under
   `zip-js/agents/` (`realm-modules.md`, `interfaces.md`, `dom.md`, `window.md`)
   when a binding invariant changes.
5. **Keep the two fast suites green** before a commit: `url/` and the html5lib
   tree construction cases.
6. **Protect uncommitted work.** The tree currently holds work on other areas;
   inspect `git status` and stage only the files of the current change.
7. **No `tests/wpt` edits.** Record any case that truly cannot pass in the
   expectation file with a reason and an owner.

## Phases

Each phase ends with a filtered run of its gate, the expectation file updated,
and the new numbers in the report.

### Phase 0 — Confirm the baseline

- Inspect the working tree and list any uncommitted `zip-js` or harness work;
  commit or set it aside before touching the same files.
- Run the two areas alone:
  `tests/tools/run-subdir.sh js` and `tests/tools/run-subdir.sh webidl`.
- Run `--details` on one file per failure group to read the real error and
  confirm or correct the table above.
- **Exit:** both expectation files match a fresh run; failure groups confirmed.

### Phase 1 — `js/` to 100 % (weakrefs, incumbent global, private-element hook)

1. **Garbage collection.** Give the realm a way to collect on request. Prefer
   exposing `TestUtils.gc` (or `self.gc`) through the harness page harness or
   the realm so `/common/gc.js` triggers a real V8 GC instead of the allocation
   fallback. The finalization callbacks must run in a microtask turn, as the
   suite expects. Measure how long one forced GC takes and keep it bounded.
   Gate: the 9 `js/builtins/weakrefs/*.optional.*.js` files, including
   `holdings-multiple-values` (9 tests), `reentrancy` and the two
   `gc-has-one-chance-*` MutationObserver files.
2. **Incumbent global.** Provide the incumbent realm of a promise reaction to
   V8 (context embedder data or the V8 promise hook the `rusty_v8` version
   exposes) so `Promise` callbacks see the global of the caller, not the
   current realm. Gate: `--filter Promise-incumbent-global` and the two
   subframe support pages. Watch for a cross-realm regression in `dom/` and
   `fetch/`.
3. **Private elements on `Window`/`Location`.** Install the HTML host hook
   `HostEnsureCanAddPrivateElement` (or the equivalent check in the class
   returning a `Window`/`Location` object) that throws `TypeError` for those
   two objects. The cases also need a frame window that loads `frame.html`, so
   check that the frame realm and `frames[0].postMessage` complete; the 9
   timeouts point at the frame path.
   Gate: `--filter HostEnsureCanAddPrivateElement`.

**Exit:** `js/` has 14 of 14 in-scope files passing; the expectation file
lists only the support and variant skips (or none once the classifier handles
them).

### Phase 2 — `webidl/` shared binding rules (receiver, accessors, `DOMException`)

These are the groups that repeat across many files, so fix the mechanism once.

1. **`DOMException` as a real `Error` subclass:** prototype chain, `name`,
   `message`, `code`, the `stack` accessor, constructor behavior, and an
   instance in a second realm is an `Error` of that realm, not this one.
   Gate: `webidl/ecmascript-binding/es-exceptions/*` (7 files) and
   `DOMException-audioworklet`.
2. **Prototype and accessor objects:** one accessor function object per
   interface, receiver checks that throw `TypeError` without side effects,
   illegal constructor `new`, non-writable `prototype` and `constructor`
   ordering, and the object set-receiver behavior.
   Gate: `constructors`, `attributes-accessors-unique-function-objects`,
   `interface-object*`, `global-immutable-prototype`,
   `interface-prototype-constructor-set-receiver`, `invalid-this-value*`.
3. **Cross-realm `current` realm:** interface objects and their prototypes are
   those of the realm that runs the code; no cached wrapper from another
   realm leaks in. Gate: `current-realm.html`, `global-object-implicit-this-value*`,
   `default-toJSON-cross-realm`, `idlharness.any.js` (the remaining 22 checks).

**Exit:** these groups pass whole; any `dom/` file that fails on the same
rule is re-run and either passes or gets a fresh expectation line.

### Phase 3 — Legacy platform objects and named properties

- Bring the named property object of `Window` and collections in line with
  WebIDL: indexed and named get/set/define/delete, `ownKeys`, and the
  `Window` named properties object on the prototype chain, not on the global.
- Apply the same rules to string-keyed collections (`DOMStringMap`,
  `NamedNodeMap`, `HTMLCollection`).
- Gate: `legacy-platform-object/*`, `window-named-properties-object`,
  `class-string-named-properties-object`, `observable-array-*`.
- Re-run `--filter window-named-properties` in `dom/` and `html/` for
  regressions, because named access is shared.
- **Exit:** these 8 files pass whole.

### Phase 4 — Iterators, conversions and setters

- Build the iterator prototype chain precisely: `%IteratorPrototype%`,
  default iterator objects, invalidation during `forEach`, and the string
  iterator's prototype.
- Fix sequence conversion order, setter argument order, and `PutForwards` /
  `[Replaceable]` on a failed `defineProperty`.
- Gate: `iterator-*`, `class-string-iterator-prototype-object`,
  `sequence-conversion`, `setter-argument`,
  `replaceable-setter-throws-if-defineownproperty-fails`, `put-forwards`.
- **Exit:** these 8 files pass whole.

### Phase 5 — Remaining small cases and WebAssembly buffers

- `allow-resizable` and `allow-shared`: resizable/growable `ArrayBuffer`
  backing-store rules on the page side.
- `legacy-callback-interface-object` and `legacy-factor-function-subclass`.
- `no-regexp-special-casing`.
- Re-run the `webidl/` subfolder scopes and the `dom/` files with shared bindings.
- **Exit:** `webidl/` has 28 of 28 files passing and the expectation file is
  empty of real failures.

### Phase 6 — Convergence and record

- Run the affected subfolder scopes of `js` and `webidl` with
  `tests/tools/run-subdir.sh SCOPE`, compare each with `--scope SCOPE --complete`,
  then regenerate the pages with `tests/tools/conformance-pages.py`.
- Check the `dom/` regression subset for the binding changes (events, nodes,
  named access) and update its expectation file only from the run.
- Update `zip-js/AGENTS.md` and its topic files for every invariant changed.
- Run the workspace checks: `cargo fmt --all -- --check`,
  `cargo clippy --workspace --all-targets -- -D warnings`,
  `cargo test --workspace`, the two fast suites, and `npm run verify` in
  `zip-js/`.
- Commit and push with a Conventional Commits message.
- **Exit:** 100 % of in-scope `js/` and `webidl/` files pass; the record shows
  the real numbers; no new `dom/` failure.

## Work order

| Step | Gate (run before and after) | Expected result |
|---|---|---|
| 0. Baseline | `run-subdir.sh js`, `run-subdir.sh webidl`, details on one file per group | failures confirmed |
| 1. Forced GC | `js/builtins/weakrefs/*` | 9 files pass |
| 2. Incumbent global | `Promise-incumbent-global` + subframe pages | 1 file passes |
| 3. Private-element hook | `HostEnsureCanAddPrivateElement` | 1 file passes, 9 timeouts gone |
| 4. DOMException | `webidl/ecmascript-binding/es-exceptions/*`, `DOMException-audioworklet` | 8 files pass |
| 5. Receiver/prototype rules | `constructors`, `interface-*`, `attributes-accessors-*`, `global-immutable-prototype`, `invalid-this-value*` | 7 files pass |
| 6. Current realm | `current-realm.html`, `global-object-implicit-this-value*`, `default-toJSON-cross-realm`, `idlharness.any.js` | 4 files pass |
| 7. Legacy platform objects | `legacy-platform-object/*`, `window-named-properties-object`, `class-string-named-properties-object`, `observable-array-*` | 8 files pass |
| 8. Iterators, conversions, setters | `iterator-*`, `sequence-conversion`, `setter-argument`, `replaceable-setter-*`, `put-forwards` | 8 files pass |
| 9. Small cases | `allow-resizable`, `allow-shared`, `legacy-callback-*`, `legacy-factor-*`, `no-regexp-special-casing` | 5 files pass |
| 10. Convergence | `js/` and `webidl/` scope runs, `dom/` regression subset, workspace checks | 100 %, record updated |

Lanes: steps 1–3 (`js/` realm and harness) and steps 4–6 (WebIDL shared rules)
are independent. Steps 7–8 both touch named properties and wrappers; run them
one at a time. One integrator owns the two expectation files and the
conformance pages at the end.

## Risks

- **Forced GC cost.** A real GC per weakref test can slow the suite or hide a
  leak. Measure the area time before and after and keep the harness limit
  unchanged unless the baseline run shows it is wrong.
- **Weakref tests are timing-sensitive.** A callback that runs in the wrong
  microtask turn makes a correct GC look broken; test with the
  `finalizationregistry-cleanupCallback-gets-a-microtask` family.
- **Incumbent realm changes promise timing.** It touches every `fetch` and
  timer path. Gate with `fetch/` and `dom/events` after step 2.
- **Receiver checks change error types.** A `TypeError` added where a file
  previously read `undefined` can turn a pass into a fail; run the owning area
  scope, not only the single file.
- **No generated binding layer.** Hand-written bindings mean each fix is
  applied in the TypeScript fragments; keep shared helpers in one place and
  do not duplicate the check per interface.
- **Stale baseline hides passes.** Regenerate the expectation files from a
  fresh scoped run before comparing a slice.

## Not this plan

- ECMAScript language features, which V8 provides.
- Workers, service workers, streams and Observable internals: they have their
  own plans in [`workers-plan.md`](workers-plan.md),
  [`service-workers-plan.md`](service-workers-plan.md).
- CSS, layout and paint bindings.
- Cross-origin isolation or a WebDriver bridge.

## Status after the first pass (2026-12-22)

- Phase 1: `--expose-gc` is set in `zip-js/src/eval.rs`; one weakref file now
  passes. The other weakref failures need `TestUtils.gc` through the harness
  page and `FinalizationRegistry.prototype.cleanupSome`, which V8 does not
  provide. The private-element hook is not exposed by `rusty_v8`, so the one
  in-scope `js/` failure stays (recorded in
  [`gaps.md`](../conformance/gaps.md)). The promise incumbent realm needs
  `Isolate::GetIncumbentContext`, which `rusty_v8` does not wrap; the caller
  origin of `postMessage` is fixed.
- Phase 2: `DOMException` is a real `Error` in a hidden constructor;
  `sequence` conversion, PutForwards `style` and `relList`, setter receiver
  checks, `Document.prototype.body`, `fullscreenEnabled` without a browsing
  context, legacy lenient event handlers and replaceable scroll/viewport
  accessors are in place. `webidl/` moves from 2 to 6 passing in-scope files
  (`DOMException-constructor-and-prototype`, `-constructor-behavior`,
  `-custom-bindings`, `-is-error`, `exceptions.html`,
  `no-regexp-special-casing`, `observable-array-no-leak-of-internals`,
  `put-forwards`, `sequence-conversion`, `setter-argument` pass whole).
  Remaining groups: accessor uniqueness and descriptor ownership across
  interface prototypes, named-property objects, `current-realm`, iterators,
  `QuotaExceededError` in `AudioWorkletGlobalScope`, and `idlharness`
  (12 failing checks, first is `QuotaExceededError`).
- The `webidl` and `js` expectation files match fresh scoped runs; the area page
  is regenerated from `target/wpt.webidl.results`.

## Status after the second pass (2026-12-23)

- `webidl/` moves from 6 to 10 passing in-scope files: the four new passes
  are `replaceable-setter-throws-if-defineownproperty-fails`,
  `interface-object-set-receiver`, `interface-prototype-constructor-set-receiver`
  and `legacy-callback-interface-object`. The recorded area run is 20 pass of
  48 files counted by the runner (28 in the score) and 416 of 511 checks pass.
- `[Replaceable]` window attributes share `zip-js/src/shared/replaceable.ts`.
  `self`, `top`, `parent`, `length`, `origin`, `screen`, `screenX`, `screenY`,
  `screenLeft`, `screenTop`, `event` and the viewport sizes use it. The
  harness no longer overwrites `self` or `origin` when the realm has them.
- `NodeFilter` is an arrow function (a callback interface object has no
  `prototype` and is not constructible), `Location` and `History` interface
  objects exist, and the interface hiding pass hides every interface object
  installed by assignment, not only its fixed list.
- Next groups: `constructors` (6 fails), `current-realm` (18 fails),
  `window-named-properties-object` (10 fails), `legacy-platform-object/*`,
  iterators, `QuotaExceededError` in `AudioWorkletGlobalScope`, and
  `idlharness` (12 fails, first is `QuotaExceededError`).

## Status after the third pass (2026-12-23)

- Four more in-scope `webidl/` files pass: `DOMException-audioworklet.https.html`,
  `idlharness.any.js`, `legacy-platform-object/OwnPropertyKeys.html` and
  `legacy-platform-object/Set.html`. The score is now 14 of 28 files; the
  recorded area run is 24 of 48 files and 437 of 511 checks.
- `QuotaExceededError` exists with its `quota` and `requested` attributes and
  is exposed in the audio worklet scope with `DOMException`; the worklet port
  clone keeps both error classes. `DOMException` now has `length` 0 and named
  getters, so `idlharness.any.js` passes whole.
- `NamedNodeMap` own keys put symbols after strings; `DOMTokenList` and
  `NodeList` proxies refuse index writes and definitions; select elements now
  answer indexed descriptors, definitions and writes through the Rust
  interceptor. `legacy-platform-object/DefineOwnProperty` and
  `GetOwnProperty` have one failing case each: `DOMStringMap` cannot refuse a
  non-configurable data define through a Proxy, and `Object.keys(select)`
  sees the own template accessors of the element wrapper.
- Next: `constructors` (6 fails), `current-realm` (18), iterators,
  `window-named-properties-object` (10), `legacy-platform-object` last cases.

## Status after the fourth pass (2026-12-23)

- The four iterator files pass: `iterator-prototype-object`,
  `iterator-invalidation-foreach`, `default-iterator-object` and
  `class-string-iterator-prototype-object`. `URLSearchParams` now has its own
  iterator prototype (inherits `%IteratorPrototype%`, `next` is writable,
  enumerable and configurable, `@@toStringTag` is `URLSearchParams Iterator`)
  over the live pair list, and `forEach` follows the live list and keeps the
  cursor when the current pair is removed.
- Score: 18 of 28 in-scope `webidl/` files pass; the recorded area run is 28
  of 48 files and 445 of 511 checks.
- Next: `constructors` (6 fails), `current-realm` (18), iterators are done,
  `window-named-properties-object` (10), `legacy-platform-object` last cases.


## Status after the fifth pass (2026-12-23)

- `constructors.html` passes 15/15: a `DOMParser` object takes the prototype
  of `NewTarget`, and a bad prototype falls back to the interface prototype of
  the realm of `NewTarget`; `__zipRealmGlobalOf` follows proxies to their
  target.
- `interface-object.html` passes 4/4: a deleted absent global name stays
  deleted, and a lazy domain does not define it again (a deleter on the global
  handler records the name per context).
- The `WindowProperties` named properties object is now the prototype of
  `Window.prototype`, with the `WindowProperties` class string. The 2 class
  string checks pass.
- `Image` is installed as a legacy factory even when the canvas domain installs
  with no document, and it handles `NewTarget` for subclasses (the test passes).
- `adoptedStyleSheets` returns an `ObservableArray` proxy with own keys and live
  index and `length` updates; both observable array files pass. The proxy
  handler has a null prototype so its internals do not leak.
- Full `webidl/` run: 48 files, 33 pass, 13 fail, 2 skip; 511 checks, 458 pass,
  53 fail. The official page score is 18 of 28 test files (18 pass, 10 fail,
  0 skip, 0 not run).
- Remaining: `window-named-properties-object` internal methods, `current-realm`
  and cross-realm files, `DefineOwnProperty` and `GetOwnProperty`,
  `attributes-accessors-unique-function-objects`, `global-immutable-prototype`,
  `allow-shared` and `allow-resizable`.

## Next passes (from the fifth pass; passes 6–9 below, 6 is done)

Baseline on the fifth-pass run: `webidl/` 18 of 28 in-scope files pass (full
area 33 pass, 13 fail, 2 skip; 458 of 511 checks), `js/` 13 of 14 in-scope
files pass. The tree holds uncommitted work from another agent (URLPattern,
canvas, eyedropper, URL expectations); commit or set it aside before touching
those paths and stage only the files of each step.

### Pass 6 — receiver and cross-realm rules (4 files)

One mechanism covers these: the interface prototype of a call is the realm of
the function that runs, not the realm of the receiver or of the cached
wrapper.

1. `global-object-implicit-this-value.any.js` (7 fails) and
   `-cross-realm.html` (5 fails): a method called as a bare function receives
the global of the caller realm as `this`. Fix the implicit-`this` lookup in
   the realm global, not per interface. Check frame realms too.
2. `invalid-this-value-cross-realm.html` (3 fails): a receiver from another
   realm must pass the brand check of the interface. Stop comparing the
   wrapper identity with one session; compare the interface tag.
3. `default-toJSON-cross-realm.html` (2 fails): the default `toJSON` of an
   interface gets the prototype of the caller realm.

Gate each step with `--filter` on the file, then run
`tests/tools/run-subdir.sh webidl/ecmascript-binding` to catch receiver
regressions. Exit: these 4 files pass whole.

### Pass 7 — prototype shape and global lock (2 files)

1. `attributes-accessors-unique-function-objects.html` (1 fail): one getter
   and one setter function object per attribute, shared by every instance and
   realm. Generate them once per interface prototype, not per object.
2. `global-immutable-prototype.any.js` (1 fail): setting
   `Object.setPrototypeOf(globalThis, ...)` must throw or fail as the case
   expects; keep `WindowProperties` as the fixed prototype of
   `Window.prototype`.

Exit: both pass; `webidl/ecmascript-binding` scope stays at the same or
higher check count.

### Pass 8 — legacy platform objects (2 files, last cases)

1. `legacy-platform-object/DefineOwnProperty.html` (3 fails): `DOMStringMap`
   must refuse a non-configurable data define through the Proxy trap; return
   `false`/throw `TypeError` as WebIDL requires. The select-element template
   accessors must not appear in `Object.keys(select)`: answer from the element
   template, not the own wrapper properties.
2. `legacy-platform-object/GetOwnProperty.html` (1 fail): same select-element
   template source for indexed descriptors.

Gate: both files, then `legacy-platform-object/OwnPropertyKeys.html`,
`Set.html` and the `dom/` named-access filter for regressions.

### Pass 9 — WebAssembly buffers and the V8-limited exception (3 files)

1. `allow-resizable.html` (2 fails) and `allow-shared.https.html` (1 fail):
   check whether the failure is in the realm `WebAssembly.Memory` glue or in
   V8 flags; if it is a V8 flag, set it in the realm and verify. If V8 cannot
   meet the rule, record the case in `gaps.md` with the reason instead of
   keeping a silent failure.
2. `DOMException-stack-accessor.any.js` (7 fails) and
   `js/behaviours/HostEnsureCanAddPrivateElement.window.js`: blocked by
   `rusty_v8` 158.1.0 (no `Error.prototype.stack` accessor control, no
   `HostEnsureCanAddPrivateElement` hook, no `GetIncumbentContext`). Check
   whether a newer `rusty_v8` wraps those hooks; if yes, plan the upgrade as
   its own change with scope runs of `js/`, `webidl/` and `dom/`. If no, keep
   them in `gaps.md` and stop spending passes on them.
3. Weakrefs: the 9 remaining `weakrefs/*.optional.*` files need
   `TestUtils.gc` in the harness page so `/common/gc.js` triggers a real GC,
   and V8 has no `cleanupSome`. Add the harness bridge first (it changes
   `tests/tools/wpt-harness`, not `zip-js`), then re-run the 9 files and
   record what stays blocked.

Exit: `webidl/` has every passable file passing; each remaining failure has a
line in `gaps.md` that names the V8 limit.

### Pass 10 — convergence and the shared `dom/` effect

- Full `tests/tools/run-subdir.sh webidl` and `run-subdir.sh js`, then
  `tests/tools/conformance-pages.py`.
- Run the `dom/` regression subset for the binding changes (events, nodes,
  named access, cross-realm) and update only the lines the run moves.
- Update `zip-js/agents/interfaces.md`, `window.md`, `realm-modules.md` for
  each invariant that changed.
- Workspace checks: `cargo fmt --all -- --check`,
  `cargo clippy --workspace --all-targets -- -D warnings`,
  `cargo test --workspace`, `cd zip-js && npm run verify`, the two fast
  suites (`url/`, html5lib).
- Commit and push with a Conventional Commits message.

Work order: pass 6 (4 files) and pass 7 (2 files) touch the same prototype
machinery; do them one after the other. Pass 8 touches the named-property path
alone and can run in parallel. Pass 9 is harness and dependency work; check the
`rusty_v8` hooks before doing anything in `zip-js` for those files.

## Status after the sixth pass (2026-12-23)

Pass 6 is complete.

- `global-object-implicit-this-value.any.js` (9/9) and
  `global-object-implicit-this-value-cross-realm.html` (6/6) pass whole.
  `src/window/js/receivers.ts` runs at the end of page and frame realm setup and
  guards the `Window` accessors and operations with the `TypeError` of the
  realm that owns the member; the frame builder guards the members it defines
  later (`name`, `opener`, `parent`, `top`, `performance`, `focus`), and the
  harness and frame timers use the same receiver rule. `focus` of a frame
  window focuses its frame element.
- `default-toJSON-cross-realm.html` (2/2) passes whole. `src/geometry.ts`
  installs `DOMRectReadOnly`, `DOMRect`, `DOMPointReadOnly`, `DOMPoint` and
  `DOMQuad` lazily in every realm (`src/geometry.rs`, called from the page and
  frame realm setup), and each `toJSON` builds its result in the realm of the
  function.
- `invalid-this-value-cross-realm.html` (3/3) passes whole. The node brand
  check is strict (`__node` must be an own property, and a `Proxy` is
  refused), and `src/bindings/dom-receivers.ts` runs at the end of page and
  frame realm setup to guard DOM prototype members and own wrapper members
  with the `TypeError` of the realm that owns the receiver's node document.
  `nodeType` and `innerHTML` live on their interfaces instead of each wrapper
  template, and the three `[LegacyLenientThis]` handler attributes stay
  lenient. `setter-argument.html` stays 17/17.
- Full `webidl/` run: 48 files, 39 pass, 7 fail, 2 skip; 511 checks, 499 pass,
  12 fail. In-scope score: 23 of 28 files pass. `webidl/` page and the global
  record updated from the run.
- `constructors.html` must stay at 15/15: a guarded data `top` or `parent` on a
  frame window must keep its stored value (the page window), not return the
  frame window.

## Status after the seventh pass (2026-12-23)

Pass 7 is complete.

- `attributes-accessors-unique-function-objects.html` passes 1/1. Every
  attribute getter and setter is now a distinct function object: the
  `srcElement` alias of `Event.target`, the `source` accessor of `ToggleEvent`
  and `CommandEvent`, and the accessors `OffscreenCanvasRenderingContext2D`
  copies from `CanvasRenderingContext2D` each have their own function objects.
- `global-immutable-prototype.any.js` passes 2/2. A document realm gets its
  `Window.prototype` object from a V8 global template made from a `Window`
  function template, and the template marks the inner global object as an
  immutable prototype exotic object. `Window.prototype` links to the named
  properties object and `EventTarget.prototype`, and is non-extensible;
  `EventTarget.prototype` is an extensible object from a V8 object template with
  an immutable prototype, so it refuses a new prototype. Worker realms keep a
  separate mutable global template because
  their script installs `DedicatedWorkerGlobalScope.prototype` on the global.
  The invariants are in `zip-js/agents/window.md`.
- Full `webidl/` run: 48 files, 41 pass, 5 fail, 2 skip; 511 checks, 501 pass,
  10 fail. The official page score is 24 of 28 test files (one more in-scope
  file than the sixth pass); `target/wpt.js.results` holds the same 11 recorded
  failures as before. The record and the area page match fresh runs.
- Regression checks: `workers/constructors/Worker/Worker-constructor.html` and
  `terminate.html` pass; `iframe-load-event.html` keeps its recorded failure.
  The TypeScript files of the change are clean under Oxc lint and tsrs
  typecheck; the remaining diagnostics and the `file-size` finding on
  `window/js/events.ts` were already present on the tree before this pass.
- Next: pass 8 (`DefineOwnProperty`, `GetOwnProperty`).

## Next passes (from the sixth pass, 2026-12-23)

Baseline from `target/wpt.webidl.results` and `target/wpt.js.results`:

| Area | In-scope files | Pass | Fail | Remaining failing files |
|---|---:|---:|---:|---|
| `js/` | 14 | 13 | 1 | `HostEnsureCanAddPrivateElement`, `Promise-incumbent-global`, 9 weakref files |
| `webidl/` | 28 | 23 | 5 | `allow-resizable`, `allow-shared`, `attributes-accessors-unique-function-objects`, `global-immutable-prototype`, `DefineOwnProperty`, `GetOwnProperty`, `DOMException-stack-accessor` |

Pass 6 is done. The work moves in four small passes; each pass runs its gate
files before and after, then updates the expectation file and the area page
from the run.

### Pass 7 — prototype shape and global lock (2 files)

1. `attributes-accessors-unique-function-objects.html`: every attribute
getter and setter is a distinct function object. Find which interface shares
one accessor function across prototypes or realms and generate the pair once
per prototype. Gate: that file, then
`builtin-function-properties.any.js` and `constructors.html` to keep the
shape.
2. `global-immutable-prototype.any.js`: the failing test is "Setting to a
different prototype" on one object of the global chain (window and worker).
Make `Object.setPrototypeOf` throw `TypeError` for every global-chain object
while setting the same prototype still succeeds. Gate: that file and
`window-named-properties-object.html`.

### Pass 8 — legacy platform objects, last cases (2 files)

1. `legacy-platform-object/DefineOwnProperty.html` (3 fails): `DOMStringMap`
must refuse a non-configurable data define through the Proxy trap; the select
element template accessors must not appear in `Object.keys(select)`. Source
the keys from the element template, not the own wrapper properties.
2. `legacy-platform-object/GetOwnProperty.html` (1 fail): same template source
for indexed descriptors on `select`.

Gate: both files, then `OwnPropertyKeys.html`, `Set.html` and the `dom/`
named-access filter for regressions.

### Pass 9 — WebAssembly buffers and the V8-limited exceptions (3 + 3 groups)

1. `allow-resizable.html` (2 fails) and `allow-shared.https.html` (1 fail):
`new Response(u8)` must throw `TypeError` for a resizable `ArrayBuffer`, and
`TextEncoder.encodeInto` must throw for a growable `SharedArrayBuffer` (it
has `[AllowShared]` but not `[AllowResizable]`). Check the brand and buffer
kind in the `Response` constructor and `encodeInto` before reading bytes.
2. Check whether a newer `rusty_v8` wraps the three hooks that block the
rest: `Error.prototype.stack` accessor control
(`DOMException-stack-accessor.any.js`), `HostEnsureCanAddPrivateElement`
(`js/behaviours/`), `GetIncumbentContext`
(`js/builtins/Promise-incumbent-global.sub.html`). If yes, plan the upgrade
as its own change with scope runs of `js/`, `webidl/` and `dom/`. If no, keep
the lines in `gaps.md` and stop spending passes on them.
3. Weakrefs (9 files): add the `TestUtils.gc` bridge in
`tests/tools/wpt-harness` so `/common/gc.js` triggers a real GC instead of
the allocation fallback, then re-run the 9 files. `cleanupSome` does not
exist in V8, so the files that call it stay in `gaps.md`. Measure the area
time before and after the bridge.

Exit: `webidl/` has every passable file passing; each remaining `js/` failure
has a line in `gaps.md` that names the V8 limit.

### Pass 10 — convergence and the shared `dom/` effect

- Full `tests/tools/run-subdir.sh webidl` and `run-subdir.sh js`, then
  `tests/tools/conformance-pages.py`.
- Run the `dom/` regression subset for the binding changes (events, nodes,
  named access, cross-realm) and update only the lines the run moves.
- Update `zip-js/agents/interfaces.md`, `window.md` and `realm-modules.md`
  for each invariant that changed.
- Workspace checks: `cargo fmt --all -- --check`,
  `cargo clippy --workspace --all-targets -- -D warnings`,
  `cargo test --workspace`, `cd zip-js && npm run verify`, the two fast
  suites (`url/`, html5lib).
- Commit and push with a Conventional Commits message.

Work order: pass 7 and pass 8 both touch the prototype and wrapper machinery;
do them one after the other. The WebAssembly part of pass 9 is independent
and can run in parallel. The `rusty_v8` check and the weakref harness bridge
are separate changes outside `zip-js`; do them first, because their outcome
decides which `webidl/` and `js/` files stay in `gaps.md`.

## Plan to finish `webidl/` at 100% (from the seventh pass, 2026-12-23)

Baseline: 24 of 28 in-scope `webidl/` test files pass. Five files still fail:
`DefineOwnProperty`, `GetOwnProperty`, `allow-resizable`, `allow-shared` and
`DOMException-stack-accessor`. The area page says 23 pass / 5 fail while the
table says 24 pass / 4 fail; fix that from a fresh run first.

### Pass 8 — legacy platform objects, last cases (2 files)

1. `legacy-platform-object/DefineOwnProperty.html` (3 fails) and
   `legacy-platform-object/GetOwnProperty.html` (1 fail). Same cause: a
   `DOMStringMap` Proxy must refuse a non-configurable data define, and
   `Object.keys(select)` / indexed descriptors must come from the element
   template, not the own wrapper accessors. Fix both in the named-property
   layer (one place), not per case.
2. Gate: both files, then `OwnPropertyKeys.html`, `Set.html`, and the `dom/`
   named-access filter for regressions.
3. Exit: both files pass whole; expectation lines removed from the run.

### Pass 9 — `[AllowShared]` / `[AllowResizable]` buffer checks (2 files)

1. `allow-resizable.html` (2 fails): `new Response(new Uint8Array(rab))` must
   throw `TypeError` for a resizable `ArrayBuffer`, and
   `TextEncoder.encodeInto` must throw for a growable `SharedArrayBuffer` (it
   has `[AllowShared]` but not `[AllowResizable]`). Check the buffer kind before
   reading bytes in the `Response` constructor and `encodeInto`.
2. `allow-shared.https.html` (1 fail): `MIDIMessageEvent`'s `data` argument
   must refuse a view over a `SharedArrayBuffer` (no `[AllowShared]`) with
   `TypeError` before the native call. Add the shared-buffer brand check to the
   argument reader of `MIDIMessageEventInit`.
3. Gate: both files, then `webidl/ecmascript-binding` to catch argument-reader
   regressions (`setter-argument`, `sequence-conversion`).
4. Exit: both files pass whole; expectation lines removed from the run.

### Pass 10 — `DOMException` `Error.prototype.stack` accessor (1 file)

1. `es-exceptions/DOMException-stack-accessor.any.js` (7 fails) needs V8 to
   expose `stack` as an accessor on `Error.prototype` instead of an own data
   property on `Error` instances. This is a V8 / `rusty_v8` limit, not a
   binding bug (`gaps.md`).
2. Check in order:
   - a V8 flag that enables the TC39 error-stack-accessor proposal in
     `rusty_v8` 158.1.0; if one exists, set it in the realm flags and re-run
     the file;
   - a newer `rusty_v8` that wraps the proposal or the needed hooks; if yes,
     plan the upgrade as its own change with scope runs of `js/`, `webidl/` and
     `dom/`;
   - if neither is possible, delete the failing checks' expectation line only
     after the file is recorded in `docs/conformance/gaps.md` with the exact
     V8 limit, so the remaining failure is an explained gap and not a silent
     miss.
3. Exit: either the file passes, or `gaps.md` names the V8 limit and the
   expectation line matches a fresh run.

### Pass 11 — convergence and record

1. Run the affected subfolder scopes: `tests/tools/run-subdir.sh SCOPE` for
   each `webidl` and `js` scope, compare each with `--scope SCOPE --complete`,
   then regenerate the pages with `tests/tools/conformance-pages.py`. The score on `docs/conformance/webidl.md` must match the
   run (and the 23/24 inconsistency must be gone).
2. Run the `dom/` regression subset for shared bindings (events, nodes, named
   access, cross-realm) and update only the lines the run moves.
3. Update `zip-js/agents/interfaces.md`, `window.md` and `realm-modules.md` for
   every changed invariant.
4. Workspace checks: `cargo fmt --all -- --check`,
   `cargo clippy --workspace --all-targets -- -D warnings`,
   `cargo test --workspace`, `cd zip-js && npm run verify`, and the two fast
   suites (`url/`, html5lib).
5. Stage only the files of this work (the tree holds uncommitted work from
   another agent on conformance pages), commit with Conventional Commits and
   push the branch.

Exit: `webidl/` has 28 of 28 in-scope files passing, or every remaining line
in the expectation file is an explained V8 gap in `gaps.md`.

## Status after the eighth pass (2026-12-23): `webidl/` at 100 %

Passes 8 to 10 are complete; `webidl/` has no failing test file.

- Pass 8: `legacy-platform-object/DefineOwnProperty.html` (4/4) and
  `GetOwnProperty.html` (3/3) pass. `DOMStringMap` is an object template with a
  V8 named property handler instead of a JS `Proxy` (a proxy cannot ignore
  `configurable: false` on define). Wrapper template accessors and internal
  markers are non-enumerable, and the select indexed handler has an enumerator.
- Pass 9: `allow-resizable.html` (2/2) and `allow-shared.https.html` (1/1)
  pass. `BodyInit` and `TextEncoder.encodeInto` reject resizable/growable
  buffers; `MIDIMessageEventInit.data` rejects shared-buffer views.
- Pass 10: `DOMException-stack-accessor.any.js` (9/9) passes. V8 158 defines
  `stack` as an own accessor on every Error instance; the realm installs the
  TC39 `Error.prototype.stack` accessor from the native getter, and
  `DOMException` drops its own accessor.
- Full run: `webidl/` 48 files, 46 pass, 0 fail, 2 skip; 511 of 511 checks
  pass. The score is 28 of 28 test files (28 pass, 0 fail, 0 skip, 0 not run).
  The expectation file keeps only the two support-file skips.

## Plan to finish `js/` at 100 % (from the eighth pass, 2026-12-23)

`webidl/` is at 100 % (28 of 28 in-scope files). `js/` has 14 in-scope files:
13 pass and 1 fails (`Promise-incumbent-global.sub.html`). The runner records
17 files: 13 pass, 1 scored failure, and 10 more `.js` failures (9 weakref files
and `HostEnsureCanAddPrivateElement.window.js`) that the whole-suite scope does
not count because it counts `.html`/`.svg` files only.

Fresh probes from the built harness on 2026-12-23:

| File(s) | Real failure now | Where it lives |
|---|---|---|
| `Promise-incumbent-global.sub.html` | 1 test timed out; the subframe chain never reports back | frame messaging + incumbent realm |
| 9 `js/builtins/weakrefs/*.js` | every one fails on `assert_implements: FinalizationRegistry.prototype.cleanupSome is not implemented` | `zip-js` realm shim (V8 158 has no `cleanupSome`) |
| `HostEnsureCanAddPrivateElement.window.js` | 4 failed ("same origin WindowProxy did not throw"), 9 timed out | V8 host hook, absent from the V8 158 headers |

The V8 crate `v8` 158.1.0 is the latest on crates.io. Its C++ headers in
`v8/include/v8-isolate.h` declare `Isolate::GetIncumbentContext()`, but the
Rust source under `src/` does not wrap it. The private-element hook is absent
from the V8 headers as well. So the incumbent failure is a missing binding, not
a V8 limit; the private-element failure is a V8 limit.

### Pass 11 — `js/` scored 100 % (the incumbent file)

1. **Make the subframe case report instead of timing out.** Run
   `target/debug/zip-wpt-harness js/builtins/Promise-incumbent-global --details`.
   The two `.sub.html` iframes cross origins (`www1`, `www2`) and set
   `document.domain`; check that the frame loads, the `onmessage` chain fires
   and the parent receives the message. A timeout hides the assertion value;
   fix the frame message or `document.domain` path first so the failure names
   the wrong `e.origin`. Gate: the test fails with an assertion, not a timeout.
2. **Expose `GetIncumbentContext` to the realm.** Copy the `v8` crate source
   into a local patch crate (`[patch.crates-io]`), add the one binding
   (`v8__Isolate__GetIncumbentContext` in `binding.cc`, `binding.rs`,
   `isolate.rs`), and rebuild. Keep the patch limited to that function; note it
   in the root manifest or the `zip-js` topic file that owns the realm.
3. **Use the incumbent realm for `postMessage` origin.** When a promise
   reaction calls `postMessage`, the event `origin` uses the incumbent realm
   (the realm that called `then`), not the realm that created the promise.
   Read the incumbent context from V8 in the same place the realm resolves the
   caller, with the existing realm fallback when V8 returns empty. Gate: the
   file passes; re-run `js/builtins/Promise-subclassing.html`, `dom/events`,
   `dom/window-postmessage` and `fetch/` filters for regressions, because the
   incumbent realm touches every async callback.
4. **Exit:** `js/` area page shows 14 of 14 in-scope test files pass; the
   expectation file keeps only the support/variant skips.

### Pass 12 — the `.js` runner files (not in the whole-suite score)

1. **`FinalizationRegistry.prototype.cleanupSome` (9 weakref files).** V8 158
   removed it and exposes no native cleanup call. Add a compatibility wrapper
   in the realm (`zip-js/src/...` owning weak refs): keep one cell list per
   registry with a `WeakRef` target, holdings and unregister token; `register`,
   `unregister` and `cleanupSome(callback)` follow the old spec and delegate to
   the native registry for the automatic microtask cleanup. Drain cells whose
   `deref()` is `undefined` and call the callback (or the registry's own
   callback) with holdings; drop every cell after a cleanup pass so the list
   stays bounded. Document the approximation (a JS cell list adds one `WeakRef`
   per registration and never sees cells V8 already cleaned) in
   `docs/conformance/gaps.md`. Gate: the 9 files plus
   `finalizationregistry-cleanupCallback-gets-a-microtask` and
   `-throws-onerror-interaction` (the two that pass today).
2. **`HostEnsureCanAddPrivateElement`.** V8 158 has no host hook for private
   fields and the latest crate does not wrap one. Do not write a JS workaround:
   a private field is added by the V8 engine, and no binding can intercept it.
   Check one newer V8 release for the hook; if it is still absent, keep the
   expectation line and state the V8 limit in `gaps.md` (already recorded),
   then stop spending passes on it. Exit: the line is either removed by a real
   pass or cites the exact V8 version limit.

### Pass 13 — convergence and record

1. Full runs: `tests/tools/run-subdir.sh js` and
   `tests/tools/run-subdir.sh webidl`, then `tests/tools/conformance-pages.py`;
   compare both expectation files with `--complete`.
2. Regression subset: the `dom/` filters touched by the incumbent and
   promise changes (events, postMessage, timers), plus `fetch/` (promise
   reactions), then the two fast suites (`url/`, html5lib). Update only lines
   the run moves.
3. Update `zip-js/agents/realm-modules.md` and `window.md` for the incumbent
   hook and the `cleanupSome` shim; note the V8 patch in the build rules.
4. Workspace checks: `cargo fmt --all -- --check`,
   `cargo clippy --workspace --all-targets -- -D warnings`,
   `cargo test --workspace`, `cd zip-js && npm run verify`.
5. Stage only this work, commit with Conventional Commits and push the branch.

Exit: `docs/conformance/js.md` shows 100 % of in-scope files, the runner
record has every remaining failure explained in `gaps.md`, and the record pages
match fresh runs.

### After `js/` (next JS work, not part of this plan)

When `js/` and `webidl/` are at 100 %, the shared bindings decide the next
score. Pick the next area from a fresh `--failures` run by failure count, not
by assumption: `dom/` (events, nodes, collections, cross-realm), `html/`
(named access, form controls) and `fetch/` (promise reactions) are the
candidates that reuse the same realm, wrapper and receiver code. Write a new
plan section from that run before editing.

## Status after the ninth pass (2026-12-23): `js/` at 100 %

- `Promise-incumbent-global.sub.html` passes 1/1. The timeout was not the V8
  incumbent hook: the timer wrapper of a parent frame refused the window of a
  nested frame as receiver, so `postMessage` in a promise reaction of that
  frame threw `Illegal invocation` on `setTimeout`. `timerFor` now accepts
  any window receiver (`window` own property naming itself), and the emitted
  `message` origin already reports the caller realm. No V8 patch is needed,
  so `GetIncumbentContext` stays unexposed.
- 8 of the 9 weakref files pass: the harness defers `gc()` to a timer task so
  the kept objects of the previous job clear before the native collection, and
  `zip-js/src/bindings/classes/core/finalization.ts` adds
  `FinalizationRegistry.prototype.cleanupSome` over the native registry with a
  `WeakRef`, its holdings and token per cell, a deferred native cleanup
  callback that is suppressed for a cell `cleanupSome` drained, and the
  unregister token held until then.
- `holdings-multiple-values.optional.any.js` stays failed: V8 158 keeps the
  target alive in the suspended async frame of the `for...of` loop of
  `maybeGarbageCollectAndCleanupAsync`, so the target is never collected.
  This is a V8 limit, recorded in `gaps.md`.
- `HostEnsureCanAddPrivateElement.window.js` stays failed: V8 158 has no host
  hook for private fields, recorded in `gaps.md`.
- Full `js/` run: 29 files, 24 pass, 2 fail, 3 skip; 143 tests, 122 pass, 12
  fail, 9 timed out. The in-scope score is 14 of 14 test files, and the area
  page and global record moved with the run.
