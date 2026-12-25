# markup-validator

A markup conformance checker for HTML documents. It parses a document with the
`dom-tree` brick and returns diagnostics with the message text of the WPT
`conformance-checkers/` suite.

```rust
let report = markup_validator::check_html(markup);
for diagnostic in &report.diagnostics {
    println!("{}: {}", diagnostic.rule, diagnostic.message);
}
```

The crate is a brick: it needs no page, no layout and no window, and it depends
on no engine crate. Its suite and its current rule families are described in
[`AGENTS.md`](AGENTS.md).
