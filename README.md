# Raiton Engine

Raiton is the web engine of Zip. It is a workspace of Rust crates that parses
HTML and CSS, lays out and paints pages, and runs page scripts through V8.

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

Raiton uses the bricks `html5lib-parser`, `dom-tree` and `whatwg-url-parser`
from the `third-party/` directory of the host Zip checkout by path.

## Checks

```sh
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```
