# zip-css

## Responsibility

CSS tokenizer, parser and selector matcher. It turns CSS text into tokens,
qualified rules and declaration lists, and parses a rule prelude into a selector
list that it can match against element facts. It answers "what does the text
say" and "does this selector match this element", never "which declaration
wins". The cascade and computed styles belong to `zip-style`. Layout and
painting belong to later crates. Nothing here reads or writes the DOM.

## Public API

- `tokenize`, `Tokens`, `Token`, `TokenKind`: the token stream.
- `decode_escapes`: decodes escapes in a token's source text on request.
- `parse_stylesheet`, `Stylesheet`, `QualifiedRule`, `Declaration`, `AtRule`:
  the rule structure.
- `parse_selector_list`, `SelectorList`, `Selector`, `Combinator`,
  `CompoundSelector`, `SimpleSelector`, `AttributeSelector`,
  `AttributeOperator`, `PseudoClass`, `Specificity`: parsed selectors.
- `ElementFacts`: what matching needs from a caller's tree. The caller
  implements it; this crate never sees a document. It answers the local name,
  the id and attributes, the previous and next element sibling, the element
  index, the index among the same type, and whether the element is empty.
- `SelectorError`, `ParseError`, `MAX_NESTING_DEPTH`, `MAX_COMPOUNDS`: typed
  failures and the two limits.

## Module layout

| File | Responsibility |
|---|---|
| `lib.rs` | Crate docs, module declarations, re-exports |
| `token.rs` | `Token`, `TokenKind`, `Tokens` |
| `tokenizer/mod.rs` | Main tokenizer loop and dispatch |
| `tokenizer/chars.rs` | Whitespace, identifier and character-width predicates |
| `tokenizer/escapes.rs` | Escape boundaries and `decode_escapes` |
| `tokenizer/numbers.rs` | Number, percentage and dimension scanning |
| `tokenizer/string.rs` | Strings, `url(...)` and bad-url tokens |
| `parser/mod.rs` | `parse_stylesheet`, at-rules, block scanning |
| `parser/rule.rs` | `Stylesheet`, `QualifiedRule`, `AtRule` |
| `parser/declaration.rs` | `Declaration`, block splitting, `!important` |
| `parser/error.rs` | `ParseError` |
| `selector/mod.rs` | `SelectorList`, `Selector`, `Combinator`, `MAX_COMPOUNDS` |
| `selector/simple.rs` | Simple selectors, `AttributeSelector`, `Specificity` |
| `selector/parse.rs` | `parse_selector_list` and its token cursor |
| `selector/matching.rs` | `ElementFacts` and the right-to-left matcher |
| `selector/error.rs` | `SelectorError` |
| `tests.rs` | Tokenizer, parser and selector tests |

Keep each file at or below 400 lines and split by responsibility.

## Invariants

- Every token keeps the exact source slice, so `Token::end()` is always
  `start + text.len()`. Escapes are validated for boundaries and decoded only
  when asked.
- Rules and declarations hold `&str` slices of the input. A parse allocates one
  token vector plus one vector per rule and declaration list, and no strings.
  A selector list owns `String` names, because escapes must be decoded.
- Malformed input never panics and never loops forever. Bad strings, bad URLs,
  unclosed comments and unbalanced blocks produce tokens and rules the caller
  can inspect. Bad selectors return `SelectorError`.
- Nesting is bounded by `MAX_NESTING_DEPTH`; deeper input returns
  `ParseError::MaxNestingDepth`.
- A complex selector holds at most `MAX_COMPOUNDS` compounds; deeper input
  returns `SelectorError::MaxCompounds`. Matching walks the compounds from
  right to left and is recursive, so this bound is also the recursion depth.
  Multiple descendant combinators can backtrack, which is why the bound exists.
- Nothing is fetched: `@import` and `url()` stay text.
- This crate forbids `unsafe` and has no `unwrap` or `expect` in production
  paths.

## Supported subset (start of M2)

Tokens follow CSS Syntax Level 3 section 4. Qualified rules keep selector text
and a declaration list. At-rules stay raw, and an at-rule inside a rule block is
dropped.

Selectors cover type, universal (`*`), id, class and the six attribute forms
(`[a]`, `=`, `~=`, `|=`, `^=`, `$=`, `*=`), joined by the descendant, child,
`+` and `~` combinators, and comma separated lists. Specificity is the count of
ids, classes and types. Type names and attribute names compare ignoring ASCII
case on an element in the HTML namespace, and exactly in any other namespace;
ids, classes and attribute values compare byte for byte. A namespace prefix
parses (`|div`, `*|div`, `[*|title]`) and matching uses the namespace the
selector names. An attribute block that reaches the end of the input closes
there, as CSS says.

The logical pseudo-classes `:is()`, `:not()` and `:where()` take a nested
selector list and match full selectors, so `:is(.a .b)` looks at ancestors.
`:is()` and `:where()` are forgiving: an argument that fails to parse is
dropped. `:not()` is not forgiving. A list with no valid argument is invalid.
Specificity is the highest specificity among the arguments, and zero for
`:where()`.

The structural pseudo-classes are `:first-child`, `:last-child`,
`:nth-child()`, `:nth-of-type()` and `:empty`. They count element siblings
only, so a text node between two elements changes no index. `AnPlusB` parses
the `An+B` argument: `odd`, `even`, `5`, `n`, `2n+1`, `-n+3` and `-2n-1`.
An element with no parent counts as the first child, as a browser does for a
detached one. `:empty` ignores comments, processing instructions and empty
text, but not whitespace.

`:scope` matches the element a selector is scoped to. `querySelector`,
`matches` and `closest` pass their start node as the scope; a selector with no
scope, such as a stylesheet rule, treats the root element as the scope.

`:hover`, `:active` and `:focus` parse and never match, because there is no
input or focus yet. A functional pseudo-element parses and never matches, so
`::slotted(foo)` is not an error. Every other pseudo-class and every other
pseudo-element (`:checked`, `:has()`, `:target`, `::before`) is invalid, as are
the `i`/`s` attribute flags and nesting. A forgiving list (`:is()`, `:where()`)
with no valid argument matches nothing. Values and shorthand expansion are not
parsed either.

## Performance and memory

The tokenizer and parser borrow source slices; do not add string copies or
per-token allocations. Keep selector names owned only because escapes need
decoding. Respect `MAX_NESTING_DEPTH` and `MAX_COMPOUNDS` as the recursion and
memory bounds. Measure a parser or matcher optimization against the selector
suites before and after it.

## Dependencies

None. Never depend on `zip-dom`, `zip-engine`, `zip-ffi` or shell code.

This crate is a brick candidate: a WPT selector suite could test the tokenizer
and the selector matcher whole, with no document and no engine. It becomes a
brick under `third-party/` only when that suite runs. Until then it stays here.

## Tests

```sh
cargo test -p zip-css
cargo clippy -p zip-css --all-targets -- -D warnings
```

This crate has no test of its own. Its checks are the suites that use it, and
a gap is recorded in `docs/conformance/README.md` (§16).

Track passed, failed, skipped and timed-out cases separately; never count a
skipped case as passed. Run the smallest selector case first, then the related
regression subset. Full WPT runs stay in CI or nightly.
