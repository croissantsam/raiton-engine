// `URL`: the page view of the URL parser.
//
// The parsing belongs to the `whatwg-url-parser` brick, which `zip-net`
// re-exports, so this module adds no URL rule of its own: it bridges one parse
// and one setter to JavaScript and the class keeps the fields.
//
// The bridge returns the eleven fields of a parsed URL in one string, with a
// NUL between them. A URL cannot hold a NUL in any component, so the form is
// unambiguous. A failure is `null`, and the constructor throws `TypeError`, as
// the standard says.
//
// A base that is not a string is read through its `href` when it has one. The
// harness gives a page a plain `location` object, and a browser turns one into
// the href of the location.
import { host as zipHost } from 'zip:host';

(function () {
  'use strict';

  interface UrlHost {
    __zipUrlClasses?: boolean;
    __zipUrlParse?: (input: string, base: string | null) => unknown;
    __zipUrlSet?: (href: string, part: string, value: string) => unknown;
    __zipObjectUrlPut?: (url: string, blob: unknown) => void;
    __zipObjectUrlGet?: (url: string) => unknown;
    __zipObjectUrlDelete?: (url: string) => void;
    __zipObjectUrl?: (url: string) => unknown;
  }

  var host = zipHost as unknown as UrlHost;

  if (host.__zipUrlClasses === true) {
    return;
  }
  host.__zipUrlClasses = true;

  var FIELDS = [
    'href',
    'origin',
    'protocol',
    'username',
    'password',
    'host',
    'hostname',
    'port',
    'pathname',
    'search',
    'hash',
  ];
  var PARTS = new WeakMap<object, Record<string, string>>();
  var OBJECT_URLS = new Map<string, unknown>();
  var OBJECT_URL_ID = 0;
  function objectPut(url: string, blob: unknown): void {
    if (typeof host.__zipObjectUrlPut === 'function') {
      host.__zipObjectUrlPut(url, blob);
    } else {
      OBJECT_URLS.set(url, blob);
    }
  }
  function objectGet(url: string): unknown {
    if (typeof host.__zipObjectUrlGet === 'function') {
      var found = host.__zipObjectUrlGet(url);
      return found === null ? undefined : found;
    }
    return OBJECT_URLS.get(url);
  }
  function objectDelete(url: string): void {
    if (typeof host.__zipObjectUrlDelete === 'function') {
      host.__zipObjectUrlDelete(url);
    } else {
      OBJECT_URLS.delete(url);
    }
  }

  function partsOf(object: unknown): Record<string, string> {
    var parts = PARTS.get(object as object);
    if (parts === undefined) {
      throw new TypeError('Illegal invocation');
    }
    return parts;
  }

  function split(flat: string): Record<string, string> {
    var fields = flat.split('\u0000');
    var parts: Record<string, string> = {};
    for (var index = 0; index < FIELDS.length; index++) {
      var name = FIELDS[index]!;
      parts[name] = fields[index] === undefined ? '' : fields[index]!;
    }
    return parts;
  }

  function baseText(base: unknown): string | null {
    if (base === undefined || base === null) {
      return null;
    }
    if (typeof base === 'string') {
      return base;
    }
    var href = (base as { href?: unknown }).href;
    if (typeof href === 'string') {
      return href;
    }
    return String(base);
  }

  function URL(this: unknown, input: unknown, base: unknown): void {
    if (!new.target) {
      throw new TypeError("Failed to construct 'URL': use 'new'");
    }
    var flat = host.__zipUrlParse?.(String(input), baseText(base));
    if (typeof flat !== 'string') {
      throw new TypeError("Failed to construct 'URL': Invalid URL");
    }
    PARTS.set(this as object, split(flat));
  }

  FIELDS.forEach(function (name) {
    Object.defineProperty(URL.prototype, name, {
      get: function (this: unknown) {
        return partsOf(this)[name];
      },
      set: function (this: unknown, value: unknown) {
        if (name === 'origin') {
          return;
        }
        var parts = partsOf(this);
        if (name === 'href') {
          var flat = host.__zipUrlParse?.(String(value), null);
          if (typeof flat === 'string') {
            PARTS.set(this as object, split(flat));
          }
          return;
        }
        var next = host.__zipUrlSet?.(parts['href']!, name, String(value));
        if (typeof next === 'string') {
          PARTS.set(this as object, split(next));
        }
      },
      configurable: true,
    });
  });

  Object.defineProperty(URL.prototype, 'toString', {
    value: function toString(this: unknown) {
      return partsOf(this)['href'];
    },
    writable: true,
    configurable: true,
    enumerable: true,
  });
  Object.defineProperty(URL.prototype, 'toJSON', {
    value: function toJSON(this: unknown) {
      return partsOf(this)['href'];
    },
    writable: true,
    configurable: true,
    enumerable: true,
  });
  Object.defineProperty(URL, 'canParse', {
    value: function canParse(input: unknown, base: unknown) {
      if (arguments.length < 1) {
        return false;
      }
      return typeof host.__zipUrlParse?.(String(input), baseText(base)) === 'string';
    },
    writable: true,
    configurable: true,
  });
  Object.defineProperty(URL, 'createObjectURL', {
    value: function createObjectURL(blob: unknown) {
      if (arguments.length < 1) {
        throw new TypeError("Failed to execute 'createObjectURL': 1 argument required");
      }
      var BlobClass = (globalThis as unknown as { Blob?: new (...args: never[]) => unknown }).Blob;
      if (typeof BlobClass !== 'undefined' && !(blob instanceof BlobClass)) {
        throw new TypeError("Failed to execute 'createObjectURL': the argument is not a Blob");
      }
      var origin = '';
      var opaque = false;
      try {
        var state = (globalThis as unknown as Record<PropertyKey, unknown>)[
          Symbol.for('zip.window.state')
        ] as { opaqueOrigin?: unknown } | null | undefined;
        opaque = state !== null && state !== undefined && state.opaqueOrigin === true;
      } catch (error) {}
      if (!opaque) {
        try {
          var windowOrigin = (globalThis as unknown as { origin?: unknown }).origin;
          if (typeof windowOrigin === 'string' && windowOrigin !== '' && windowOrigin !== 'null') {
            origin = windowOrigin;
          }
        } catch (error) {}
        try {
          var locationObject = (globalThis as unknown as { location?: unknown }).location as
            | { origin?: unknown }
            | null
            | undefined;
          if (
            origin === '' &&
            typeof locationObject === 'object' &&
            locationObject !== null &&
            typeof locationObject.origin === 'string' &&
            locationObject.origin !== '' &&
            locationObject.origin !== 'null'
          ) {
            origin = locationObject.origin;
          }
        } catch (error) {}
        var documentObject = (globalThis as unknown as { document?: unknown }).document as
          | { URL?: unknown }
          | null
          | undefined;
        if (
          origin === '' &&
          typeof documentObject === 'object' &&
          documentObject !== null &&
          typeof documentObject.URL === 'string' &&
          documentObject.URL !== ''
        ) {
          try {
            var URLCtor = URL as unknown as new (input: unknown, base?: unknown) => object;
            var parsed = new URLCtor(documentObject.URL);
            var parsedOrigin = (parsed as unknown as { origin?: unknown }).origin;
            if (parsedOrigin && parsedOrigin !== 'null') origin = parsedOrigin as string;
          } catch (error) {}
        }
      }
      if (origin === '') origin = 'null';
      OBJECT_URL_ID += 1;
      var url = 'blob:' + origin + '/' + OBJECT_URL_ID;
      objectPut(url, blob);
      return url;
    },
    writable: true,
    configurable: true,
  });
  Object.defineProperty(URL, 'revokeObjectURL', {
    value: function revokeObjectURL(url: unknown) {
      objectDelete(String(url));
    },
    writable: true,
    configurable: true,
  });
  // A `fetch` or an `XMLHttpRequest` of this realm reads the blob behind an
  // object URL through this lookup, so the bytes never leave the realm.
  host.__zipObjectUrl = function (url: unknown) {
    return objectGet(String(url));
  };
  Object.defineProperty(URL.prototype, Symbol.toStringTag, {
    value: 'URL',
    configurable: true,
  });

  var globalRecord = globalThis as unknown as Record<string, unknown>;
  globalRecord['URL'] = URL;
})();
