# TypeScript bindings

The JavaScript of `zip-js` is written in TypeScript under `src/`.
The Rust modules embed the generated ES modules with `include_str!` and load
them with `v8::Module`.

## Bundles

- The sources under `src/` are ES modules with `import` and `export`. An area
  keeps its modules under its folder (for example `src/observable/js/`) and one
  entry module `src/<area>/index.ts` that calls its `install` function.
- `scripts/bundles.json` lists every bundle with its entry module (`entry`) and
  module id (`out`). Rolldown builds all entries as one ES module graph and
  writes one ES module per chunk under `src/generated/esm/`, plus a generated
  Rust table `src/generated/js_modules.rs`. Relative imports are rewritten to
  canonical module ids. `src/js_modules.rs` embeds the modules with
  `include_str!` and loads them with `v8::Module`; each module is compiled and
  evaluated once per realm. The first compile of a module creates a V8 code
  cache that later realms in the same process reuse. A Rust module installs
  its entry with `crate::js_modules::run(scope, "src/.../out.js")`.
- Shared modules are emitted once and cached per realm, so modules that import
  the same helper share one instance and its state.
- Each realm has a private host object: Rust creates it and exports it only to
  engine modules through the synthetic module `zip:host`
  (`import { host as zipHost } from 'zip:host'`). Page scripts cannot reach it.
  The engine state and hooks that used to live on `globalThis.__zip*` belong on
  this object; do not add new `globalThis.__zip*` bridges between modules or
  entries.
- For a value or function one area owns and another reads, prefer a module
  under `src/shared/` that exports getter/setter hooks (see
  `src/shared/xhr-stop.ts`). The owning entry registers its hook at install; the
  reader imports the shared module. Do not create cycles between entries
  through side-effect imports.
- Rust sets a function on the host object with
  `crate::js_modules::set_function(scope, "__zip*", callback)` and reads a
  hook with `crate::js_modules::lookup(scope, "__zip*")`. `lookup` checks the
  host first and then `globalThis`, so a helper that takes a dynamic hook name
  serves both. `crate::js_modules::host(scope)` returns the host object.
- Cross-realm flags and hooks, and the hooks shared with the WPT harness, live
  on `windowState(window)` from `src/shared/window-state.ts`. The state record
  is one object per window under `Symbol.for('zip.window.state')`, so another
  realm can read it through the window object. Do not add new
  `globalThis.__zip*` string properties. Page-visible properties such as
  `document.__zipReferrerPolicy` stay on the document wrapper.
- No `.ts` file under `src/` or `scripts/` may exceed 1000 lines. `npm run size`
  fails on a file over the limit or over its entry in
  `scripts/file-size-baseline.json`. Remove a baseline entry once its file is
  split under the limit.
- Do not edit a generated `.js` file. The `.js` files are not committed:
  `zip-js/build.rs` runs `node scripts/build.mjs` before the crate compiles.
  Node.js and `npm ci` in `zip-js/` are required to build the crate.

## Commands

Run them in `zip-js/`:

```sh
npm install    # once, installs tsrs and Oxc
npm run types  # write generated-types/ for the editor
npm run build  # build the module registry script
npm run dev    # watch src/, WebIDL and generators; rebuild and refresh types
npm run check  # fail if the registry script is missing or out of date
npm run lint   # lint every bundle with Oxc (oxlint), including no `any`
npm run format # format src and scripts with Oxc (oxfmt)
npm run format:check # fail if src or scripts need formatting
npm run typecheck # typecheck every source file
npm run size      # fail when a TypeScript source exceeds 1000 lines
npm run verify   # format:check, lint, typecheck, check and size in order
npm run webidl # print the DOM declarations generated from WPT WebIDL
```

`npm run typecheck -- <substring>` checks only the bundles whose output path
contains `<substring>`, for example `npm run typecheck -- src/attrs/js/core.js`.
`npm run lint -- <substring>` filters the lint pass the same way.

