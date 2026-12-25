# Blood vs Rust for one isolated HTML parser

Date: 2026-12-25. Machine: Apple M4 (arm64), 16 GiB RAM, macOS, Apple clang
21.0.0, rustc 1.97.1. Blood 0.0.23 (release, early pre-alpha), installed with
the official installer to `~/.blood`. All numbers come from `run.sh` on this
machine; `results/` holds the raw output.

## What was compared

- **Blood**: `blood/html/*.blood`, a full HTML5 tree-construction parser ported
  from the Rust brick (~6,000 lines parser, tests, WPT runner and driver), then
  optimized on its own code (no engine code copied).
- **Rust**: `rust-baseline/src/main.rs`, a small driver over the
  `html5lib-parser` brick (7,977 lines of engine code).

Same CLI, same workload text, and a tree with the same logical shape (arena
nodes, interned names, owned text and attribute values, one `Vec` of children
per node). Both parsers produce the same node counts on every workload.

## Conformance

The full WPT tree-construction suite of the brick (62 `.dat` files, 1,973
cases, pinned revision) runs against the Blood parser:

```
wpt: files 62 cases 1973 passed 1959 failed 0 skipped 14
```

The 14 skipped cases are `#script-on` cases that need a JavaScript engine; the
Rust brick's own test skips the same 14 and passes the same 1,959. On this
suite the Blood parser has feature parity with the Rust parser. `samples/`
element dumps are identical too.

## Engine DOM sink replay

The engine WPT parser suite (`tests/wpt`, pinned revision
`3d7a5a5ccb0373abe7072dab20be08072ac99753`) was replayed through the real
`zip-dom` sink:

```
wpt at 3d7a5a5ccb0373abe7072dab20be08072ac99753: 62 files, 1973 cases: 1959 passed, 0 failed, 14 skipped; 62 files passed, 0 failed
```

The baseline engine runner (`cargo run -p zip-wpt-html-parser`) passes all
62 files and all 1,973 cases, including the 14 script-on cases through its V8
runner. The Blood adapter (`tests/tools/wpt-blood-sink`) reads the Blood
`wptemit` tree stream, replays every node through `zip_dom::Document`'s
`TreeSink` (`create_element`, `set_attribute`, `append_child`, `append_text`,
`create_contents`, `create_doctype`, `create_processing_instruction`,
`set_quirks`) and dumps the DOM with the engine's own `serialize_document`.
On the 1,959 non-script cases the conformance gap is zero: namespaces, element
and attribute case, attribute prefixes, doctypes with ids, comments, processing
instructions, template contents, foreign content, fragments and text merging
all match the engine DOM dump. The only gap is the 14 `#script-on` cases,
which the Blood parser skips because it has no JavaScript engine. Raw output is
in `results/wpt-sink.txt`.

The adapter replays the Blood test tree into the DOM sink after parsing; it
does not make the Blood builder call the Rust sink live during parsing.

## Results

| Measure | Blood full parser | Rust + html5lib-parser |
|---|---:|---:|
| Fresh release compile (parser + driver) | 0.75 s (Blood build; std ships precompiled) | 17.41 s (fresh `cargo build --release`, LTO thin, brick + driver) |
| Binary size | 517,351 B | 1,010,384 B |
| Source for the component | 5,998 lines | 494 lines driver + 7,977 lines brick (already written) |
| Speed: article (69 KiB) | 62.3 MB/s | 39.8 MB/s (1.57×) |
| Speed: adoption agency (64 KiB) | 37.5 MB/s | 27.5 MB/s (1.36×) |
| Speed: table (327 KiB) | 56.8 MB/s | 33.2 MB/s (1.71×) |
| Speed: nested, depth 500 (16 KiB) | 11.8 MB/s | 8.7 MB/s (1.36×) |
| Speed: 200 WPT DOM pages (396 KiB) | 196.9 MB/s | 131.2 MB/s (1.50×) |
| Peak RSS: article | 3.7 MiB | 3.5 MiB |
| Peak RSS: adoption | 3.8 MiB | 3.5 MiB |
| Peak RSS: table | 13.7 MiB | 8.4 MiB |
| Peak RSS: nested | 2.6 MiB | 2.6 MiB |
| Peak RSS: 200 WPT pages | 5.5 MiB | 20.3 MiB |

