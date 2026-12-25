# zip-style

## Responsibility

Selector matching against a document, the cascade and computed styles. It
answers "which declaration wins for this element" and stores the value. It
reads the `style` attribute and expands the `margin`, `padding` and `background`
shorthands. It performs no layout, no painting, no other value parsing and no
network access.

`zip-css` parses the text and matches one selector against element facts;
`zip-style` supplies those facts from `zip-dom` and orders the declarations.

## Public API

- `StyleSheet::parse`, `StyleSheet`, `StyleRule`: a stylesheet with parsed
  selectors, the declarations of each rule, and counts of the rules it skipped
  and the at-rules it does not apply.
- `ComputedStyles::compute`, `ComputedStyles`: the style of every node of a
  document, with `get`, `element_count`, `ignored_properties`, `len` and
  `is_empty`.
- `query_selector`, `query_selector_all`, `matches`, `closest`: the selector
  queries of the DOM API over one document, with the same matcher as the
  cascade. A bad selector returns `SelectorError`.
- `ComputedStyle`, `PropertyId`: the computed value of one element and the known
  property set with `ALL`, `from_name`, `name`, `is_inherited`, `initial`,
  `index` and `COUNT`.

## Module layout

| File | Responsibility |
|---|---|
| `lib.rs` | Crate docs, module declarations, re-exports |
| `property.rs` | `PropertyId`, inheritance and initial values |
| `computed.rs` | `ComputedStyle`, the fixed value array |
| `stylesheet.rs` | `StyleSheet`, `StyleRule`, rule ordering |
| `selector.rs` | `DomFacts`, the `ElementFacts` view of a document: name, attributes, siblings, position and emptiness |
| `query.rs` | The four selector queries over one document |
| `shorthand.rs` | Reads the value of a shorthand into the longhands the crate keeps |
| `value.rs` | Reads one value: a keyword filter, a border or background part, a length, a color |
| `cascade.rs` | Collecting matched declarations, expanding shorthands and sorting them |
| `compute.rs` | `ComputedStyles`, the single tree walk, inline `style` and inheritance |
| `tests.rs` | Cascade, inheritance and skip tests |

Keep each file at or below 400 lines and split by responsibility.

## Invariants

- A rule whose selector list is invalid is dropped as a whole and counted in
  `StyleSheet::skipped_rules`. An `@media` block whose query applies to the
  screen with no condition (`all`, `screen`, `not print`) is flattened into
  the rule list, up to four nested blocks; its rules come after the top-level
  rules because the CSS parser reports at-rules apart from them. Every other
  at-rule, including `print` and a condition such as `(min-width: 500px)`, is
  counted in `at_rules` and not applied. `:is()`, `:not()`, `:where()`, `:first-child`, `:last-child`,
  `:nth-child()`, `:nth-of-type()`, `:empty` and `:scope` are valid selectors,
  and so are `:hover`, `:active` and `:focus`, which never match. A rule with any other
  pseudo-class or a pseudo-element is still dropped.
- The cascade weight is `!important`, then specificity, then sheet order, then
  rule order, then declaration order. The winner is the last declaration
  written. A selector list contributes the highest specificity among its
  selectors that match.
- The `style` attribute of an element is an author declaration that comes after
  the sheets of its origin, so it wins at equal weight and loses to an
  `!important` sheet rule. Its text is parsed with the same declaration parser,
  never a copy.
- The `margin`, `padding`, `background`, `border` and `border-radius`
  shorthands are expanded into longhands before the cascade, in
  `shorthand.rs`: `margin` and `padding` take one to four lengths with the CSS
  rule, `background` contributes its color and its image (`url()` or a
  `*-gradient()`), and `border` takes a width, a style and a color in any order,
  with the initial value for a part it omits. `border-width`, `border-style`,
  `border-color` and `border-radius` take one to four parts and keep the first,
  which is the top side for a border and the top left corner for a radius: the
  computed style has one uniform slot per longhand. `border-top` sets the
  uniform value; `border-right`, `border-bottom` and `border-left` apply nothing,
  because the uniform value would be a guess about the other three sides.
- The text properties keep their declared text and reject a form layout cannot
  use: `line-height` takes `normal`, a number, a `px` or a `%` value, and a
  negative one is dropped; `letter-spacing` and `word-spacing` take `normal` or
  a `px` value, negative included; `white-space` takes its six keywords. A
  `font` shorthand of the simple form (`[italic] [bold] 16px/24px family`)
  fills `font-size`, `line-height`, `font-weight` and `font-style`; the family
  is read and dropped, because the engine draws Ahem only.
- The flow properties keep their declared text and reject a form layout cannot
  use: `position` takes `static`, `relative`, `absolute`, `fixed` and `sticky`;
  `top`, `right`, `bottom` and `left` take `auto`, a pixel length or a
  percentage; `float` takes `left`, `right`, `none` and the two logical values;
  `overflow` takes `visible`, `hidden`, `clip`, `auto` and `scroll` and keeps the
  horizontal value of the two-value form. `inset` expands to the four offsets,
  and `overflow-x`/`overflow-y` write the same single slot, so the last one wins.
- `currentcolor` in `border-color` and `background-color` becomes the computed
  `color` of the same element, so an inherited colour reaches the border and
  the background. It is not resolved anywhere else.
- A query matches against the whole document and returns descendants of the
  start node only, in tree order, without the start node. `matches` tests one
  node. `closest` starts at the node and walks up the parent chain. The
  supported pseudo-classes are the logical and structural ones, `:scope`, and
  `:hover`, `:active` and `:focus`, which never match. A query scopes `:scope`
  to its start element, the document scopes it to the root element, and a
  fragment has no element scope. Any other one fails to parse and
  the caller sees `SelectorError::UnsupportedPseudo`.
