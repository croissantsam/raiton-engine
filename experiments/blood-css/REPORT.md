# Blood vs Rust for the CSS tokenizer and stylesheet parser

Date: 2026-12-25. Machine: Apple M4 (arm64), 16 GiB RAM, macOS, Apple clang,
rustc 1.97.1. Blood 0.0.23 (release, early pre-alpha), `~/.blood`. Machine load
average was 11 to 17 during the measured run, so absolute speed is noisy; the
ratios and the parity checks are the meaningful part. Raw output is in
`results/`.

## Scope

| In the port | Not in the port |
|---|---|
| `zip-css` tokenizer (CSS Syntax Level 3 section 4: comments, strings, `url()`, bad url, numbers, percentages, dimensions, hashes, at-keywords, escapes, CDO/CDC), `decode_escapes` | Selector parsing (`parse_selector_list*`, `An+B`, attribute selectors, `:has()`): a next step |
| `parse_stylesheet`: qualified rules with declaration lists, raw at-rules with prelude and block, `MAX_NESTING_DEPTH` error | Selector matching, cascade, style computation (`zip-style`) |
| `parse_declarations`: `property: value`, `!important`, custom properties, malformed-segment recovery | WPT CSSOM tests (they need a DOM, a JS engine and a browser runner) |

The Rust side is `rust-baseline/src/main.rs` calling the engine's `zip-css`
crate. The Blood side is `blood/css/{token,tokenizer,parser,main}.blood`. The
dump format and CLI contract are in `FORMAT.md`. Both drivers keep the same
logical shape: tokens are offsets into the source text, and parsed items keep
source ranges (no copied text per rule or declaration).

## Conformance and parity

- Blood unit tests: 18 passed, 0 failed (11 tokenizer tests, 7 parser tests).
- `samples/basic.css`: `tokens`, `sheet`, `declarations` and `dump` output are
  byte-identical to the Rust baseline.
- Corpus: the first 200 non-empty `<style>` blocks from the pinned WPT tree
  (`tests/wpt`, 200 files, 63,765 bytes of CSS, extractor in `run.sh`):
  **200 / 200 sheet dumps identical, 200 / 200 token dumps identical**
  (`results/corpus-parity.txt`). The checksums in `speed`/`stats` match for all
  four workloads.
- Fuzzing: 3 seeds × 2,000 generated CSS inputs, same generator and hash in
  both drivers; every seed matches (`results/fuzz.txt`).

## Results

| Measure | Blood | Rust + `zip-css` |
|---|---:|---:|
| Fresh release compile | 0.56 s (`blood build`, std precompiled) | 5.59 s (fresh `cargo build --release`, LTO thin, crate + driver) |
| Binary size | 318,566 B (318,598 B stripped) | 524,480 B (453,592 B stripped) |
| Source for the component | 1,328 lines parser (token + tokenizer + parser); 2,284 lines with driver and tests | 1,270 lines in `zip-css` parser/token/tokenizer modules; 612-line driver |
| Speed: sheet (24 KiB) | 188.5 MB/s | 236.0 MB/s (1.25× Blood) |
| Speed: selectors (50 KiB) | 178.0 MB/s | 206.2 MB/s (1.16× Blood) |
| Speed: declarations (56 KiB) | 111.4 MB/s | 180.0 MB/s (1.62× Blood) |
| Speed: WPT corpus (200 blocks) | 141.3 MB/s | 155.3 MB/s (1.10× Blood) |

| Workload | Rust mean µs | Blood mean µs | Rust P99 µs | Blood P99 µs | Rust allocs | Blood allocs | Rust alloc bytes | Blood alloc bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| sheet | 125.9 | 162.0 | 236.1 | 294.3 | 750 | 447 | 581,533 | 870,936 |
| selectors | 264.2 | 387.0 | 392.1 | 936.3 | 1,272 | 522 | 1,157,652 | 1,721,904 |
| declarations | 703.1 | 816.2 | 3,540.0 | 1,904.8 | 2,426 | 25 | 1,228,357 | 1,901,480 |
| corpus | 3.6 | 3.5 | 58.2 | 64.0 | 3,277 | 1,902 | 932,408 | 1,348,024 |

`latency` mode (separate process, no counters): sheet 128.1/232.0 µs Rust vs
160.3/274.8 µs Blood; selectors 273.8/503.3 vs 341.5/531.8; declarations
410.8/704.3 vs 518.1/856.9; corpus 2.67/41.2 vs 2.86/51.8 (mean/P99 µs).

Peak RSS (KiB, Rust / Blood): sheet 2592 / 2528, selectors 3184 / 3072,
declarations 3104 / 2992, corpus 2704 / 2608.

Method: mean, P99 and allocations from `stats` (201 samples per input, 1000 for
the corpus), speed from the best 2 s pass, RSS from `/usr/bin/time -l`. Rust
allocation counts come from a counting `GlobalAlloc` (every `alloc`,
`alloc_zeroed`, `realloc` call and requested bytes). Blood reports
`std.perf.heap_allocs()` and the `heap_bytes()` delta through the runtime heap;
the counters do not have identical meaning, and on `declarations` Blood reports
25 allocation calls for 1.9 MB, which the runtime counter clearly does not
itemise the way the Rust allocator does.

## Analysis per criterion

- **Mean and P99 runtime.** Blood is 10 % to 62 % slower than the Rust crate
  on the three synthetic workloads and within 10 % on the WPT corpus. The
  likely causes are the same ones the HTML experiment met: more copies of
  strings and `Vec` growth on hot paths, and overflow/bounds checks that stay
  on in Blood release builds. The stylesheet-shaped inputs are closer than the
  declaration-heavy one, where the per-declaration work dominates.
- **RAM.** Peak RSS is 1 % to 4 % lower for Blood on every workload. The
  parser stores offsets, not copies, so live heap is small in both.
- **Allocations.** Blood makes fewer allocation calls on every workload; it
  asks for more bytes per call on some of them. No garbage collector and no
  reference counting on either side.
- **Binary size.** 318 KB vs 524 KB (and 318 KB vs 454 KB stripped).
- **Compile time.** 0.56 s vs 5.59 s for a fresh release build; Blood's std is
  precompiled and the component is 1.3k lines.
- **WPT / conformance.** No WPT runner for CSSOM was used; the measured
  conformance is parity with `zip-css` on its own unit tests (port), a manual
  sample and 200 real WPT style blocks, plus 6,000 fuzz inputs. Selector
  parsing is not ported.
- **Fuzzing.** 6,000 inputs, zero traps, zero panics, identical dump hashes.
  The first run trapped once on a UTF-8 slice boundary in the driver's dump
  escaper (`escape_field`), fixed; later runs are clean. Blood release builds
  keep bounds checks, overflow checks and UTF-8 boundary checks. The fuzzer is
  a fragment generator, not a coverage-guided fuzzer.
- **Interoperability cost.** Not measured in this pass. The experiment runs
  both drivers as separate processes, so there is no C ABI glue, no tree
  hand-off between Blood and the engine, and no trap boundary in a Rust host.
  That measurement is the same open item as in `experiments/blood-html`.

## Limits

- One machine under load; no statistical treatment, no PGO, no `--lto` for
  Blood.
- Blood is early pre-alpha (0.0.23); syntax and std already changed during
  this port (`let mut` removed, `fails`/`?` rules). The port pins the version.
- Selector parsing, matching and CSSOM serialization are out of scope here.
- No WPT CSS test runner: CSS Syntax WPT tests run in a browser through
  `CSSStyleSheet.replaceSync`, which this experiment does not have.
- Do not use the Blood parser on untrusted input as a security boundary yet.
