import { host as zipHost } from 'zip:host';
import { windowState } from '../../../shared/window-state';
import type { RequestSnapshot } from './types';
import type {
  AbortSignalLike,
  FetchInitBag,
  HeadersLike,
  PendingEntry,
  RequestInitLike,
  ResponseLike,
} from './types';
import { REQUESTS } from './state';
import { responseFor } from './response';
import { responseRecord } from './body';
import {
  KEEPALIVE_QUOTA,
  PENDING,
  abortReason,
  absoluteUrl,
  blobFetch,
  fetchSite,
  flattenRequestHeaders,
  nextSite,
  originOf,
  pageOriginString,
} from './fetch-helpers';
import { toByteStringBody } from './bytes';
import { combinedValue } from './headers';
import { defaultReferrer, pageUrl } from './guards';
// The storage access context of this realm's document: its top-level
// origin, its own origin and whether it has access. The cookie jar reads it.
function storageAccessFields(): [string, string, boolean] {
  var state = windowState(globalThis);
  if (typeof state['storageAccessContext'] === 'function') {
    try {
      var ctx = (
        state['storageAccessContext'] as () => {
          topLevelOrigin?: unknown;
          origin?: unknown;
          hasAccess?: unknown;
        }
      )();
      if (ctx && typeof ctx === 'object') {
        return [String(ctx.topLevelOrigin || ''), String(ctx.origin || ''), ctx.hasAccess === true];
      }
    } catch (error) {}
  }
  return ['', '', false];
}

export function fetch(input: unknown, init?: RequestInitLike | null): Promise<ResponseLike> {
  return fetchInternal(input, init, false, false, 'connect-src', undefined, false, 'fetch');
}

// Runs fetch. An internal caller with `readable` true reads the body of a
// `no-cors` response to another origin, as a classic script or an image
// load does before the page sees anything.
export function cspDocument(): unknown {
  if (typeof document !== 'undefined' && document !== null) return document;
  if (zipHost.__zipCSPWorkerDocument) return zipHost.__zipCSPWorkerDocument;
  return null;
}

export function fetchInternal(
  input: unknown,
  init: RequestInitLike | null | undefined,
  readable: boolean,
  exactReferrer: boolean,
  kind: string,
  extraCsp: unknown,
  exposeRedirect: boolean,
  destination: string,
  siteHint: string = '',
): Promise<ResponseLike> {
  var cspDoc = cspDocument();
  var upgradeable =
    destination === 'audio' ||
    destination === 'audio-tag' ||
    destination === 'video' ||
    destination === 'video-tag' ||
    destination === 'track' ||
    destination === 'image' ||
    destination === 'img' ||
    destination === 'img-tag';
  if (
    kind === 'none' ||
    cspDoc === null ||
    typeof zipHost.__zipCSPAllowFetch !== 'function' ||
    typeof zipHost.__zipCSPHasPolicies !== 'function' ||
    (zipHost.__zipCSPHasPolicies(cspDoc) !== true && !upgradeable)
  ) {
    return fetchInternalCore(
      input,
      init,
      readable,
      exactReferrer,
      kind,
      extraCsp,
      exposeRedirect,
      destination,
      siteHint,
    ) as Promise<ResponseLike>;
  }
  var request: RequestSnapshot;
  try {
    request = new (Request as unknown as new (
      input: unknown,
      init?: RequestInitLike | null,
    ) => RequestSnapshot)(input, init);
  } catch (error) {
    return Promise.reject(error);
  }
  var initialUrl = request.url;
  var record = REQUESTS.get(request)!;
  if (record.redirect !== 'follow' || (record.method !== 'GET' && record.method !== 'HEAD')) {
    return fetchInternalCore(
      request,
      undefined,
      readable,
      exactReferrer,
      kind,
      extraCsp,
      exposeRedirect,
      destination,
      siteHint,
    ) as Promise<ResponseLike>;
  }
  var hops = 0;
  function step(current: RequestSnapshot): Promise<ResponseLike> {
    return (
      fetchInternalCore(
        current,
        { redirect: 'manual' },
        readable,
        exactReferrer,
        kind,
        extraCsp,
        true,
        destination,
        siteHint,
      ) as Promise<ResponseLike>
    ).then(function (response: ResponseLike) {
      if (response.status >= 300 && response.status <= 399) {
        if (hops >= 20) throw new TypeError('Failed to fetch');
        var location = response.headers.get('location');
        if (!location) throw new TypeError('Failed to fetch');
        var next = new URL(location, response.url || current.url).href;
        if (next.indexOf('http:') !== 0 && next.indexOf('https:') !== 0) {
          throw new TypeError('Failed to fetch');
        }
        var redirectExtra: FetchInitBag = {};
        if (extraCsp && typeof extraCsp === 'object') {
          for (var extraKey in extraCsp)
            redirectExtra[extraKey] = (extraCsp as Record<string, unknown>)[extraKey];
        }
        redirectExtra.blockedURI = initialUrl;
        if (zipHost.__zipCSPAllowFetch(cspDoc, kind, next, redirectExtra) === false) {
          throw new TypeError('Failed to fetch');
        }
        hops += 1;
        var pageHref = pageOriginString();
        siteHint = nextSite(
          siteHint === '' ? fetchSite(pageHref, initialUrl) : siteHint,
          pageHref,
          next,
        );
        return step(
          new (Request as unknown as new (
            input: unknown,
            init?: RequestInitLike | null,
          ) => RequestSnapshot)(next, {
            method: current.method,
            headers: current.headers,
            credentials: current.credentials,
            mode: current.mode,
            referrer: current.referrer,
            referrerPolicy: current.referrerPolicy,
            cache: current.cache,
            keepalive: current.keepalive,
            signal: current.signal,
            redirect: 'follow',
          }),
        );
      }
      if (hops > 0) {
        var finalRecord = responseRecord(response);
        if (finalRecord !== null && finalRecord !== undefined) {
          finalRecord.redirected = true;
        }
      }
      return response;
    });
  }
  return step(request);
}

