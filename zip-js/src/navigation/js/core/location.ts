import { windowState } from '../../../shared/window-state';
import { host as zipHost } from 'zip:host';
import { address, hashTextOf, resolveTarget, sameDocumentURL, stripHash } from './url';
import { navigateFromEnvironment } from './environment';
import { S } from './state';
import { defineReplaceable } from '../../../shared/replaceable';
import type { NavLocationObject } from './types';

export function wrapLocation(object: NavLocationObject | null | undefined) {
  if (object === null || typeof object !== 'object') return object;
  if (object.__zipLocationWrapped === true) return object;
  if (typeof object.__zipSetCommittedURL === 'function') {
    try {
      Object.defineProperty(object, '__zipLocationWrapped', {
        value: true,
        configurable: true,
      });
    } catch (error) {}
    return object;
  }
  var initialValue =
    typeof object.href === 'string' && object.href !== '' ? object.href : address();
  var initial = resolveTarget(initialValue, address());
  if (initial === null) return object;
  var hereHref = initial.href;
  var hereUrl = initial.url;
  var searchValue = hereUrl.search;
  function sync(value: unknown) {
    var resolved = resolveTarget(value, hereHref);
    if (resolved === null) return;
    hereHref = resolved.href;
    hereUrl = resolved.url;
    searchValue = hereUrl.search;
    try {
      object!.origin = hereUrl.origin;
      object!.protocol = hereUrl.protocol;
      object!.host = hereUrl.host;
      object!.hostname = hereUrl.hostname;
      object!.port = hereUrl.port;
      object!.pathname = hereUrl.pathname;
    } catch (error) {}
  }
  function go(value: unknown, kind: string) {
    var resolved = resolveTarget(value, hereHref);
    if (resolved === null) return;
    var nextHref = resolved.href;
    if (nextHref === hereHref) return;
    if (!sameDocumentURL(nextHref, hereHref)) {
      if (typeof windowState(globalThis)['navigationNavigate'] === 'function') {
        (windowState(globalThis)['navigationNavigate'] as (...args: unknown[]) => unknown)(
          nextHref,
          { type: kind, userInitiated: false },
        );
        return;
      }
      sync(nextHref);
      windowState(globalThis)['realmDocumentUrl'] = nextHref;
      return;
    }
    if (
      (zipHost as unknown as { __zipSuppressLocationNavigation?: boolean })
        .__zipSuppressLocationNavigation === true
    ) {
      sync(nextHref);
      windowState(globalThis)['realmDocumentUrl'] = nextHref;
      return;
    }
    navigateFromEnvironment(nextHref, undefined, kind, false, { carryState: true });
  }
  Object.defineProperty(object, 'href', {
    get: function () {
      return hereHref;
    },
    set: function (value) {
      go(value, 'push');
    },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(object, 'hash', {
    get: function () {
      return hashTextOf(hereHref);
    },
    set: function (value) {
      var text = String(value);
      if (text !== '' && text.charAt(0) !== '#') text = '#' + text;
      if (text === '#') text = '';
      var base = stripHash(hereHref);
      var target = text === '' ? base : base + text;
      go(target, 'push');
    },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(object, 'search', {
    get: function () {
      return searchValue;
    },
    set: function (value) {
      var text = String(value);
      if (text !== '' && text.charAt(0) !== '?') text = '?' + text;
      var url = null;
      try {
        url = new URL(hereHref);
        url.search = text;
      } catch (error) {
        return;
      }
      go(url.href, 'push');
    },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(object, '__zipSetCommittedURL', {
    value: function (value: unknown) {
      sync(value);
    },
    configurable: true,
  });
  try {
    Object.defineProperty(object, '__zipLocationWrapped', {
      value: true,
      configurable: true,
    });
  } catch (error) {}
  object.assign = function (value: unknown) {
    go(value, 'push');
  };
  object.replace = function (value: unknown) {
    go(value, 'replace');
  };
  object.reload = function () {
    if (S.instance && typeof S.instance.reload === 'function') {
      S.instance.reload();
    }
  };
  object.toString = function () {
    return hereHref;
  };
  sync(hereHref);
  return object;
}

export function adoptLocation(value: unknown) {
  if (typeof value === 'string') {
    if (S.LOCATION !== null && typeof S.LOCATION === 'object') {
      try {
        S.LOCATION.href = value;
      } catch (error) {}
      return;
    }
    var resolved = resolveTarget(value, address());
    var href = resolved === null ? address() : resolved.href;
    S.LOCATION = wrapLocation({ href: href })!;
    return;
  }
  if (value !== null && typeof value === 'object') {
    S.LOCATION = wrapLocation(value as NavLocationObject)!;
  }
}

export function installLocation(): void {
  try {
    S.existingLocation = globalThis.location;
    S.locationDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'location');
  } catch (error) {}

  if (S.locationDescriptor === undefined || S.locationDescriptor!.configurable !== false) {
    if (S.existingLocation !== undefined && S.existingLocation !== null) {
      S.LOCATION = wrapLocation(S.existingLocation as unknown as NavLocationObject)!;
    }
    Object.defineProperty(globalThis, 'location', {
      get: function () {
        return S.LOCATION;
      },
      set: adoptLocation,
      enumerable: true,
      configurable: true,
    });
  }
  // The `Location` interface object: its instances are the location object,
  // and the interface itself is not constructible.
  var existingLocation = (globalThis as unknown as { Location?: unknown }).Location;
  if (typeof existingLocation !== 'function') {
    var Location = function Location() {
      throw new TypeError('Illegal constructor');
    };
    Object.defineProperty(Location.prototype, 'constructor', {
      value: Location,
      writable: true,
      enumerable: false,
      configurable: true,
    });
    Object.defineProperty(Location.prototype, Symbol.toStringTag, {
      value: 'Location',
      configurable: true,
    });
    Object.defineProperty(Location, 'length', { value: 0, configurable: true });
    (globalThis as unknown as { Location: unknown }).Location = Location;
  }
  var existingHistory = (globalThis as unknown as { History?: unknown }).History;
  if (typeof existingHistory !== 'function') {
    var History = function History() {
      throw new TypeError('Illegal constructor');
    };
    Object.defineProperty(History.prototype, 'constructor', {
      value: History,
      writable: true,
      enumerable: false,
      configurable: true,
    });
    Object.defineProperty(History.prototype, Symbol.toStringTag, {
      value: 'History',
      configurable: true,
    });
    Object.defineProperty(History, 'length', { value: 0, configurable: true });
    (globalThis as unknown as { History: unknown }).History = History;
  }
  // `window.origin` is [Replaceable]: it reads the origin of the current URL.
  if (S.locationDescriptor === undefined || S.locationDescriptor!.configurable !== false) {
    defineReplaceable(globalThis, 'origin', function () {
      if (windowState(globalThis)['opaqueOrigin'] === true) return 'null';
      var here = S.LOCATION;
      return here && typeof here.origin === 'string' ? here.origin : 'null';
    });
  }
}
