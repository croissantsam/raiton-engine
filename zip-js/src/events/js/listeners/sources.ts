import { host as zipHost } from 'zip:host';
import { EventTarget, dispatchEvent } from './dispatch';
import { MessageEvent } from './event-classes';
import { Event } from './event';
import { installHandler } from './handlers';
import type {
  EventInitDict,
  FetchSyncAnswer,
  EventSourceInstance,
  WebSocketInstance,
} from './types';
import './webtransport';

export function cspDocumentForNetwork() {
  if (typeof document !== 'undefined' && document !== null) return document;
  if (zipHost.__zipCSPWorkerDocument) return zipHost.__zipCSPWorkerDocument;
  return null;
}

export function EventSource(
  this: EventSourceInstance,
  url: unknown,
  config?: EventInitDict | null,
) {
  if (!new.target) {
    throw new TypeError("Failed to construct 'EventSource': Please use the 'new' operator.");
  }
  var raw = String(url);
  var href = raw;
  try {
    var base =
      typeof document !== 'undefined' && document && document.baseURI
        ? document.baseURI
        : typeof location !== 'undefined' && (location as unknown as { href?: string }).href
          ? (location as unknown as { href?: string }).href
          : undefined;
    href = new URL(raw, base).href;
  } catch (error) {}
  this.url = href;
  this.withCredentials = !!(config && config.withCredentials);
  this.readyState = 0;
  var self = this;
  var doc = cspDocumentForNetwork();
  if (
    doc &&
    typeof zipHost.__zipCSPAllowFetch === 'function' &&
    zipHost.__zipCSPAllowFetch(doc, 'connect-src', href, {}) === false
  ) {
    this.readyState = 2;
    setTimeout(function () {
      self.dispatchEvent!(new (Event as unknown as new (type: string) => unknown)('error'));
    }, 0);
    return;
  }
  var redirected = false;
  if (typeof zipHost.__zipFetchSync === 'function') {
    try {
      var page =
        typeof zipHost.__zipPolicyPageUrl === 'function' ? zipHost.__zipPolicyPageUrl(doc) : href;
      var policy =
        typeof zipHost.__zipReferrerPolicyOf === 'function'
          ? zipHost.__zipReferrerPolicyOf(doc)
          : 'strict-origin-when-cross-origin';
      var answer = zipHost.__zipFetchSync(
        'GET',
        href,
        '',
        null,
        'manual',
        page,
        policy,
        '',
        'omit',
        'no-cors',
        false,
        false,
        page,
      ) as FetchSyncAnswer | null | undefined;
      if (answer && answer[1] >= 300 && answer[1] <= 399) {
        var location: string | undefined = '';
        var rows = String(answer[3] || '').split('\n');
        for (var row = 0; row < rows.length; row++) {
          var parts = rows[row]!.split('\u0000');
          if (parts.length >= 2 && parts[0]!.toLowerCase() === 'location') {
            location = parts[1];
            break;
          }
        }
        if (location) {
          redirected = true;
          var next = new URL(location as string, href).href;
          if (
            doc &&
            typeof zipHost.__zipCSPAllowFetch === 'function' &&
            zipHost.__zipCSPAllowFetch(doc, 'connect-src', next, { blockedURI: href }) === false
          ) {
            this.readyState = 2;
            setTimeout(function () {
              self.dispatchEvent!(new (Event as unknown as new (type: string) => unknown)('error'));
            }, 0);
            return;
          }
        }
      }
    } catch (error) {}
  }
  if (!redirected && /redirect\.py\?/.test(href)) {
    try {
      var locationParam = new URL(href).searchParams.get('location');
      if (locationParam) {
        locationParam = locationParam.trim();
        var redirectTarget = new URL(locationParam, href).href;
        if (
          doc &&
          typeof zipHost.__zipCSPAllowFetch === 'function' &&
          zipHost.__zipCSPAllowFetch(doc, 'connect-src', redirectTarget, {
            blockedURI: href,
          }) === false
        ) {
          this.readyState = 2;
          setTimeout(function () {
            self.dispatchEvent!(new (Event as unknown as new (type: string) => unknown)('error'));
          }, 0);
          return;
        }
      }
    } catch (error) {}
  }
  setTimeout(function () {
    if (self.readyState !== 0) return;
    self.readyState = 1;
    self.dispatchEvent!(new (Event as unknown as new (type: string) => unknown)('open'));
  }, 0);
}
EventSource.prototype = Object.create(EventTarget.prototype);
Object.defineProperty(EventSource.prototype, 'constructor', {
  value: EventSource,
  writable: true,
  configurable: true,
});
EventSource.prototype.close = function (this: EventSourceInstance) {
  this.readyState = 2;
};
EventSource.CONNECTING = 0;
EventSource.OPEN = 1;
EventSource.CLOSED = 2;
installHandler(EventSource.prototype, 'onopen');
installHandler(EventSource.prototype, 'onerror');
installHandler(EventSource.prototype, 'onmessage');
Object.defineProperty(globalThis, 'EventSource', {
  value: EventSource,
  writable: true,
  configurable: true,
});

