# zip-dom

## Responsibility

The engine's door to the DOM. The tree itself is the `dom-tree` brick: the
document, its nodes, the `TreeSink` for the HTML parser and the parse entry
points come from it by path. This crate re-exports them under the names the
engine already uses, and it adds the XML entry points, which no suite covers.

No HTML parsing, CSS, layout, I/O, engine policy or platform code belongs here.

## Public API

- Re-exported from `dom-tree`: `Document`, `NodeId`, `Node`, `NodeData`,
  `Element`, `Attribute`, `Doctype`, `ProcessingInstruction`, `Namespace`,
  `DomError`, and `parse_document`, `parse_document_with`,
  `parse_document_with_scripts`, `parse_fragment`.
- `xml::parse_xml(input)` reads a well-formed XML text into a new document, or
  returns `None`.
- `xml::parse_xml_into(document, root, input)` adds the content under an
  existing node.
- `xml::parse_xml_fragment(input, bindings)` reads a run of XML content into a
  new document, with the given prefix-to-URI bindings in scope, or returns
  `None`. `createContextualFragment` uses it for an XML document.

`Document` implements `html5lib_parser::TreeSink`, so the parser fills it. That
implementation lives in the brick, because a trait can only be implemented for
a type that the crate defines.

## Invariants

The invariants of the tree are the brick's, and the brick's `AGENTS.md` states
them: nodes in one arena, `NodeId` is the one-based slot, a node has at most one
parent, the parent chain never cycles, and `NodeId` stays valid for the
document's life.

The XML parser writes only through the public mutation methods of the document.
A `template` element in the XHTML namespace gets a contents fragment, and its
children go into that fragment, as in an HTML document; a `template` in another
namespace keeps its children directly. It normalizes line ends (`\r\n` and `\r` read back as `\n`) in text and CDATA,
reads a literal tab or line break in an attribute value back as one space,
applies the XML `QName` rules to element and attribute names (one colon at
most, and no empty part), refuses a reserved `xmlns` prefix, and never expands
an entity declared in the internal subset. It is bounded by a depth limit and
never panics on malformed input.

## Performance and memory

The DOM tree is one arena and the engine's largest per-page allocation. Reuse
nodes and avoid cloning documents, subtrees or attribute maps. Keep XML depth
limits and never hold unbounded parser state. Measure a tree change with the
html5lib cases and the benchmark before and after it.

## Dependencies

- `dom-tree`, a brick of the project, by path. When the tree needs a change,
  make it in the brick, suite first, and commit it there.
- Dev only: `html5lib-parser` for the parse tests, and `zip-net` for the
  encoding tests.

Never depend on `zip-engine`, `zip-ffi` or shell code.

## Tests

```sh
cargo test -p zip-dom
cargo clippy -p zip-dom --all-targets -- -D warnings
```

- `tests/dom.rs`: tree building, text merging, attributes, titles, insertion,
  removal, replacement, rejected mutations, fragments and cloning.
- `tests/parse.rs`, `tests/foreign.rs`, `tests/fragment.rs`,
  `tests/raw_text.rs`, `tests/script_hook.rs`: the parse entry points on real
  markup.
- `tests/xml.rs`: the XML entry points.

This crate has no test of its own. The suite of the tree is the brick's:
`cd third-party/dom-tree && cargo test` runs the 1,973 html5lib tree
construction cases (§16).

Track passed, failed, skipped and timed-out cases separately; never count a
skipped case as passed. Run one relevant html5lib case first, then the brick
suite as the regression check, and full WPT runs in CI/nightly.
