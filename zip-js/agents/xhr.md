# XMLHttpRequest — zip-js invariants

[Back to zip-js/AGENTS.md](../AGENTS.md)

- `XMLHttpRequestUpload` is the interface of `xhr.upload`, so a test can read
  `instanceof` on the target of an upload event. A request with no body
  completes its upload at once and fires no upload event.
- `XMLHttpRequest` starts through the same host bridge as `fetch` and settles
  through the same call. A header value keeps no leading or trailing HTTP
  whitespace before it is checked, so a lone LF or CR is accepted and NUL, CR
  and LF inside a value throw `SyntaxError`.
- `XMLHttpRequest.send` reads its body as the standard does. A
  `URLSearchParams` body is form-encoded and carries
  `application/x-www-form-urlencoded;charset=UTF-8` when the author set no
  `Content-Type`; a charset parameter the author set becomes UTF-8; a string
  body is a USVString of UTF-8 bytes, one code point per byte, so a lone
  surrogate reaches the server as U+FFFD; a `Document` body is its root
  element markup encoded as UTF-8; an `ArrayBuffer` or a view of one is its
  bytes and implies no type; a `SharedArrayBuffer`, or a view of one, throws
  `TypeError`; `GET` and `HEAD` send neither a body nor a type.
- A `blob` response carries the final MIME type, parsed and serialized by the
  algorithms of the MIME Sniffing standard: the override wins, the response
  `Content-Type` follows, and `text/xml` is the last resort, while a
  `overrideMimeType` that does not parse becomes `application/octet-stream`.
  The final charset is the override charset, then the response charset, then
  UTF-8; an override without a charset keeps the response charset, and a label
  the realm's `TextDecoder` does not know falls back to UTF-8. The Shift_JIS
  labels decode through the jis0208 index in `xhr_jis0208.txt`, because the
  realm's `TextDecoder` reads only UTF-8 and windows-1252. `responseXML`
  parses an HTML or XML final type with the `DOMParser` of the realm, keeps
  `null` for an empty response type with an HTML type, and stays `null` after
  an abort or a network error.
- `XMLHttpRequest` sets the status and the headers before the state reaches
  `HEADERS_RECEIVED`, combines every value of one response header name with a
  comma in `getResponseHeader`, and clears the response before the
  `readystatechange` of the state an `abort()` ends.
- An asynchronous `XMLHttpRequest` asks the host for response progress and
  receives the head and each body piece through `__zipNetPart`. The head moves
  the state to `HEADERS_RECEIVED` with the status, headers and `responseURL`;
  each body piece moves it to `LOADING` and fires `progress` before `DONE`. A
  response that reports no piece takes the whole-response path. `abort()` and
  a network error clear the status, headers, text and URL before the state
  they end, and a network error clears them after a streamed body.
- A script element of a `responseXML` document is already started, because
  `responseXML` parses its XML with scripting disabled. `document.importNode`
  copies the started mark to the matching script elements of the copy, so an
  imported script does not run when it connects. `document.permissionsPolicy`
  lists `sync-xhr` in `features()`, the Permissions Policy feature that
  `XMLHttpRequest` integrates with.
- A tree write that connects a classic script element with a non-empty `src`
  marks it started at once and runs its text in a task, so a synchronous
  `XMLHttpRequest` that follows the insertion ends before the script runs.
  `__zipLoadScriptSource` gives the text, response type and `nosniff` flag: a
  `data:` URL is decoded by this crate and any other URL comes from the host
  script loader. An image, audio or video type, `text/csv`, or a type that is
  not JavaScript on a `nosniff` response blocks the script: it does not run and
  fires `error`. A script that loads runs and then fires `load`.

- `URL.createObjectURL` keeps a blob under `blob:<origin>/N` in a store shared
  by every realm of the thread, so a popup, frame or worker can read a blob URL
  that another realm made, and `__zipObjectUrl` reads it back. An
  `XMLHttpRequest` of such a URL answers from the blob, never from the host:
  `200` with the blob type, or `206` with `Content-Range` for one
  `Range: bytes=` spec. Another unit, several ranges, a start past the end or a
  reversed range is a network error, and a synchronous request throws
  `NetworkError` for it.
- `responseType` takes the six names and ignores any other, throws
  `InvalidStateError` at `LOADING` and `DONE`, and also works on a synchronous
  request. `responseText` throws for a non-text type. `response`
  reads an `ArrayBuffer`, a `Blob` typed by `overrideMimeType` or the response
  `Content-Type`, the parsed JSON, or `null` before the response is done.
  `responseText` and `response` decode by the charset of the final type, UTF-8
  when none names one, and drop a BOM. A `blob` response keeps its media type
  as written, so `charset=GBK` keeps its case. `getAllResponseHeaders` joins
  the fields of one name with `, ` on a single line, in sorted name order. `withCredentials` throws
  outside `UNSENT` and `OPENED` and after `send`, and `timeout` throws on a
  blocking request.
- `send()` on a request opened with `async` false runs on the page thread and
  returns at `DONE`, with `status`, `responseText`, `response`, `responseURL`
  and `getAllResponseHeaders` ready. It fires no `loadstart`, no `progress` and
  no upload event. A failure goes to `DONE` and throws `NetworkError`. A
  `Blob` body sends its stored bytes, with its type as the content type only
  when it has one.
- An asynchronous `timeout` counts from `send()`; changing it in flight leaves
  the elapsed time counted against the new value, and a remaining time of zero
  or less times out on a zero-delay timer. A timeout cancels the host request,
  sets `DONE` with status 0, fires `timeout` then `loadend`, and returns to
  `UNSENT` without an abort event. The timer uses `__zipRequestTimer` when a
  host offers it, so a network timeout can fire while the request is on the
  wire. `window.stop()` cancels every active request, and an error thrown by an
  `on*` handler is reported to the `error` event of `window`. `Window` is the
  interface of the global object: a realm whose page script checks
  `self instanceof Window` must build its global chain before the test runs.
- `XMLHttpRequest.setPrivateToken` throws `InvalidStateError` unless the request
  is `OPENED` and has not been sent, before it reads its argument. It converts
  the `PrivateToken` dictionary with the same helper as
  `RequestInit.privateToken`: required `version` `"1"` and `operation` enum,
  optional `refreshPolicy` enum with default `"none"`, and an `issuers`
  sequence. A `send-redemption-record` operation needs a non-empty `issuers`
  list, and each issuer must be an absolute URL that is potentially trustworthy
  (`https:` or a loopback `http:` host). The record keeps the value; no token
  header is sent yet.
