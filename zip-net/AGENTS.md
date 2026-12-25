# zip-net

## Responsibility

URL parsing, relative reference resolution, HTML byte decoding and the HTTP/1.1
client of a page request, with the cookie jar and the cache that client owns.
TLS belongs here too; connection pools belong here when implemented.

## Public API

- `Url`, `UrlError`: absolute parsing, relative resolution with `Url::join`,
  host lowercasing, dot-segment removal, percent normalization, default-port
  removal and normalized serialization.
- `DataUrl`, `DataUrlError`: `data:` URL decoding with percent escapes or a
  base64 payload, and an optional charset parameter.
- `decode_html`, `decode_html_with_charset`, `DecodedHtml`, `DecodeError`,
  `TextEncoding`: BOM, transport charset and `<meta charset>` detection plus
  text decoding.
- `Client`, `HttpRequest`, `HttpResponse`, `HttpError`: one HTTP/1.1 request
  over one connection, and the response it reads. `Client` follows redirects
  and answers a `data:` URL itself, without a socket. It owns the cookie jar
  and the cache of one page, behind a lock because the engine reads the cookies
  of a page from the thread that runs its scripts, while the worker thread
  sends them. It owns no promise: the engine decides what a page sees.
  `Client::with_root_certificate` trusts one more DER root beside the Mozilla
  store, and `Client::with_host_suffix` maps a host and its subdomains to a
  fixed address before DNS.
- `RedirectPolicy`: `Follow` walks the chain, `Stop` returns the first hop so
  the page can make it an opaque redirect or a failure.
- `Fetched`: a response with the URL that produced it, the URL list of its
  chain in request order, and whether a redirect was followed.
  `Client::send_with` returns it; `Client::send` keeps the plain response and
  follows the chain.
- `ResponseProgress` and `Client::send_referring_progress`: the head and the
  decoded body pieces of a response as the connection delivers them, with the
  headers the page may read. The head also carries whether the chain followed a
  redirect and every URL of the chain. A response from the cache, from a
  `data:` URL or from a request that stops at a redirect reports no piece.
- `CancelToken`: a shared flag with a clone of the live socket. `cancel()` sets
  the flag and shuts the socket down in both directions, so a blocked read
  wakes. `Client::send_referring_progress_from_cancellable` and
  `Client::send_referring_from_cancellable` take the token and report
  `HttpError::Cancelled`; the other send methods pass no token.
- `Client::cookies_for` and `Client::store_cookie`: the page form of the jar,
  `name=value` pairs for `document.cookie` without the `HttpOnly` cookies.
- `CookieJar`, `StoreOutcome`: RFC 6265 storage and the `Cookie` field of a
  request. The type stays private to the crate: a host reaches the jar through
  `Client::cookies_for` and `Client::store_cookie`.
- `HttpCache`, `CacheLookup`: the stored responses of one page, freshness, and
  validation by `ETag` or `Last-Modified`.
- `ice::IceNetwork`, `ice::Candidate`, `ice::Parameters`, `ice::Event`: the
  small ICE agent under `RTCIceTransport`. It opens one IPv4 loopback UDP
  socket per transport, forms one host candidate, runs STUN Binding checks
  with HMAC-SHA1 integrity and FINGERPRINT over `std::net`, resolves role
  conflict in band and reports the selected pair. The limits are deliberate:
  no IPv6 candidate, no STUN or TURN server gathering (`srflx`/`relay`), no
  peer-reflexive candidate, no retransmission timer and no media transport.
  The engine pump calls `IceNetwork::poll`; the network spawns no thread of
  its own.

## Supported subset

- URL: absolute URLs with optional authority, userinfo, IPv4 or bracketed IPv6
  hosts, port, path, query and fragment. `Url::join` resolves fragments,
  queries, absolute paths, scheme-relative references, relative paths and
  absolute URLs against a base. Dot segments are removed and percent escapes
  are normalized.
