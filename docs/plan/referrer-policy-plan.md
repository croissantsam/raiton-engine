# The referrer-policy work plan

This plan brings the `referrer-policy/` area from its recorded baseline to a
real score, one behavior at a time, driven by its WPT cases. The test rules
stay in §16 ([`07-testing.md`](../07-testing.md)): the suite is the test, no
upstream case changes, and every count comes from a run. The engine boundary
stays in [`03-architecture.md`](../03-architecture.md): referrer policy is engine
and realm state, the shell sees nothing new, and no `zip-ffi` surface is
needed.

## Where referrer-policy stands

Taken from the record and the tree at pin
`3d7a5a5ccb0373abe7072dab20be08072ac99753` on 2026-12-16:

- `referrer-policy/` holds 1,483 in-scope test files: **0 pass, 1,479 fail,
  4 skip** in the record, and 3.2 % of the remaining WPT files.
- The runner entry already exists: `zip-wpt-harness referrer-policy` runs the
  area in the harness loop, and `wpt.referrer-policy.expectations` records
  every non-passing file. The expectation file carries 8 `skip` lines, but 4
  of them are support files under `resources/` outside the record's scope; the
  4 in-scope skips are three `.sub.html`/`.sub.https.html` files and
  `css-integration/svg/filter-no-referrer.html`.
- The baseline is stale. It records all 324 `4K*` files as failures with
  `0 tests`, but a filtered run today shows
  `4K/gen/top.http-rp/no-referrer-when-downgrade/` at 4 of 9 files and 36 of
  70 tests passing. Probes of `gen/top.meta/origin-when-crossorigin/worker-classic.http.html`
  and `generic/inheritance/iframe-inheritance-srcdoc.html` also pass whole. A
  fresh baseline is phase 0, before any behavior work.
- The harness already has the pieces the area needs: static files with
  `.headers` sidecars, `{{...}}` substitutions in `.sub.` resources, a Python
  handler subset with the WPT stash, subdomain hosts (`www1.web-platform.test`)
  mapped to loopback, a frame loader that fetches a frame over the page
  network, and a runner that reads the `Referrer-Policy` response header of a
  test document and sets `document.__zipReferrerPolicy` in its realm.

The tree in scope, at this pin:

| Files | Part | What it covers |
|---:|---|---|
| 1,087 | `gen/` | generated `common/security-features` cases: `top.http-rp` (117), `top.meta` (169), `iframe.http-rp` (108), `iframe.meta` (156), `srcdoc.meta` (144), `srcdoc-inherit.http-rp` (108), `srcdoc-inherit.meta` (156), `req.attr` (56), `req.rel-noref` (1), `worker-classic.http-rp` (36), `worker-module.http-rp` (36) |
| 324 | `4K/`, `4K+1/`, `4K-1/` | the same generator with a history URL near the 4096-byte referrer limit (108 files each) |
| 43 | `generic/` | inheritance into frames/workers (12), subresource messaging (9), meta/header/refresh/sandbox/DOM-parser cases |
| 29 | `css-integration/` | images, fonts, child CSS, SVG resources referenced from CSS, stylesheets and presentation attributes |

The generated cases use 13 subresource types (`worker-module`, `worker-classic`,
`xhr`, `fetch`, `a-tag`, `script-tag`, `img-tag`, `iframe-tag`,
`sharedworker-classic`, `svg-a-tag`, `mathml-a-tag`, `sharedworker-module`,
`script-tag-dynamic-import`), 4 source-context types (`srcdoc`, `iframe`,
`worker-classic`, `worker-module`), 4 delivery types (`meta`, `http-rp`,
`attr`, `rel-noref`) and 3 expectations (`stripped-referrer`, `origin`,
`omitted`). One generated file declares up to 12 scenarios, each one a
`promise_test` that sends one subresource and compares two values:
`document.referrer` (category 1: navigation-like loads) or the `Referer`
header seen by the server (category 2: fetch-like loads).

What the engine already has:

- `zip-net/src/http.rs`: the `ReferrerPolicy` enum with its parser, the URL
  stripping rules, `referrer_for`, `apply_referrer`, redirect handling that
  replaces the policy from a redirect `Referrer-Policy` response header, and
  the `Client::send_referring*` entry points.
- `zip-engine/src/net.rs`: passes `request.referrer` and
  `request.referrer_policy` to the client.
