# Raiton Engine — Agent Instructions

Raiton is the web engine of Zip. It lives in its own repository and is used by
the browser by path: `zip-ffi`, `zip-cli` and the browser shell consume it
through the C ABI in the Zip repository. The engine owns the crates a page
needs, the WPT conformance suites and runners, and the engine documentation.

## Hard boundaries

- The engine is platform independent. It must never depend on Swift, AppKit,
  SwiftUI, macOS types or browser UI state. V8 is a cross-platform C++ dependency
  and is allowed.
- The engine never depends on `zip-ffi`, `zip-cli` or `zip-shell`.
- Never expose DOM, CSS, layout or rendering structures through the embedding
  API. A page owns its document privately; only safe summaries such as the title
  and document presence are public.
- Never edit an upstream conformance test. Record a known failure in
  `tests/zip-expectations/` instead.

## Third-party bricks

`third-party/` holds the parts of the engine that one conformance suite can
test to 100%. Each brick is a crate in a repository of its own, and the engine
workspace uses it by path. See `third-party/AGENTS.md` for the shared brick
rules.

- A brick depends on nothing from the engine. It takes and returns its own
  types, or writes through a trait the caller implements, so any host can use
  it. The engine may depend on a brick, never the reverse.
- A brick holds one spec area and one job. A part that needs a page, a layout
  or a window stays in the engine.
- A brick runs its own checks in its own directory. The engine workspace
  excludes `third-party/`, so `cargo fmt`, `clippy` and `test` with
  `--workspace` do not cover it.
- Brick changes are committed in the brick's own repository, then the
  submodule pointer in this repository is updated.

## Layout

| Path | Responsibility |
|---|---|
| `zip-base/` | Common identifiers, arenas, interned strings, units |
| `zip-net/` | URL parsing, data URLs and HTML byte decoding; re-exports the URL brick; an HTTP/1.1 client, a cookie jar and an HTTP cache |
| `zip-css/` | CSS tokenizer, parser and selector matcher |
| `zip-style/` | Selector matching over a document, cascade, computed styles |
| `zip-layout/` | Block layout with inline text in Ahem metrics, margins, padding, borders, `position` and `overflow` |
| `zip-paint/` | The canvas and the painter of layout boxes |
| `zip-gfx/` | The display list and GPU renderer |
| `zip-dom/` | Re-exports the `dom-tree` brick for the engine, and adds the XML entry points |
| `zip-js/` | The V8 realm and the DOM bindings of page scripts, written in TypeScript fragments under `zip-js/src` and built with `npm run build` in `zip-js/` |
| `zip-engine/` | Contexts, pages, navigation lifecycle, events, embedding API |
| `third-party/` | Bricks: one crate per spec area that a suite tests alone, each in its own repository, used by path |
| `tests/wpt/` | Pinned upstream WPT suite (read-only submodule) |
| `tests/tools/` | WPT runners, expectation checker, scope planner and conformance page generator (workspace crates and scripts) |
| `tests/zip-expectations/` | Versioned known failures |
| `docs/` | Engine charter parts, conformance record, plans, benchmark and logs |

## Commands

The workspace is edition 2024, so every command needs Rust 1.85 or newer.

Reftests run only in CI. Never run `zip-wpt-reftest` locally, not even a
filtered subset or `smoke.txt`, and never run `tests/tools/run-subdir.sh` on a
scope that includes reftests.

```sh
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
cargo run -p zip-conformance -- check
python3 tests/tools/conformance-pages.py --check
cargo run -p zip-wpt-html-parser -- --out target/wpt.results
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.expectations \
  --results target/wpt.results --complete
tests/tools/run-subdir.sh --list html
tests/tools/run-subdir.sh html/semantics
tests/tools/run-subdir.sh url/
tests/tools/run-subdir.sh conformance-checkers/
cargo run -p zip-wpt-url -- --out target/wpt.url.results
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.url.expectations \
  --results target/wpt.url.results --complete
cargo run -p zip-wpt-bench
```

The TypeScript fragments of `zip-js` build with:

```sh
cd zip-js
npm ci
npm run build
npm run verify
```

A brick runs its own checks in its own directory:

```sh
cd third-party/html5lib-parser
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo test
```

`.cargo/config.toml` routes every `rustc` call through sccache with
`incremental = false`, because sccache cannot cache incremental compilations.

## Tests: level 3 only

Raiton runs one level of tests: level 3, the conformance suites. Level 1 is a
unit test and level 2 is an integration test; Raiton has neither.

- The suite is WPT, run by the runners in `tests/tools`. It decides what
  correct behavior is.
- When a suite case covers the behavior, that case is the test to pass. Run it
  before the change and again after it.
- Do not write a test of your own. When no case covers a behavior, it is a gap,
  and `docs/conformance/README.md` records it.
