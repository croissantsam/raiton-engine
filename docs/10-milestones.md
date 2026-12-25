# 21. Development Milestones

Last updated: 2026-12-18 (based on conformance run at pin `3d7a5a5`, 37.2% WPT pass)

Zip is in development. A missing feature, a skipped case or a failing case is
work in progress, not technical debt. The counts below come from
[`conformance/README.md`](conformance/README.md), which is the record.

---

### M0 — Foundation ✅ **COMPLETE**

- Workspace, core types, arenas, interned strings, units (`zip-base`)
- Public embedding API (`zip-engine`)
- C ABI (`zip-ffi`) + smoke test
- CLI headless browser (`zip-cli`)
- Test infrastructure: conformance checker, WPT runners (html5lib, harness, url, validator, reftest)
- CI with sccache, clippy, fmt, conformance checks

---

### M1 — HTML and DOM 🟢 **LARGELY COMPLETE** (gaps remain)

| Component | Status | Evidence |
|---|---|---|
| HTML tokenizer | ✅ | `third-party/html5lib-parser` — all html5lib tree construction `.dat` cases pass |
| Tree builder (active formatting, adoption agency, tables, foreign content, fragments) | ✅ | Same brick, all cases pass |
| DOM (arena tree, TreeSink) | ✅ | `third-party/dom-tree` — tested by html5lib cases |
| URL parser (WHATWG, relative resolution) | ✅ | `third-party/whatwg-url-parser` — all `url/` JSON cases pass |
| HTML byte decoder | ✅ | `zip-net` |
| HTML parser integration | 🟡 | 3,759/8,949 html/ pass (5,190 remaining) |
| DOM Parsing API | 🟡 | 85/96 pass (11 remaining) |
| Navigation API | 🟡 | 277/494 pass (217 remaining) |
| Shadow DOM | 🟡 | 71/396 pass (325 remaining) — flattened tree missing |

**Gaps**: html/ outside parser (5,190 files), Shadow DOM flattened tree, Navigation API, custom elements, editing APIs.

---

### M2 — CSS and Layout 🟢 **LARGELY COMPLETE FOR BASICS**

| Component | Status | Evidence |
|---|---|---|
| CSS tokenizer & parser | ✅ | `zip-css` |
| Selector matcher | ✅ | `zip-css` — but `:has()`, `:host`, `:scope`, lone surrogate in selector missing |
| Cascade & computed styles (56 properties) | ✅ | `zip-style` — shorthands expanded (margin, padding, background, border, border-radius, text) |
| Block layout | ✅ | `zip-layout` — block boxes in Ahem metrics |
| Inline text layout | ✅ | `zip-layout` — inline text in Ahem metrics |
| Margins, padding, borders, position, overflow | ✅ | `zip-layout` |
| **Flexbox** | 🟡 | Laid out and painted; tested by `css/` reftests |
| **Grid** | 🟡 | Laid out and painted; tested by `css/` reftests |
| CSS animations/transitions | ❌ | Not implemented — reftest skip if waits for animationend/transitionend |
| Value parsing | 🟡 | Partial — colors, lengths, border/background parts, text properties only |

**css/ testharness**: 896 pass, 7,171 fail, 112 skip, 235 not run (7,518 remaining)

---

### M3 — JavaScript 🟢 **LARGELY COMPLETE** (page scripts run)

| Component | Status | Evidence |
|---|---|---|
| V8 integration | ✅ | `zip-js` — `Page::run_script`, `Page::open_script_realm`, `ScriptOutcome` |
| DOM bindings | ✅ | `Event`, `CustomEvent`, `EventTarget` with `dispatchEvent` over ancestors + `document` |
| Browser APIs | ✅ | `fetch`, `XMLHttpRequest`, `URL`, `document.cookie`, `iframe` documents, `TextEncoder`/`TextDecoder` |
| Network hook | ✅ | `Page::set_network` connects to `HttpNetwork` |
| **WASM** | 🟢 | 255 pass, 36 fail, 32 skip (68 remaining) |
| **WebAudio** | 🟢 | 300 pass, 0 fail, 1 skip (1 remaining!) |
| Navigation runs page scripts | ❌ | Navigation is synchronous, only `about:blank` and `data:` URLs — network nav arrives with M4 |
| Many browser APIs | ❌ | Missing: workers, service workers, WebRTC, WebGL, WebXR, etc. |

