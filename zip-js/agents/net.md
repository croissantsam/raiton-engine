# Network, fetch, URLs and encodings — zip-js invariants

[Back to zip-js/AGENTS.md](../AGENTS.md)

- Cache Storage (`src/sw/`) is one store per page, shared by the
  page, frame and worker realms as plain data (bodies as byte strings).
  `sw::install` runs after `net::install` in every realm and `sw::clear` runs
  with `worker::clear` when the page realm closes. `caches`, `CacheStorage` and
  `Cache` read `Request` and `Response` records only through the private
  `__zipNetBridge` of `net/js/*.js`, which snapshots and rebuilds those objects
  without exposing their records. A stored response omits `set-cookie`.

- `Headers`, `Request`, `Response` and `fetch` are classes of `src/net/js/*.js`,
  installed by `net::install` after the DOM bindings, in the page realm and in
  every frame realm. A header list is a list of name/value pairs with a guard:
  `none` accepts everything, `request` drops a forbidden request header name
  and a method-override value that carries `CONNECT`, `TRACE` or `TRACK`,
  `request-no-cors` accepts only the four safelisted names with their length
  and MIME limits, and `response` drops `set-cookie` and `set-cookie2`. A name
  is checked before the value is read, because a `HeadersInit` record observes
  the order. Iteration sorts names and combines values, except `set-cookie`,
  and it is live: a write between two steps is visible. `append` joins a
  repeated name to the first value with `, `, except `set-cookie`, which keeps
  its own pairs. The name case the page first wrote is kept for the request
  sent on the wire, while the list itself holds the lowercase name.
- `fetch()` starts through `Network` and returns a pending promise. The host
  settles it from `ScriptRealm::pump`, which drains the finished queue and calls
  `__zipNetSettle`. A host with no network rejects every request with
  `TypeError: Failed to fetch`, and a script never blocks on a socket. A
  request keeps `redirect`, `cache`, `credentials`, `mode` and `keepalive` as
  page options: `keepalive` is accepted and read back, and the host still
  follows a redirect on its own. The host maps `cache` to `zip_net::CacheMode`
  and applies the mode in the HTTP cache. `only-if-cached` needs the
  `same-origin` mode, as the standard says. An external script or an image
  loads with the `crossorigin` attribute of its element: no attribute gives
  `no-cors` with `same-origin` credentials, `use-credentials` gives `cors` with
  `include` credentials, and another value gives `cors` with `same-origin`
  credentials. An image accepts an `opaque` response as loaded; a classic
  script reads the body of an allowed `no-cors` response through the internal
  `__zipFetchReadable` fetch, and `zip-net` still rejects a response that the
  Cross-Origin-Resource-Policy blocks.
- A `Request` body of a string, a `Blob`, a `URLSearchParams` or a `FormData`
  gives the request its `content-type` when the page set none: text, the type of
  the blob, the form encoding, or a multipart type. A buffer and a view of one
  give none. The bytes of a `Blob` come from the realm, so they reach the host
  without a promise.
- The browser adds two headers that the page never sees in `request.headers`:
  `accept: */*` when the page set none, and `origin` for a method other than
  `GET` or `HEAD`. A `cors` request and a same-origin request carry the page
  origin; a `no-cors` request to another origin carries `null`. The host adds
  `User-Agent`, `Accept-Language` and a `Content-Length: 0` for a body-less
  `POST`, `PUT` or `PATCH`. The HTTP client
  of `zip-net` adds `Accept-Encoding: gzip, deflate, br, zstd` when the page
  set none (`identity` when the request carries `Range`) and decodes the body
  before the page sees it; a body that does not decode fails the body stream,
  not the resolved response.
- A response to `HEAD` and a `101`, `103`, `204`, `205` or `304` response has no
  body: `Response.body` is `null` and `text()` answers an empty string. Any
  other response body is a `ReadableStream` of `src/net/js/stream/*.js`, the minimal
  class this realm installs before `src/net/js/*.js`: a source with `start`, `pull`
  and `cancel`, a controller with `enqueue`, `close` and `error`, a default
  reader and a BYOB reader (`getReader({mode: 'byob'})`, `read(view)` fills the
  view and returns the filled part, and bytes that do not fit stay queued).
  The body mixin also has `bytes()`. The bytes are enqueued in chunks of at
  most 16 KiB; a piece that arrives after the page cancelled the stream is
  dropped. A
  response that arrives whole is one buffered stream. A response with a head
  piece resolves `fetch` when the head arrives: each body piece of the transport
  is enqueued in the stream, the end closes it, and a network error after the
  head errors the stream with `TypeError` instead of rejecting the resolved
  promise. A cross-origin `no-cors` request resolves at its head with an opaque
  response and no readable body; the connection stays open for the stream. A
  response with no head piece, from the cache, from a `data:` URL or
  from a request that stops at a redirect, keeps the whole-response path.