- `zip-js`: `fetch` and `XMLHttpRequest` reach `__zipFetchStart` with a
  referrer and a policy; `net.js` reads `document.__zipReferrerPolicy`;
  `connection/` updates the document policy when a connected
  `<meta name=referrer>` is inserted; `reflect_table.rs` and
  `svg/elements/` reflect `referrerPolicy` on `a`, `area`, `img`, `iframe`,
  `link`, `script` and the SVG elements; `frame/` records
  `document.__zipReferrer` when a frame document is built, and
  `document.referrer` reads it.

What the probes show is missing:

- **`document.referrer` is not the computed referrer.** `frame/` writes the
  parent's full `location.href` into `__zipReferrer` for every loaded frame.
  A `no-referrer` navigation still reads the full source URL, and an `origin`
  policy reads a full URL instead of the origin. Probes:
  `gen/top.http-rp/no-referrer/a-tag.http.html` (expects omitted, reads the
  full URL), `gen/top.meta/origin-when-crossorigin/a-tag.http.html` (expects
  origin, reads the full URL), `gen/req.attr/same-origin/a-tag.http.html`,
  `gen/req.rel-noref/no-referrer/a-tag.http.html`.
- **Document policy state is incomplete.** Meta insertion sets the policy, but
  removal and replacement do not restore the previous policy, and a meta
  outside the head is not ignored. Probes:
  `generic/first-meta-changed-after-second-added.http.html`,
  `generic/meta-referrer-removed-1.http.html` and `-2`,
  `generic/meta-referrer-outofhead-fetch.http.html`,
  `generic/meta-referrer-domparser.html`.
- **Only fetch-like requests carry referrer policy.** Navigation (a, area,
  form, iframe, svg/mathml a), scripts, images, links and workers do not
  apply the document policy, the element `referrerpolicy`, `rel=noreferrer`
  or the source-context inheritance. Probes: `top.http-rp/origin/fetch.http.html`
  passes 8 of 12 and fails the redirected scenarios; an `iframe-tag` probe
  fails with `TypeError: Failed to construct 'URL': Invalid URL` then waits
  for messages that never come; `srcdoc.meta` and `iframe.http-rp` probes
  read the full source URL; `gen/req.attr` ignores the element attribute.
- **Source contexts are not carried.** `gen/iframe.*`, `gen/srcdoc.*`,
  `gen/srcdoc-inherit.*` time out for most tests (1,734 + 947 + 1,734 tests
  in the stale baseline) and the `generic/inheritance/*` probes fail on
  `document.referrer` or on fetch headers (`expected (undefined) undefined but
  got (string) ""`), or wait for a popup.
- **Shared page APIs used by the cases are missing.** Image reports fail in
  `canvas`/`getImageData` with `TypeError: the argument is not a finite
  number` (`img-tag`, `generic/multiple-headers.html`,
  `generic/subresource-test/image-decoding.html`, `link-rel-prefetch`). All
  29 `css-integration/` files fail in `waitForReport` with
  `step_wait_func Reached unreachable code`: the CSS-referenced resources
  never reach the server. `generic/subresource-test/xhr-messaging.html`,
  `fetch-messaging.html` and `worker-messaging.html` miss the `host` request
  header in the Python handler's view (`expected property "host" missing`).

## Decisions, before any code

1. **Keep one referrer-policy implementation, in `zip-net`.** The enum, the
   parser, URL stripping, the origin-only/downgrade rules and any 4096-byte
   truncation stay in `zip-net`. `zip-js` owns only the document state, the
   element overrides and the delivery timing, and hands the document URL, the
   chosen policy and the target URL to the engine over the existing `Request`
   fields. No second copy of the strip algorithm in JavaScript.

2. **`document.referrer` is recorded per document from the request that
   loaded it.** When a document starts, the host computes the referrer with
   the loading document's policy and element override and stores that computed
   value on the new document. `frame/` stops copying `location.href` into
   `__zipReferrer`. The same computed referrer goes on the wire, so
   `document.referrer` and `Referer` agree, which is what `checkResult`
   asserts.

3. **A small document policy state machine in `zip-js`.** One helper answers
   the policy for a request: element `referrerpolicy` (when a valid value) >
   `rel=noreferrer` (empty referrer) > the document policy from the last
   recognized `<meta name=referrer>` in the head, else the response
   `Referrer-Policy` header, else the default. Insertion, removal and change
   of `<meta name=referrer>` update the state by the spec's order; a meta
   outside the head is ignored. Multiple response headers use the last
   recognized token.