`npm run check` verifies that the generated ES modules and module table match
the current `.ts` sources. Cargo runs the build automatically through
`build.rs`, so no generated file is committed.

## Editor and language server

- Open `zip-js/tsconfig.json`. It includes `src/**/*.ts` and
  `generated-types/**/*.d.ts`.
- `npm run types` writes `generated-types/webidl.d.ts` (browser types from the
  pinned WPT WebIDL) and `generated-types/host-globals.d.ts` (`__zip*` host
  bridges). The directory is ignored by Git. `npm run build`, `lint` and
  `typecheck` rewrite it when it is missing or older than a `.ts` source, a
  WPT `.idl` file, the generator or its parser; `npm run dev` and `build.rs`
  watch the same inputs. `npm run types` forces a rewrite.
- `npx tsrs --lsp -stdio` (or any TypeScript language server) works directly on
  every `src/**/*.ts` bundle. The compiler options come from `tsconfig.json`
  with the TypeScript DOM library replaced by the WebIDL declarations.

## Linting with Oxc

- `npm run lint` runs `oxlint` from `node_modules` directly on every `.ts` file
  under `src/` with `.oxlintrc.json`, `--type-aware` and `--type-check`. The type-aware pass
  uses `tsrs-lint` from the installed `tsrs` package, so the same run applies
  type-aware rules and reports TypeScript errors. A diagnostic is printed at
  the file, line and column the caller edits.
- If `generated-types/` is missing, `npm run lint` writes it first so the
  type-aware pass has the WebIDL and `__zip*` declarations.
- `.oxlintrc.json` turns on the `correctness` and `perf` categories as
  errors, plus the rules `no-misused-promises`, `await-thenable`,
  `no-floating-promises`, `no-explicit-any`, `no-dynamic-delete`,
  `no-array-delete`, `no-misused-spread` and `no-useless-spread`.
  `no-await-in-loop` is off because sequential async loops are intentional.
  Rules that contradict the WebIDL compatibility code
  (unused variables, `no-this-alias`, `no-eval`, control characters in regular
  expressions, and similar style rules) are off, as are type-aware rules the
  existing bundles do not pass yet (`no-base-to-string`,
  `no-redundant-type-constituents`, `no-unnecessary-type-assertion`,
  `no-meaningless-void-operator`, `no-implied-eval`, `unbound-method`). Add a
  new rule only when the current bundles pass it.
- A lint failure blocks the `typescript` CI job, together with `check`,
  `format:check` and `typecheck`.

## Verify

- `npm run verify` runs `format:check`, `lint`, `typecheck` and `check` in that
  order and stops at the first failure.
- CI runs the same four checks as separate steps in the `typescript` job.

## Formatting with Oxc

- `npm run format` runs `oxfmt` on `src` and `scripts` with `.oxfmtrc.json`
  (single quotes, 100 columns, 2 spaces, semicolons, trailing commas). Generated
  `.js` files, `generated-types/` and JSON manifests are ignored.
- `npm run format:check` is the CI guard. Run `npm run format` after editing a
  `.ts` bundle or a script.
- A formatting change must not change behavior: rebuild the `.js` files and run
  `lint` and `typecheck`.

## Browser types from WebIDL

- The DOM types are generated from the pinned WebIDL in
  `tests/wpt/interfaces/*.idl` with the `webidl2` parser that ships in
  `tests/wpt/resources/webidl2`.   `scripts/webidl-dts.mjs` builds them in
  memory when `scripts/editor-types.mjs` writes `generated-types/`; `typecheck`
  and `lint` read those files, so the checked signatures follow the same
  specification version as the conformance suite. The generator splits the
  declarations into `webidl-NN.d.ts` files of at most 1000 lines, because no
  generated file may exceed the limit either. No `.d.ts` is committed;
  `npm run types` writes them to `generated-types/` for the editor.
