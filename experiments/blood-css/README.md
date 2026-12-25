# Blood CSS parser experiment

An isolated experiment: a CSS tokenizer and stylesheet/declaration parser
written in Blood (pre-alpha 0.0.23), compared with the engine's `zip-css`
crate through a paired Rust baseline. It is not part of the engine workspace,
CI or any Cargo build. Nothing here is a candidate for the engine; it answers
"what does a Blood CSS parser cost and give?".

Read `REPORT.md` for the results and the analysis. `FORMAT.md` is the exact
dump and CLI contract both drivers follow.

## Layout

| Path | What it is |
|---|---|
| `blood/css/token.blood` | Token kinds, token source ranges, small helpers |
| `blood/css/tokenizer.blood` | Full CSS Syntax Level 3 tokenizer and `decode_escapes` |
| `blood/css/parser.blood` | Stylesheet, at-rule and declaration parser |
| `blood/css/main.blood` | Driver: `tokens`, `sheet`, `declarations`, `dump`, `speed`, `latency`, `stats`, `mem`, `fuzz`, `fuzzcase`, workloads |
| `blood/css/tokenizer_tests.blood` | 11 tokenizer tests |
| `blood/css/parser_tests.blood` | 7 parser and dump tests |
| `rust-baseline/` | Paired driver over `../../../zip-css` with the same CLI and output |
| `samples/` | CSS sample whose dumps must be identical |
| `run.sh` | Builds both, measures compile time, binary size, speed, latency, allocations, RSS, dumps, corpus parity and fuzzing |
| `results/` | Last `run.sh` output |

## Run

Blood must be installed first (macOS 15+ arm64 or Linux x86-64-v3, Clang 16+),
see `experiments/blood-html/README.md`.

```sh
cd blood && blood test && blood check && blood lint && blood build css.main -o /tmp/blood-css
cd .. && sh run.sh
```

`corpus` extracts the first 200 non-empty `<style>` blocks from the pinned WPT
tree under `tests/wpt`.

## Scope

Ported: tokenizer, stylesheet parser, at-rules, declaration list parser, error
recovery and the nesting-depth error. Not ported: selector parsing and
matching, serialization, style computation, and the CSSOM WPT tests (they need
a DOM, a JS engine and a browser). Do not parse untrusted input with the Blood
experiment yet.