**dom/**: 568 pass, 114 fail, 10 skip (124 remaining)
**wasm/**: 255 pass, 36 fail, 32 skip (68 remaining)
**webaudio/**: 300 pass, 0 fail, 1 skip (1 remaining)

---

### M4 — Networking 🟡 **HTTP STACK AND NAVIGATION DONE**

| Component | Status | Evidence |
|---|---|---|
| HTTP/1.1 client | ✅ | `zip-net` |
| Cookie jar | ✅ | `zip-net` — 22/82 pass (60 remaining) |
| HTTP cache | ✅ | `zip-net` |
| URL/data: navigation | ✅ | Synchronous, works |
| **Network navigation** | ✅ | `Engine::navigate` fetches `http:`/`https:` on a worker thread and reports events through `next_event`; `Page::reload` fetches synchronously |
| TLS | ✅ | `zip-net` with `rustls` and the Mozilla root store |
| Resource loading (images, fonts, etc.) | 🟡 | Linked stylesheets are inlined and images are prefetched through the engine network; frames and external scripts have network loaders. Fonts still use Ahem metrics and `link` sheets cover only the network part; `@import` and responsive `media` are not applied |

**fetch/**: 28 pass, 37 fail, 213 skip (250 remaining)
**xhr/**: 159 pass, 79 fail, 7 skip (86 remaining)

---

### M5 — Advanced Layout & Resources 🟡 **PARTIAL (SVG SURPRISINGLY GOOD)**

| Component | Status | Evidence |
|---|---|---|
| **SVG** | 🟢 | 837 pass, 2 fail, 748 skip (750 remaining) — geometry, text metrics, SMIL animation, images, rendering styles |
| **MathML** | 🔴 | 212 pass, 276 fail, 12 skip (288 remaining) |
| **Images** | 🟡 | Recent: image decoding, painting, rasterization modules added |
| **Fonts** | 🟡 | Recent: font rasterization module added; text shaping not implemented |
| **Text shaping** | ❌ | Not implemented — Ahem metrics only |
| **Flexbox** | 🟡 | Laid out and painted; subgrid and fragmentation missing |
| **Grid** | 🟡 | Laid out and painted; subgrid, named lines and fragmentation missing |

---

### M6 — Rendering 🟡 **FIRST PAINT SLICE STARTED**

| Component | Status | Evidence |
|---|---|---|
| Display list / canvas | ✅ | `zip-paint` — canvas + painter for layout boxes |
| First paint slice | 🟢 | Block boxes + Ahem text painted via `zip-ffi` pixel call |
| CSS reftests | 🟡 | 10,084 pass, 13,597 fail, 2,919 skip (16,516 remaining) |
| Reftest runner | ✅ | `zip-wpt-reftest` — renders both pages, compares pixels, `--chromium` for reference |
| Metal backend | ❌ | Not started |
| Compositing | ❌ | Not started |

---

### M7 — Native Shell 🟢 **EXISTS**

| Component | Status | Evidence |
|---|---|---|
| SwiftUI macOS app | ✅ | `zip-shell/` — one window, calls `zip-ffi` pixel call |
| FFI integration | ✅ | Consumes `zip-ffi` only |
| Window lifecycle | 🟡 | One window opens with a tab strip: new, select and close tabs over the pages of one context. No back/forward, reload or page input yet |

---

### M8 — Performance & Memory 🔴 **NOT STARTED**

- Benchmarking
- CPU optimization
- Memory optimization
- Cache tuning
- Incremental computation
- Resource lifecycle improvements

---

---

## Definition of Done (unchanged)

A feature is complete when:

1. Its behavior is implemented correctly.
2. The suite case that covers the behavior failed before the change and passes after it, or the gap is recorded in `docs/conformance/README.md`.
3. Its module boundaries remain clear.
4. Its public interfaces are understandable.
5. Engine and shell responsibilities remain separate.
6. Relevant WPT cases pass when browser behavior is affected.
7. Clippy passes for affected crates.
8. No unnecessary allocations or copies were introduced.
9. Performance and memory impact have been evaluated when relevant.
10. Documentation is updated when architecture changes.
11. No unrelated code has been modified unnecessarily.

A brick in `third-party/` meets the same list in its own repository, with its own suite (§4). A parser change is made in the brick, never in a copy of its code in an engine crate.

---

## Summary: Where We Are

| Milestone | Overall | Key Next Steps |
|---|---|---|
| **M0** Foundation | ✅ | — |
| **M1** HTML/DOM | 🟢 85% | Shadow DOM slots, Navigation API, html/ gaps |
| **M2** CSS/Layout | 🟢 75% | Flexbox/Grid, animations, value parsing |
| **M3** JavaScript | 🟢 80% | Network navigation, missing browser APIs |
| **M4** Networking | 🟡 60% | Connect navigation to `HttpNetwork`, TLS |
| **M5** Adv Layout/Resources | 🟡 40% | Flexbox/Grid, text shaping, MathML |
| **M6** Rendering | 🟡 35% | Metal backend, compositing, reftest gaps |
| **M7** Native Shell | 🟢 50% | Tabs, browser UI |
| **M8** Perf/Memory | 🔴 0% | Benchmarks, optimization |

**Overall WPT pass rate: 37.2%** (24,126 / 64,819 test files)

The engine runs page scripts, parses HTML/CSS, lays out blocks and inline text, paints to a canvas, and has a working SVG implementation. The critical path to a browsable engine is: **M4 network navigation → M2 Flexbox/Grid → M6 Metal backend → M7 tabs/UI**.