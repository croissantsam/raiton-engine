# The fetch work plan

This plan brings the `fetch/` area from its recorded baseline to 100 % of its
in-scope test files. The test rules stay in §16
([`07-testing.md`](../07-testing.md)): the suite is the test, no upstream case
changes, and every count comes from a run. The engine boundary stays in
[`03-architecture.md`](../03-architecture.md): fetch is engine and realm state,
the shell sees nothing new, and no `zip-ffi` surface is needed.

## Where fetch stands

Taken from the record at pin
`3d7a5a5ccb0373abe7072dab20be08072ac99753` on 2026-12-22:

- `fetch/` holds **278 in-scope test files**: **102 pass, 165 fail, 11 skip,
  176 remaining** (after Phase 3).
- `tests/zip-expectations/wpt.fetch.expectations` carries every failing and
  skipped file of the area. Transport parts pass whole
  (`fetch/api/headers/`, `fetch/content-length/`, `fetch/content-disposition/`,
  `fetch/content-encoding/`) and `fetch/http-cache/` passes every file except
  the popup and post-patch cases.
- The harness runs the area's files: `.any.js` and `.any.worker.js` variants,
  `.https.` files over the HTTPS listener, `.headers` sidecars and the Python
  handlers under `fetch/`.

## The remaining work by group

| Group | Files (approx.) | Cause |
|---|---:|---|
| `fetch-later/` | ~40 | `FetchLater` is not implemented |
| `metadata/generated/` | ~55 | Page APIs: media, history, location, forms, workers, CSS, images |
| `compression-dictionary/` | ~25 | Compression dictionaries are not implemented |
| `corb/`, `orb/`, `nosniff/`, `content-type/` | ~0 | Three documented conflicts or optional features (CORB/ORB `dash+xml`, old CORB `onload`, HLS) and one fixture conflict in `content-type/` |
| service-worker dependent | ~12 | Follows the service-worker plan |
| `connection-pool/` | ~2 | No connection reuse |
| `fetch-destination/`, `local-network-access/`, popups | ~15 | Workers, popups and `window.open` |
| diverse `request-*`, `redirects`, `security`, `range`, `stale-while-revalidate` | ~15 | Small targeted gaps |

## Decisions, before any code

1. **Fetch behavior lives in the engine and realm, not in a brick.** The suite
   drives a page realm, frames, workers and the network stack. `zip-net` owns
   the HTTP client, connection reuse, MIME and caching; `zip-js/src/net/` owns
   the JavaScript surface; `zip-engine/src/net.rs` connects the two.
2. **Fix the network core first.** Connection reuse and non-blocking streams
   gate `connection-pool/` and `api/abort/`, and they also speed up every
   later family.
3. **Classify by the spec, not by test name.** Each step fixes the rule in the
   shared request path; no per-test branches.
4. **One gate per family.** A filtered run before the change is the failing
   test (§16). After the change, run the gate and compare. A missing page API
   gets a fail or skip line that names the API; a bare timeout is not a final
   line.
5. **Known blockers get a decision, not a silent skip.** The two
   `*-consume-empty` files contradict each other in WPT. `.h2` files need an
   HTTP/2 test server. `.worker.js` files need a worker runtime. Each is either
   fixed or recorded with a reason.

## Phase 0: a fresh baseline

No behavior change. Only honest numbers and the harness facts the run
exposes.

Done on 2026-12-22 at pin `3d7a5a5`:

- `cargo run -p zip-wpt-harness -- fetch --out target/wpt.fetch.results
  --details` ran in **8 min 33 s**. The results file holds 269 pass, 235 fail
  and 42 skip lines; the extra lines are the `.js` variant files and support
  files outside the record scope.
- In-scope files are unchanged from the record: **91 pass, 176 fail, 11 skip**.
- `zip-conformance compare --complete` matched all 277 expected outcomes and
  exited 0.
- `zip-conformance check` passes.
- The harness build needs `NODE` set to the Node.js binary
  (`NODE=/path/to/node`); the build script does not find `node` from the
  default PATH.

Gate: `zip-conformance compare --complete` is green, `zip-conformance check`
passes, and the two fast suites (`url/`, html5lib) stay green.

## Phase 1: small `fetch/api/` gaps

- Fixed and passing: `redirect-keepalive.https` (a secure context now refuses
  a redirect to an insecure blockable destination before the next hop leaves,
  in `zip-net`) and `redirect-to-url-with-credentials` (an image redirect to a
  URL with credentials drops them, or fails for a cross-origin CORS request).