- Keep the two fast suites green before a commit: `url/`, and the html5lib tree
  construction cases.
- Work and test by WPT subfolder. One scope is a subfolder such as
  `html/canvas`, or `DOMAIN/` with a trailing slash for the files directly in
  one WPT directory. `tests/tools/run-subdir.sh --list html` lists the scopes
  of a zone, and `tests/tools/run-subdir.sh html/canvas` runs the scope with
  every runner that owns it and compares it alone with `--scope --complete`.
  Do not run a whole root area; run one subfolder scope at a time.
- Never edit an upstream test. Record a known failure in
  `tests/zip-expectations/` with a reason and an owner.
- Reftests run only in CI. Do not run them locally; run a manual CI workflow
  with the scope.
- `cargo test` in a brick runs its suite, and it is the brick's only test.

See `docs/07-testing.md` (§16) for the full rules.

## Conformance status

`docs/conformance/` holds the record. `README.md` is the index: the global
whole-suite score and the list of area pages. Each root WPT directory has its
own page, `docs/conformance/<area>.md`, with its totals, its per-subfolder
table and its prose notes. `parser.md`, `gaps.md` and `reproduce.md` hold the
suite details.

- Show the whole suite as the scope. WPT completion is the test files that pass
  whole divided by all WPT test files. Support and reference files do not
  count. A file passes only when every test in it passes.
- The pages under `docs/conformance/` are generated output and never edited by
  hand. The only inputs are `tests/tools/conformance-record.tsv`,
  `tests/tools/conformance-prose/<area>.md` and
  `tests/tools/conformance-subfolders.json`. Run
  `tests/tools/conformance-pages.py --refresh` after a run that moves the
  numbers, and `tests/tools/conformance-pages.py --check` before a commit.
- Update every record together: the area page, the global table when the whole
  score moves, and the `tests/zip-expectations/` entries.
- Take the numbers from the run, never from memory (§16).
- State the new numbers in the task report.

## Performance and memory

Performance and RAM consumption are core priorities in every change:

- Minimize unnecessary heap allocations and avoid unnecessary memory copies.
- Prefer efficient data structures and consider CPU cache locality.
- Keep caches and buffers bounded, with a written limit.
- Reduce redundant computations and avoid recomputation in hot paths.
- Do not add a dependency or an abstraction without a measured need.
- Measure before and after a significant optimization; do not optimize on
  assumption.
- Never sacrifice correctness for performance.

## Git workflow

Agents develop on the `dev` branch of this repository and of each brick
repository. Do not commit or push to `main`. The owner merges `dev` into `main`
from time to time; a push on `main` runs the complete WPT suite and creates the
release. If `dev` does not exist, create it from `main`; if it exists, work on
it and do not recreate it.

Before starting, inspect the current branch, `git status` and existing
uncommitted changes. Never overwrite or discard another agent's work.

After a logical task:

1. Review the complete diff.
2. Run `tests/tools/pre-push.sh --auto` (or `tests/tools/pre-push.sh SCOPE...`)
   for format, clippy and the affected scopes.
3. Run the remaining relevant tests.
4. Commit in this repository with a Conventional Commits message.
5. Push validated commits to `dev`. Never force push.
6. When the engine change must reach the browser, update the
   `third-party/raiton-engine` submodule pointer in the Zip repository.

## Current milestone

M1 is in progress: the DOM, the HTML parser brick and the URL parser brick
exist and are tested. The chain of bricks is planned in
`docs/plan/brick-chain-plan.md`.

M2 is in progress: `zip-css` holds the CSS tokenizer, parser and selector
matcher; `zip-style` holds the cascade and computed styles; `zip-layout` lays
out block boxes and inline text in Ahem metrics. Value parsing is partial.

M3 has started early: `zip-js` runs page scripts through V8, and `zip-engine`
re-exports its realm as `Page::run_script`, `Page::open_script_realm`,
`ScriptOutcome` and `ScriptEvaluation`. Page scripts get `Event`,
`CustomEvent`, `EventTarget`, `fetch`, `XMLHttpRequest`, `URL`,
`document.cookie`, `iframe` documents and `TextEncoder`/`TextDecoder`;
`Page::set_network` connects a page to `HttpNetwork`. Navigation does not run
page scripts. Rendering surfaces are not implemented.

## Definition of done

A task is complete when:

- The implementation is finished and respects the existing architecture.
- The relevant tests and WPT suites have been executed.
- Regressions have been investigated.
- Performance and memory impact have been evaluated where relevant.
- The diff has been reviewed.
- A meaningful commit has been created and pushed when permitted.

Never report an unexecuted test as successful.

## Report format

At the end of a task, state:

1. What changed.
2. Affected crates.
3. Engine, shell or integration layer.
4. Tests run and their results.
5. Performance or memory impact, when measured.
6. Remaining limitations.
