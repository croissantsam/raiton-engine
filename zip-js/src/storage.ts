// `localStorage`, `sessionStorage` and the `Storage` interface.
//
// The store data lives in Rust (`zip-js/src/storage.rs`): one map per storage
// area, keyed by the top-level origin and the document origin, with a bounded
// quota. This module computes the area key, keeps the `Storage` proxy shape
// (named properties, prototype hiding, symbol properties, conversions) and
// broadcasts `storage` events to the other same-origin documents of the same
// area: the pages of frames and of popups opened from the top-level window.
import { host as zipHost } from 'zip:host';
import { windowState } from './shared/window-state';

interface StorageHost {
  __zipStorageLength?: (area: string) => number;
  __zipStorageKey?: (area: string, index: number) => string | null;
  __zipStorageGet?: (area: string, key: string) => string | null;
  __zipStorageSet?: (area: string, key: string, value: string) => string;
  __zipStorageRemove?: (area: string, key: string) => string | null;
  __zipStorageClear?: (area: string) => boolean;
}

interface StorageContext {
  topLevelOrigin?: unknown;
  origin?: unknown;
}

interface StorageMutation {
  key: string | null;
  oldValue: string | null;
  newValue: string | null;
  url: string;
}

interface StorageParticipant {
  area: () => string;
  window: unknown;
  schedule: (callback: () => void) => void;
  dispatch: (mutation: StorageMutation) => void;
}

interface StorageWindow extends Record<string, unknown> {
  top?: unknown;
  opener?: unknown;
  document?: {
    querySelectorAll?: (selector: string) => ArrayLike<{ contentWindow?: unknown }>;
  };
}

