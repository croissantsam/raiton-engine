// The Permissions API (`navigator.permissions`, `PermissionStatus`) and the
// minimal `Notification` surface `Notification.permission`. The store lives in
// Rust (`zip-js/src/permissions.rs`); this module reads and writes it for the
// current realm's origin. The WPT harness driver reaches `permissionSet`
// through the window state symbol. Accepted query names are `push`,
// `notifications`, `storage-access` and the four sensor names the harness
// `generic-sensor/` cases set.
import { host as zipHost } from 'zip:host';
import { windowState } from './shared/window-state';

(function () {
  'use strict';

  interface PermissionsHost {
    __zipPermissionGet?: (origin: string, name: string) => string;
    __zipPermissionSet?: (origin: string, name: string, state: string) => boolean;
  }

  var host = zipHost as unknown as PermissionsHost;

  function originOfHref(href: string): string {
    try {
      return new URL(href).origin;
    } catch (error) {
      return '';
    }
  }

  function currentOrigin(): string {
    try {
      var locationObject = (globalThis as { location?: { href?: string } }).location;
      if (locationObject !== undefined && typeof locationObject.href === 'string') {
        return originOfHref(locationObject.href);
      }
    } catch (error) {}
    return '';
  }

  function stateOf(origin: string, name: string): string {
    var windowRecord = windowState(globalThis);
    if (
      name === 'storage-access' &&
      typeof windowRecord['storageAccessPermissionQuery'] === 'function'
    ) {
      try {
        return String((windowRecord['storageAccessPermissionQuery'] as () => unknown)());
      } catch (error) {}
    }
    if (typeof host.__zipPermissionGet !== 'function') return 'prompt';
    return String(host.__zipPermissionGet(origin, name));
  }

  function setState(origin: string, name: string, state: string): boolean {
    if (typeof host.__zipPermissionSet !== 'function') return false;
    return host.__zipPermissionSet(origin, name, state) === true;
  }

  // ---- PermissionStatus ---------------------------------------------------

  var statusByName = new Map<string, object>();
  var statusHandlers = new WeakMap<object, unknown>();

  interface PermissionObserver {
    name: string;
    notify: () => void;
  }

  function topWindowState(): Record<string, unknown> {
    try {
      var top = (globalThis as { top?: unknown }).top;
      if (top !== null && top !== undefined) return windowState(top);
    } catch (error) {}
    return windowState(globalThis);
  }

  function permissionObservers(): PermissionObserver[] {
    var top = topWindowState();
    var existing = top['permissionObservers'];
    if (Array.isArray(existing)) return existing as PermissionObserver[];
    var created: PermissionObserver[] = [];
    top['permissionObservers'] = created;
    return created;
  }

  function notifyPermissionChanged(name: string): void {
    var top = topWindowState();
    var notify = top['permissionChanged'];
    if (typeof notify === 'function') {
      try {
        (notify as (permissionName: string) => void)(name);
        return;
      } catch (error) {}
    }
    var observers = permissionObservers();
    for (var index = 0; index < observers.length; index += 1) {
      if (observers[index]!.name !== name) continue;
      try {
        observers[index]!.notify();
      } catch (error) {}
    }
  }

  var topState = topWindowState();
  topState['permissionChanged'] = function (name: unknown): void {
    var observers = permissionObservers();
    var permissionName = String(name);
    for (var index = 0; index < observers.length; index += 1) {
      if (observers[index]!.name !== permissionName) continue;
      try {
        observers[index]!.notify();
      } catch (error) {}
    }
  };

  function PermissionStatus() {
    throw new TypeError('Illegal constructor');
  }
  Object.defineProperty(PermissionStatus.prototype, Symbol.toStringTag, {
    value: 'PermissionStatus',
    configurable: true,
  });
  Object.defineProperty(globalThis, 'PermissionStatus', {
    value: PermissionStatus,
    writable: true,
    enumerable: false,
    configurable: true,
  });
  if (typeof globalThis.EventTarget === 'function') {
    Object.setPrototypeOf(PermissionStatus.prototype, globalThis.EventTarget.prototype);
  }
  Object.defineProperty(PermissionStatus.prototype, 'state', {
    get: function (this: object) {
      var name = statusName(this);
      if (name === null) throw new TypeError('Illegal invocation');
      return stateOf(currentOrigin(), name);
    },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(PermissionStatus.prototype, 'name', {
    get: function (this: object) {
      var name = statusName(this);
      if (name === null) throw new TypeError('Illegal invocation');
      return name;
    },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(PermissionStatus.prototype, 'onchange', {
    get: function (this: object) {
      var handler = statusHandlers.get(this);
      return handler === undefined ? null : handler;
    },
    set: function (this: object, value: unknown) {
      statusHandlers.set(this, typeof value === 'function' ? value : null);
    },
    enumerable: true,
    configurable: true,
  });

  function statusName(status: object): string | null {
    for (var pair of statusByName) {
      if (pair[1] === status) return pair[0];
    }
    return null;
  }

  function statusFor(name: string): object {
    var existing = statusByName.get(name);
    if (existing !== undefined) return existing;
    var status = Object.create(PermissionStatus.prototype) as object;
    statusByName.set(name, status);
    var origin = currentOrigin();
    var last = stateOf(origin, name);
    permissionObservers().push({
      name: name,
      notify: function () {
        var next = stateOf(origin, name);
        if (next === last) return;
        last = next;
        try {
          var event = new (globalThis as { Event: new (type: string) => Event }).Event('change');
          (status as { dispatchEvent: (event: Event) => boolean }).dispatchEvent(event);
        } catch (error) {}
      },
    });
    return status;
  }

  function descriptorName(descriptor: unknown): string {
    if (descriptor === null || descriptor === undefined || typeof descriptor !== 'object') {
      throw new TypeError('PermissionDescriptor must be an object');
    }
    var raw = (descriptor as { name?: unknown }).name;
    if (typeof raw !== 'string') {
      throw new TypeError('PermissionDescriptor.name must be a string');
    }
    return raw;
  }

  var supported = [
    'push',
    'notifications',
    'storage-access',
    'persistent-storage',
    'accelerometer',
    'gyroscope',
    'magnetometer',
    'ambient-light-sensor',
  ];

  var permissionsObject = {
    query: function query(descriptor: unknown): Promise<object> {
      var name: string;
      try {
        name = descriptorName(descriptor);
      } catch (error) {
        return Promise.reject(error);
      }
      if (supported.indexOf(name) < 0) {
        return Promise.reject(new TypeError('Unsupported permission name: ' + name));
      }
      return Promise.resolve(statusFor(name));
    },
  };

  var navigatorObject = (globalThis as { navigator?: object }).navigator;
  if (navigatorObject !== undefined && navigatorObject !== null) {
    Object.defineProperty(navigatorObject, 'permissions', {
      value: permissionsObject,
      configurable: true,
      enumerable: true,
      writable: true,
    });
  }

  // ---- Notification.permission -------------------------------------------

  function Notification() {
    throw new TypeError('Illegal constructor');
  }
  Object.defineProperty(Notification, 'permission', {
    get: function () {
      var state = stateOf(currentOrigin(), 'notifications');
      return state === 'prompt' ? 'default' : state;
    },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(globalThis, 'Notification', {
    value: Notification,
    writable: true,
    enumerable: false,
    configurable: true,
  });
  if (typeof globalThis.EventTarget === 'function') {
    Object.setPrototypeOf(Notification, globalThis.EventTarget);
  }

  // ---- harness hooks ------------------------------------------------------

  var state = windowState(globalThis);
  state['permissionSet'] = function (name: unknown, value: unknown): boolean {
    var permissionName = String(name);
    var permissionValue = String(value);
    if (
      permissionName === 'storage-access' &&
      typeof state['storageAccessPermissionSet'] === 'function'
    ) {
      return (state['storageAccessPermissionSet'] as (value: string) => boolean)(permissionValue);
    }
    var ok = setState(currentOrigin(), permissionName, permissionValue);
    notifyPermissionChanged(permissionName);
    return ok;
  };
  state['permissionGet'] = function (name: unknown): string {
    var permissionName = String(name);
    return stateOf(currentOrigin(), permissionName);
  };
})();