- Percent encoding: a valid escape becomes uppercase hex, a lone `%` stays
  literal, and bytes that a component does not allow are encoded, including all
  non-ASCII UTF-8 bytes. The path, query, fragment and userinfo sets follow the
  WHATWG component sets. For special schemes a backslash is a path separator.
- Encoding precedence is UTF-8 BOM, then an explicit charset hint, then
  `<meta charset>`, then Windows-1252. UTF-16 BOMs return
  `DecodeError::UnsupportedBom`. Unknown charset labels fall back to
  Windows-1252. Only the first 1024 bytes are scanned for `<meta charset>`;
  comments, scripts and styles are skipped during the scan.

- HTTP: `http:` over one TCP connection per request, with
  `Connection: keep-alive`; the client closes its socket after one response. A
  `421` response is retried once on a new connection, and a `425` is not
  retried.
  A line ends with `\r\n` or with a lone `\n`, and one head uses one of the
  two throughout: the status line sets the style, and a later line that ends
  the other way is an error. A bare `CR`, a `\r` that follows a lone `\n`, a
  folded field line and a line cut by the end of the file are errors. The rule
  keeps an ambiguous line end from splitting a message, as
  `h1-parsing.tentative.html` and `lone-cr.window.js` require, while a head
  that ends every line with a lone `\n` still parses, as `status-code.py` and
  `content-length/resources/identical-duplicates.asis` send. The field section
  also ends at the end of the connection, so a server that closes after its
  last field line sends a complete response with no body; `status-code.py` of
  the `h1-parsing` cases relies on it. The status code is one to three digits, 0 to 999, and an
  interim `1xx` response is skipped, except `101`, which is a final response
  with no body. Header names are tokens, values take
  `HTAB`, printable ASCII and obs-text, and duplicate pairs are kept in wire
  order. A field name and value are byte strings in both directions: every
  byte below `0x100` is one code point of the `String` that carries it, so a
  page sends the bytes it set and reads the bytes the server sent without a
  UTF-8 guess. A `Location` byte at or above `0x80` is percent-encoded as it
  came when a redirect resolves the reference, so a raw `0xff` becomes `%FF`
  and a raw UTF-8 sequence becomes its three escapes. Body framing is `Content-Length`, chunked, none for `HEAD`, `204` and
  `304`, and end of file otherwise. `send_referring_progress` reports the head
  before the body and each decoded body piece as it arrives, so a page request
  can see a response before its body is complete. Body framing is checked before
  the head goes out, so a conflicting `Content-Length` or a transfer coding whose
  last coding is not `chunked` fails before the page sees the head. Every
  `Content-Length` value, split on a
  comma and trimmed, must be the same text: two that differ are an error, and a
  single value that is not a decimal number is ignored, so the body runs to the
  end of the connection. `301`, `302` and `303` turn a `POST` into a body-less
  `GET`; `307` and `308` keep the method and the body; `303` also turns any
  other method except `GET` and `HEAD` into `GET`. A redirect that empties the
  body drops   `Content-Length`, `Content-Type`, `Transfer-Encoding`,
  `Content-Encoding`, `Content-Language` and `Content-Location`. `Content-Encoding`
  is decoded before the page sees the body: `gzip` (and `x-gzip`), `deflate`
  (zlib-wrapped or raw), `br` and `zstd`, the codings applied last first, each
  step bounded to the same 64 MiB. The client adds `Accept-Encoding: gzip,
  deflate, br, zstd` when the page set no value, and `Accept-Encoding: identity`
  when the request has a   `Range` field. A coding that is unknown, a body that does not decode and a
  zstd frame whose window is above 8 MB fail the body of the response after the
  head was reported, not the head. A CORS-safelisted request header value is at
  most 128 bytes long, and `Range` is safelisted only as one simple byte range:
  `bytes=START-`, `bytes=START-END` or `bytes=-END` with only digits (and no
  whitespace), a start that is not past the end, and no empty start. `Authorization`
  is dropped when a redirect leaves the origin. Header section 64 KiB, 1024
  field lines, body 64 MiB and 20 redirects are the limits.
