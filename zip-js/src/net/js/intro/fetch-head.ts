import { host as zipHost } from 'zip:host';
import { windowState } from '../../../shared/window-state';
import type { FetchController, PendingEntry, ResponseState, StreamLike } from './types';
import {
  PENDING,
  chainCrossedOrigin,
  originOf,
  pageOriginHref,
  parseHeaders,
  sameOrigin,
} from './fetch-helpers';
import { responseFor } from './response';
import { fromByteStringBody } from './bytes';
export function startFetchHead(
  pending: PendingEntry,
  status: number,
  statusText: unknown,
  flatHeaders: unknown,
  url: unknown,
  redirected: unknown,
  urlList: unknown,
) {
  if (pending.head === true || (status >= 300 && status <= 399)) {
    return;
  }
  var finalUrl = typeof url === 'string' && url !== '' ? url : pending.url;
  var pageHref = pageOriginHref();
  var finalOrigin = originOf(finalUrl);
  var opaqueOrigin = finalOrigin === null || finalOrigin === 'null';
  var same = opaqueOrigin || sameOrigin(pageHref, finalUrl);
  var crossed = !opaqueOrigin && chainCrossedOrigin(urlList, pageHref);
  if (pending.mode === 'same-origin' && !same) {
    return;
  }
  if (pending.readable !== true && pending.mode === 'no-cors' && (!same || crossed)) {
    // A cross-origin `no-cors` request resolves with an opaque response as
    // soon as its head arrives; it has no body the page can read.
    pending.head = true;
    pending.resolve(
      responseFor({
        status: 0,
        statusText: '',
        type: 'opaque',
        url: '',
        redirected: false,
        signal: pending.signal,
        state: { list: [], guard: 'immutable' },
        bodyUsed: false,
        buffer: new Uint8Array(0),
        stream: null,
      }),
    );
    return;
  }
  var responseType = pending.mode === 'cors' && (!same || crossed) ? 'cors' : 'basic';
  var nullBody =
    status === 101 ||
    status === 103 ||
    status === 204 ||
    status === 205 ||
    status === 304 ||
    pending.method === 'HEAD';
  var record: ResponseState = {
    status: status,
    statusText: typeof statusText === 'string' ? statusText : '',
    type: responseType,
    url: finalUrl,
    redirected: redirected === true,
    nullBody: nullBody,
    signal: pending.signal,
    state: { list: parseHeaders(flatHeaders), guard: 'immutable' },
    bodyUsed: false,
    buffer: null,
    stream: null,
  };
  if (!nullBody) {
    record.stream = new globalThis.ReadableStream({
      start: function (controller: FetchController) {
        pending.controller = controller;
      },
    }) as unknown as StreamLike;
  }
  pending.head = true;
  pending.record = record;
  pending.resolve(responseFor(record));
}

// The host calls this once for each finished request.

// The host calls this for each piece of a response that streams in.