- Only the author origin exists. There is no user or user agent sheet, no
  animation or transition layer, and no quirks mode difference.
- A computed value is the declared text, or the property's initial value. The
  values borrow the stylesheet text, so `ComputedStyles<'a>` lives no longer
  than its sheets.
- `ComputedStyle` is one fixed array of `PropertyId::COUNT` borrowed strings: it
  allocates nothing and costs two words per property. Inheritance copies the
  array.
- `ComputedStyles` has one entry per node, indexed by the node slot, so lookup
  is O(1). The tree is walked once from the root, so a parent is always computed
  before its children and inheritance needs no second pass. Per element the
  cascade allocates one candidate vector, reused for the whole walk.
- A declaration for an unknown property is ignored and counted in
  `ignored_properties`.
- Element names and attribute names compare ignoring ASCII case on the selector
  side for an element in the HTML namespace, and exactly in any other
  namespace; the DOM stores HTML names lowercase.
- This crate forbids `unsafe` and has no `unwrap` or `expect` in production
  paths.

## Supported subset (start of M2)

One hundred properties: `display`, `visibility`, `color`, `background-color`,
`font-size`, `font-weight`, `font-style`, `text-align`, `width`, `height`, the
four `margin-*`, the four `padding-*`, `border-width`, `border-style`,
`border-color`, `border-radius`, `background-image`, `position`, `top`,
`right`, `bottom`, `left`, `float`, `overflow`, `line-height`,
`letter-spacing`, `word-spacing`, `white-space`, `text-indent`,
`text-decoration-line`, `text-decoration-color`, `text-decoration-style`,
`text-decoration-thickness`, `text-shadow`, `outline-width`, `outline-style`,
`outline-color`, `outline-offset`, `box-shadow`, `overflow-wrap`,
`word-break`, `text-underline-offset`, `text-decoration-inset`, `tab-size`,
`text-align-last`, `background-repeat`, `background-position`,
`background-size`, `background-clip`, `text-box-trim`, `transform`,
`transform-origin`, `offset-path`, `offset-distance`, `offset-rotate`,
`offset-position`, `offset-anchor`, `corner-shape`, `flex-wrap`,
`align-content`, `direction`, `clear`,
`flex-direction`, `justify-content`, `align-items`, `row-gap`, `column-gap`,
`flex-grow`, `flex-shrink`, `align-self`, `flex-basis`, `min-width`,
`max-width`, `min-height`, `max-height`, `clip-path`, `vertical-align`, `rule-width`,
`rule-style`, `rule-color`, `box-sizing` (initial `content-box`, the two
box models only, not inherited), `grid-template-columns`, `grid-template-rows`,
`grid-template-areas`, `grid-auto-columns`, `grid-auto-rows`, `grid-auto-flow`,
`grid-column-start`, `grid-column-end`, `grid-row-start`, `grid-row-end`,
`justify-items`, `justify-self` and `order`. `attr(name)` is resolved at cascade time when it
forms the whole value, or the only argument of `max()`. The `row-rule`, `column-rule` and `rule`
shorthands fill the three rule parts, and the cascade holds one rule for both
axes. `grid-column` and `grid-row` split a start and an end line, `grid-area`
splits four, `grid-template` and `grid` split rows and columns on a slash,
`place-items`, `place-content` and `place-self` split `align` then `justify`,
and `gap` sets `row-gap` then `column-gap`. `background` and `flex-flow` reset the parts they omit. The `flex-flow`
shorthand sets a direction and a wrap in either order, `flex` sets grow, shrink
and basis, and `gap` sets `row-gap` then `column-gap`. The three
border longhands
hold one uniform value each: four sides that differ, or a `border-top`
shorthand, set the uniform value or nothing. `visibility`, `color`, the four
font properties, `text-indent`, the four `text-decoration-*` properties,
`text-shadow`, `overflow-wrap`, `word-break`, `text-underline-offset`,
`text-decoration-inset`, `tab-size` and `text-align-last` inherit; the rest do
not. `line-height` keeps a bare number and an `em` length, so the text pass
resolves it against the font size.
`text-decoration` and `outline` are shorthands of those longhands. The size and spacing properties keep
their declared text like every other property: `width` and `height` start at
`auto`, the margins and paddings at `0px`, the offsets at `auto`, `position` at
`static`, `float` at `none` and `overflow` at `visible`.

Not supported: full value parsing or validation, per-side computed border
values, custom properties (`var()`, `--x`), `currentColor` anywhere but
`border-color` and `background-color`, user and user agent origins, `@media`
and `@layer`, and `!important` inside an inline `style` attribute. Layout
resolves font-relative units and percentages; the computed value keeps its
declared text. The initial
`medium` border width reads as `0px`, so `border: solid red` keeps a zero width
where CSS would use three pixels.

## Performance and memory

`ComputedStyle` allocates nothing and the cascade reuses one candidate vector
per walk; do not change that without a measurement. Avoid cloning styles or
strings outside the single tree walk. Keep value readers streaming over the
declared text and keep every lookup O(1). Measure a cascade change with the CSS
reftest subset in CI before and after it; never run reftests locally.

## Dependencies

`zip-css` and `zip-dom` only. Never depend on `html5lib-parser`, `zip-engine`,
`zip-ffi` or shell code.

## Tests

```sh
cargo test -p zip-style
cargo clippy -p zip-style --all-targets -- -D warnings
```

This crate has no test of its own. A gap is recorded in
`docs/conformance/README.md` (§16).

Track passed, failed, skipped and timed-out cases separately; never count a
skipped case as passed. Reftests run only in CI; never run them locally. Full
WPT runs stay in CI or nightly.