- `scripts/webidl-supplement.d.ts` holds the TypeScript helpers that TypeScript's
  DOM library adds and WebIDL does not model: generic `NodeListOf` and
  `HTMLCollectionOf`, generic selector and `createElement` overloads, the tag
  name maps, CSS property accessors, `Transferable`, `WebAssembly` and the
  `WindowProxy`/`EventListenerObject` names. Keep it small and say why a block
  cannot be generated.
- The generator also applies a few compatibility rules so code does not need
  casts: Trusted Types in a union with a string collapse to `string`; `parent`
  and `ownerDocument` are non-null as in `lib.dom`; `getComputedStyle` returns
  `CSSStyleDeclaration`; callback interfaces with one operation are callable
  interfaces; an argument marked `[LegacyNullToEmptyString]` accepts `null`;
  `[LegacyFactoryFunction]` emits a global constructor such as `Audio`; the
  `URL` constructor accepts `URL` objects.
- `npm run webidl -- <file>` writes the generated declarations to a file for
  inspection. `scripts/typecheck.mjs` includes them in the temporary project
  and reports any diagnostic that points at the declarations or the host
  globals.

## Typechecking

- The compiler is `tsrs` (the Rust port of TypeScript 7), run by
  `scripts/typecheck.mjs` directly over `tsconfig.json`, which includes
  `src/**/*.ts` and `generated-types/**/*.d.ts`. The compiler options come
  from `tsconfig.json` (ESNext target, ESNext module, bundler resolution,
  `types: []`, `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`,
  `noImplicitOverride`, `noPropertyAccessFromIndexSignature`,
  `useUnknownInCatchVariables`, `noImplicitReturns`,
  `noFallthroughCasesInSwitch`). `typecheck.mjs` forces `lib: ["ESNext"]` and
  disables `incremental`; the TypeScript DOM library is not loaded.
- Every parameter, `this` in a method, and local value must have a real type
  or a contextual type. Diagnostics point at the source file, line and column
  the caller edits.
- The `any` type is forbidden. `npm run lint` rejects it with
  `typescript/no-explicit-any`.
- Fix a type error with a real type, a small local interface, `unknown` plus
  narrowing, or an assertion to a structural type. Never use `@ts-nocheck`,
  `@ts-ignore` or `@ts-expect-error`.
- The `__zip*` host bridges are installed by Rust at runtime. Their
  declaration is `(...args: unknown[]) => unknown`, generated by
  `scripts/editor-types.mjs`. Cast the result of a bridge call
  (`(__zipFoo(x) as string)`) and cast an object-like bridge before a property
  access. Declare no local `declare var` for a bridge.
- Browser globals come from the generated WebIDL declarations. Their
  signatures follow the WebIDL in `tests/wpt/interfaces`, not `lib.dom`; when
  our own behavior differs, fix the source or record the rule in
  `scripts/webidl-supplement.d.ts` when it is a TypeScript helper that WebIDL
  cannot express. Do not reintroduce `lib.dom` through a local declaration.
- When assigning our class to a global API fails, cast the target
  (`(globalThis as unknown as { Event: unknown }).Event = Event;`).
- For a generated method called with fewer arguments than its signature, cast
  the callee to a function type with optional parameters.

## Type-only fixes and emitted JavaScript

- Keep fixes type-only: annotations, assertions, local interfaces and types,
  optional trailing parameters (`b?: unknown`), non-null assertions. A default
  parameter value, a helper variable or a new statement changes runtime
  behavior.
- `tsrs` transpiles each bundle with target ESNext and module kind None,
  comments kept. It erases types and reformats the code; it does not downlevel
  syntax. `tsrs` adds a leading `"use strict";` prologue; `build.mjs` strips it
  so the emitted JavaScript keeps its previous form.
- `interface`, `type` and `declare` declarations are erased, and comments
  attached to them are dropped from the output. An assertion `(expr as T)` is
  erased but can leave its parentheses in the output.
- After a type-only change, the generated `.js` must be token-equivalent to
  the previous one. Compare the diff before committing the `.ts` change.