Speed is the best pass of 2 s per workload on one thread, release builds, from
the last `run.sh` in `results/`. The machine was heavily loaded during these
runs (load average around 20), so the absolute MB/s are low and noisy compared
with an idle machine; the Blood/Rust ratio from the interleaved `run.sh` loop is
the meaningful figure, and Blood was ahead on all five workloads in every
interleaved run after the optimizations. Peak RSS is `/usr/bin/time -l` for a
process that parses the workload once and keeps the tree. Node counts match on
all five workloads (8,010 / 10,005 / 42,006 / 1,505 / 5,514 nodes). The checksum
column in `speed.txt` counts passes and is not a correctness check.

## Analysis per criterion

**Conformance / replacement.** The Blood parser covers the same feature set as
the Rust brick and passes the same share of the pinned WPT suite. For the
parser component itself (tokenizer + tree builder + fragment mode), the
experiment answers yes: it can replace the Rust parser without losing tested
conformance. What is not shown is integration: the Blood parser builds the
experiment's test tree and is not wired into the engine's DOM/sink API, and it
does not execute scripts (the Rust brick does not either in this test).

**Native performance.** After optimization, Blood is faster than the Rust
baseline on every workload in `run.sh` (1.36× to 1.71× in the last run). The
gains came from profiling the Blood parser with `sample` and removing clones
and allocations on its hot paths, without changing the Rust baseline:
- `any_name`/`element_name` return `Option<view str>` instead of owned clones;
  tokens are read by borrow and only the rare foreign-content path clones.
- interned name ids and tag codes (`Tree.tag_ids`, `tag_code`) drive the stack
  scans (scope checks, formatting lookups), so those loops compare integers.
- active formatting entries store node ids (`Vec<u32>`) and use in-place
  `Vec` operations instead of rebuilding lists; `on_stack`/`stack_index`/
  `remove_from_stack`/`insert_open_at` scan from the end or edit in place.
- the entity table is built lazily on the first `&` in a document, byte scans
  (`has_byte`) replace `std.text.contains`, and `text_until_tag`/`find_raw_end`
  scan bytes in one pass (raw text scans no longer step UTF-8 per byte).
- `normalize_input` is skipped when the input has no `\r` (the common case),
  lowercase tag/attribute names take a fast path when already lowercase, and
  `raw_text_for` rejects non-raw tags on the first byte.
- `Node` stores doctype public/system ids and PI targets in one `aux` field
  instead of three separate strings, shrinking every node and its drop cost.

Blood still keeps overflow checks and bounds checks in its release build;
Rust does not. Memory is close on article, adoption and nested pages, 1.6×
Rust on tables, and 0.27× on the 200-page corpus.

**RAM.** Blood is close on article, adoption and nested pages (within ~10%),
higher on the table workload (1.6×, down from 2.3× before `Node` was shrunk),
and much lower on the 200-page corpus (5.5 vs 20.3 MiB) where Rust's per-tree
have/testing structures cost more. Both use the same logical node count. No garbage collector and no reference counting means no GC
pauses and no hidden RC traffic; ownership of text and names is explicit.

**Compile time.** `blood build`, `blood test` and `blood check` finish in a
fraction of a second on this component, and `blood lint` reports 0 findings.
`blood check --all-errors` gives precise diagnostics with hints. Rust's 5.23 s
is a fresh release build of the 8k-line brick plus driver.

**Binary size.** 534 KB vs 1.01 MB. Blood links a compact runtime and no
generic monomorphized std; the Rust binary carries the standard library and the
LTO-linked brick. Both include only what the program uses.

**Memory safety.** The parser is plain safe Blood: no `unsafe`, no FFI, no raw
pointers. Ownership, `mut` and `move` are checked at compile time with no
lifetime annotations, and views cannot outlive their lender. Bounds checks and
checked arithmetic stay in release builds. Blood's own docs say the ownership
checker has known gaps and that the language is early pre-alpha with no
backward compatibility; the Rust brick forbids `unsafe` similarly. Neither is
a proof of memory safety of the parser logic. The Blood parser is an
experiment and must not parse untrusted input as a security boundary yet.

**Development cost.** The full port took roughly 5,850 lines (including 2,231
entity entries generated into a table, the WPT runner and tests). The real
frictions met, all caught at compile time:
- matching an enum copies payloads; handlers take tokens by borrow and rebuild
  reprocessed tokens with clones;
- `priv fn` methods are file-local, so cross-file companion methods on
  `Builder` are `pub fn`;
