// The Network Information API (`navigator.connection` and `NetworkInformation`).
//
// The engine has no network-quality source, so the attributes are fixed
// constants inside the ranges `netinfo/netinfo-basics.html` checks:
// `type` is "unknown", `effectiveType` "4g", `downlink` and `downlinkMax` are
// 10 Mbps, `rtt` is 50 ms, and `saveData` (the Save Data mixin on the same
// interface) is false. No `change` event ever fires. A realm has one
// NetworkInformation object, returned by the same `connection` getter on
// Navigator and WorkerNavigator.
(function () {
  'use strict';

  var globalRecord = globalThis as unknown as Record<string, unknown>;
  if (globalRecord['NetworkInformation'] !== undefined) {
    return;
  }

  function NetworkInformation() {
    throw new TypeError('Illegal constructor');
  }

  var eventTarget = (globalThis as unknown as { EventTarget?: { prototype: object } }).EventTarget;
  if (eventTarget !== undefined && eventTarget !== null) {
    Object.setPrototypeOf(NetworkInformation, eventTarget);
    Object.setPrototypeOf(NetworkInformation.prototype, eventTarget.prototype);
  }
  Object.defineProperty(NetworkInformation.prototype, 'constructor', {
    value: NetworkInformation,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(NetworkInformation.prototype, Symbol.toStringTag, {
    value: 'NetworkInformation',
    configurable: true,
  });
  Object.defineProperty(NetworkInformation, 'prototype', {
    value: NetworkInformation.prototype,
    writable: false,
    enumerable: false,
    configurable: false,
  });

  function nameAccessor(fn: object, name: string, length: number): void {
    Object.defineProperty(fn, 'name', { value: name, configurable: true });
    Object.defineProperty(fn, 'length', { value: length, configurable: true });
  }

  interface ListenerTarget {
    addEventListener: (type: string, listener: (event: unknown) => void) => void;
    removeEventListener: (type: string, listener: (event: unknown) => void) => void;
  }

  var handlers = new WeakMap<object, ((event: unknown) => void) | null>();
  var connection: object = Object.create(NetworkInformation.prototype) as object;

  function brandCheck(receiver: unknown): object {
    if (receiver !== connection) {
      throw new TypeError('Illegal invocation');
    }
    return connection;
  }

  function defineConstant(name: string, value: unknown): void {
    var getter = function (this: unknown) {
      brandCheck(this);
      return value;
    };
    nameAccessor(getter, 'get ' + name, 0);
    Object.defineProperty(NetworkInformation.prototype, name, {
      get: getter,
      enumerable: true,
      configurable: true,
    });
  }
  defineConstant('type', 'unknown');
  defineConstant('effectiveType', '4g');
  defineConstant('downlinkMax', 10);
  defineConstant('downlink', 10);
  defineConstant('rtt', 50);
  defineConstant('saveData', false);

  var getOnchange = function (this: unknown) {
    var target = brandCheck(this);
    var handler = handlers.get(target);
    return handler === undefined ? null : handler;
  };
  nameAccessor(getOnchange, 'get onchange', 0);
  var setOnchange = function (this: unknown, value: unknown) {
    var target = brandCheck(this);
    var previous = handlers.get(target);
    if (previous !== undefined && previous !== null) {
      (target as ListenerTarget).removeEventListener('change', previous);
    }
    var next = typeof value === 'function' ? (value as (event: unknown) => void) : null;
    handlers.set(target, next);
    if (next !== null) {
      (target as ListenerTarget).addEventListener('change', next);
    }
  };
  nameAccessor(setOnchange, 'set onchange', 1);
  Object.defineProperty(NetworkInformation.prototype, 'onchange', {
    get: getOnchange,
    set: setOnchange,
    enumerable: true,
    configurable: true,
  });
  handlers.set(connection, null);

  Object.defineProperty(globalThis, 'NetworkInformation', {
    value: NetworkInformation,
    writable: true,
    enumerable: false,
    configurable: true,
  });

  var navigatorObject = (globalThis as unknown as { navigator?: object }).navigator;
  if (navigatorObject !== undefined && navigatorObject !== null) {
    var navigatorPrototype = Object.getPrototypeOf(navigatorObject) as object | null;
    if (navigatorPrototype !== null && navigatorPrototype !== Object.prototype) {
      var getConnection = function (this: unknown) {
        if (this !== navigatorObject) {
          throw new TypeError('Illegal invocation');
        }
        return connection;
      };
      nameAccessor(getConnection, 'get connection', 0);
      Object.defineProperty(navigatorPrototype, 'connection', {
        get: getConnection,
        enumerable: true,
        configurable: true,
      });
    }
  }
})();