- Referrer and origin: `Client::send_referring` takes the URL of the page and
  its `referrerPolicy`, and writes `Referer` for every hop from the policy
  measured against the hop URL, with the fragment and the credentials removed.
  The eight standard policies are supported, an empty or unknown name reads as
  `strict-origin-when-cross-origin`, and a redirect response that carries
  `Referrer-Policy` sets the policy of the hops after it. Once a policy emptied
  the referrer it stays empty, so a later policy cannot bring it back. `Origin`
  is the page origin for a `cors` request and for the first hop of a
  same-origin request when the method is not `GET` or `HEAD`; a `no-cors`
  request that crosses an origin sends `Origin: null` with a method other than
  `GET` or `HEAD`. A redirected same-origin hop carries none. A
  chain that leaves the page origin and then crosses again taints the request,
  so the hops after it carry `Origin: null`, as
  `fetch/api/redirect/redirect-origin.any.js` checks. The policy of the
  document itself, from a `<meta>` or a response field, is not read: a page
  that sets it is not supported.
- HSTS: `Client` keeps an in-memory store of at most 1,024 hosts, aged by the
  client clock (`advance_time`). Only a response received over verified
  `https:` can set state, through `Strict-Transport-Security`; `max-age` is
  required once and clamped to one year, `includeSubDomains` extends the match
  to subdomains, and `max-age=0` removes the host. A field with no valid
  `max-age`, or a repeated one, changes nothing. An `http:` request to a known
  host is rewritten to `https:` before the cache lookup and on every redirect
  hop; a default HTTP port becomes the default HTTPS port and an explicit
  non-default port stays as written. A cross-site child-frame navigation
  (destination `document`, `iframe`, `frame`, `object` or `embed`, and
  `Sec-Fetch-Site: cross-site` for another site) is not upgraded; top-level and
  same-site navigations are. State is not persisted and hosts are ASCII only.
- HTTPS upgrades: a main-frame `http:` navigation (`destination` `document`,
  `navigate` set or no client origin, method `GET` or `HEAD`) is rewritten to
  `https:` on the same port before the cache lookup and on every redirect hop,
  after the HSTS rewrite. A non-default port stays as written and a default
  HTTP port becomes the default HTTPS port. When the secure request fails
  before a response arrives (`HttpError::Tls` or `HttpError::Io`), the hop
  retries its original `http:` URL once with its referrer and origin
  recomputed; an HTTP error response never falls back. A failed HTTPS attempt
  writes no cache entry, and the HTTP fallback is stored under the `http:`
  URL only. Subresource requests, `fetch()`, XHR, workers and child-frame
  navigations are not upgraded by this rule.
- Cookies: `Set-Cookie` parsing covers `Domain`, `Path`, `Expires`, `Max-Age`,
  `Secure` and `HttpOnly`; the field of a request is built with the
  RFC 6265 order and match rules. A value is every byte between the first `=`
  and the first `;`, trimmed of space and tab at both ends: a comma, a quote
  and a backslash stay as written, and only a control byte other than the tab,
  a byte above `0x7e` or a length that puts the name and the value together
  over 4 KiB rejects the field. A field with no `=` is a cookie with no name,
  and a page reads it back as the value alone. `Expires` follows the standard date
  algorithm, so a real date removes a cookie, and a field with no name and no
  value adds nothing. `Max-Age` takes digits with an optional `-` only, and a
  `__Secure-` or `__Host-` name checks its own rules. A secure cookie is sent
  only over `https`; a loopback host does not count as secure, because the
  `cookies/prefix/` cases expect an `http` origin to refuse one. A field that a
  page script writes cannot overwrite an `HttpOnly` cookie, so
  `Client::store_cookie` changes nothing there. A public
  suffix list is not pinned, so `Domain=com` is not rejected. `SameSite` is
  ignored: a page has one origin here. 3,000 cookies is the cap.
