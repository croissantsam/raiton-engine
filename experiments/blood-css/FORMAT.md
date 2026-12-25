# Blood CSS experiment — dump format and CLI contract

Both drivers (`blood/css/main.blood` and `rust-baseline/src/main.rs`) must print
the same text for the same input. The Rust driver calls `zip-css`; the Blood
driver is a port of it.

## Escaping

Every text field is escaped byte by byte:

- `\` -> `\\`
- newline (0x0a) -> `\n`, carriage return (0x0d) -> `\r`, tab (0x09) -> `\t`
- `"` -> `\"`
- any other byte < 0x20 or == 0x7f -> `\x` + two lowercase hex digits
- all other bytes are printed as they are

## Token labels

| `zip_css::TokenKind` | Label |
|---|---|
| `Whitespace` | `Whitespace` |
| `Comment` | `Comment` |
| `Ident` | `Ident` |
| `Function` | `Function` |
| `AtKeyword` | `AtKeyword` |
| `Hash { id: true }` | `Hash id` |
| `Hash { id: false }` | `Hash` |
| `String { unclosed: false }` | `String` |
| `String { unclosed: true }` | `String unclosed` |
| `BadString` | `BadString` |
| `Url` | `Url` |
| `BadUrl` | `BadUrl` |
| `Number { integer: true }` | `Number int` |
| `Number { integer: false }` | `Number` |
| `Percentage` | `Percentage` |
| `Dimension` | `Dimension` |
| `Delim(_)` | `Delim` |
| everything else | the variant name (`Colon`, `Semicolon`, `Comma`, `LeftBracket`, `RightBracket`, `LeftParen`, `RightParen`, `LeftBrace`, `RightBrace`, `Cdo`, `Cdc`) |

## Modes

### `tokens FILE`

```
tokens <count>
T <index> <label> <start> <end> "<escaped text>"
```

### `sheet FILE`

`zip_css::parse_stylesheet(input)`:

```
stylesheet rules=<R> at_rules=<A>
rule <order> prelude="<escaped>"
  decl name="<escaped>" value="<escaped>" important=<true|false>
at <order> name="<escaped>" prelude="<escaped>" block=<none|"<escaped>">
```

`rule` opens the qualified rule; its `decl` lines follow, in order. `at` lines
come after all rules, in source order. On error print one line `error <name>`
and nothing else (`MaxNestingDepth` is the only error today).

### `declarations FILE`

`zip_css::parse_declarations(input)`:

```
declarations <count>
decl name="<escaped>" value="<escaped>" important=<true|false>
```

### `dump FILE`

Tokenizes and prints the token lines, then the stylesheet dump.

### `speed WORKLOAD [LIST]`, `latency WORKLOAD [LIST]`, `stats WORKLOAD [LIST]`, `mem WORKLOAD [LIST]`

Same output formats as `experiments/blood-html` (see its `main.blood`):
`speed`, `latency`, `stats` (mean, P99, allocations, heap delta), `mem`.

### `fuzz SEED COUNT`

Generates `COUNT` CSS texts from `SEED` and prints
`fuzz: iterations <COUNT> hash <H> checksum <C>`.
The generator and the hash are identical in both drivers:
- parts: the strings in `FUZZ_PARTS` (Blood in `fuzz_parts()`, Rust in
  `FUZZ_PARTS`, same order, 56 entries):
  `a`, `.b`, `#id`, `div`, `*`, `>`, `+`, `~`, `,`, ` `, `\n`, `{`, `}`, `(`,
  `)`, `[`, `]`, `:`, `;`, `color: red;`, `margin:0`,
  `width:calc(100% - 2 * var(--x));`, `@media (min-width: 600px)`,
  `@supports (display: grid)`, `/*`, `*/`, `"str"`, `'s'`, `url(a.png)`,
  `url( 'x' `, `12px`, `-3.5e2`, `.5%`, `#abc`, `\31 0`, `\`, `<!--`, `-->`,
  `!important`, `&`, `|=`, `~=`, `^=`, `$=`, `*=`, `=`, `red`,
  `--custom: 1 2 3;`, `@import url(x.css);`, `@keyframes k`, `from`, `to`,
  `background: rgb(1,2,3)`, `é`
- state: `raw = seed ^ (case * 2654435761 + 1)`, use `88172645463325252` when
  `raw == 0`
- `xorshift64(x)`: `x ^= x << 13; x ^= x >> 7; x ^= x << 17`
- `state = xorshift64(state)`, `count = 1 + state % 48`; then `count` times:
  `state = xorshift64(state)`, append `parts[state % parts.len()]`
- text hash: `h = 7`; for each byte: `h = (h * 131 + byte) % 1000000007`
- hash of the case: FNV-style over the `dump` output text with the same
  `text_hash`; `total = (total * 131 + case_hash) % 1000000007`,
  `checksum = (checksum + case_hash) % 1000000007`

`fuzzcase SEED CASE` prints the generated text only.
