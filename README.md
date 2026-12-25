# Raiton Engine

Raiton is the web engine of Zip. It is a workspace of Rust crates that parses
HTML and CSS, lays out and paints pages, and runs page scripts through V8. The
same repository holds the WPT conformance suites, their runners and
expectations, the bricks, and the engine documentation.

The browser applications live in the Zip repository. They use Raiton by path
through the `zip-*` crates; the C ABI lives in `zip-ffi` of the Zip repository.

## Crates

| Crate | Job |
|---|---|
| `zip-base` | Common identifiers, arenas, interned strings, units |
| `zip-net` | URLs, data URLs, HTML byte decoding, HTTP client, cookies, cache |
| `zip-dom` | DOM over the `dom-tree` brick, with XML entry points |
| `zip-css` | CSS tokenizer, parser and selector matcher |
| `zip-style` | Selector matching, cascade and computed styles |
| `zip-layout` | Block layout with inline text |
| `zip-paint` | The canvas and the painter of layout boxes |
| `zip-gfx` | The display list and GPU renderer |
| `zip-js` | V8 realm and DOM bindings |
| `zip-engine` | Contexts, pages, navigation lifecycle, events, embedding API |

The workspace also holds the conformance runners under `tests/tools/`.

## Conformance and bricks

`tests/wpt/` is the pinned upstream WPT suite. `tests/tools/` runs and compares
it, and `tests/zip-expectations/` records the known failures. The conformance
record lives in `docs/conformance/README.md`.

The bricks `html5lib-parser`, `whatwg-url-parser`, `dom-tree` and
`markup-validator` live in `third-party/`, each in its own repository, and are
used by path.

## Checks

```sh
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
cargo run -p zip-conformance -- check
python3 tests/tools/conformance-pages.py --check
tests/tools/run-subdir.sh url/
cargo run -p zip-wpt-html-parser -- --out target/wpt.results
```

A push to `main` creates a GitHub release after all checks and the complete WPT
run pass. The tag is `v<workspace version>-<run number>`, for example
`v0.1.0-12`.

See `AGENTS.md` for the full rules and command list.
