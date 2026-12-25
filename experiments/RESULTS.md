# Blood HTML and CSS parser experiments — criteria summary

Date: 2026-12-25. Machine: Apple M4, 16 GiB, macOS, Blood 0.0.23, rustc 1.97.1.
Both runs had machine load average 11 to 17, so absolute speed is noisy. Raw
data: `blood-html/results/` and `blood-css/results/`. Reports:
`blood-html/REPORT.md` and `blood-css/REPORT.md`.

| Criterion | HTML (Blood vs Rust `html5lib-parser`) | CSS (Blood vs Rust `zip-css`) | Gate | Result |
|---|---|---|---|---|
| Mean runtime | Blood faster on all 5 workloads (0.73× Rust on article, 0.51× nested, 0.76× corpus) | Blood slower on 3 of 4 (1.25× sheet, 1.16× selectors, 1.62× declarations, 0.91× corpus) | Blood ≤ 1.0× Rust | HTML pass, CSS fail |
| P99 runtime | Lower on all 5 workloads (0.79× to 0.31×) in `stats`; one noisy `latency` article run was 4.6× higher | 1.25× sheet, 2.4× selectors, 0.54× declarations, 1.10× corpus | Blood ≤ 1.2× Rust | HTML pass, CSS fail |
| RAM (peak RSS) | +0 % to +9 % on 4 workloads, 0.27× on the 200-page corpus | 1 % to 4 % lower on all workloads | ≤ 1.2× Rust | pass |
| Allocations | Fewer calls on all 5 workloads; more bytes per call on 3 of 5 | Fewer calls on all 4 workloads; more bytes per call | count not > 1.2× Rust | pass (counter semantics differ) |
| Binary size | 567 KB vs 1,046 KB (stripped 567 KB vs 720 KB) | 319 KB vs 524 KB (stripped 319 KB vs 454 KB) | ≤ Rust | pass |
| Compile time | 0.57 s vs 5.52 s fresh release | 0.56 s vs 5.59 s fresh release | ≤ 1 s | pass |
| Conformance | 1,959/1,959 non-script WPT tree-construction cases, engine DOM sink replay 0 gap, 14 `#script-on` skipped (no JS engine) | 0/0 compared to `zip-css` on its own tests, a sample and 200 WPT `<style>` blocks; 18 Blood tests; no CSSOM WPT runner, selector parsing not ported | 0 gap on pinned suite | HTML pass, CSS partial |
| Fuzzing | 3 × 2,000 inputs, identical dumps, 0 traps. Found a namespace bug in the paired Rust baseline (not in the brick), fixed | 3 × 2,000 inputs, identical dumps, 0 traps after a driver UTF-8 slice fix | 0 trap/divergence | pass (fragment fuzzer, no coverage guidance) |
| Interop cost | Measured (C ABI static library + Rust host replaying into `zip_dom` TreeSink): 200/200 WPT DOM dumps identical; trap code reported and host survives; glue 382 lines (< 500); binary +421 KB (+365 KB stripped); replay overhead 9.6 % to 55.3 % of the Blood call; Blood total 1.21× to 1.41× slower than direct Rust on 4 of 5 workloads (0.55× on nested) | Not measured (a `zip-style` replay needs a different data contract; the HTML gate already fails) | overhead < 5 %, glue < 500 lines | glue pass, overhead fail |

## Decision

- **HTML**: the interop gate fails. Replaying the Blood event stream into the
  engine DOM sink adds 9.6 % to 55.3 % of the Blood parse time, and the total
  Blood path is slower than direct `html5lib-parser` into the same sink on 4 of
  5 workloads. Stop the replacement idea here; keep the experiment isolated as
  the reference measurement.
- **CSS**: slower than `zip-css` on the stylesheet-shaped inputs, and selector
  parsing and WPT CSSOM conformance are not done. Keep it as an isolated
  experiment; do not replace `zip-css`.
- Both experiments remain outside the engine workspace and CI. The engine still
  has no dependency on Blood.
