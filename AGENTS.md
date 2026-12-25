# Raiton Engine — Agent Instructions

Raiton is the web engine of Zip. It lives in its own repository and is used by
the browser by path: `zip-ffi`, `zip-cli` and the WPT runners import the crates
of this workspace. The browser owns the C ABI, the headless CLI and the SwiftUI
shell; the engine owns everything a page needs.

## Hard boundaries

- The engine is platform independent. It must never depend on Swift, AppKit,
  SwiftUI, macOS types or browser UI state. V8 is a cross-platform C++ dependency
  and is allowed.
- The engine never depends on `zip-ffi`, `zip-cli` or `zip-shell`.
- Never expose DOM, CSS, layout or rendering structures through the embedding
  API. A page owns its document privately; only safe summaries such as the title
  and document presence are public.
- Never edit an upstream conformance test. Record a known failure in the browser
  repository's `tests/zip-expectations/` instead.

## Layout

| Crate | Responsibility |
|---|---|
| `zip-base/` | Common identifiers, arenas, interned strings, units |
| `zip-net/` | URL parsing, data URLs and HTML byte decoding; re-exports the URL brick; HTTP/1.1 client, cookie jar, HTTP cache |
| `zip-css/` | CSS tokenizer, parser and selector matcher |
| `zip-style/` | Selector matching over a document, cascade, computed styles |
| `zip-layout/` | Block layout with inline text in Ahem metrics, margins, padding, borders, `position` and `overflow` |
| `zip-paint/` | The canvas and the painter of layout boxes |
| `zip-gfx/` | The display list and GPU renderer |
| `zip-dom/` | Re-exports the `dom-tree` brick for the engine, and adds the XML entry points |
| `zip-js/` | The V8 realm and the DOM bindings of page scripts, written in TypeScript fragments under `zip-js/src` and built with `npm run build` in `zip-js/` |
| `zip-engine/` | Contexts, pages, navigation lifecycle, events, embedding API |

## Dependencies from outside this repository

This repository is checked out inside the browser repository at
`third-party/raiton-engine`. Its path dependencies point to the sibling brick
repositories of the host checkout:

- `zip-dom` uses `third-party/dom-tree` and, for tests, `third-party/html5lib-parser`.
- `zip-net` uses `third-party/whatwg-url-parser`.
- `zip-js` uses `third-party/html5lib-parser`.
- `zip-js` reads the pinned WebIDL interfaces from `tests/wpt` of the host
  checkout when it builds the TypeScript bindings and type declarations.

## Commands

Run the engine checks in this directory:

```sh
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```

The TypeScript fragments of `zip-js` build with:

```sh
cd zip-js
npm ci
npm run build
npm run verify
```

## Git workflow

This repository has its own Git history. Commit the engine changes here with
Conventional Commits, then update the submodule pointer in the browser
repository when the engine changes.
