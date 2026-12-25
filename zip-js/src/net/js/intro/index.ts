import { host as zipHost } from 'zip:host';
import { windowState } from '../../../shared/window-state';
import type {
  AbortSignalLike,
  BodyOwner,
  FetchInitBag,
  FetchInputLike,
  FetchNodeLike,
  NetRequestInfo,
  NetResponseInfo,
  RequestInitLike,
  RequestState,
  ResponseLike,
  ResponseState,
} from './types';
import { cspDocument, fetchInternal } from './fetch-core';
import {
  KEEPALIVE_QUOTA,
  PENDING,
  absoluteUrl,
  fetchSite,
  nextSite,
  originOf,
  pageOriginString,
} from './fetch-helpers';
import { corsSafelisted, installGuardGlobals, pageUrl } from './guards';
import { installFetchBridges } from './fetch-head';
import {
  FORM_BOUNDARY,
  bodyContentType,
  bodySource,
  fromByteStringBody,
  serializeFormData,
  toByteStringBody,
} from './bytes';
import { REQUESTS, RESPONSES } from './state';
import { bodyBytes, bodyRecord } from './body';
import { responseFor } from './response';
import { attachBody } from './body';
import { Headers, headersFor } from './headers';
import { Request } from './request';
import { Response } from './response';
import { fetch } from './fetch-core';
// The network surface of a page: Headers, Request, Response and fetch.
//
// Installed once per realm by `zip_js::net::install`. The classes live here, in
// JavaScript, because they need no DOM wrapper: the header list is plain data
// and a body is bytes. The host bridge is at the bottom of the file: a body
// crosses it as one code point per byte, so binary content survives.
(function () {
  'use strict';

  if ((zipHost as unknown as { __zipNetworkClasses: boolean }).__zipNetworkClasses === true) {
    return;
  }
  (zipHost as unknown as { __zipNetworkClasses: boolean }).__zipNetworkClasses = true;

  installGuardGlobals();
  installFetchBridges();

  (globalThis as unknown as { Headers: unknown }).Headers = Headers;
  zipHost.__zipMakeHeaders = function (list: unknown, guard: unknown) {
    return headersFor({
      list: list as [string, string][],
      guard: guard as Parameters<typeof headersFor>[0]['guard'],
    });
  };
  (globalThis as unknown as { Request: unknown }).Request = Request;
  (globalThis as unknown as { Response: unknown }).Response = Response;
  (globalThis as unknown as { fetch: unknown }).fetch = fetch;
  windowState(globalThis)['fetchReadable'] = function (
    input: unknown,
    init: RequestInitLike | null | undefined,
  ) {
    return fetchInternal(input, init, true, false, 'none', undefined, false, 'fetch');
  } as unknown as (...args: unknown[]) => unknown;
  zipHost.__zipFetchImage = function (
    input: string | FetchInputLike | null | undefined,
    init: FetchInitBag | null | undefined,
    node: FetchNodeLike | null | undefined,
    stack: unknown,
  ) {
    var initial =
      typeof input === 'string'
        ? absoluteUrl(input)
        : input && typeof input.url === 'string'
          ? input.url
          : absoluteUrl(String(input));
    var options: FetchInitBag = {};
    if (init) {
      for (var key in init) options[key] = init[key];
    }
    options.redirect = 'manual';
    var doc =
      node && node.ownerDocument
        ? node.ownerDocument
        : typeof document !== 'undefined'
          ? document
          : null;
    var started = Date.now();
    var pageHref = pageOriginString();
    var siteHint = '';
    function step(current: string, hops: number): Promise<ResponseLike> {
      return fetchInternal(
        current,
        options,
        true,
        false,
        'none',
        undefined,
        true,
        'image',
        siteHint,
      ).then(function (response: ResponseLike) {
        if (response.status >= 300 && response.status <= 399) {
          if (hops >= 20) throw new TypeError('Failed to fetch');
          var location = response.headers.get('location');
          if (!location) throw new TypeError('Failed to fetch');
          var nextUrl = new URL(location, response.url || current);
          if (nextUrl.username !== '' || nextUrl.password !== '') {
            // A redirect to a URL with credentials is a network error for a
            // cross-origin CORS request. Any other request drops the
            // credentials, because a request URL never carries them.
            var redirectMode = typeof options['mode'] === 'string' ? options['mode'] : 'cors';
            if (redirectMode === 'cors' && originOf(nextUrl.href) !== originOf(pageHref)) {
              throw new TypeError('Failed to fetch');
            }
            nextUrl.username = '';
            nextUrl.password = '';
          }
          var next = nextUrl.href;
          if (next.indexOf('http:') !== 0 && next.indexOf('https:') !== 0) {
            throw new TypeError('Failed to fetch');
          }
          if (doc && typeof zipHost.__zipCSPAllowFetch === 'function') {
            var extra = {
              element: node,
              stack: stack,
              blockedURI: initial,
              effective: 'img-src',
            };
            if (zipHost.__zipCSPAllowFetch(doc, 'img-src', next, extra) === false) {
              throw new TypeError('Failed to fetch');
            }
          }
          siteHint = nextSite(
            siteHint === '' ? fetchSite(pageHref, initial) : siteHint,
            pageHref,
            next,
          );
          return step(next, hops + 1);
        }
        var reportTiming = windowState(globalThis)['reportResourceTiming'] as
          | ((name: string, initiatorType: string, duration: number) => void)
          | undefined;
        if (
          typeof reportTiming === 'function' &&
          response &&
          (response.ok || response.type === 'opaque')
        ) {
          try {
            var entryName = current;
            if (typeof response.url === 'string' && response.url !== '') {
              entryName = response.url;
            }
            reportTiming(entryName, 'img', Date.now() - started);
          } catch (error) {}
        }
        return response;
      });
    }
    return step(initial, 0);
  } as unknown as (...args: unknown[]) => unknown;
  windowState(globalThis)['fetchScript'] = function (
    input: string | FetchInputLike | null | undefined,
    init: FetchInitBag | null | undefined,
    check: ((url: string) => unknown) | null | undefined,
    destination?: string,
    exactReferrer?: boolean,
  ) {
    var dest = typeof destination === 'string' && destination !== '' ? destination : 'script';
    var base =
      typeof input === 'string'
        ? input
        : input && typeof input.url === 'string'
          ? input.url
          : String(input);
    var options: FetchInitBag = {};
    if (init) {
      for (var key in init) options[key] = init[key];
    }
    options.redirect = 'manual';
    var pageHref = pageOriginString();
    var siteHint = '';
    function step(url: string, hops: number): Promise<ResponseLike> {
      return fetchInternal(
        url,
        options,
        true,
        exactReferrer === true,
        'none',
        undefined,
        true,
        dest,
        siteHint,
      ).then(function (response: ResponseLike) {
        if (response.status >= 300 && response.status <= 399) {
          if (hops >= 20) throw new TypeError('Failed to fetch');
          var location = response.headers.get('location');
          if (!location) throw new TypeError('Failed to fetch');
          var next = new URL(location, url).href;
          if (next.indexOf('http:') !== 0 && next.indexOf('https:') !== 0) {
            throw new TypeError('Failed to fetch');
          }
          if (typeof check === 'function' && check(next) === false) {
            throw new TypeError('Failed to fetch');
          }
          siteHint = nextSite(
            siteHint === '' ? fetchSite(pageHref, base) : siteHint,
            pageHref,
            next,
          );
          return step(next, hops + 1);
        }
        return response;
      });
    }
    return step(base, 0);
  } as unknown as (...args: unknown[]) => unknown;
  // Loads a style sheet or a resource that a style sheet names. The request
  // keeps the referrer of the style sheet and its policy.
  zipHost.__zipFetchCss = function (input: unknown, init: FetchInitBag | null | undefined) {
    var extra: { element?: unknown } = {};
    if (init && init.__zipCSPElement) extra.element = init.__zipCSPElement;
    return fetchInternal(input, init, true, true, 'style-src', extra, false, 'style');
  } as unknown as (...args: unknown[]) => unknown;
  zipHost.__zipFetchMedia = function (input: unknown, kind: unknown, mode: unknown) {
    var destination = kind === 'video' ? 'video' : kind === 'track' ? 'track' : 'audio';
    return fetchInternal(
      input,
      {
        method: 'GET',
        mode: mode === 'cors' ? 'cors' : 'no-cors',
        credentials: 'same-origin',
      },
      true,
      false,
      'media-src',
      { effective: 'media-src' },
      false,
      destination,
    );
  };
  // Sends one beacon: a keepalive POST with an optional body. The body gives
  // its content type, the request mode follows whether the request is
  // CORS-safelisted, and the keepalive quota counts the bodies in flight. A
  // stream body throws because a keepalive request cannot carry one. A
  // finished beacon records one resource timing entry.
  zipHost.__zipSendBeacon = function (input: unknown, data: unknown) {
    if (input === undefined || input === null) return false;
    var target: string;
    try {
      target = new URL(String(input), pageUrl()).href;
    } catch (error) {
      return false;
    }
    var hasData = data !== undefined && data !== null;
    var body: Uint8Array | null = null;
    var contentType: string | null = null;
    if (hasData) {
      var source = bodySource(data);
      if (source.stream !== null && source.stream !== undefined) {
        throw new TypeError('A keepalive request cannot have a stream body');
      }
      body = source.buffer;
      contentType = bodyContentType(data);
    }
    var bodyLength = body === null ? 0 : body.length;
    if (bodyLength > KEEPALIVE_QUOTA) return false;
    var usedQuota = 0;
    PENDING.forEach(function (entry) {
      if (entry.keepaliveBytes > 0) {
        usedQuota += entry.keepaliveBytes;
      }
    });
    if (usedQuota + bodyLength > KEEPALIVE_QUOTA) return false;
    var doc = cspDocument();
    if (typeof zipHost.__zipMixedContentURL === 'function') {
      var mixed = zipHost.__zipMixedContentURL(target, 'beacon', doc) as string | null | undefined;
      if (mixed === null || mixed === undefined) return false;
      target = mixed;
    }
    if (
      doc !== null &&
      typeof zipHost.__zipCSPAllowFetch === 'function' &&
      zipHost.__zipCSPAllowFetch(doc, 'connect-src', target, {}) === false
    ) {
      return false;
    }
    var safelisted = contentType === null || corsSafelisted('content-type', contentType);
    var init: RequestInitLike = {
      method: 'POST',
      mode: safelisted ? 'no-cors' : 'cors',
      credentials: 'include',
      keepalive: true,
    };
    if (hasData) init.body = data;
    var started = Date.now();
    function record() {
      var reportTiming = windowState(globalThis)['reportResourceTiming'] as
        | ((name: string, initiatorType: string, duration: number) => void)
        | undefined;
      if (typeof reportTiming !== 'function') return;
      var duration = Date.now() - started;
      if (!(duration >= 0)) duration = 0;
      try {
        reportTiming(target, 'beacon', duration);
      } catch (error) {}
    }
    try {
      fetchInternal(target, init, true, false, 'none', undefined, false, 'beacon').then(
        record,
        record,
      );
    } catch (error) {
      return false;
    }
    return true;
  };
  (zipHost as unknown as { __zipFromByteStringBody: unknown }).__zipFromByteStringBody =
    fromByteStringBody;
  (zipHost as unknown as { __zipToByteStringBody: unknown }).__zipToByteStringBody =
    toByteStringBody;
  // The internal view of a Request and a Response that the Cache Storage
  // classes of `sw.js` read and rebuild without exposing the records.
  (zipHost as unknown as { __zipNetBridge: unknown }).__zipNetBridge = {
    requestInfo: function (request: object) {
      var record = REQUESTS.get(request);
      if (record === undefined) throw new TypeError('Illegal invocation');
      var list: [string, string][] = [];
      for (var index = 0; index < record.state.list.length; index++) {
        list.push([record.state.list[index]![0], record.state.list[index]![1]]);
      }
      return {
        url: record.url,
        method: record.method,
        mode: record.mode,
        keepalive: record.keepalive === true,
        redirect: record.redirect,
        referrer: record.referrer === 'no-referrer' ? '' : record.referrer,
        referrerPolicy: record.referrerPolicy,
        cache: record.cache,
        credentials: record.credentials,
        duplex: record.duplex || 'half',
        integrity: record.integrity || '',
        destination: record.destination || '',
        isReloadNavigation: record.isReloadNavigation === true,
        isHistoryNavigation: record.isHistoryNavigation === true,
        nullBody: record.nullBody === true,
        headers: list,
        signal: record.signal,
      };
    },
    responseInfo: function (response: object) {
      var record = RESPONSES.get(response);
      if (record === undefined) throw new TypeError('Illegal invocation');
      var list: [string, string][] = [];
      for (var index = 0; index < record.state.list.length; index++) {
        list.push([record.state.list[index]![0], record.state.list[index]![1]]);
      }
      return {
        status: record.status,
        statusText: record.statusText,
        type: record.type,
        url: record.url,
        redirected: record.redirected === true,
        nullBody: record.nullBody === true,
        headers: list,
      };
    },
    responseBody: function (response: object) {
      return bodyBytes(bodyRecord(response as BodyOwner));
    },
    responseBodySync: function (response: object) {
      var record = bodyRecord(response as BodyOwner);
      if (record.nullBody === true || record.buffer === null || record.buffer === undefined) {
        return null;
      }
      return toByteStringBody(record.buffer);
    },
    responseFrom: function (info: NetResponseInfo) {
      var list: [string, string][] = [];
      for (var index = 0; index < info.headers.length; index++) {
        list.push([info.headers[index]![0], info.headers[index]![1]]);
      }
      var nullBody = info.nullBody === true;
      var record: ResponseState = {
        status: info.status,
        statusText: info.statusText,
        type: info.type,
        url: info.url || '',
        redirected: info.redirected === true,
        nullBody: nullBody,
        signal: undefined,
        state: { list: list, guard: 'immutable' },
        bodyUsed: false,
        buffer:
          nullBody || info.body === null || info.body === undefined
            ? null
            : fromByteStringBody(info.body as string),
        stream: null,
      };
      return responseFor(record);
    },
    requestFrom: function (info: NetRequestInfo) {
      var list: [string, string][] = [];
      for (var index = 0; index < info.headers.length; index++) {
        list.push([info.headers[index]![0], info.headers[index]![1]]);
      }
      var record: RequestState = {
        url: info.url,
        method: info.method || 'GET',
        mode: info.mode || 'cors',
        keepalive: info.keepalive === true,
        redirect: info.redirect || 'follow',
        referrer: info.referrer || '',
        referrerPolicy: info.referrerPolicy || '',
        cache: info.cache || 'default',
        credentials: info.credentials || 'same-origin',
        duplex: 'half',
        integrity: info.integrity || '',
        destination: info.destination || '',
        isReloadNavigation: info.isReloadNavigation === true,
        isHistoryNavigation: info.isHistoryNavigation === true,
        // A request from the cache is a new request: its signal never aborts
        // with the controller of the request that was stored.
        signal: new globalThis.AbortController().signal as unknown as AbortSignalLike,
        state: { list: list, guard: 'immutable' },
        bodyUsed: false,
        nullBody: info.nullBody !== false,
        buffer: null,
        stream: null,
      };
      var request = Object.create(Request.prototype);
      REQUESTS.set(request, record);
      attachBody(request, record);
      return request;
    },
    bytesToText: toByteStringBody,
    textToBytes: fromByteStringBody,
  };
  // The XHR body path serializes a FormData through the same function as a
  // fetch body, so both send the same bytes.
  zipHost.__zipSerializeFormData = function (form) {
    return toByteStringBody(serializeFormData(form as unknown as FormData));
  };
  (zipHost as unknown as { __zipFormBoundary: unknown }).__zipFormBoundary = FORM_BOUNDARY;
})();