(function () {
  'use strict';

  var host = zipHost as unknown as StorageHost;
  var DATA = new WeakMap<object, string>();

  function currentUrl(): string {
    try {
      var locationObject = (globalThis as { location?: { href?: unknown } }).location;
      if (
        locationObject !== undefined &&
        locationObject !== null &&
        typeof locationObject.href === 'string' &&
        locationObject.href !== ''
      ) {
        return locationObject.href;
      }
      var state = windowState(globalThis);
      if (typeof state['realmDocumentUrl'] === 'string' && state['realmDocumentUrl'] !== '') {
        return state['realmDocumentUrl'] as string;
      }
      var documentObject = (globalThis as { document?: { URL?: unknown } }).document;
      if (
        documentObject !== undefined &&
        documentObject !== null &&
        typeof documentObject.URL === 'string'
      ) {
        return documentObject.URL;
      }
    } catch (error) {}
    return '';
  }

  function originOfHref(href: string): string {
    try {
      return new URL(href).origin;
    } catch (error) {
      return '';
    }
  }

  function storageContext(): { top: string; origin: string } {
    var state = windowState(globalThis);
    var read = state['storageAccessContext'];
    if (typeof read === 'function') {
      try {
        var context = (read as () => StorageContext)();
        if (context !== null && typeof context === 'object') {
          var top = String(context.topLevelOrigin || '');
          var origin = String(context.origin || '');
          if (origin !== '') return { top: top, origin: origin };
        }
      } catch (error) {}
    }
    var origin = originOfHref(currentUrl());
    return { top: origin, origin: origin };
  }

  // One identifier per top-level browsing context: a frame shares the id of
  // its page, a popup window has its own id and its own sessionStorage.
  function sessionScopeId(): string {
    var top = (globalThis as { top?: unknown }).top || globalThis;
    var state = windowState(top as object);
    if (typeof state['storageSessionScope'] !== 'string') {
      state['storageSessionScope'] =
        Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
    }
    return state['storageSessionScope'] as string;
  }

  function areaFor(kind: string): string {
    var context = storageContext();
    if (
      context.origin === '' ||
      context.origin === 'null' ||
      context.top === '' ||
      context.top === 'null'
    ) {
      throw new DOMException('The operation is insecure.', 'SecurityError');
    }
    if (kind === 'session') {
      return 's:' + sessionScopeId() + '|' + context.top + '\u001f' + context.origin;
    }
    return 'l:' + context.top + '\u001f' + context.origin;
  }

  var popupSessionPrepared = false;

  // A popup window opened with an opener starts with a copy of the opener's
  // sessionStorage taken when the window opened. The harness saves the
  // snapshot on the frame element at open time; a noopener window has none.
  function preparePopupSession(): void {
    if (popupSessionPrepared) return;
    popupSessionPrepared = true;
    try {
      var state = windowState(globalThis);
      if (state['topLevelContext'] !== true) return;
      var opener = (globalThis as { opener?: unknown }).opener;
      if (opener === null || opener === undefined || opener === globalThis) return;
      var frame = (globalThis as { frameElement?: { __zipPopupStorageSnapshot?: unknown } })
        .frameElement;
      var snapshot = frame && frame.__zipPopupStorageSnapshot;
      if (
        snapshot === null ||
        snapshot === undefined ||
        typeof snapshot !== 'object' ||
        !Array.isArray((snapshot as { entries?: unknown }).entries)
      ) {
        return;
      }
      var copied = snapshot as { origin?: unknown; entries: Array<[unknown, unknown]> };
      if (String(copied.origin || '') !== storageContext().origin) return;
      var area = areaFor('session');
      for (var index = 0; index < copied.entries.length; index += 1) {
        var entry = copied.entries[index]!;
        if (typeof entry[0] === 'string' && typeof entry[1] === 'string') {
          hostSet(area, entry[0], entry[1]);
        }
      }
    } catch (error) {}
  }

  // The top-level window whose document tree holds this document: the page
  // window for a frame, or the popup itself for a popup document.
  function registryRoot(): unknown {
    var root = globalThis as unknown as StorageWindow;
    try {
      if (windowState(globalThis)['topLevelContext'] === true) return globalThis;
      if (root.top !== undefined && root.top !== null && root.top !== root) {
        return root.top;
      }
      if (root.opener !== undefined && root.opener !== null && root.opener !== root) {
        var opener = root.opener as StorageWindow;
        return opener.top !== undefined && opener.top !== null && opener.top !== opener
          ? opener.top
          : opener;
      }
    } catch (error) {}
    return globalThis;
  }

  // Collects the windows of the top-level document and of its nested frames
  // (a popup window is a frame of the opener document in this engine).
  function collectWindows(root: unknown, found: unknown[], depth: number): void {
    if (depth > 32 || root === null || root === undefined) return;
    for (var index = 0; index < found.length; index += 1) {
      if (found[index] === root) return;
    }
    found.push(root);
    try {
      var children = windowState(root as object)['storageChildWindows'];
      if (!Array.isArray(children)) return;
      for (var childIndex = 0; childIndex < children.length; childIndex += 1) {
        var child = children[childIndex];
        if (child !== null && child !== undefined && child !== root) {
          collectWindows(child, found, depth + 1);
        }
      }
    } catch (error) {}
  }

  function emit(
    area: string,
    key: string | null,
    oldValue: string | null,
    newValue: string | null,
  ): void {
    var kind = area.charAt(0) === 's' ? 'session' : 'local';
    var roots: unknown[] = [registryRoot()];
    try {
      if (windowState(globalThis)['topLevelContext'] === true) {
        var opener = (globalThis as { opener?: { top?: unknown } }).opener;
        if (opener !== null && opener !== undefined && opener !== (globalThis as unknown)) {
          var openerRoot =
            opener.top !== undefined && opener.top !== null && opener.top !== opener
              ? opener.top
              : opener;
          if (openerRoot !== roots[0]) roots.push(openerRoot);
        }
      }
    } catch (error) {}
    var windows: unknown[] = [];
    for (var rootIndex = 0; rootIndex < roots.length; rootIndex += 1) {
      collectWindows(roots[rootIndex], windows, 0);
    }
    var url = currentUrl();
    for (var index = 0; index < windows.length; index += 1) {
      var view = windows[index];
      if (view === globalThis) continue;
      var participant: StorageParticipant | undefined;
      try {
        var entries = windowState(view as object)['storageEntries'] as
          | Record<string, StorageParticipant>
          | undefined;
        participant = entries ? entries[kind] : undefined;
      } catch (error) {
        participant = undefined;
      }
      if (!participant) continue;
      var participantArea = '';
      try {
        participantArea = participant.area();
      } catch (error) {
        continue;
      }
      if (participantArea !== area) continue;
      var mutation: StorageMutation = {
        key: key,
        oldValue: oldValue,
        newValue: newValue,
        url: url,
      };
      (function (entry: StorageParticipant, change: StorageMutation): void {
        entry.schedule(function () {
          entry.dispatch(change);
        });
      })(participant, mutation);
    }
  }

  function quotaError(): Error {
    var QuotaError = (globalThis as unknown as { QuotaExceededError?: unknown }).QuotaExceededError;
    if (typeof QuotaError === 'function') {
      return new (QuotaError as new (message: string) => Error)('The quota has been exceeded.');
    }
    return new DOMException('The quota has been exceeded.', 'QuotaExceededError');
  }

  function hostLength(area: string): number {
    return typeof host.__zipStorageLength === 'function'
      ? Number(host.__zipStorageLength(area))
      : 0;
  }

  function hostKey(area: string, index: number): string | null {
    if (typeof host.__zipStorageKey !== 'function') return null;
    var value = host.__zipStorageKey(area, index);
    return typeof value === 'string' ? value : null;
  }

  function hostGet(area: string, key: string): string | null {
    if (typeof host.__zipStorageGet !== 'function') return null;
    var value = host.__zipStorageGet(area, key);
    return typeof value === 'string' ? value : null;
  }

  function hostSet(area: string, key: string, value: string): string {
    if (typeof host.__zipStorageSet !== 'function') return 'ok';
    return String(host.__zipStorageSet(area, key, value));
  }

  function hostRemove(area: string, key: string): string | null {
    if (typeof host.__zipStorageRemove !== 'function') return null;
    var value = host.__zipStorageRemove(area, key);
    return typeof value === 'string' ? value : null;
  }

  function hostClear(area: string): boolean {
    if (typeof host.__zipStorageClear !== 'function') return false;
    return host.__zipStorageClear(area) === true;
  }

  function hostKeys(area: string): string[] {
    var keys: string[] = [];
    var length = hostLength(area);
    for (var index = 0; index < length; index += 1) {
      var key = hostKey(area, index);
      if (key !== null) keys.push(key);
    }
    return keys;
  }

  // WebIDL `unsigned long`: truncate toward zero, then wrap modulo 2^32.
  function toUnsignedLong(value: unknown): number {
    var number = Number(value);
    if (!isFinite(number) || number === 0) return 0;
    var integer = number < 0 ? Math.ceil(number) : Math.floor(number);
    return ((integer % 4294967296) + 4294967296) % 4294967296;
  }

  function areaOf(receiver: unknown): string {
    if (receiver === null || typeof receiver !== 'object') {
      throw new TypeError('Illegal invocation');
    }
    var area = DATA.get(receiver as object);
    if (area === undefined) throw new TypeError('Illegal invocation');
    return area;
  }

  function Storage(this: unknown): never {
    throw new TypeError('Illegal constructor');
  }
  Object.defineProperty(Storage.prototype, Symbol.toStringTag, {
    value: 'Storage',
    configurable: true,
  });

  Object.defineProperty(Storage.prototype, 'length', {
    get: function (this: unknown) {
      return hostLength(areaOf(this));
    },
    enumerable: true,
    configurable: true,
  });

  Object.defineProperty(Storage.prototype, 'key', {
    value: function key(this: unknown, index: unknown) {
      var area = areaOf(this);
      if (arguments.length < 1) {
        throw new TypeError(
          "Failed to execute 'key' on 'Storage': 1 argument required, but only 0 present.",
        );
      }
      return hostKey(area, toUnsignedLong(index));
    },
    writable: true,
    configurable: true,
  });

  Object.defineProperty(Storage.prototype, 'getItem', {
    value: function getItem(this: unknown, key: unknown) {
      var area = areaOf(this);
      if (arguments.length < 1) {
        throw new TypeError(
          "Failed to execute 'getItem' on 'Storage': 1 argument required, but only 0 present.",
        );
      }
      return hostGet(area, String(key));
    },
    writable: true,
    configurable: true,
  });

  Object.defineProperty(Storage.prototype, 'setItem', {
    value: function setItem(this: unknown, key: unknown, value: unknown) {
      var area = areaOf(this);
      if (arguments.length < 2) {
        throw new TypeError(
          "Failed to execute 'setItem' on 'Storage': 2 arguments required, but only " +
            String(arguments.length) +
            ' present.',
        );
      }
      var name = String(key);
      var text = String(value);
      var old = hostGet(area, name);
      if (old !== null && old === text) return;
      if (hostSet(area, name, text) === 'quota') throw quotaError();
      emit(area, name, old, text);
    },
    writable: true,
    configurable: true,
  });

  Object.defineProperty(Storage.prototype, 'removeItem', {
    value: function removeItem(this: unknown, key: unknown) {
      var area = areaOf(this);
      if (arguments.length < 1) {
        throw new TypeError(
          "Failed to execute 'removeItem' on 'Storage': 1 argument required, but only 0 present.",
        );
      }
      var name = String(key);
      var old = hostRemove(area, name);
      if (old !== null) emit(area, name, old, null);
    },
    writable: true,
    configurable: true,
  });

  Object.defineProperty(Storage.prototype, 'clear', {
    value: function clear(this: unknown) {
      var area = areaOf(this);
      if (hostClear(area)) emit(area, null, null, null);
    },
    writable: true,
    configurable: true,
  });

  var stores: Record<string, object | null> = { local: null, session: null };

  function makeStore(kind: string): object {
    var area = areaFor(kind);
    var target = Object.create(Storage.prototype) as Record<PropertyKey, unknown>;
    var proxy = new Proxy(target, {
      get: function (object, key, receiver) {
        if (
          typeof key === 'string' &&
          !Object.prototype.hasOwnProperty.call(Storage.prototype, key)
        ) {
          var value = hostGet(area, key);
          if (value !== null) return value;
        }
        return Reflect.get(object, key, receiver);
      },
      has: function (object, key) {
        if (typeof key === 'string' && hostGet(area, key) !== null) return true;
        return Reflect.has(object, key);
      },
      set: function (object, key, value, receiver) {
        if (typeof key === 'string') {
          var text = String(value);
          var old = hostGet(area, key);
          if (old === null || old !== text) {
            if (hostSet(area, key, text) === 'quota') throw quotaError();
            emit(area, key, old, text);
          }
          return true;
        }
        return Reflect.set(object, key, value, receiver);
      },
      deleteProperty: function (object, key) {
        if (typeof key === 'string') {
          var old = hostRemove(area, key);
          if (old !== null) emit(area, key, old, null);
          return true;
        }
        return Reflect.deleteProperty(object, key);
      },
      ownKeys: function (object) {
        var keys: (string | symbol)[] = hostKeys(area);
        var extra = Reflect.ownKeys(object);
        for (var index = 0; index < extra.length; index += 1) {
          var name = extra[index]!;
          if (keys.indexOf(name) < 0) keys.push(name);
        }
        return keys;
      },
      getOwnPropertyDescriptor: function (object, key) {
        if (
          typeof key === 'string' &&
          !Object.prototype.hasOwnProperty.call(Storage.prototype, key)
        ) {
          var value = hostGet(area, key);
          if (value !== null) {
            return { value: value, writable: true, enumerable: true, configurable: true };
          }
        }
        return Reflect.getOwnPropertyDescriptor(object, key);
      },
      defineProperty: function (object, key, descriptor) {
        if (
          typeof key === 'string' &&
          !Object.prototype.hasOwnProperty.call(Storage.prototype, key)
        ) {
          if ('value' in descriptor && descriptor.value !== undefined) {
            var text = String(descriptor.value);
            var old = hostGet(area, key);
            if (old === null || old !== text) {
              if (hostSet(area, key, text) === 'quota') throw quotaError();
              emit(area, key, old, text);
            }
          }
          return true;
        }
        return Reflect.defineProperty(object, key, descriptor);
      },
    });
    DATA.set(proxy, area);
    return proxy;
  }

  function storeFor(kind: string): object {
    if (kind === 'session') preparePopupSession();
    var existing = stores[kind];
    if (existing !== null && existing !== undefined) return existing;
    var created = makeStore(kind);
    stores[kind] = created;
    return created;
  }

  function participantFor(kind: string): StorageParticipant {
    return {
      area: function () {
        return areaFor(kind);
      },
      window: globalThis,
      schedule: function (callback: () => void) {
        var timer = (globalThis as unknown as { setTimeout?: unknown }).setTimeout;
        if (typeof timer === 'function') {
          (timer as (callback: () => void, delay?: number) => unknown).call(
            globalThis,
            callback,
            0,
          );
        } else {
          void Promise.resolve().then(callback);
        }
      },
      dispatch: function (mutation: StorageMutation) {
        var proxy = storeFor(kind);
        var EventCtor = (
          globalThis as unknown as {
            StorageEvent?: new (type: string, init: Record<string, unknown>) => unknown;
          }
        ).StorageEvent;
        var event: unknown;
        if (typeof EventCtor === 'function') {
          event = new EventCtor('storage', {
            key: mutation.key,
            oldValue: mutation.oldValue,
            newValue: mutation.newValue,
            url: mutation.url,
            storageArea: proxy,
          });
        } else {
          event = new (globalThis as { Event: new (type: string) => unknown }).Event('storage');
        }
        var view = globalThis as unknown as {
          dispatchEvent?: (event: unknown) => unknown;
        };
        if (typeof view.dispatchEvent === 'function') view.dispatchEvent(event);
      },
    };
  }

  Object.defineProperty(globalThis, 'Storage', {
    value: Storage,
    writable: true,
    enumerable: false,
    configurable: true,
  });
  Object.defineProperty(globalThis, 'localStorage', {
    get: function () {
      return storeFor('local');
    },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(globalThis, 'sessionStorage', {
    get: function () {
      return storeFor('session');
    },
    enumerable: true,
    configurable: true,
  });
  // Each window carries one participant per storage kind; the emitter finds
  // it through the window state when it walks the document tree of the
  // top-level window.
  var entries: Record<string, StorageParticipant> = {
    local: participantFor('local'),
    session: participantFor('session'),
  };
  windowState(globalThis)['storageEntries'] = entries;
  // The opener's sessionStorage copy for a popup that opens from this window.
  windowState(globalThis)['storageSessionSnapshot'] = function () {
    try {
      var area = areaFor('session');
      var list: Array<[string, string]> = [];
      var length = hostLength(area);
      for (var index = 0; index < length; index += 1) {
        var key = hostKey(area, index);
        if (key === null) continue;
        var value = hostGet(area, key);
        if (value !== null) list.push([key, value]);
      }
      return { origin: storageContext().origin, entries: list };
    } catch (error) {
      return null;
    }
  };
})();