4. **Every request path passes the same three values.** Requests that the
   engine or the realm starts — frame navigation, anchors/forms, scripts,
   images, stylesheets and CSS resources, workers — must call the network
   layer with `(referrer, referrer_policy, target)` exactly as fetch does
   today. Where the host supplies the bytes (`FrameLoader`, `ScriptLoader`,
   worker loader, image/CSS preload), the loader gets the same values in its
   contract; a loader that cannot see them is a gap named by an expectation
   line, not a silent pass.

5. **Infrastructure gaps are separate steps.** Image decode/canvas,
   CSS-referenced resource loading, `SharedWorker` and dynamic import are
   needed by specific subresource types. Each gets its own gated step with
   the server handler as the judge (stash and `report-headers`), so referrer
   work is not blocked by all page APIs at once and every remaining fail line
   names the missing API or area.

6. **HTTPS and `.sub` templating stay out.** `discover.rs` skips `.https.html`
   and `.sub.html`; 4 in-scope files are in that group. Enabling them is a
   cross-area change (see [`webaudio-plan.md`](webaudio-plan.md), phase 5a)
   and must not be bundled here.

7. **No brick.** The suite drives page scripts over a realm and the HTTP
   client; it cannot be tested without a page, so the work stays in
   `zip-net`, `zip-engine`, `zip-js` and the harness, not in `third-party/`.

## Phase 0: a fresh baseline and the harness bookkeeping

No referrer behavior yet, only honest numbers and the two harness facts the
probes exposed.

- Regenerate the baseline from the scope run (`tests/tools/run-subdir.sh
  referrer-policy/`), compare it alone with `--scope referrer-policy/ --complete`,
  record the wall time, and update the `referrer-policy/` row and expectation
  file in the same change. The stale
  `0 tests` lines disappear; the probe subset already shows some passes, so
  the row moves above 0 pass without code changes.
- Skip the 4 support files under `resources/` in discovery or do not emit
  expectation lines for them, so the expectation file and the record agree on
  1,483 in-scope files with 4 in-scope skips. Keep the upstream reason for the
  skips (upstream skips `.sub`/`.https` files through naming rules).
- Make the Python handler request headers carry `Host` as wptserve does, so
  `generic/subresource-test/{xhr,fetch,worker}-messaging.html` stop failing on
  `assert_own_property(headers, "host")` before any referrer behavior is
  involved.
- Check the existing handler templates (`scope/document.py`,
  `scope/worker.py`, `subresource/*.py`) under the harness subset for the
  stash and redirect paths (`preprocess_redirection`, `swap-origin`,
  `keep-origin`); fix only what the probes show broken.

Gate: `zip-conformance compare --complete` is green on the fresh baseline,
`cargo run -p zip-conformance -- check` passes, and the two fast suites
(`url/`, html5lib) stay green.

## Phase 1: `document.referrer`, the policy state machine, and fetch-like loads

The largest single step, and the one that covers the `top.http-rp`,
`top.meta`, `req.attr`, `req.rel-noref` and `4K*` families.

- Compute the referrer of a navigation before the target document is built.
  The loading document's policy and element override decide it. Store it on
  the target document as `document.referrer`; drop the unconditional
  `__zipReferrer = location.href` write in `frame/`. A document loaded with
  no referrer answers the empty string; `subresource/template/document.html.template`
  reports `undefined` when the length is zero, which matches `omitted`.
- Finish the document policy state: response header, meta in head with
  insertion/change/removal order, ignored out-of-head meta, and the default
  `strict-origin-when-cross-origin` when nothing is delivered. Check
  `zip-net`'s parser on repeated headers and invalid tokens against
  `generic/multiple-headers*`.
- Pass policy and referrer through every request that leaves the document for
  a fetch-like load: `fetch` and XHR already do; add script elements,
  dynamic import (`script-tag-dynamic-import`), worker and shared-worker
  scripts, and CSS-referenced fetches when their loader exists. The element
  `referrerpolicy` attribute overrides the document policy.
- Apply the 4096-byte rule in `zip-net` if the `4K` cases demand it: a
  referrer URL longer than 4096 bytes is reduced to its origin. The three
  groups `4K/`, `4K+1/`, `4K-1/` gate the boundary (108 files each).
- For `req.attr` and `req.rel-noref`, read the attribute and `rel=noreferrer`
  from the element that starts the request, not from the document default.