- Cache: one entry per URL per `Vary` variant and per credentials mode
  (`CredentialsRequestMode`) for `GET`, 200 entries, freshness from
  `Cache-Control: max-age`, `Expires` and `Age`, or the heuristic tenth of the
  age of a `Last-Modified`. `no-store`, `no-cache`, `ETag` and a `304` work,
  and so do the request directives `no-cache`, `max-age`, `min-fresh`,
  `max-stale` and `only-if-cached`, a `206` range, and the invalidation that an
  unsafe method asks for. `CacheMode` carries the page cache modes:
  `no-store` neither reads nor writes, `reload` skips the read and replaces the
  entry,   `no-cache` validates a stored entry, `force-cache` serves a fresh or
  stale entry, and `only-if-cached` answers a stored entry and follows stored
  redirects that stay in the origin. `stale-while-revalidate` serves a stale
  entry inside its window and the client validates it before it returns;
  `must-revalidate` forbids serving the entry stale. `only-if-cached` returns
  a `504 Gateway Timeout` with no socket when the cache holds none. A page never sees
  a `304` from the cache: it gets the stored response, while a request that
  carries its own conditional field skips the cache and gets the `304`. A `No-Vary-Search` field makes two
  URLs one resource: the cache ignores the parameters the field names, or all
  of them except the ones it keeps, and their order when `key-order` asks for
  it. A field the cache cannot read compares the URLs exactly.
  `Client::advance_time` moves the clock of the cache `millis` milliseconds
  ahead of the real time, so a harness that fires delayed timers at once sees
  a stored entry age by the delay of the timer.
- Mixed content on redirects: a redirect from a secure context to a URL that
  is not potentially trustworthy is refused with `HttpError::MixedContent` when
  the request destination is blockable. The check runs before the next hop
  leaves, so the insecure server never sees the request. A page without a
  client origin, a source that is not a secure context, a potentially
  trustworthy target and an optionally blockable destination pass unchanged;
  the page applies the `upgrade-insecure-requests` rewrite before the request
  starts.
- Cross-Origin-Resource-Policy: a `no-cors` response is checked against the
  origin of the page. A `Cross-Origin-Resource-Policy` value that is exactly
  `same-origin` or `same-site` refuses another origin; a same-site check needs
  the same host or a parent domain, and an HTTPS response only matches an
  HTTPS initiator. An IP host matches only itself. An opaque origin `null`
  matches none, an unknown or differently cased value allows the response, and
  every hop including a redirect response is checked before its head goes out,
  on the progress path too. A blocked response returns `HttpError::Corp`.
- Opaque response blocking (ORB): a cross-origin `no-cors` response is
  decided by `src/http/orb.rs`. JavaScript, CSS and SVG MIME types pass; the
  never-sniffed types (PDF, archives, office formats, `dash+xml`, CSV, event
  streams, multipart, protobuf) block; protected HTML, JSON and XML types block
  unless the request destination is `script`, there is no `nosniff` and the
  body starts like JavaScript (not `<`, `{` or `[`). The decision runs before a
  progress head goes out and on the whole-response path, so a `manual`
  redirect of an image or preload stops there; a blocked response returns
  `HttpError::OpaqueBlocked`. `HttpRequest` carries the fetch destination from
  the engine transfer. The CORB `application/dash+xml` allow case and the old
  CORB empty-body script `onload` case are known WPT conflicts with ORB.
