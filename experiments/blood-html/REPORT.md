# Blood vs Rust for one isolated HTML parser

Date: 2026-12-25. Machine: Apple M4 (arm64), 16 GiB RAM, macOS, Apple clang
21.0.0, rustc 1.97.1. Blood 0.0.23 (release, early pre-alpha), installed with
the official installer to `~/.blood`. All numbers come from `run.sh` on this
machine; `results/run.txt` holds the raw output.

## What was compared

- **Blood**: `blood/html/parser.blood` + `blood/html/main.blood`, a prototype
  parser written for this experiment (~1,000 lines parser, ~250 lines driver,
  ~150 lines tests).
- **Rust**: `rust-baseline/src/main.rs`, a small driver over the
  `html5lib-parser` brick (7,977 lines of engine code, 1,959/1,973 WPT
  tree-construction cases passing). Same CLI, same workload text, and a tree
  with the same logical shape (arena nodes, interned names, owned text and
  attribute values, one `Vec` of children per node).

This is **not** an equal-work comparison. The Blood prototype is a simplified
parser: it does not decode character references, has no SVG/MathML, templates,
adoption agency, `select`, foster parenting, fragments or scripting. The Rust
side is a conformant parser. The numbers below say what the Blood toolchain
and an ownership-checked prototype give on this component; they do not say
Blood is a faster HTML parser.

## Results

| Measure | Blood prototype | Rust + html5lib-parser |
|---|---:|---:|
| Fresh release compile (parser + driver) | 1.33 s (warm compiler cache; 0.28–1.33 s across runs; std ships precompiled) | 3.95 s (fresh `cargo build --release`, LTO thin, brick + driver) |
| Binary size | 302,263 B | 1,010,528 B |
| Source for the component | 1,397 lines | 494 lines driver + 7,977 lines brick (already written) |
| Speed: article (69 KiB) | 213 MB/s | 92 MB/s |
| Speed: adoption agency (64 KiB) | 108 MB/s | 62 MB/s |
| Speed: table (327 KiB) | 155 MB/s | 87 MB/s |
| Speed: nested, depth 500 (16 KiB) | 22 MB/s | 20 MB/s |
| Speed: 200 WPT DOM pages (396 KiB) | 776 MB/s | 322 MB/s |
| Peak RSS: article | 3.3 MiB | 3.6 MiB |
| Peak RSS: adoption | 3.4 MiB | 3.5 MiB |
| Peak RSS: table | 11.7 MiB | 8.6 MiB |
| Peak RSS: nested | 2.4 MiB | 2.6 MiB |
| Peak RSS: 200 WPT pages | 4.8 MiB | 20.9 MiB |

Speed is the best pass of 2 s per workload on one thread, release builds. Peak
RSS is `/usr/bin/time -l` for a process that parses the workload once and keeps
the tree. The node counts agree on article/table/nested/adoption (8,010 /
42,006 / 1,505 / 10,005 nodes); on the 200-page corpus the Blood tree has 5,594
nodes against 5,514, because the simplified rules diverge on odd markup.

Dump comparison: `samples/basic.html` and `samples/implied.html` produce the
identical element tree in both parsers.

## Analysis per criterion

**Native performance.** The Blood prototype is 1.1–2.4× faster than the
conformant Rust parser in this harness, as expected from doing less work per
tag and from zero-copy token slices. It shows Blood's native code generation
reaches the same class as Rust, not that it beats a full HTML5 tree builder.
The Blood release build keeps overflow checks (the Rust baseline does not).

**RAM.** Similar on small trees, lower on the corpus (4.8 vs 20.9 MiB), higher
on the table workload (11.7 vs 8.6 MiB). The table difference comes from the
tree: Blood's per-node `Vec` children and inline-or-heap strings fragment the
allocator, while the baseline's `String`/`HashMap` layout packs differently.
Both parse into the same logical node count. No garbage collector and no
reference counting means no GC pauses and no hidden RC traffic; ownership of
text and names is explicit (`.clone()` where a copy happens, `move` where it
does not).

**Compile time.** Blood's incremental workflow is fast: `blood test` and
`blood build` finish in about a second on this component, and `blood check`
gave precise, one-error-at-a-time diagnostics (use `--all-errors` to see more).
The std library is precompiled in the toolchain, so the 1.33 s covers only the
experiment code. Rust's 3.95 s covers the 8k-line brick plus the driver from a
clean target directory.

**Binary size.** 302 KB vs 1.01 MB. Blood links a compact runtime and no
generic monomorphized std; the Rust binary carries the standard library and the
LTO-linked brick. Both include only what the program uses; the Blood `std-store`
stays in `~/.blood`.

**Memory safety.** The parser is plain safe Blood: no `unsafe`, no FFI, no raw
pointers. Ownership, `mut` and `move` are checked at compile time with no
lifetime annotations, and views cannot outlive their lender. Bounds checks and
checked arithmetic stay in release builds; integer conversions wrap silently
(`to_u32`), which is a trap to remember. Blood's own docs say the ownership
checker has known gaps and that the language is early pre-alpha with no
backward compatibility; the Rust brick forbids `unsafe` similarly. Neither is
a proof of memory safety of the parser logic; the Blood prototype is not a
security boundary and must not parse untrusted input as written.

**Development cost.** The prototype took 1,397 lines including a driver that
regenerates the workloads. The main frictions met, all real and all caught at
compile time:
- matching an enum copies payloads, so builder entry points take `move tok` to
  keep owned text and attribute vectors without extra clones;
- no `if let`, use `if x is .Some(v)`; `if let ... = ... else` only for let-else;
- no `let mut`; `.to_owned()` is only for views, owned `str` uses `.clone()`;
  slices `s[a..b]` already yield owned `str` in an owning slot;
- services used by a function must be declared in its `needs` row and
  propagated to callers; the compiler names the exact function and adds a hint;
- literals need one typed anchor in comparisons (`let i: u64 = 0`).

Initial compile: 14 rejected definitions in three check passes, then 8 tests
passing after two behavior fixes (implied head/body with raw text). That is
moderate friction for a pre-alpha language and good diagnostics. Writing the
same prototype in Rust would take a similar number of lines; the difference is
that Rust already has a conformant parser here.

## Limits of this experiment

- Not the same work: see the feature list in `README.md`. A fair speed
  comparison needs the Blood prototype to handle the same HTML5 subset (or the
  Rust side to call a tokenizer only).
- One machine, one run; no statistical treatment, no PGO, no `--lto` for Blood.
- Tree node size was not measured directly; peak RSS includes runtime and
  allocator overhead.
- No WPT conformance run for the Blood parser; the brick's suite lives in the
  brick's repository.
- `heap_delta` printed by the Blood driver comes from `std.perf.heap_bytes()`
  and its exact semantics are not documented here; the report relies on OS peak
  RSS instead.

## Suggested next step

Keep the experiment isolated. If the speed and size numbers justify more, the
next useful step is a tokenizer-only comparison (same tokens, same input) or a
Blood port of the brick's WPT tree-construction dumps for the supported subset,
so the two sides do the same work.
