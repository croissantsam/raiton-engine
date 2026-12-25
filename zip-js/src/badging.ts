// The Badging API (`navigator.setAppBadge` and `navigator.clearAppBadge`).
//
// `NavigatorBadge` is a mixin: its methods sit on `Navigator.prototype` and
// `WorkerNavigator.prototype`, installed after `sw` has created the navigator
// interface. Both members are `[SecureContext]`, so they exist only in a
// secure context.
//
// The checks follow the Badging API: a document that is not fully active
// rejects with `InvalidStateError`, and a document whose origin differs from
// the top-level document's origin rejects with `SecurityError`. A worker has
// no document, so only the argument conversion applies there.
//
// The badge value is reported to the host, which shows it on the operating
// system badge (the Dock tile in the Swift shell). The page map keyed by
// origin is a fallback when the realm has no host; it is bounded to 64
// origins, and the oldest entry is dropped past the limit.
import { host as zipHost } from 'zip:host';
import { windowState } from './shared/window-state';

(function () {
  'use strict';

  var MAX_ORIGINS = 64;
  var MAX_BADGE = 9007199254740991; // 2^53 - 1, the largest safe integer

  interface MixedView {
    document?: unknown;
    parent?: MixedView | null;
    top?: MixedView | null;
    frameElement?: unknown;
    location?: { href?: string };
    origin?: string;
  }

  function hasDocument(): boolean {
    return typeof (globalThis as { document?: unknown }).document !== 'undefined';
  }

  function stateOfView(view: unknown): Record<string, unknown> {
    try {
      return windowState(view);
    } catch (error) {
      return {};
    }
  }

  // A document is fully active while its window and every ancestor window are
  // active and every frame element is connected.
  function isFullyActive(): boolean {
    if (!hasDocument()) return true;
    var current: MixedView | null = globalThis as unknown as MixedView;
    for (var depth = 0; current !== null && current !== undefined && depth < 32; depth += 1) {
      if (stateOfView(current)['frameActive'] === false) return false;
      var frame = current.frameElement as { isConnected?: boolean } | null | undefined;
      if (
        frame !== undefined &&
        frame !== null &&
        typeof frame.isConnected === 'boolean' &&
        frame.isConnected === false
      ) {
        return false;
      }
      var parent: MixedView | null | undefined = current.parent;
      if (parent === null || parent === undefined || parent === current) break;
      current = parent;
    }
    return true;
  }

  function isInheritedHref(href: string): boolean {
    return (
      href === '' ||
      href === 'about:blank' ||
      href === 'about:srcdoc' ||
      href.indexOf('javascript:') === 0
    );
  }

  // The address of a window's document. A local-scheme document inherits its
  // origin from the window that created it, so the walk goes up to the nearest
  // ancestor with a real address.
  function effectiveHref(view: MixedView | null | undefined): string {
    var current = view;
    for (var depth = 0; current !== null && current !== undefined && depth < 32; depth += 1) {
      var href = '';
      var state = stateOfView(current);
      if (typeof state['realmDocumentUrl'] === 'string') {
        href = state['realmDocumentUrl'] as string;
      }
      if (isInheritedHref(href)) {
        try {
          var locationObject = current.location;
          if (locationObject !== undefined && typeof locationObject.href === 'string') {
            href = locationObject.href;
          }
        } catch (error) {}
      }
      if (!isInheritedHref(href)) return href;
      var parent: MixedView | null | undefined = current.parent;
      if (parent === null || parent === undefined || parent === current) break;
      current = parent;
    }
    return '';
  }

  function originOfHref(href: string): string {
    if (href === '') return 'null';
    try {
      if (typeof globalThis.URL === 'function') {
        return new globalThis.URL(href).origin || 'null';
      }
    } catch (error) {}
    return 'null';
  }

  function currentOrigin(): string {
    var state = stateOfView(globalThis);
    if (state['opaqueOrigin'] === true) return 'null';
    var href = effectiveHref(globalThis as unknown as MixedView);
    var ownLocation = (globalThis as unknown as MixedView).location;
    if (href === '' && ownLocation !== undefined && ownLocation !== null) {
      var locationHref = ownLocation.href;
      if (typeof locationHref === 'string') href = locationHref;
    }
    return originOfHref(href);
  }

  function sameOriginAsTop(): boolean {
    var topView: MixedView;
    try {
      topView = (globalThis as unknown as MixedView).top || (globalThis as unknown as MixedView);
    } catch (error) {
      topView = globalThis as unknown as MixedView;
    }
    if (topView === (globalThis as unknown as MixedView)) return true;
    var ownHref = effectiveHref(globalThis as unknown as MixedView);
    if (ownHref === '') {
      try {
        var fallbackLocation = (globalThis as unknown as MixedView).location;
        if (fallbackLocation !== undefined && typeof fallbackLocation.href === 'string') {
          ownHref = fallbackLocation.href;
        }
      } catch (error) {}
    }
    var topHref = effectiveHref(topView);
    if (topHref === '') return false;
    return originOfHref(ownHref) === originOfHref(topHref);
  }

  // The page's badge map, shared by the page, its frames and its workers. A
  // frame reaches the top window's state through the shared state symbol.
  function badgeMap(): Map<string, number> {
    var root: unknown = globalThis;
    try {
      var top = (globalThis as unknown as MixedView).top;
      if (top !== undefined && top !== null) root = top;
    } catch (error) {}
    var state = stateOfView(root);
    var existing = state['badges'];
    if (
      existing !== null &&
      existing !== undefined &&
      typeof existing === 'object' &&
      typeof (existing as { set?: unknown }).set === 'function' &&
      typeof (existing as { delete?: unknown }).delete === 'function'
    ) {
      return existing as Map<string, number>;
    }
    var created = new Map<string, number>();
    state['badges'] = created;
    return created;
  }

  // Converts the optional `contents` argument. WebIDL would call ToNumber on an
  // object, which turns `[]` into 0, but the WPT cases require every object and
  // array to reject with TypeError, so only primitive values convert here.
  function convertContents(value: unknown): number {
    if (value === null) return 0;
    var kind = typeof value;
    if (kind === 'object' || kind === 'function' || kind === 'symbol' || kind === 'bigint') {
      throw new TypeError('The contents argument is not a valid unsigned long long.');
    }
    var number = Number(value);
    if (!isFinite(number)) {
      throw new TypeError('The contents argument is not a finite number.');
    }
    number = Math.trunc(number);
    if (number < 0 || number > MAX_BADGE) {
      throw new TypeError(
        'The contents argument is outside the range of a safe non-negative integer.',
      );
    }
    return number === 0 ? 0 : number;
  }

  function checkDocument(): Error | null {
    if (!hasDocument()) return null;
    if (!isFullyActive()) {
      return new globalThis.DOMException('The document is not fully active.', 'InvalidStateError');
    }
    if (!sameOriginAsTop()) {
      return new globalThis.DOMException(
        'The document is not same origin with the top-level document.',
        'SecurityError',
      );
    }
    return null;
  }

  var navigatorObject = (globalThis as { navigator?: object }).navigator;
  if (navigatorObject === undefined || navigatorObject === null) return;
  if ((globalThis as unknown as { isSecureContext?: unknown }).isSecureContext !== true) return;
  var navigatorPrototype = Object.getPrototypeOf(navigatorObject) as object | null;
  if (navigatorPrototype === null || navigatorPrototype === Object.prototype) return;

  var host = zipHost as unknown as {
    __zipSetAppBadge?: (contents: number) => void;
    __zipClearAppBadge?: () => void;
  };

  function setAppBadge(this: unknown): Promise<undefined> {
    if (this !== navigatorObject) {
      return Promise.reject(new TypeError('Illegal invocation'));
    }
    var value = -1; // flag mode: the badge shows a dot instead of a number
    var hasValue = arguments.length > 0;
    if (hasValue && arguments[0] !== undefined) {
      try {
        value = convertContents(arguments[0]);
      } catch (error) {
        return Promise.reject(error);
      }
    }
    var failure = checkDocument();
    if (failure !== null) return Promise.reject(failure);
    var origin = currentOrigin();
    var map = badgeMap();
    if (value === 0) {
      map.delete(origin);
    } else {
      if (!map.has(origin) && map.size >= MAX_ORIGINS) {
        var oldest = map.keys().next();
        if (!oldest.done) map.delete(oldest.value);
      }
      map.set(origin, value);
    }
    if (typeof host.__zipSetAppBadge === 'function') {
      host.__zipSetAppBadge(value);
    }
    return Promise.resolve(undefined);
  }

  function clearAppBadge(this: unknown): Promise<undefined> {
    if (this !== navigatorObject) {
      return Promise.reject(new TypeError('Illegal invocation'));
    }
    var failure = checkDocument();
    if (failure !== null) return Promise.reject(failure);
    var origin = currentOrigin();
    badgeMap().delete(origin);
    if (typeof host.__zipClearAppBadge === 'function') {
      host.__zipClearAppBadge();
    }
    return Promise.resolve(undefined);
  }

  function installMethod(proto: object, name: string, method: (...args: never[]) => unknown): void {
    if (method.name !== name) {
      Object.defineProperty(method, 'name', { value: name, configurable: true });
    }
    if (method.length !== 0) {
      Object.defineProperty(method, 'length', { value: 0, configurable: true });
    }
    Object.defineProperty(proto, name, {
      value: method,
      writable: true,
      enumerable: true,
      configurable: true,
    });
  }

  installMethod(navigatorPrototype, 'setAppBadge', setAppBadge as (...args: never[]) => unknown);
  installMethod(
    navigatorPrototype,
    'clearAppBadge',
    clearAppBadge as (...args: never[]) => unknown,
  );
})();