- Deferred with a reason:
  - `request-bad-port` needs PAC proxy resolution and a proxy in the harness.
  - `request-keepalive-quota` needs more than one request in flight, because
    the single network worker runs the delayed requests in order (Phase 2).
  - `request-reset-attributes` needs service workers (Phase 6).
  - `redirects/subresource-fragments` needs SVG image decoding and canvas
    pixels, not fetch.
- The two `*-consume-empty` files stay a documented fail line: WPT expects an
  empty `FormData` body while the standard sends the closing boundary.
- Gate: `fetch/api/request/`, `fetch/api/redirect/`, `fetch/api/basic/`,
  `fetch/redirects/` and `fetch/security/redirect-to-url-with-credentials`
  ran without a regression.

## Phase 2: connection reuse and live streams

- Reuse connections and allow more than one request in flight in `zip-net`,
  and make a live stream stop blocking the network worker in
  `zip-engine/src/net.rs`.
- Done on 2026-12-22:
  - A cancel token (`zip_net::CancelToken`) closes the live socket of a
    request, so a blocked worker read wakes and the page sees
    `HttpError::Cancelled`. `Client::send_referring_progress_from_cancellable`
    and its plain form pass the token through redirects, retries, TLS setup
    and body reads.
  - `zip-engine/src/net.rs` runs a pool of four workers and keeps one token
    per live request. The page aborts a request through the same path.
  - `fetch()` resolves a cross-origin `no-cors` request with an opaque response
    as soon as its head arrives; the connection stays open for the stream.
  - The progress path checks `Cross-Origin-Resource-Policy` before the head
    goes out, so an opaque response never hides a blocked one.
  - The harness lets a short page timer (up to 10 ms) fire while a request is
    on the wire, so a `wait(1)` yield does not wait for every live request.
  - Fixed and passing: `fetch/api/abort/general.any.js` (61/61),
    `fetch/api/abort/keepalive.html` (2/2),
    `fetch/api/request/request-keepalive-quota.html` (6/6).
  - Deferred: `fetch/connection-pool/` needs popups, workers and frames, so it
    moves to Phase 6.
- Gate: `fetch/api/abort/` and `fetch/api/request/request-keepalive-quota.html`
  pass; `fetch/api/redirect/`, `fetch/api/basic/`, `fetch/redirects/`,
  `fetch/http-cache/`, `fetch/cross-origin-resource-policy/` and `xhr/` ran
  without a new failure.
- Check `xhr/` and `fetch/http-cache/` for regressions.

## Phase 3: MIME, CORB, ORB and nosniff

- Add MIME sniffing and cross-origin read blocking to the shared request path.
- Done on 2026-12-22:
  - `zip-net/src/http/orb.rs` decides opaque response blocking for cross-origin
    `no-cors` responses: safelisted JavaScript/CSS/SVG pass, never-sniffed
    types block, protected HTML/JSON/XML block unless a script request sniffs a
    JavaScript-looking body. `HttpError::OpaqueBlocked` is a network error.
  - The ORB decision runs before the head of a progress response and on the
    whole-response path (a `manual` redirect of an image or preload stops
    there), so blocked images, scripts and preloads fire `error`.
  - `HttpRequest` carries the fetch destination, set by the engine transfer
    from the request, so script sniffing only applies to script requests.
  - Stylesheets refuse a non-`text/css` response with `X-Content-Type-Options:
    nosniff`; preload links fetch their URL so a blocked preload fails; a
    cross-origin blob URL is refused; a parser script honors its `charset`
    attribute (UTF-16 without BOM); hyperlink `ping` sends its headers outside
    the no-cors guard and `video.canPlayType` exists (returns `""`).
  - Fixed and passing: `fetch/nosniff/stylesheet.html` (18/18),
    `fetch/nosniff/image.html` (11/11), `fetch/corb/preload-image-png-
    mislabeled-as-html-nosniff` (1/1), `fetch/corb/response_block` (2/2),
    `fetch/corb/script-html-via-cross-origin-blob-url` (1/1),
    `fetch/orb/tentative/img-mime-types-coverage` (64/64),
    `fetch/orb/tentative/ping.optional` (4/4),
    `fetch/orb/tentative/script-utf16-without-bom-hint-charset` (1/1),
    `fetch/corb/img-mime-types-coverage` (35/36) and
    `fetch/content-type/response.window.js` (120/121).
  - Known fail lines kept with a reason: `corb/img-mime-types-coverage` one
    case (`application/dash+xml` contradicts the ORB test),
    `corb/script-resource-with-nonsniffable-types` (old CORB empty-body
    `onload` contradicts ORB error), `orb/tentative/hls.html` (HLS playback
    optional feature not implemented), and one case of
    `metadata/generated/element-iframe.https` (`sec-fetch-user` user-activation
    race before the frame request is recorded).