// Installs the host bridges that settle a response and deliver its parts.
export function installFetchBridges(): void {
  zipHost.__zipNetSettle = function (
    id: number,
    ok: unknown,
    status: number,
    statusText: unknown,
    flatHeaders: unknown,
    bodyText: unknown,
    url: string,
    redirected: unknown,
    urlList: unknown,
  ) {
    // A frame that navigated away is no longer active: its requests are
    // cancelled without an event, as a browser does.
    if (windowState(globalThis)['frameActive'] === false) {
      return;
    }
    // `XMLHttpRequest` starts through the same bridge, so it takes its own
    // identifiers first.
    var xhr = zipHost.__zipXhrPending as unknown as
      | {
          get: (id: unknown) => ((...args: unknown[]) => void) | undefined;
          delete: (id: unknown) => unknown;
        }
      | null
      | undefined;
    if (xhr !== undefined && xhr !== null) {
      var settle = xhr.get(id);
      if (settle !== undefined) {
        xhr.delete(id);
        settle(ok, status, statusText, flatHeaders, bodyText, url);
        return;
      }
    }
    var pending = PENDING.get(id);
    if (pending === undefined) {
      return;
    }
    PENDING.delete(id);
    if (
      pending.onAbort !== null &&
      pending.signal !== null &&
      pending.signal !== undefined &&
      typeof pending.signal.removeEventListener === 'function'
    ) {
      pending.signal.removeEventListener('abort', pending.onAbort);
    }
    if (pending.head === true) {
      if (ok === true) {
        var streamed = pending.record;
        if (streamed !== null && streamed !== undefined) {
          var finalUrl = typeof url === 'string' && url !== '' ? url : pending.url;
          var pageHref = pageOriginHref();
          var finalOrigin = originOf(finalUrl);
          var opaqueOrigin = finalOrigin === null || finalOrigin === 'null';
          var same = opaqueOrigin || sameOrigin(pageHref, finalUrl);
          var crossed = !opaqueOrigin && chainCrossedOrigin(urlList, pageHref);
          streamed.url = finalUrl;
          streamed.redirected = redirected === true;
          streamed.type = pending.mode === 'cors' && (!same || crossed) ? 'cors' : 'basic';
        }
        if (pending.controller !== null) {
          pending.controller.close();
        }
      } else if (pending.controller !== null) {
        pending.controller.error(new TypeError('Failed to fetch'));
      }
      return;
    }
    if (ok !== true) {
      pending.reject(new TypeError('Failed to fetch'));
      return;
    }
    var finalUrl = typeof url === 'string' && url !== '' ? url : pending.url;
    if (
      redirected === true &&
      pending.cspKind !== undefined &&
      pending.cspKind !== null &&
      pending.cspKind !== 'none' &&
      pending.cspDocument !== null &&
      typeof zipHost.__zipCSPAllowFetch === 'function' &&
      zipHost.__zipCSPAllowFetch(
        pending.cspDocument,
        pending.cspKind,
        finalUrl,
        pending.cspExtra,
      ) === false
    ) {
      pending.reject(new TypeError('Failed to fetch'));
      return;
    }
    var pageHref = pageOriginHref();
    var finalOrigin = originOf(finalUrl);
    var opaqueOrigin = finalOrigin === null || finalOrigin === 'null';
    var same = opaqueOrigin || sameOrigin(pageHref, finalUrl);
    var crossed = !opaqueOrigin && chainCrossedOrigin(urlList, pageHref);
    if (status >= 300 && status <= 399 && pending.exposeRedirect === true) {
      pending.resolve(
        responseFor({
          status: status,
          statusText: typeof statusText === 'string' ? statusText : '',
          type: 'basic',
          url: finalUrl,
          redirected: redirected === true,
          nullBody: false,
          signal: pending.signal,
          state: { list: parseHeaders(flatHeaders), guard: 'immutable' },
          bodyUsed: false,
          buffer: fromByteStringBody(typeof bodyText === 'string' ? bodyText : ''),
          stream: null,
        }),
      );
      return;
    }
    if (status >= 300 && status <= 399) {
      // `error` turns a redirect into a network error, and `manual` hands the
      // page an opaque redirect: no status, no header, no body.
      if (pending.redirect === 'error') {
        pending.reject(new TypeError('Failed to fetch'));
        return;
      }
      if (pending.redirect === 'manual') {
        // A cross-origin `no-cors` request cannot look at a redirect at all:
        // the standard makes it a network error instead of an opaque
        // redirect, while a same-origin one still gets the opaque redirect.
        if (pending.mode === 'no-cors' && !sameOrigin(pageHref, finalUrl)) {
          pending.reject(new TypeError('Failed to fetch'));
          return;
        }
        pending.resolve(
          responseFor({
            status: 0,
            statusText: '',
            type: 'opaqueredirect',
            url: finalUrl,
            redirected: false,
            signal: pending.signal,
            state: { list: [], guard: 'immutable' },
            bodyUsed: false,
            buffer: new Uint8Array(0),
            stream: null,
          }),
        );
        return;
      }
    }
    // A `same-origin` request that lands on another origin is a network error.
    // The page's own URL is the origin a response is compared against; a URL
    // with an opaque origin such as `data:` matches itself.
    if (pending.mode === 'same-origin' && !same) {
      pending.reject(new TypeError('Failed to fetch'));
      return;
    }
    // A `no-cors` request sees a basic response only when every hop of the
    // response chain is same-origin; anything else is opaque: no status, no
    // header, no body. An internal readable caller gets the basic response.
    if (pending.readable !== true && pending.mode === 'no-cors' && (!same || crossed)) {
      pending.resolve(
        responseFor({
          status: 0,
          statusText: '',
          type: 'opaque',
          url: '',
          redirected: false,
          signal: pending.signal,
          state: { list: [], guard: 'immutable' },
          bodyUsed: false,
          buffer: new Uint8Array(0),
          stream: null,
        }),
      );
      return;
    }
    // A `cors` request to another origin, or one whose chain crossed another
    // origin, has the `cors` type; a same-origin one keeps `basic`.
    var responseType = pending.mode === 'cors' && (!same || crossed) ? 'cors' : 'basic';
    // A null-body status and the reply to HEAD have no body at all.
    var nullBody =
      status === 101 ||
      status === 103 ||
      status === 204 ||
      status === 205 ||
      status === 304 ||
      pending.method === 'HEAD';
    // The header list of a response is immutable: a script reads it.
    var record: ResponseState = {
      status: status,
      statusText: typeof statusText === 'string' ? statusText : '',
      type: responseType,
      url: finalUrl,
      redirected: redirected === true,
      nullBody: nullBody,
      signal: pending.signal,
      state: { list: parseHeaders(flatHeaders), guard: 'immutable' },
      bodyUsed: false,
      buffer: nullBody ? null : fromByteStringBody(typeof bodyText === 'string' ? bodyText : ''),
      stream: null,
    };
    pending.resolve(responseFor(record));
  } as unknown as (...args: unknown[]) => unknown;
  zipHost.__zipNetPart = function (
    id: number,
    kind: number,
    status: number,
    text: unknown,
    headers: unknown,
    url: string,
    redirected: unknown,
    urlList: unknown,
  ) {
    if (windowState(globalThis)['frameActive'] === false) {
      return;
    }
    var parts = zipHost.__zipXhrParts as unknown as
      | { get: (id: unknown) => ((...args: unknown[]) => void) | undefined }
      | null
      | undefined;
    if (parts !== undefined && parts !== null) {
      var receive = parts.get(id);
      if (receive !== undefined) {
        if (kind === 0) {
          receive('head', status, text, headers, url);
        } else {
          receive('chunk', headers);
        }
        return;
      }
    }
    var pending = PENDING.get(id);
    if (pending === undefined) {
      return;
    }
    if (kind === 0) {
      startFetchHead(pending, status, text, headers, url, redirected, urlList);
      return;
    }
    if (kind === 1) {
      if (
        pending.head !== true ||
        pending.controller === null ||
        pending.record === null ||
        pending.record === undefined ||
        pending.record.nullBody === true
      ) {
        return;
      }
      try {
        pending.controller.enqueue(fromByteStringBody(typeof headers === 'string' ? headers : ''));
      } catch (error) {
        // The page cancelled or errored the body stream: drop the rest.
      }
    }
  } as unknown as (...args: unknown[]) => unknown;
}
