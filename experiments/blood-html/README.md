# Blood HTML parser experiment

An isolated experiment: a full HTML5 tree-construction parser written in Blood
(pre-alpha 0.0.23) compared with the `html5lib-parser` brick through a paired
Rust baseline. It is not part of the engine workspace, CI or any Cargo build.
Nothing here is a candidate for the engine; it answers "can the Rust HTML parser
be replaced by a Blood parser, and what does Blood cost and give?".

Read `REPORT.md` for the results and the analysis.

## Layout

| Path | What it is |
|---|---|
| `blood/html/tree.blood` | Tree model, sink primitives, WPT tree dump, modes, tokens |
| `blood/html/tokenizer.blood` | Full tokenizer: entities, comments, doctypes, PI, CDATA, raw text, script states |
| `blood/html/entities.blood` | Generated WHATWG character reference table (2,231 names) |
| `blood/html/builder_core.blood` | Rules, structure, insertion, scope, formatting, adoption agency |
| `blood/html/builder_modes.blood` | Head/template/frameset/after-body/select insertion modes |
| `blood/html/builder_body.blood` | In-body start/end tags and foreign content dispatch |
| `blood/html/builder_table.blood` | Table insertion modes and foster parenting |
| `blood/html/builder_foreign.blood` | SVG/MathML tokens, breakout tags, foreign end tags |
| `blood/html/parser.blood` | `parse`, `parse_document`, `parse_fragment` entry points and driver |
| `blood/html/wpt.blood` | `.dat` reader, WPT tree-construction runner and `wptemit` event stream for the engine sink adapter |
| `blood/html/main.blood` | CLI: `dump`, `wptdump`, `wpt`, `wptemit`, `speed`, `latency`, `stats`, `mem`, `fuzz`, `fuzzcase`, workload generators |
| `blood/html/cabi.blood` | C ABI export for the interop experiment: `blood_html_parse` (binary event stream into a caller buffer), `blood_html_trap_probe` |
| `blood/html/parser_tests.blood` | 8 smoke tests |
| `rust-baseline/` | Paired Rust driver over `../third-party/html5lib-parser` with the same CLI, workloads and tree shape |
| `samples/` | Small pages whose element dumps the two parsers must agree on |
| `run.sh` | Builds both, measures compile time, binary size, speed, RSS and WPT conformance |
| `interop/` | Rust host that links `libblood_html.a`, replays the stream through `zip_dom`'s `TreeSink`, checks DOM dumps and times call, replay and direct parse (`interop/run.sh`, `interop/results/`) |
| `results/` | Last `run.sh` output on the machine that ran it, and `wpt-sink.txt` from the engine DOM sink adapter |
| `../../tests/tools/wpt-blood-sink` | Engine adapter: replays Blood trees through `zip_dom::Document` `TreeSink` and runs the engine WPT parser suite |

## Run

Blood must be installed first (`curl -fsSLO
https://github.com/anomalyco/blood/raw/HEAD/tools/install/install.sh && sh
install.sh`, then `export PATH="$HOME/.blood/bin:$PATH"`). It needs macOS 15+
arm64 or Linux x86-64-v3, and Clang 16+ for native builds.

```sh
cd blood && blood test && blood check && blood lint
blood build html.main -o /tmp/blood-html
/tmp/blood-html wpt /path/to/html5lib-parser/tests/tree-construction/*.dat
cd .. && sh run.sh
```

C ABI interop experiment (static library, Rust host, replay into `zip-dom`):

```sh
cd interop && sh run.sh
```

Replay through the engine DOM sink on the engine's pinned WPT suite:

```sh
cd ../..   # engine root (from experiments/blood-html)
cargo run -p zip-wpt-blood-sink -- --blood target/blood-html --details --failures
```

The parser covers the HTML5 tree-construction features of the Rust brick:
character references, comments, doctypes with quirks mode, processing
instructions, CDATA, raw text/RCDATA/plaintext and script escaped states,
implied `html`/`head`/`body`, optional end tags, active formatting elements and
the adoption agency algorithm, tables with foster parenting, templates,
`select`/`selectedcontent`, SVG/MathML foreign content, frameset and fragment
parsing (`parse_fragment`, context element).

It does not run JavaScript for `#script-on` WPT cases; like the Rust brick's
test, those 14 cases are skipped. The tree is the test-tree shape used by the
WPT dump, not the engine's DOM; wiring the parser into the engine is not done in
this experiment. Do not parse untrusted pages with the experiment as written.