- no `let mut`; `let` is mutable by default; `if x is .Some(v)` instead of
  `if let`;
- slices `s[a..b]` yield views; `.clone()` is required where an owned value is
  kept, and a `view_escapes` error is the usual result when it is forgotten;
- move parameters (`move b: Builder`) are needed to destructure and return the
  tree, while other methods take `mut b: Builder`;
- `Vec.pop()` fails with `NotFound` rather than returning `Option`, and `??`
  only works on `Option`-shaped enums;
- one real behavioral bug found by the suite was `index += utf8_step(b, index)`
  where `utf8_step` already returns the next absolute index; the fix was
  `index = utf8_step(b, index)`.

For a pre-alpha language the port is workable and diagnostics are good. The
port is larger than the Rust original because of explicit clones and because
the Rust brick shares modules we split into files for Blood.

## Limits of this experiment

- One machine, one run; no statistical treatment, no PGO, no `--lto` for
  Blood. The machine was heavily loaded (load average ~20), so absolute speeds
  are low and noisy; the interleaved ratios are more trustworthy than the
  absolute MB/s.
- No JavaScript engine: 14 `#script-on` WPT cases are skipped, same as the Rust
  brick test. The engine sink replay shows this is the only remaining
  conformance difference on the pinned WPT parser suite.
- The engine sink adapter replays the finished Blood test tree through
  `zip_dom::Document`'s `TreeSink`; it is not a live sink callback during the
  Blood parse.
- The parser outputs the WPT test tree, not the engine DOM; the engine
  integration and sink API replacement are not done.
- Frame/`selectedcontent`/template edge behavior is only as good as the WPT
  suite coverage; the suite is pinned to the brick's revision.
- `heap_delta` printed by the Blood driver comes from `std.perf.heap_bytes()`
  and is not comparable to Rust's zero (Rust driver does not report it).

## Second pass (2026-12-25): P99, allocations, fuzzing

Both drivers now have `stats` (mean, P99, allocations, heap delta in one
process), `fuzz` and `fuzzcase` modes, and `run.sh` runs them, prints stripped
binary sizes, and checks latency. Raw output is in `results/`. Machine load was
12 to 17 during this run, so absolute numbers are noisy and only the ratios and
the parity checks are trustworthy.

**Baseline fix found by fuzzing.** The paired Rust driver's Tree sink reported
`Namespace::Html` for every element and did not store the namespace of
`template` contents. Foreign-content breakout therefore never fired in the Rust
driver: on `<svg>/><ruby>` the Blood parser closes `svg` (the spec breakout list
contains `ruby`) and the old Rust sink nested `ruby` inside `svg`. The sink now
stores the element namespace, the template namespace and `is_contents`. This is
a bug of the experiment baseline, not of the brick. All numbers below are from
after the fix.

| Workload | Rust mean µs | Blood mean µs | Rust P99 µs | Blood P99 µs | Rust allocs | Blood allocs | Rust alloc bytes | Blood alloc bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| article | 1179.2 | 864.2 | 1620.7 | 1281.0 | 17,484 | 4,198 | 1,153,229 | 1,948,408 |
| adoption | 2681.7 | 1523.0 | 10701.4 | 2124.0 | 18,049 | 8,027 | 1,662,225 | 2,067,208 |
| table | 6806.3 | 3439.8 | 21139.0 | 3846.0 | 90,051 | 24,026 | 6,514,254 | 5,779,040 |
| nested | 2425.9 | 898.0 | 12278.8 | 1316.6 | 3,538 | 1,524 | 292,922 | 402,496 |
| corpus (200 pages) | 10.5 | 8.0 | 41.0 | 29.5 | 20,247 | 11,886 | 15,939,057 | 3,394,176 |

- Mean, P99 and allocations come from `stats` (201 samples per input, 1000 for the corpus). P99 is the 99th percentile of the per-input parse time.
- Allocation counters do not have identical meaning. Rust counts every `alloc`, `alloc_zeroed` and `realloc` call and the requested bytes. Blood reports `std.perf.heap_allocs()` and the `heap_bytes()` delta, which counts through the runtime heap. The Rust numbers are a counting `GlobalAlloc`.
- Peak RSS (KiB, Rust / Blood): article 3584 / 3760, adoption 3488 / 3808, table 8560 / 8592, nested 2592 / 2592, corpus 20848 / 5680.
- Compile: 5.52 s fresh Rust release build, 0.57 s `blood build`.
- Binary: 1,046,288 B Rust (720,344 stripped), 567,015 B Blood (567,047 stripped).
- Fuzzing: 3 seeds × 2,000 generated HTML inputs, same generator in both drivers; the dump hashes match on every seed (`results/fuzz.txt`). The first run with seed 7 found the baseline namespace bug above.
- Interop: **not measured yet**. The experiment still runs the two parsers in separate processes. A real C ABI measurement (Blood static library exported with `@export`, flat `(ptr, len)` input, output tree buffer, trap handling with `blood_last_trap_code`) is not done.