- A `data:` URL is answered by the client, not by a socket: status `200`, the
  serialized media type of the URL as `content-type`, the length as
  `content-length`, and the decoded payload as the body. The input is the
  serialized URL without `data:` and the fragment; the media type is the text
  before the first comma, trimmed of ASCII whitespace, and the payload is
  percent-decoded (`%` without two hex digits stays literal). A media type
  that ends with `;`, spaces and `base64` (any case) removes that flag and
  decodes the decoded payload with forgiving-base64, so a payload with a byte
  outside the alphabet or a length with remainder one returns
  `HttpError::DataUrl`. A media type that starts with `;` gets `text/plain` in
  front, and the result is parsed and serialized as in the MIME Sniffing
  standard (`src/mime.rs`): essence and parameter names lowercase, parameter
  values keep their case and are quoted when needed. A media type the parser
  rejects, or an empty one, becomes `text/plain;charset=US-ASCII`. `HEAD` keeps
  the fields and drops the body.

A request has a mode: `same-origin`, `cors` (the default) or `no-cors`. A
`cors` request to another origin answers to the CORS protocol. A method outside
`GET`, `HEAD` and `POST`, a header outside the safelisted names, or a forced
preflight (an upload listener on an asynchronous `XMLHttpRequest` with a body)
sends an `OPTIONS` probe with `Origin`, `Access-Control-Request-Method` and
`Access-Control-Request-Headers` before the request. The answer must be `2xx`
and allow the origin, the method and every listed header; a `*` origin is
refused when credentials are included, and included credentials need
`Access-Control-Allow-Credentials: true`. Its `Access-Control-Max-Age` caches
the answer by origin, URL, method, header names and credentials mode, and
`Client::advance_time` ages that cache with the HTTP cache. Every response hop,
including redirects, is checked, a URL with user information in a `cors`
request is a network error, and the headers of a cross-origin response are
filtered to the safelisted names plus `Access-Control-Expose-Headers`. A failed
check returns `HttpError::Cors`. Preflight probes carry no cookies and store
none.

Not implemented: IDNA conversion, so hosts must be ASCII; `file:` host rules;
full opaque path rules beyond merging a relative reference into the base path;
connection reuse; a content coding other than `gzip`,
`deflate`, `br` and `zstd`; a zstd frame whose window is above 8 MB;
`Upgrade` and WebSocket; HTTP/2; a public suffix list; port-bound cookies;
a header value that is not UTF-8, so a `Location`
with a raw `0xff` byte loses it; the byte checks of safelisted `Content-Type`
and `Range` values, private network access, and credentials-mode gating of the
cookie jar.

## Performance and memory

Request and response paths must not copy header or body bytes more than
needed. Keep the cookie jar, the HTTP cache and the preflight cache at their
documented bounds, and keep progress buffers bounded to the body limit. Measure
a change to the jar, the cache or the HTTP client with a loopback listener
before and after it, and delete the throw-away example after the run.

## Invariants

- URL schemes and hosts are lowercase. Default ports are not stored.
- Input with internal whitespace or control characters is rejected, so a space
  in a URL is an error, not an encoded byte. Encoding applies to bytes that
  pass that check.
- Stored component strings are already normalized, so `as_str()` only joins
  them.
- `as_str()` is stable and does not allocate more than the serialized URL needs.
- A same-document reference (`""` or `"#frag"`) clones the base URL and changes
  only the fragment.
- The crate is single-threaded and forbids `unsafe`.

## Module layout