Gate, run before and after: one directory at a time —
`gen/top.http-rp/no-referrer`, `gen/top.meta/origin-when-crossorigin`,
`gen/req.attr/same-origin`, `gen/req.rel-noref/no-referrer`, then the whole
`4K*` set. Expect `fetch`, `xhr`, `worker-classic`/`worker-module` and the
simple `a-tag` cases to pass; redirected scenarios (`swap-origin`,
`keep-origin`) fail until phase 2 if the redirect chain drops the policy.

## Phase 2: navigation and element subresources

Navigation-like loads are category 1: the server's document page reports
`document.referrer`, so phase 1's computed referrer must reach the frame
document for every load.

- `a-tag`, `area-tag`, `form-tag`, `svg-a-tag`, `mathml-a-tag`,
  `iframe-tag`: the click/navigation path must build the request with the
  loading document's policy, the element override and the target URL, then
  hand the response to the helper frame. Fix the `iframe-tag` probe first: its
  first scenario currently throws `TypeError: Failed to construct 'URL':
  Invalid URL` and leaves the rest of the file waiting.
- `img-tag`, `picture-tag`, `link-css-tag`, `link-prefetch-tag`, `video-tag`,
  `audio-tag`, `object-tag`: the image/media/link loaders must send the same
  referrer and policy. The image path also needs the canvas decode step of
  phase 3 to return its report.
- `sharedworker-classic`/`-module`: the shared worker loads its script and its
  imported fetches with the inherited referrer and policy; if the API is
  missing, record the missing `SharedWorker` on the files that use it instead
  of letting a timeout stand.
- Source contexts (`iframe`, `srcdoc`, `iframe-blank`, `iframe-data`): the
  document created by `scope/document.py` inherits the policy delivered by its
  HTTP header or `<meta>`; a `srcdoc` document uses the top-level document URL
  as referrer source (per `test-case.sub.js`), and an opaque-origin sandboxed
  frame sends no referrer.
- Redirects: a redirect hop replaces the policy only when the redirect
  response carries `Referrer-Policy`; check `zip-net`'s redirect loop with the
  `swap-origin`/`keep-origin` scenarios.

Gate directories, each run before and after: `gen/iframe.http-rp`,
`gen/iframe.meta`, `gen/srcdoc.meta`, `gen/srcdoc-inherit.http-rp`,
`gen/srcdoc-inherit.meta`, `gen/worker-classic.http-rp`,
`gen/worker-module.http-rp`, and the remaining subresource types of
`gen/top.http-rp` and `gen/top.meta`.

## Phase 3: the page APIs the cases use for reports

These files fail before any referrer assertion is reached. Each item is gated
by the files that need it.

- **Image decode and canvas:** `requestViaImage` draws the response into a
  canvas and decodes request headers from pixels (`decodeImageData`). The
  probe fails with `TypeError: the argument is not a finite number` in
  `getImageData`/dimensions. Implement the image load and the canvas pixel
  path the helper reads, enough for `image.py`'s encoded report; gate with
  `generic/subresource-test/image-decoding.html`,
  `generic/multiple-headers.html` and the `img-tag` directories.
- **CSS-referenced resources:** all 29 `css-integration/` files wait for
  `image.py`/`font.py`/`stylesheet.py`/`svg.py?id=…&report-headers`.
  Stylesheets (internal, external, `@import`, processing instruction),
  `@font-face`, `content: url(...)`, SVG presentation attributes and
  `filter.css` must fetch their resources with the document policy and
  referrer, and the harness must serve the matching `.py` handlers and stash.
  Gate by directory: `image/` (10), `font-face/` (6), `child-css/` (6),
  `svg/` (7, one already a skip).
- **`generic/subresource-test/`:** the nine messaging and navigation files
  that exercise the common flow end to end.

## Phase 4: the `generic/` directory and the recorded tail

- Inheritance: `generic/inheritance/*` (12 files, one support resource):
  about:blank/srcdoc/data/history frames, `document.write`, javascript
  children, popups and workers. Each remaining line names the missing
  behavior (popup `window.open`, data URL frame, worker inheritance, …).
- Meta and header state: the remaining `generic/meta-referrer-*`,
  `multiple-headers-*`, `first-meta-changed-after-second-added`,
  `second-meta-referrer-added-before-first`, `iframe-src-change`,
  `meta-tag-in-svg-image`, `unsupported-csp-referrer-directive`. They should
  pass with phase 1 unless a separate page API is missing.
