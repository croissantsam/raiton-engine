# Blood HTML parser experiment

An isolated experiment: a simplified HTML parser written in Blood (pre-alpha
0.0.23) compared with the `html5lib-parser` brick through a paired Rust
baseline. It is not part of the engine workspace, CI or any Cargo build. Nothing
here is a candidate for the engine; it only answers "what would Blood cost and
give for one isolated component?".

Read `REPORT.md` for the results and the analysis.

## Layout

| Path | What it is |
|---|---|
| `blood/` | Blood package `blood-html`: prototype parser, driver, 8 smoke tests |
| `blood/html/parser.blood` | Tokenizer and simplified tree builder (~1,000 lines) |
| `blood/html/main.blood` | CLI: `dump`, `speed`, `mem` and workload generators |
| `rust-baseline/` | Paired Rust driver over `../third-party/html5lib-parser` with the same CLI, workloads and tree shape |
| `samples/` | Small pages whose element dumps the two parsers must agree on |
| `run.sh` | Builds both, measures compile time, binary size, speed and peak RSS |
| `results/run.txt` | Last `run.sh` output on the machine that ran it |

## Run

Blood must be installed first (`curl -fsSLO
https://github.com/anomalyco/blood/raw/HEAD/tools/install/install.sh && sh
install.sh`, then `export PATH="$HOME/.blood/bin:$PATH"`). It needs macOS 15+
arm64 or Linux x86-64-v3, and Clang 16+ for native builds.

```sh
cd blood && blood test && blood check && blood lint
sh run.sh
```

The prototype parser covers doctype, comments, start/end tags, quoted and
unquoted attributes, raw text and RCDATA elements (`script`, `style`, `title`,
`textarea`, `plaintext`), implied `html`/`head`/`body`, common optional end
tags, and basic table modes (`tbody`, `tr`, `td`/`th`). It does NOT decode
character references, support SVG/MathML, templates, the adoption agency
algorithm, `select`, foster parenting, fragments or scripting. Do not parse
untrusted pages with it. The Rust baseline runs the full brick on the same
input; only the simple samples produce the same tree.
