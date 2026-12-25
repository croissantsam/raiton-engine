# The brick chain plan

A brick is one part of the engine that one conformance suite can test to 100%.
`third-party/html5lib-parser` is the first brick. This page plans the next
bricks as a chain: each new brick is built on a brick that is already finished,
and each new brick carries its own suite and its own number.

## The rule for a valid link

A link in the chain is valid only when all four points hold:

1. Its suite tests it alone. No page, no layout, no window.
2. Its suite passes at 100% in the brick's own repository.
3. The brick below it is finished and frozen: it passes its suite and changes
   only to fix a bug that its suite covers.
4. It publishes on its own, and the brick above it pins a version.

A brick never depends on the engine. A brick may depend on another published
brick. That is the chain.

## The chain

| Link | Base | Suite | Measurable cases | Ready |
|---|---|---|---|---|
| `whatwg-url-parser` | none | WPT `url/` JSON | 1,376 cases: 987 + 284 + 87 + 18 | done |
| `dom-tree` | `html5lib-parser` | WPT html5lib `.dat` | 1,973 cases, 62 files | done, 0.1.3 published |
| `selector-matcher` | `html5lib-parser` + `dom-tree` | WPT `css/selectors/` | 402 files, subset to fix | blocked on a runner |
| `css-syntax` | none | `css-parsing-tests` JSON | not pinned | blocked on the suite |

## The candidate bricks, after the latest code

A review of the workspace, in the order the chain allows.

### 1. `dom-tree`: done

- The brick holds `src/document.rs`, `src/node.rs`, `src/sink.rs`,
  `src/parse.rs` and `src/ids.rs`.
- It owns `NodeId`, so it depends on no engine crate.
- Its only dependency is the published `html5lib-parser`.
- It runs the 1,973 html5lib cases over its own tree.
- `zip-dom` re-exports it and adds the XML entry points.

### 2. `selector-matcher`: close, blocked on a runner

- The split exists already: `zip-css/src/selector/` (parse 384 lines, simple
  434, matching 366) with the `ElementFacts` trait. `zip-css` reads no
  document.
- Suite: `css/selectors/*.html`, which are `testharness.js` tests with
  `querySelector` and `matches`.
- A native runner needs the test HTML parsed with `dom-tree` and a small V8
  runtime, as the parser brick does for its scripted cases. With the engine
  harness the numbers live in the engine, so it is not a brick.
- Needs `dom-tree` first: that is the chain rule.

### 3. `css-syntax`: the suite is missing

- WPT `css/css-syntax/*.html` tests the CSSOM through script, and `charset/`
  needs a network stack.
- The component-value cases are the JSON files of `css-parsing-tests`, which
  the pinned WPT checkout does not hold. A link needs that suite pinned first.

### Not bricks

- `encoding` and the `data:` URL processor: WPT tests the JavaScript API, not
  the byte decoder.
- `URLSearchParams`: the suite is `url/urlencoded-parser.any.js`, script only.
- `zip-base`: no suite.


## Link 1: the URL parser

- Repository `third-party/whatwg-url-parser`; the crate has the same name. It
  avoids `url-parser`, because crates.io treats that and the existing
  `url_parser` as one name. It is used by path from `zip-net`.
- It parses a URL with an optional base, resolves relative references, converts
  a domain to ASCII, encodes a component and applies the setters of the `URL`
  interface.
- Suite: `url/resources/urltestdata.json`, `setters_tests.json`, `toascii.json`
  and `percent-encoding.json`, run by `tests/tools/wpt-url`.
- Expectations: `tests/zip-expectations/wpt.url.expectations`.
- All four case files run: `urltestdata.json`, `setters_tests.json`,
  `toascii.json` and `percent-encoding.json`.
- Done: all 1,376 cases pass, the brick's own checks pass, and the crate is
  published.

## Link 2: the DOM tree

- Repository `third-party/dom-tree`; depends on the published `html5lib-parser`.
- It holds the arena document, its nodes and its `TreeSink`. Nothing else.
- Suite: the 1,973 html5lib `.dat` cases, written into this tree. A diff comes
  from the tree, because the parser below is frozen and green.
- Mutations stay out. They need a page, so they stay in the engine.
- Done: all 1,973 cases pass and `zip-dom` uses the brick by path.

## Link 3: the selector matcher

- Repository `third-party/selector-matcher`, over a tree trait it defines
  itself, so it depends on no tree.
- The test harness implements the trait with `dom-tree`, and parses the test
  HTML with `html5lib-parser`.
- Suite: `css/selectors/`, limited to the files that only need matching. The
  list lives in the brick's `AGENTS.md`.
- Blocker: these files are `testharness.js` tests. The brick needs a runner.
  - Option A: a native runner with V8 in the brick's repository.
  - Option B: the engine harness, with the brick behind `querySelector`. The
    numbers then live in the engine, not in the brick.
- Decide after links 1 and 2, with the data in hand.

## What cannot become a link

The ten measurable steps of `dom/` cannot become links. `Range`,
`compareDocumentPosition`, `iframe`, `style`, `getBoundingClientRect`, the
bindings and Shadow DOM need a page, a script realm and the engine. The rule is
short: a part that needs a page stays in the engine.

`html5lib-parser` passes its 1,973 cases, but its documentation still lists
missing parts of full HTML: the `select` insertion mode, the template mode for
table markup and the full named character reference table. It is finished for
its suite, not for all HTML. The freeze covers its suite.

## The rules of the chain

- A brick has one job and one spec area. Do not add a second concern.
- A brick owns its types, or writes through a trait the caller implements.
- A brick states its suite, its cases and its number in its own `AGENTS.md` and
  `README.md`. Those numbers never go in `docs/conformance/README.md`.
- A brick runs its own `fmt`, `clippy` and `test` in its own directory.
- The base is frozen at a version. When it must change, raise its version and
  run the suite of every link above it.
- The workspace uses a brick by path. One brick uses another by published
  version, because a path does not resolve in CI.
- A new link adds a repository, a submodule, a CI scope entry, a publication,
  a row in the layout table of the root `AGENTS.md` and a line in §4 of the
  charter.

## The order of work

1. The URL parser. It validates the whole process and depends on nothing.
2. The DOM tree. The first true chain: it sits on the frozen parser.
3. The decision on the selector runner.
4. The selector matcher, if the decision gives a clean runner.
5. Stop. The rest needs a page and stays in the engine.

## Status

- The plan is written.
- Link 1 is done: `third-party/whatwg-url-parser` is published (0.1.6), and
  all 1,376 cases pass. `zip-net` uses it by path.
- Link 2 is done: `third-party/dom-tree` is published (0.1.3), and `zip-dom`
  uses it by path.
- The selector matcher is blocked on its runner.