| File | Responsibility |
|---|---|
| `src/url/mod.rs` | `Url`, absolute parsing, accessors, serialization, `UrlError` |
| `src/url/authority.rs` | Userinfo, host and port parsing, special schemes |
| `src/url/path.rs` | Path merging, dot-segment removal, path normalization |
| `src/url/percent.rs` | Percent normalization and per-component encoding |
| `src/url/relative.rs` | `Url::join` and reference classification |
| `src/url/tests.rs` | URL parsing and resolution tests |
| `src/encoding.rs` | HTML charset detection and decoding |
| `src/data.rs` | `data:` URL decoding |
| `src/mime.rs` | MIME type parsing and serialization for `data:` URLs |
| `src/http.rs` | `Client`, `HttpError`, the connection and the redirect rule |
| `src/http/request.rs` | `HttpRequest` and its wire form |
| `src/http/response.rs` | Status line, field lines, body framing, chunked decoding |
| `src/http/content.rs` | `Content-Encoding` parsing and gzip, deflate, brotli, zstd decoding |
| `src/hsts.rs` | `HstsStore`: bounded per-host HSTS state and header parser |
| `src/http/https_upgrade.rs` | `http:` to `https:` rewrite of a main-frame navigation and its transport-failure check |
| `src/cookie.rs` | `CookieJar`: RFC 6265 storage, the `Cookie` field, `document.cookie` |
| `src/cache.rs` | `HttpCache`: stored responses, freshness, `304` validation |
| `src/ice/mod.rs` | `IceNetwork`, transports, candidate gathering, start and stop |
| `src/ice/agent.rs` | socket drain, connectivity-check schedule, role conflict, selected pair |
| `src/ice/stun.rs` | STUN Binding codec, HMAC-SHA1, FINGERPRINT CRC-32 |
| `src/webtransport/mod.rs` | WebTransport client entry and public re-exports |
| `src/webtransport/types.rs` | WebTransport session, stream and datagram types |
| `src/webtransport/client.rs` | Connection setup and session start |
| `src/webtransport/wire.rs` | HTTP/3 capsule and frame wire codec |
| `src/webtransport/messages.rs` | Session message decoding |
| `src/webtransport/control.rs` | Session control events and commands |
| `src/webtransport/stream.rs` | Bidirectional and unidirectional streams |
| `src/webtransport/session.rs` | Session state and API surface |
| `src/webtransport/session_loop.rs` | Session loop entry |
| `src/webtransport/session_events.rs` | Session event delivery |
| `src/webtransport/session_commands.rs` | Session command handling |

## Dependencies

`whatwg-url-parser`, by path; `flate2` for gzip and deflate, `brotli` for
`br` and `ruzstd` for `zstd`, all pure Rust. `fetch/content-encoding` needs
all four codings, so the three decoder crates are added for it. The HTTP
client itself uses `std::net` and `std::io` only; do not add a TLS, cookie or
HTTP library before milestone M4, and add a content coding only with the case
that needs it.

## Tests

```sh
cargo test -p zip-net
cargo clippy -p zip-net --all-targets -- -D warnings
```

This crate has no test of its own. The byte decoder and the data URLs are
checked through the suites that use them, and a gap is recorded in
`docs/conformance/README.md` (§16).

The HTTP client, the jar and the cache are checked by the WPT `fetch/`,
`cookies/` and `xhr/` cases through `zip-wpt-harness`. Those cases reach the
client through `fetch()` and `XMLHttpRequest` in `zip-js`; the runs and their
expectations live in `tests/zip-expectations/`.

The whole `fetch/` directory now runs and compares. The 2026-12-16 run passes
2,954 of 3,854 checks and 199 of 595 files. The jar and the cache work under
WPT: `cookies/` passes 508 of its 543 checks and 30 of its 126 files, and the
`fetch/` directories this crate owns pass 40 of 40 (`content-length/`), 293 of
293 (`api/headers/`), 222 of 234 (`h1-parsing/`), 137 of 139 (`http-cache/`)
and 13 of 13 files (36 of 36 checks) of `content-encoding/` checks. Connection
reuse is still missing; what else is left in those directories needs a page
API, a popup, mixed content handling or a real clock, not the transport. Measure a
change to the jar or the cache with a throw-away example that serves
`Set-Cookie` and `Cache-Control` over a loopback listener, and delete it after
the run.

Track passed, failed, skipped and timed-out suite cases separately; never count
a skipped case as passed. Run the smallest related case first, the affected
`fetch/`, `cookies/` or `xhr/` subset before a commit, and full runs in CI or
nightly. Record run time and memory when they change.
