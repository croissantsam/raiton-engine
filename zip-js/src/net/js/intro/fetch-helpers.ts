import { host as zipHost } from 'zip:host';
import { windowState } from '../../../shared/window-state';
import type { PendingEntry } from './types';
import type { AbortSignalLike, HeaderState, RequestState, ResponseState } from './types';
import { pageUrl } from './guards';
import { combinedValue } from './headers';
// ------------------------------------------------------------------ fetch --

export var PENDING = new Map<number, PendingEntry>();
export var KEEPALIVE_QUOTA = 65536;

// The host form of a header list: `name`, NUL, `value`, newline, repeated.
// A name is a token and a value holds no NUL and no line break, so the form
// is unambiguous.
export function flattenHeaders(list: [string, string][]): string {
  var rows: string[] = [];
  for (var index = 0; index < list.length; index++) {
    rows.push(list[index]![0] + '\0' + list[index]![1]);
  }
  return rows.join('\n');
}

// The host form of a request, with the name case the page first wrote.
export function flattenRequestHeaders(list: [string, string][], state: HeaderState): string {
  var rows: string[] = [];
  for (var index = 0; index < list.length; index++) {
    var name = list[index]![0];
    var shown =
      state.names !== undefined && state.names[name] !== undefined ? state.names[name]! : name;
    rows.push(shown + '\0' + list[index]![1]);
  }
  return rows.join('\n');
}

export function parseHeaders(flat: unknown): [string, string][] {
  var list: [string, string][] = [];
  if (typeof flat !== 'string' || flat === '') {
    return list;
  }
  var rows = flat.split('\n');
  for (var index = 0; index < rows.length; index++) {
    var split = rows[index]!.indexOf('\0');
    if (split === -1) {
      continue;
    }
    var name = rows[index]!.slice(0, split);
    if (name === '') {
      continue;
    }
    list.push([name.toLowerCase(), rows[index]!.slice(split + 1)]);
  }
  return list;
}

// The origin of a URL, or null when it does not parse.
export function originOf(href: string): string | null {
  try {
    return new globalThis.URL(href).origin;
  } catch (error) {
    return null;
  }
}

export function sameOrigin(left: string, right: string): boolean {
  var origin = originOf(left);
  return origin !== null && origin === originOf(right);
}

// Reports whether any hop of the response chain has another origin than
// the page. A URL with an opaque origin such as `data:` keeps a basic
// response, as the standard says.
export function chainCrossedOrigin(urlList: unknown, pageHref: string): boolean {
  if (typeof urlList !== 'string' || urlList === '') {
    return false;
  }
  var pageOrigin = originOf(pageHref);
  if (pageOrigin === null || pageOrigin === 'null') {
    return false;
  }
  var hops = urlList.split('\n');
  for (var index = 0; index < hops.length; index++) {
    var origin = originOf(hops[index]!);
    if (origin === null || origin === 'null') {
      continue;
    }
    if (origin !== pageOrigin) {
      return true;
    }
  }
  return false;
}

// The absolute form of a request URL, used to compare two origins. A relative
// URL resolves against the page, as the host will resolve it.
export function absoluteUrl(href: string): string {
  try {
    return new globalThis.URL(href, pageUrl()).href;
  } catch (error) {
    return href;
  }
}

// The serialized origin a request to the host carries, or `null` for a
// document in a sandboxed frame with an opaque origin.
export function pageOriginString() {
  if (windowState(globalThis)['opaqueOrigin'] === true) {
    return 'null';
  }
  return pageUrl();
}

// The page URL a response is compared against, with the opaque origin of a
// sandboxed frame kept as `null`.
export function pageOriginHref() {
  if (windowState(globalThis)['opaqueOrigin'] === true) {
    return 'null';
  }
  return absoluteUrl(pageUrl());
}

// A new signal that follows `signal`, as a cloned request gets its own
// signal that still aborts with the original controller.
export function cloneSignal(
  signal: AbortSignalLike | null | undefined,
): AbortSignalLike | null | undefined {
  if (signal === null || signal === undefined) {
    return signal;
  }
  if (
    typeof globalThis.AbortSignal === 'function' &&
    typeof globalThis.AbortSignal.any === 'function'
  ) {
    try {
      return globalThis.AbortSignal.any([
        signal as unknown as AbortSignal,
      ]) as unknown as AbortSignalLike;
    } catch (error) {
      // A signal of another realm is not in this realm's table; the
      // listener below follows it across the boundary.
    }
  }
  var controller = new globalThis.AbortController();
  if (signal.aborted === true) {
    controller.abort(signal.reason);
  } else if (typeof signal.addEventListener === 'function') {
    signal.addEventListener(
      'abort',
      function () {
        controller.abort(signal.reason);
      },
      { once: true },
    );
  }
  return controller.signal as unknown as AbortSignalLike;
}

// The rejection of a stopped request: the reason of its signal when it has
// one, else a `DOMException` named `AbortError`.
export function abortReason(
  signal: { aborted?: boolean; reason?: unknown } | null | undefined,
): unknown {
  if (signal !== null && signal !== undefined && signal.reason !== undefined) {
    return signal.reason;
  }
  return new globalThis.DOMException('signal is aborted without reason', 'AbortError');
}