- Aborting a `fetch` through its signal calls `__zipFetchCancel` with the
  request id. The host cancels the token of that request, which closes its
  socket, and the promise rejects with the abort reason or `AbortError`. A
  request that resolved with a stream errors the stream instead.
- Keepalive requests share a quota of 65,536 bytes across the live entries of
  `PENDING`: a new `keepalive` request whose body would pass the quota rejects
  with `TypeError` before it starts.
- `navigator.sendBeacon` is the `NavigatorBeacon` mixin, installed on
  `Navigator.prototype` by `src/beacon.js` (`src/beacon.rs`) after `sw`, in page
  and frame realms only. It sends a keepalive `POST` with credentials mode
  `include`, and the body gives its content type. A CORS-safelisted body uses
  mode `no-cors`, another body uses `cors` and its preflight, and a stream body
  throws `TypeError`. A body over 65,536 bytes, or one that would pass the
  keepalive quota in flight, returns `false` before any request starts. A
  finished beacon records one resource timing entry with initiator type
  `beacon`. A body of another realm (a parent `Blob`, `FormData`,
  `ArrayBuffer` or `URLSearchParams` passed to a frame) is read through its
  shared slot or tag, not through `instanceof`.
- A `same-origin` request that lands on another origin is a network error.
  A response keeps the `basic` type only when the page origin matches every
  hop of its chain; a chain that leaves the page origin gives `cors` for a
  `cors` request and `opaque` for a `no-cors` request. A URL with an opaque
  origin such as `data:` stays `basic`. A   `manual` redirect of a same-origin
  `no-cors` request is an opaque redirect, while a cross-origin one is a
  network error. An image redirect whose `Location` URL carries credentials is
  a network error when the request mode is `cors` and the target is another
  origin; any other image redirect drops the credentials before the next
  request starts.
- A body crosses the host boundary as one code point per byte, so binary
  content survives without an array buffer handle. `TextEncoder` and
  `TextDecoder` do not exist in the isolate, so `src/net/js/*.js` carries its own
  UTF-8 encoder and decoder.
- `crypto.subtle.digest` comes from `src/crypto.js`, installed in the page,
  frame and worker realms. It covers SHA-256 and resolves to an `ArrayBuffer`;
  another algorithm rejects with a `NotSupportedError`. `crypto.randomUUID`
  returns a version 4 RFC 4122 UUID from the host random source.
- `WebAssembly.compileStreaming` and `WebAssembly.instantiateStreaming` come
  from `src/wasm.js`, installed after `net` in the page, frame and worker
  realms, because V8 leaves the streaming functions to the host. They await
  the source, require a 2xx non-opaque `Response` whose `Content-Type` is
  exactly `application/wasm` and whose body is undisturbed and unlocked, read it
  expecting `Uint8Array` chunks (another chunk rejects with `TypeError`),
  then compile or instantiate through V8. The rest of the `WebAssembly`
  namespace is V8's own.
- A `fetch` of a `blob:` URL of the realm reads the blob from the object URL
  lookup without a socket; a blob URL whose inner URL has another origin is a
  network error, so a cross-origin script blob fails. A `<link rel=preload>`
  starts a `no-cors` fetch of its URL before it fires `load` or `error`, so a
  blocked preload fails. Hyperlink `ping` requests set `Content-Type:
  text/ping`, `Ping-To` and `Ping-From` with the internal `__zipPing` init
  marker, outside the `request-no-cors` header guard. A classic parser script
  decodes with its `charset` attribute first (UTF-16 without BOM needs it),
  then the response charset, then UTF-8. A `Range` field with one byte range answers `206`
  with `Content-Range` and the selected bytes; a range the standard rejects,
  such as several ranges, a suffix with no start or a start past the end, is a
  network error. `GET` and `HEAD` only; another method goes to the host.

- `URL` reads the `whatwg-url-parser` brick through `zip-net`, and the bridge
  returns the eleven fields of a parse in one NUL-separated string. A base is
  a string, or an object whose `href` is one, because the harness gives a page
a  plain `location` object. The setters go back through the brick, so a value
  a component cannot hold leaves the URL unchanged. A `searchParams` view of a
  URL rewrites its `search` on every mutation, and it re-reads that `search`
  when the URL changed under it.
- `Request` converts `RequestInit.privateToken` with the shared `PrivateToken`
  reader in `src/net/js/intro/private-token.ts` and stores the converted record.
  Bad enums, a missing required member, a non-sequence `issuers` value, an
  empty `issuers` list for `send-redemption-record`, an invalid issuer URL and a
  non-trustworthy issuer URL all throw `TypeError`. No token header reaches
  `zip-net` yet. `Document.hasPrivateToken` and `hasRedemptionRecord` resolve
  `false` for an active document and reject with `InvalidStateError` from the
  document's own realm when it has no active browsing context.
