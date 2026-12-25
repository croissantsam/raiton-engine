// The `Origin` interface.
(function () {
  'use strict';

  interface WindowLike {
    window?: unknown;
    document?: { URL?: unknown };
    location?: { href?: unknown };
  }
  interface UrlConstructor {
    new (input: string, base?: string): { href: unknown };
  }
  interface ElementLike {
    localName?: unknown;
    namespaceURI?: unknown;
    ownerDocument?: { baseURI?: unknown; URL?: unknown } | null;
    getAttributeNS?: (namespace: string, name: string) => unknown;
    getAttribute?: (name: string) => unknown;
  }

  var ORIGINS = new WeakMap<object, string | null>();

  function Origin(this: unknown) {
    if (!(this instanceof Origin)) {
      throw new TypeError("Failed to construct 'Origin': requires 'new'");
    }
    ORIGINS.set(this, null);
  }
  Object.defineProperty(Origin.prototype, Symbol.toStringTag, {
    value: 'Origin',
    configurable: true,
  });
  Object.defineProperty(Origin.prototype, 'opaque', {
    get: function (this: unknown) {
      if (!ORIGINS.has(this as object)) throw new TypeError('Illegal invocation');
      return ORIGINS.get(this as object) === null;
    },
    enumerable: true,
    configurable: true,
  });

  function tupleKey(value: string): string {
    var index = String(value).indexOf('://');
    if (index < 0) return String(value);
    var scheme = String(value).slice(0, index);
    var rest = String(value).slice(index + 3);
    var host = rest;
    var port = '';
    if (host.charAt(0) === '[') {
      var close = host.indexOf(']');
      if (close >= 0) {
        host = host.slice(0, close + 1);
        if (host.length > 0) port = rest.slice(close + 1);
      }
    } else {
      var colon = rest.lastIndexOf(':');
      if (colon >= 0) {
        host = rest.slice(0, colon);
        port = rest.slice(colon);
      }
    }
    var domain = host;
    if (host.charAt(0) !== '[' && !/^[0-9.]+$/.test(host) && host !== 'localhost') {
      var labels = host.split('.');
      if (labels.length > 2) domain = labels.slice(labels.length - 2).join('.');
    }
    return scheme + '://' + domain;
  }

  function sameSite(left: string, right: string): boolean {
    return tupleKey(left) === tupleKey(right);
  }

  Origin.prototype.isSameOrigin = function (this: unknown, other: unknown) {
    if (!ORIGINS.has(this as object)) throw new TypeError('Illegal invocation');
    if (other === null || typeof other !== 'object' || !ORIGINS.has(other)) {
      return false;
    }
    var mine = ORIGINS.get(this as object);
    var theirs = ORIGINS.get(other);
    if (mine === null || mine === undefined || theirs === null || theirs === undefined)
      return this === other;
    return mine === theirs;
  };
  Origin.prototype.isSameSite = function (this: unknown, other: unknown) {
    if (!ORIGINS.has(this as object)) throw new TypeError('Illegal invocation');
    if (other === null || typeof other !== 'object' || !ORIGINS.has(other)) {
      return false;
    }
    var mine = ORIGINS.get(this as object);
    var theirs = ORIGINS.get(other);
    if (mine === null || mine === undefined || theirs === null || theirs === undefined)
      return this === other;
    return sameSite(mine, theirs);
  };

  function opaqueOrigin(): object {
    var origin = Object.create(Origin.prototype) as object;
    ORIGINS.set(origin, null);
    return origin;
  }

  function tupleOrigin(serialized: string): object {
    var origin = Object.create(Origin.prototype) as object;
    ORIGINS.set(origin, serialized);
    return origin;
  }

  function originOfURL(text: unknown, base: string | null | undefined): object {
    var url: URL;
    try {
      url =
        base === null || base === undefined ? new URL(String(text)) : new URL(String(text), base);
    } catch (error) {
      throw new TypeError('Origin.from: the value is not a valid URL');
    }
    if (url.protocol === 'file:') return opaqueOrigin();
    var serialized = url.origin;
    if (typeof serialized !== 'string' || serialized === '' || serialized === 'null') {
      return opaqueOrigin();
    }
    return tupleOrigin(serialized);
  }

  function baseURL(element: ElementLike): string | undefined {
    var document = element.ownerDocument;
    if (document !== null && document !== undefined) {
      if (typeof document.baseURI === 'string' && document.baseURI !== '') {
        return document.baseURI;
      }
      if (typeof document.URL === 'string' && document.URL !== '') {
        return document.URL;
      }
    }
    var location = (globalThis as unknown as { location?: { href?: unknown } }).location;
    if (location && typeof location.href === 'string') {
      return location.href;
    }
    return undefined;
  }

  function hyperlinkHref(element: ElementLike): string {
    var tag = element.localName;
    if (tag !== 'a' && tag !== 'area') {
      throw new TypeError('Origin.from: the element is not a hyperlink');
    }
    var value: unknown = null;
    if (
      element.namespaceURI === 'http://www.w3.org/2000/svg' &&
      typeof element.getAttributeNS === 'function'
    ) {
      value = element.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
    }
    if (
      (value === null || value === undefined || String(value) === '') &&
      typeof element.getAttribute === 'function'
    ) {
      value = element.getAttribute('href');
    }
    if (value === null || value === undefined) {
      throw new TypeError('Origin.from: the hyperlink has no href');
    }
    return String(value);
  }

  function isWindow(value: unknown): boolean {
    if (value === globalThis) return true;
    try {
      if (value === null || typeof value !== 'object') return false;
      var view = value as WindowLike;
      return view.window === value && view.document !== undefined;
    } catch (error) {
      return false;
    }
  }

  function windowOrigin(value: unknown): object {
    var view = value as WindowLike;
    var href: string | null = null;
    try {
      var location = view.location;
      if (location && typeof location.href === 'string') {
        href = location.href;
      }
    } catch (error) {}
    if (href === null) {
      try {
        var document = view.document;
        if (document && typeof document.URL === 'string') {
          href = document.URL;
        }
      } catch (error) {}
    }
    if (href === null) return opaqueOrigin();
    var current: string | null = null;
    try {
      var own = (globalThis as unknown as { location?: { href?: unknown } }).location;
      if (own && typeof own.href === 'string') {
        current = new URL(own.href).origin;
      }
    } catch (error) {}
    var origin = originOfURL(href, null);
    if (ORIGINS.get(origin) === null) return origin;
    if (
      current !== null &&
      current !== 'null' &&
      !(origin as { isSameOrigin: (other: unknown) => boolean }).isSameOrigin(tupleOrigin(current))
    ) {
      throw new TypeError('Origin.from: the window is cross-origin');
    }
    return origin;
  }

  (Origin as unknown as { from: unknown }).from = function (value: unknown): object {
    if (typeof value === 'string') {
      return originOfURL(value, null);
    }
    if (value !== null && typeof value === 'object') {
      if (ORIGINS.has(value)) return value;
      var Url = (globalThis as unknown as { URL?: UrlConstructor }).URL;
      if (typeof Url === 'function' && value instanceof Url) {
        return originOfURL(value.href, null);
      }
      if (
        typeof (value as { nodeType?: unknown }).nodeType === 'number' &&
        (value as { nodeType: number }).nodeType === 1
      ) {
        return originOfURL(hyperlinkHref(value as ElementLike), baseURL(value as ElementLike));
      }
      if (isWindow(value)) {
        return windowOrigin(value);
      }
    }
    throw new TypeError('Origin.from: unsupported value');
  };

  Object.defineProperty(Origin, 'length', { value: 1, configurable: true });
  (globalThis as unknown as { Origin: unknown }).Origin = Origin;
})();