// Parses a Range field value as "parse a single range header value" does
// with whitespace allowed. Returns `[start, end]` where either part may be
// null, or null when the value is not one byte range.
export function parseSingleRange(value: string): [number | null, number | null] | null {
  if (value.slice(0, 5) !== 'bytes') {
    return null;
  }
  var position = 5;
  var length = value.length;
  function skipWhitespace() {
    while (position < length) {
      var character = value.charAt(position);
      if (character !== ' ' && character !== '\t') {
        break;
      }
      position += 1;
    }
  }
  function digits() {
    var start = position;
    while (position < length) {
      var code = value.charCodeAt(position);
      if (code < 0x30 || code > 0x39) {
        break;
      }
      position += 1;
    }
    return value.slice(start, position);
  }
  skipWhitespace();
  if (position >= length || value.charAt(position) !== '=') {
    return null;
  }
  position += 1;
  skipWhitespace();
  var startDigits = digits();
  skipWhitespace();
  if (position >= length || value.charAt(position) !== '-') {
    return null;
  }
  position += 1;
  skipWhitespace();
  var endDigits = digits();
  if (position < length) {
    return null;
  }
  if (startDigits === '' && endDigits === '') {
    return null;
  }
  var start = startDigits === '' ? null : parseInt(startDigits, 10);
  var end = endDigits === '' ? null : parseInt(endDigits, 10);
  if (start !== null && end !== null && start > end) {
    return null;
  }
  return [start, end];
}

// Builds the response of a fetch of a blob URL of the realm, with the
// single-range rule of the Fetch standard. Returns null for a network
// error: another method, an unknown blob URL or a bad Range.
export function blobFetch(record: RequestState, url: string): ResponseState | null {
  if (record.method !== 'GET' && record.method !== 'HEAD') {
    return null;
  }
  if (
    typeof zipHost.__zipObjectUrl !== 'function' ||
    typeof Blob !== 'function' ||
    typeof (Blob as unknown as { __bytes?: unknown }).__bytes !== 'function'
  ) {
    return null;
  }
  var blob = zipHost.__zipObjectUrl(url);
  if (blob === undefined || blob === null) {
    return null;
  }
  var bytes = (Blob as unknown as { __bytes: (b: unknown) => Uint8Array }).__bytes(blob);
  var type =
    typeof (blob as unknown as { type?: unknown }).type === 'string'
      ? (blob as unknown as { type: string }).type
      : '';
  var rangeValue = combinedValue(record.state.list, 'range');
  var status = 200;
  var statusText = 'OK';
  var body = bytes;
  var headers: [string, string][] = [
    ['content-type', type],
    ['content-length', String(bytes.length)],
  ];
  if (rangeValue !== null) {
    var range = parseSingleRange(rangeValue);
    if (range === null) {
      return null;
    }
    var fullLength = bytes.length;
    var start = range[0]!;
    var end = range[1]!;
    if (start === null) {
      if (end > fullLength) {
        end = fullLength;
      }
      start = fullLength - end;
      end = start + end - 1;
    } else {
      if (start >= fullLength) {
        return null;
      }
      if (end === null || end >= fullLength) {
        end = fullLength - 1;
      }
    }
    if (end < start) {
      return null;
    }
    status = 206;
    statusText = 'Partial Content';
    body = bytes.slice(start, end + 1);
    headers = [
      ['content-type', type],
      ['content-length', String(end - start + 1)],
      ['content-range', 'bytes ' + start + '-' + end + '/' + fullLength],
    ];
  }
  return {
    status: status,
    statusText: statusText,
    type: 'basic',
    url: url,
    redirected: false,
    nullBody: record.method === 'HEAD',
    signal: record.signal,
    state: { list: headers, guard: 'immutable' },
    bodyUsed: false,
    buffer: record.method === 'HEAD' ? null : body,
    stream: null,
  };
}

// The `Sec-Fetch-Site` value of one hop from the page to `target`, with the
// same scheme and host suffix rule as the engine.
export function fetchSite(pageHref: string, target: string): string {
  var pageOrigin = originOf(pageHref);
  if (pageOrigin === null || pageOrigin === 'null') return 'cross-site';
  var targetOrigin = originOf(target);
  if (targetOrigin === null) return 'cross-site';
  if (pageOrigin === targetOrigin) return 'same-origin';
  try {
    var page = new globalThis.URL(pageHref);
    var url = new globalThis.URL(target);
    if (page.protocol !== url.protocol) return 'cross-site';
    var left = page.hostname.replace(/\.$/, '').toLowerCase();
    var right = url.hostname.replace(/\.$/, '').toLowerCase();
    var ip = function (host: string) {
      return /^[0-9.]+$/.test(host) || host.charAt(0) === '[';
    };
    if (ip(left) || ip(right)) return 'cross-site';
    if (left === right || left.endsWith('.' + right) || right.endsWith('.' + left)) {
      return 'same-site';
    }
  } catch (error) {}
  return 'cross-site';
}

// Lowers the site along a redirect chain as the Fetch Metadata standard asks.
export function nextSite(current: string, pageHref: string, target: string): string {
  if (current === '' || current === 'none' || current === 'cross-site') return current;
  var hop = fetchSite(pageHref, target);
  if (hop === 'same-origin') return current;
  if (hop === 'same-site') return current === 'same-origin' ? 'same-site' : current;
  return 'cross-site';
}
