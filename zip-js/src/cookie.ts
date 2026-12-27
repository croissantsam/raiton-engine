// `document.cookie`, `document.URL` and the page location accessors.
import { host as zipHost } from 'zip:host';

(function () {
  'use strict';

  interface CookieHost {
    __zipCookieAccessor?: boolean;
    __zipDocumentUrl?: () => unknown;
    __zipCookieRead?: (...args: unknown[]) => unknown;
    __zipCookieWrite?: (...args: unknown[]) => unknown;
  }

  interface StorageAccessContext {
    topLevelOrigin?: unknown;
    origin?: unknown;
    hasAccess?: unknown;
  }

  interface WindowStateRecord {
    realmDocumentUrl?: unknown;
    storageAccessContext?: () => unknown;
  }

  var host = zipHost as unknown as CookieHost;

  if (host.__zipCookieAccessor === true) {
    return;
  }
  host.__zipCookieAccessor = true;

  function windowState(): WindowStateRecord | null {
    var state = (globalThis as unknown as Record<PropertyKey, unknown>)[
      Symbol.for('zip.window.state')
    ];
    return state !== undefined && state !== null && typeof state === 'object'
      ? (state as WindowStateRecord)
      : null;
  }

  function url(): string {
    // A frame document has a URL of its own, and the jar must see that path:
    // a cookie set at `/cookies/resources/` belongs to the frame, not to the
    // page that holds it.
    var state = windowState();
    var realm = state !== null ? state.realmDocumentUrl : undefined;
    if (typeof realm === 'string' && realm.length > 0) {
      return realm;
    }
    var page = typeof host.__zipDocumentUrl === 'function' ? host.__zipDocumentUrl() : undefined;
    if (typeof page === 'string' && page.length > 0) {
      return page;
    }
    var location = (globalThis as unknown as { location?: { href?: unknown } }).location;
    if (location && typeof location.href === 'string') {
      return location.href;
    }
    return '';
  }

  // The storage access context of the document, when the module installed
  // one: its top-level origin, its own origin and whether it has access.
  function context(): StorageAccessContext | null {
    var state = windowState();
    if (state && typeof state.storageAccessContext === 'function') {
      try {
        var value = state.storageAccessContext();
        if (value && typeof value === 'object') return value as StorageAccessContext;
      } catch (error) {}
    }
    return null;
  }

  var doc = globalThis.document as Document | undefined;
  if (doc) {
    try {
      Object.defineProperty(doc, 'cookie', {
        get: function () {
          var c = context();
          return host.__zipCookieRead?.(
            url(),
            c ? String(c.topLevelOrigin || '') : '',
            c ? String(c.origin || '') : '',
            c ? c.hasAccess === true : false,
          );
        },
        set: function (value: unknown) {
          var c = context();
          host.__zipCookieWrite?.(
            url(),
            String(value),
            c ? String(c.topLevelOrigin || '') : '',
            c ? String(c.origin || '') : '',
            c ? c.hasAccess === true : false,
          );
        },
        configurable: true,
        enumerable: true,
      });
    } catch (error) {}
    var documentUrl = function (): string {
      var own = (doc as unknown as { __zipDocumentURL?: unknown }).__zipDocumentURL;
      if (typeof own === 'string' && own.length > 0) return own;
      var location = (globalThis as unknown as { location?: { href?: unknown } }).location;
      if (location && typeof location.href === 'string' && location.href.length > 0) {
        return location.href;
      }
      return url();
    };
    try {
      Object.defineProperty(doc, 'URL', {
        get: function () {
          return documentUrl();
        },
        configurable: true,
        enumerable: true,
      });
    } catch (error) {}
    try {
      Object.defineProperty(doc, 'documentURI', {
        get: function () {
          return documentUrl();
        },
        configurable: true,
        enumerable: true,
      });
    } catch (error) {}
    // `document.location` is the location of the page, the same object as the
    // `location` global.
    try {
      Object.defineProperty(doc, 'location', {
        get: function () {
          var location = (globalThis as unknown as { location?: unknown }).location;
          return location === undefined ? null : location;
        },
        configurable: true,
        enumerable: true,
      });
    } catch (error) {}
  }

  // A host that gives no `location` still gets one, built from the page URL.
  // The WPT harness assigns its own object after this, and its `href` is the
  // same string.
  var location = (globalThis as unknown as { location?: unknown }).location;
  if (!location && typeof globalThis.URL === 'function') {
    var here = url();
    try {
      var parsed = new URL(here);
      (globalThis as unknown as { location: unknown }).location = {
        href: parsed.href,
        origin: parsed.origin,
        protocol: parsed.protocol,
        host: parsed.host,
        hostname: parsed.hostname,
        port: parsed.port,
        pathname: parsed.pathname,
        search: parsed.search,
        hash: parsed.hash,
      };
    } catch (error) {}
  }
})();