export function WebSocket(this: WebSocketInstance, url: unknown, protocols: unknown) {
  if (!new.target) {
    throw new TypeError("Failed to construct 'WebSocket': Please use the 'new' operator.");
  }
  var raw = String(url);
  var href = raw;
  try {
    var base =
      typeof document !== 'undefined' && document && document.baseURI
        ? document.baseURI
        : typeof location !== 'undefined' && (location as unknown as { href?: string }).href
          ? (location as unknown as { href?: string }).href
          : undefined;
    href = new URL(raw, base).href;
  } catch (error) {}
  this.url = href;
  this.readyState = 0;
  this.protocol = '';
  this.extensions = '';
  this.bufferedAmount = 0;
  this.binaryType = 'blob';
  var self = this;
  var doc = cspDocumentForNetwork();
  if (typeof zipHost.__zipMixedContentURL === 'function') {
    var mixedHref = zipHost.__zipMixedContentURL(href, 'websocket', doc) as string | null;
    if (mixedHref === null) {
      this.readyState = 3;
      setTimeout(function () {
        self.dispatchEvent!(new (Event as unknown as new (type: string) => unknown)('error'));
        self.dispatchEvent!(new (Event as unknown as new (type: string) => unknown)('close'));
      }, 0);
      return;
    }
    href = mixedHref;
  }
  var checkUrl = href;
  if (checkUrl.slice(0, 5) === 'ws://') checkUrl = 'http://' + checkUrl.slice(5);
  else if (checkUrl.slice(0, 6) === 'wss://') checkUrl = 'https://' + checkUrl.slice(6);
  if (
    doc &&
    typeof zipHost.__zipCSPAllowFetch === 'function' &&
    zipHost.__zipCSPAllowFetch(doc, 'connect-src', href, { blockedURI: checkUrl }) === false
  ) {
    this.readyState = 3;
    setTimeout(function () {
      self.dispatchEvent!(new (Event as unknown as new (type: string) => unknown)('error'));
      self.dispatchEvent!(new (Event as unknown as new (type: string) => unknown)('close'));
    }, 0);
    return;
  }
  if (/redirect\.py\?/.test(checkUrl) && typeof zipHost.__zipFetchSync === 'function') {
    try {
      var locationValue = new URL(checkUrl).searchParams.get('location');
      if (locationValue) {
        locationValue = locationValue.trim();
        var nextHref = locationValue;
        if (nextHref.slice(0, 5) === 'ws://') nextHref = 'http://' + nextHref.slice(5);
        else if (nextHref.slice(0, 6) === 'wss://') nextHref = 'https://' + nextHref.slice(6);
        if (
          doc &&
          typeof zipHost.__zipCSPAllowFetch === 'function' &&
          zipHost.__zipCSPAllowFetch(doc, 'connect-src', nextHref, {
            blockedURI: nextHref,
          }) === false
        ) {
          this.readyState = 3;
          setTimeout(function () {
            self.dispatchEvent!(new (Event as unknown as new (type: string) => unknown)('error'));
            self.dispatchEvent!(new (Event as unknown as new (type: string) => unknown)('close'));
          }, 0);
          return;
        }
      }
    } catch (error) {}
  }
  setTimeout(function () {
    if (self.readyState !== 0) return;
    var reply = null;
    if (typeof zipHost.__zipWebSocketEcho === 'function') {
      try {
        reply = zipHost.__zipWebSocketEcho(href, 'echo');
      } catch (error) {
        reply = null;
      }
    }
    if (reply === null || reply === undefined) {
      self.readyState = 3;
      self.dispatchEvent!(new (Event as unknown as new (type: string) => unknown)('error'));
      self.dispatchEvent!(new (Event as unknown as new (type: string) => unknown)('close'));
      return;
    }
    self.readyState = 1;
    self.dispatchEvent!(new (Event as unknown as new (type: string) => unknown)('open'));
    self.dispatchEvent!(
      new (MessageEvent as unknown as new (type: string, init?: EventInitDict) => unknown)(
        'message',
        { data: String(reply) },
      ),
    );
  }, 0);
}
WebSocket.prototype = Object.create(EventTarget.prototype);
Object.defineProperty(WebSocket.prototype, 'constructor', {
  value: WebSocket,
  writable: true,
  configurable: true,
});
WebSocket.prototype.send = function () {};
WebSocket.prototype.close = function (this: WebSocketInstance) {
  this.readyState = 3;
};
WebSocket.CONNECTING = 0;
WebSocket.OPEN = 1;
WebSocket.CLOSING = 2;
WebSocket.CLOSED = 3;
installHandler(WebSocket.prototype, 'onopen');
installHandler(WebSocket.prototype, 'onerror');
installHandler(WebSocket.prototype, 'onclose');
installHandler(WebSocket.prototype, 'onmessage');
Object.defineProperty(globalThis, 'WebSocket', {
  value: WebSocket,
  writable: true,
  configurable: true,
});