export function fetchInternalCore(
  input: unknown,
  init: RequestInitLike | null | undefined,
  readable: boolean,
  exactReferrer: boolean,
  kind: string,
  extraCsp: unknown,
  exposeRedirect: boolean,
  destination: string,
  siteHint: string,
): Promise<object> {
  return new Promise(function (
    resolve: (value: object) => void,
    reject: (reason?: unknown) => void,
  ) {
    var request: RequestSnapshot;
    try {
      request = new (Request as unknown as new (
        input: unknown,
        init?: RequestInitLike | null,
      ) => RequestSnapshot)(input, init);
    } catch (error) {
      reject(error);
      return;
    }
    var initialUrl = request.url;
    var record = REQUESTS.get(request)!;
    var signal = record.signal;
    if (signal !== null && signal !== undefined && signal.aborted === true) {
      var reason = abortReason(signal);
      if (
        record.stream !== null &&
        record.stream !== undefined &&
        typeof record.stream.cancel === 'function'
      ) {
        try {
          void record.stream.cancel(reason);
        } catch (error) {}
      }
      reject(reason);
      return;
    }
    var keepaliveBytes = 0;
    if (record.keepalive === true) {
      if (record.stream !== null && record.stream !== undefined) {
        reject(new TypeError('A keepalive request cannot have a stream body'));
        return;
      }
      keepaliveBytes =
        record.buffer === null || record.buffer === undefined ? 0 : record.buffer.length;
      var usedQuota = 0;
      PENDING.forEach(function (entry) {
        if (entry.keepaliveBytes > 0) {
          usedQuota += entry.keepaliveBytes;
        }
      });
      if (usedQuota + keepaliveBytes > KEEPALIVE_QUOTA) {
        reject(new TypeError('Keepalive quota exceeded'));
        return;
      }
    }
    var target = absoluteUrl(record.url);
    if (kind === undefined || kind === null) kind = 'connect-src';
    var cspDoc = cspDocument();
    if (typeof zipHost.__zipMixedContentURL === 'function') {
      var mixedUrl = zipHost.__zipMixedContentURL(target, destination || 'fetch', cspDoc) as
        | string
        | null;
      if (mixedUrl === null) {
        reject(new TypeError('Failed to fetch'));
        return;
      }
      if (mixedUrl !== target) {
        record.url = mixedUrl;
        target = mixedUrl;
      }
    }
    if (
      kind !== 'none' &&
      cspDoc !== null &&
      typeof zipHost.__zipCSPAllowFetch === 'function' &&
      zipHost.__zipCSPAllowFetch(cspDoc, kind, target, extraCsp) === false
    ) {
      reject(new TypeError('Failed to fetch'));
      return;
    }
    if (target.slice(0, 5) === 'blob:') {
      // A blob URL belongs to the origin that created it: another page cannot
      // read it through a cross-origin request.
      var blobOrigin = originOf(target.slice(5));
      var blobPageOrigin = originOf(pageUrl());
      if (
        blobOrigin !== null &&
        blobOrigin !== 'null' &&
        blobPageOrigin !== null &&
        blobPageOrigin !== 'null' &&
        blobOrigin !== blobPageOrigin
      ) {
        reject(new TypeError('Failed to fetch'));
        return;
      }
      var local = blobFetch(record, target);
      if (local === null) {
        reject(new TypeError('Failed to fetch'));
        return;
      }
      resolve(responseFor(local));
      return;
    }
    if (target.indexOf('/__zip-push/') !== -1) {
      var deliver = (
        zipHost as unknown as {
          __zipPushDeliver?: (
            method: string,
            url: string,
            body: string,
            encoding: string,
            ttl: string,
          ) => number;
        }
      ).__zipPushDeliver;
      if (typeof deliver === 'function') {
        var pushBody = record.buffer === null ? '' : toByteStringBody(record.buffer);
        var pushStatus = deliver(
          record.method,
          target,
          pushBody,
          combinedValue(record.state.list, 'content-encoding') ?? '',
          combinedValue(record.state.list, 'ttl') ?? '',
        );
        if (typeof pushStatus === 'number' && pushStatus > 0) {
          resolve(
            responseFor({
              status: pushStatus,
              statusText: pushStatus === 201 ? 'Created' : 'Bad Request',
              type: 'basic',
              url: target,
              redirected: false,
              nullBody: false,
              signal: record.signal,
              state: { list: [['content-length', '0']], guard: 'immutable' },
              bodyUsed: false,
              buffer: new Uint8Array(0),
              stream: null,
            }),
          );
          return;
        }
      }
    }
    if (typeof zipHost.__zipFetchStart !== 'function') {
      reject(new TypeError('fetch is not supported by this host'));
      return;
    }
    var body = record.buffer === null ? null : toByteStringBody(record.buffer);
    // The browser adds `origin` for a method other than GET or HEAD to the
    // request it sends, although it does not show in the request headers.
    // The `accept` and `accept-language` defaults are added on the wire by
    // the transport for the same reason.
    var wire = record.state.list.slice();
    if (
      record.method !== 'GET' &&
      record.method !== 'HEAD' &&
      combinedValue(wire, 'origin') === null
    ) {
      // A CORS request sends the serialized origin of the page. A no-CORS
      // request sends it only when the target is same-origin; another origin
      // gets the opaque origin `null`.
      var pageOrigin = originOf(pageUrl());
      var serializedOrigin = pageOrigin === null ? 'null' : pageOrigin;
      if (
        record.mode === 'cors' ||
        (pageOrigin !== null && pageOrigin !== 'null' && originOf(target) === pageOrigin)
      ) {
        wire.push(['origin', serializedOrigin]);
      } else {
        wire.push(['origin', 'null']);
      }
    }
    var wireReferrer =
      record.referrer === ''
        ? defaultReferrer()
        : record.referrer === 'no-referrer'
          ? ''
          : record.referrer;
    // A referrer from another origin is overridden by the origin of the
    // client, as the standard says. A CSS resource request names the
    // stylesheet that declared it and keeps that referrer.
    if (
      exactReferrer !== true &&
      record.referrer !== '' &&
      record.referrer !== 'no-referrer' &&
      originOf(record.referrer) !== originOf(pageUrl())
    ) {
      wireReferrer = defaultReferrer();
    }
    var documentPolicy = '';
    if (
      typeof document !== 'undefined' &&
      typeof (document as unknown as { __zipReferrerPolicy?: unknown }).__zipReferrerPolicy ===
        'string'
    ) {
      documentPolicy = (document as unknown as { __zipReferrerPolicy: string }).__zipReferrerPolicy;
    } else {
      var realmPolicy = windowState(globalThis)['referrerPolicy'];
      if (typeof realmPolicy === 'string') {
        documentPolicy = realmPolicy;
      }
    }
    var wirePolicy = record.referrerPolicy === '' ? documentPolicy : record.referrerPolicy;
    // `Sec-Fetch-Dest` names what the response is for. A plain `fetch` and a
    // beacon ask for nothing in particular, which the field calls `empty`.
    var fetchDestination =
      destination === 'fetch' || destination === 'beacon' || destination === ''
        ? 'empty'
        : destination;
    var access = storageAccessFields();
    var id = zipHost.__zipFetchStart(
      record.method,
      record.url,
      flattenRequestHeaders(wire, record.state),
      body,
      record.redirect,
      wireReferrer,
      wirePolicy,
      record.cache,
      record.credentials,
      record.mode,
      false,
      true,
      pageOriginString(),
      fetchDestination,
      siteHint,
      access[0],
      access[1],
      access[2],
    );
    if (typeof id !== 'number' || id < 0) {
      reject(new TypeError('Failed to fetch'));
      return;
    }
    var pending: PendingEntry = {
      resolve: resolve,
      reject: reject,
      url: record.url,
      method: record.method,
      mode: record.mode,
      readable: readable,
      exposeRedirect: exposeRedirect === true,
      redirect: record.redirect,
      signal: signal,
      onAbort: null,
      head: false,
      record: null,
      controller: null,
      keepaliveBytes: keepaliveBytes,
      cspKind: kind,
      cspExtra: extraCsp,
      cspDocument: cspDocument(),
    };
    PENDING.set(id as number, pending);
    if (signal !== null && signal !== undefined && typeof signal.addEventListener === 'function') {
      pending.onAbort = function () {
        if (PENDING.get(id as number) !== pending) {
          return;
        }
        PENDING.delete(id as number);
        if (typeof zipHost.__zipFetchCancel === 'function') {
          zipHost.__zipFetchCancel(id as number);
        }
        if (pending.head === true) {
          if (pending.controller !== null) {
            pending.controller.error(abortReason(signal));
          }
          return;
        }
        reject(abortReason(signal));
      };
      signal.addEventListener('abort', pending.onAbort);
    }
  });
}

// Builds the response of a fetch when its head arrives, before its body.
// A redirect, a reply refused by the request mode, or a reply with no head
// piece stays on the finish path, which carries the whole body.