- Gate: `fetch/content-type/response.window.js`, `fetch/corb/`, `fetch/orb/`,
  `fetch/nosniff/`, `fetch/cross-origin-resource-policy/` ran; the full
  `fetch/` run completed and `zip-conformance compare --complete` matched all
  278 expected outcomes.
- Check `xhr/`, `fetch/api/basic`, `fetch/api/request`, `fetch/api/redirect`,
  `fetch/redirects/` and `svg/` for regressions.

## Phase 4: `metadata/generated/`

The largest group. Work by element family, not by file:

- Add the smallest page API each family needs, plus the `Sec-Fetch-*` headers
  and `Referer` the generated cases check.
- Gate: one family at a time, then `fetch/metadata/`.
- Remove entries from `tests/tools/wpt-harness/src/short-limits.txt` when a
  file stops needing the short limit.

## Phase 5: FetchLater and compression dictionaries

- `FetchLater`: the API, quota, `activateAfter` and permissions-policy.
- Compression dictionaries: `Content-Encoding: dcb`, `Dictionary-Used`,
  dictionary registration and `Link` matching.
- Gate: `fetch/fetch-later/` and `fetch/compression-dictionary/`.

## Phase 6: workers, service workers and popups

- Workers: `fetch-destination-*`, `local-network-access/`, metadata worker
  cases.
- Service workers per [`service-workers-plan.md`](service-workers-plan.md):
  `abort/serviceworker-intercepted`, `redirect/*sw*`, `range/*sw*`, metadata
  service-worker cases.
- Popups (`window.open` + `postMessage`): `redirect-keepalive`,
  `http-cache/split-cache`, `metadata/window-open`,
  `redirect-navigate/preserve-fragment`.
- Every remaining file passes or carries a fail or skip line that names the
  missing API.

## Phase 7: completion

- Run each `fetch/` scope with `tests/tools/run-subdir.sh SCOPE`, compare each
  with `--scope SCOPE --complete`, and update the `fetch/` row, the totals and
  the `fetch/` text in
  [`conformance/README.md`](../conformance/README.md) from that run.
- Update `zip-net/AGENTS.md`, `zip-js/AGENTS.md` and
  `tests/tools/wpt-harness/AGENTS.md` for any new invariant.
- Run `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets
  -- -D warnings` and the two fast suites.
- Confirm no upstream case under `tests/wpt` was edited.

## Work order

| Step | Gate (run before and after) | Expected gain |
|---|---|---|
| 0. Fresh baseline | `fetch/` scope run and scoped compare | exact counts |
| 1. Small API gaps | `fetch/api/request/`, touched files | ~8 files |
| 2. Connections and streams | `connection-pool/`, `api/abort/` | ~5 files |
| 3. MIME/CORB/ORB | `content-type/`, `corb/`, `orb/`, `nosniff/` | ~20 files |
| 4. Metadata families | `fetch/metadata/` | ~55 files |
| 5. FetchLater and dictionaries | `fetch-later/`, `compression-dictionary/` | ~65 files |
| 6. Workers, SW and popups | one file or family at a time | ~25 files |
| 7. Completion | scope runs and all checks | 100 % or explained lines |

Every step uses the same ritual as the other areas: the filtered run before
the change is the failing test (§16), then the touched crate's checks, a full
`fetch` compare, and the expectation file and record updated in the same
change. The two fast suites stay green before every commit.

## Risks

- **A stale baseline hides the truth.** Take counts from a new run.
- **A fix in one loader is not done.** Every request path and redirect hop
  must use the shared rule.
- **Page API work can sprawl.** Bound each step to the cases that need it and
  keep the rest as named expectation lines.
- **Some files may never pass.** `.h2` files need an HTTP/2 server, worker
  files need a worker runtime, and the two `*-consume-empty` files contradict
  each other. Record each with a clear reason if it stays.

## Done when

- `zip-conformance compare --complete` is green for `fetch/`, and every
  in-scope file either passes or carries a fail or skip line with a reason.
- `docs/conformance/README.md` carries counts from the last run.
- Workspace checks and the two fast suites pass, and no upstream case was
  edited.