## Third pass (2026-12-26): C ABI interop

`blood/html/cabi.blood` exports two functions from a static library built with
`blood build html.cabi --emit staticlib`:

- `blood_html_parse(input, out) -> i64` parses one UTF-8 document and writes a
  binary event stream into the caller's buffer. It returns the bytes written,
  or minus the bytes it needs when the buffer is too small. No Blood pointer
  escapes to the host and the host owns the buffer, so there is no free-across-
  boundary contract.
- `blood_html_trap_probe(input) -> i64` divides by the input length, to prove
  the trap boundary.

`interop/` is a Rust host that links `libblood_html.a`, calls the function,
reads the event stream and replays every node through `zip_dom::Document`'s
`TreeSink` (the same sink the engine's `zip-wpt-blood-sink` adapter uses). It
compares its DOM dump with the direct Rust `html5lib-parser` parse on the same
sink, and times three phases: the Blood call (parse + stream), the replay only,
and the direct Rust parse into `zip_dom`. Machine load average 8 to 12. Raw
output: `interop/results/`.

Build: 0.34 s for the static library (1,089,120 B). The Rust host builds in
25.3 s (it links `zip-dom` and V8; same build with or without Blood).

| Workload | Blood call µs | Replay µs | Overhead vs Blood call | Blood total µs | Rust direct µs | Blood total / Rust |
|---|---:|---:|---:|---:|---:|---:|
| article | 1198.5 | 585.2 | 48.8 % | 1783.7 | 1422.5 | 1.25× |
| adoption | 1658.9 | 588.6 | 35.5 % | 2247.5 | 1862.6 | 1.21× |
| table | 4620.6 | 2556.2 | 55.3 % | 7176.8 | 5815.5 | 1.23× |
| nested | 787.4 | 75.2 | 9.6 % | 862.6 | 1569.7 | 0.55× |
| corpus (200 WPT pages) | 8.5 | 3.1 | 36.3 % | 11.6 | 8.2 | 1.41× |

- **Correctness.** 200/200 WPT DOM pages give identical `serialize_document`
  output between direct Rust parse and Blood + replay (395,695 input bytes,
  455,992 event bytes).
- **Trap boundary.** `trap_probe` on empty input returns the zero sentinel,
  `blood_last_trap_code()` is 2 and `blood_last_trap_msg()` names the trap
  and source line. The process stays alive and the next parse succeeds.
- **Copy and memory.** The event stream is 1.15× to 2.28× the input size. The
  input is copied once into a Blood `str`, the stream is written once into the
  caller buffer, and the Rust replay copies text and attributes into DOM
  strings. No reference to a Blood buffer survives the call.
- **Binary size added by linking.** +421,472 B (365,448 B stripped) on the
  58 MB host binary (which already carries `zip-dom` and V8). The static
  library itself is 1,089,120 B.
- **Glue.** 148 lines for the Blood export and event writer, 76 lines for the
  Rust C ABI wrapper and trap checks, 158 lines for the stream reader and
  `TreeSink` replay: 382 lines in total (under the 500-line gate).

**Gate result.** The interop overhead is 9.6 % to 55.3 % of the Blood call on
all five workloads, far above the 5 % gate. The total Blood path is slower than
the direct Rust parser into the same sink on 4 of 5 workloads (1.21× to 1.41×;
nested is 0.55×). The glue is under 500 lines. **Stop here:** the second pass
(the replay needed because a single C call cannot write into the Rust sink
directly) costs more than the budget. Replacing the Rust parser with this
Blood parser is not justified.

## Suggested next step

Keep the experiment isolated. A real replacement would next (1) port the
`TestTree`/sink adapter to the engine's DOM sink so the same parser code feeds
the engine, (2) re-run the WPT suite through that sink, and (3) keep profiling
on an idle machine if further speed or RAM work matters (the table workload is
still the largest memory gap).