- Refresh and navigation: `refresh-same-origin`, `refresh-same-url`, the
  skipped `refresh-cross-origin.sub.html`, `sandboxed-iframe-with-opaque-origin`;
  refresh scheduling is a page feature of its own — if missing, record it.
- After the phases, every one of the 1,483 in-scope files passes or has a
  fail line whose reason names the missing behavior or owning area. A timeout
  with no message is not an acceptable final line.

## Work order

| Step | Gate (run before and after) | Expectation |
|---|---|---|
| 0. Fresh baseline | `referrer-policy/` scope run, scoped compare | green baseline, real counts, 4 in-scope skips |
| 1. Referrer + state machine | `top.http-rp`, `top.meta`, `req.attr`, `4K*` | simple fetch/xhr/script history cases pass |
| 2. Navigation + subresources | one `gen/*` directory per family | category 1 and category 2 agree on referrer |
| 3. Page API reports | image, CSS directories, subresource-test | reports reach the server; referrer assertions run |
| 4. Generic tail | `generic/` per group | pass or fail line naming the missing API |

Every step keeps the same ritual as the other areas: the filtered run before
the change is the failing test (§16), then the touched crate's checks
(`cargo fmt --check`, `cargo clippy -p <crate> --all-targets -- -D warnings`,
`cargo test` for the touched crate), the affected `referrer-policy` scope
compares, and the expectation file, the record in
[`conformance/README.md`](../conformance/README.md) and the invariants in the
touched `AGENTS.md` updated in the same change. The two fast suites (`url/`,
html5lib) stay green before every commit.

## Risks

- **The stale baseline hides both passes and failures.** Always regenerate
  before comparing a slice; a line that reads `0 tests` says nothing about the
  current behavior. `compare` tolerates unexpected passes, so only a fresh
  baseline shows the true count.
- **The harness injects the document policy itself.** `runner.rs` reads the
  test document's `Referrer-Policy` header and writes
  `document.__zipReferrerPolicy` before the scripts run. That is useful for
  iterating, but the real engine path must read the response header and the
  meta tags; a fix that only works through the injection is not done.
- **Cross-origin setup is shared.** `common/security-features` is also the
  base of `mixed-content/`, `content-security-policy/` and
  `upgrade-insecure-requests/`. A change to `common.sub.js` behavior or to the
  Python handlers must be checked against the harness areas that use it, and
  vice versa.
- **Category 1 vs category 2 diverge easily.** Navigation reports
  `document.referrer`; fetch-like loads report the `Referer` header. Both
  come from the same strip rules, so a fix that changes only one will pass
  half the scenarios of a generated file and fail the others.
- **Subdomain redirects and ports.** `swap-origin`, `keep-origin` and
  `swap-scheme` depend on two loopback hostnames and two ports agreeing with
  `{{domains[www1]}}` and `{{ports[...]}}`; an error there looks like a
  referrer bug.
- **Image/CSS results depend on timing.** `css-integration/` waits with
  `step_timeout`; the harness runs timers compressed, so CSS resource fetch
  has to finish within the compressed wait or the test fails as unreachable.
- **Shared API work can sprawl.** Image decode, CSS loading, `SharedWorker`,
  dynamic import and refresh each belong to a wider page surface. Bound each
  step to the cases that ask for it and keep the rest as named expectation
  lines instead of widening the change.

## Done when

- `zip-conformance compare --complete` is green for `referrer-policy/`, and
  every one of the 1,483 in-scope files either passes or carries a fail or
  skip line whose reason names the missing behavior or owning area.
- `docs/conformance/README.md` carries the `referrer-policy/` row and the
  explanation of what passes, with counts from the last run; no count is
  copied from memory.
- The touched `AGENTS.md` files state the referrer invariants (computed
  `document.referrer`, document policy state, element override precedence) and
  the expectation file has 4 in-scope skips, not 8.
- `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets
  -- -D warnings` and the two fast suites pass.
- No upstream case was edited, and no expectation line lacks a reason.

## Not this plan

- The other `common/security-features` areas (`mixed-content/`,
  `content-security-policy/`, `upgrade-insecure-requests/`): they share the
  helpers but own their own plans and baselines.
- Enabling `.https.html` documents and `.sub.html` server templating across
  the suite; that is the cross-area HTTPS change and stays separate.
- Full canvas/font/text rendering or CSS layout beyond the pixel report the
  referrer helpers read.
- `window.open`/popups, refresh scheduling and worklets beyond the cases that
  name them; each is recorded as a dependency until its own change.
