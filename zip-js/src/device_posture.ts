// The Device Posture API (`navigator.devicePosture` and `DevicePosture`).
//
// The IDL is `[SecureContext, Exposed=Window]` in
// `tests/wpt/interfaces/device-posture.idl`. Zip has no foldable display
// source, so the host posture is `"continuous"`. The posture is page state on
// the top window, shared by its frames; the WPT harness testdriver bridge
// writes it through the window state symbol and every `DevicePosture` object
// of the page dispatches `change` when the value moves.
import { windowState } from './shared/window-state';

(function () {
  'use strict';

  var globalRecord = globalThis as unknown as Record<string, unknown>;
  if (globalRecord['isSecureContext'] !== true) {
    return;
  }
  if (globalRecord['DevicePosture'] !== undefined) {
    return;
  }

  interface ConstructorObject {
    prototype: object;
  }

  interface EventTargetObject extends ConstructorObject {
    new (...args: unknown[]): object;
  }

  interface PostureObserver {
    notify: () => void;
  }

  var eventTarget = (globalThis as unknown as { EventTarget?: EventTargetObject }).EventTarget;
  var eventCtor = (globalThis as unknown as { Event?: ConstructorObject }).Event;

  type Posture = 'continuous' | 'folded';

  function label(fn: object, name: string, length: number): void {
    Object.defineProperty(fn, 'name', { value: name, configurable: true });
    Object.defineProperty(fn, 'length', { value: length, configurable: true });
  }

  function pageState(): Record<string, unknown> {
    try {
      var top = (globalThis as unknown as { top?: unknown }).top;
      if (top !== null && top !== undefined && typeof top === 'object') {
        return windowState(top);
      }
    } catch (error) {}
    return windowState(globalThis);
  }

  function currentPosture(): Posture {
    return pageState()['devicePostureType'] === 'folded' ? 'folded' : 'continuous';
  }

  function postureObservers(): PostureObserver[] {
    var state = pageState();
    var existing = state['devicePostureObservers'];
    if (Array.isArray(existing)) {
      return existing as PostureObserver[];
    }
    var created: PostureObserver[] = [];
    state['devicePostureObservers'] = created;
    return created;
  }

  // ---- DevicePosture ------------------------------------------------------

  function DevicePosture() {
    throw new TypeError('Illegal constructor');
  }

  if (eventTarget !== undefined && eventTarget !== null) {
    Object.setPrototypeOf(DevicePosture, eventTarget);
    Object.setPrototypeOf(DevicePosture.prototype, eventTarget.prototype);
  }
  Object.defineProperty(DevicePosture.prototype, 'constructor', {
    value: DevicePosture,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(DevicePosture.prototype, Symbol.toStringTag, {
    value: 'DevicePosture',
    configurable: true,
  });
  Object.defineProperty(DevicePosture, 'prototype', {
    value: DevicePosture.prototype,
    writable: false,
    enumerable: false,
    configurable: false,
  });

  var postureObject = Object.create(DevicePosture.prototype) as object;
  var handlers = new WeakMap<object, ((event: unknown) => void) | null>();
  var lastPosture: Posture = currentPosture();

  function brandCheck(receiver: unknown): object {
    if (receiver !== postureObject) {
      throw new TypeError('Illegal invocation');
    }
    return postureObject;
  }

  var getType = function (this: unknown) {
    brandCheck(this);
    return currentPosture();
  };
  label(getType, 'get type', 0);
  Object.defineProperty(DevicePosture.prototype, 'type', {
    get: getType,
    enumerable: true,
    configurable: true,
  });

  var getOnchange = function (this: unknown) {
    var target = brandCheck(this);
    var handler = handlers.get(target);
    return handler === undefined ? null : handler;
  };
  label(getOnchange, 'get onchange', 0);
  var setOnchange = function (this: unknown, value: unknown) {
    var target = brandCheck(this);
    var previous = handlers.get(target);
    if (previous !== undefined && previous !== null) {
      (
        target as { removeEventListener: (type: string, callback: unknown) => void }
      ).removeEventListener('change', previous);
    }
    var next = typeof value === 'function' ? (value as (event: unknown) => void) : null;
    handlers.set(target, next);
    if (next !== null) {
      (target as { addEventListener: (type: string, callback: unknown) => void }).addEventListener(
        'change',
        next,
      );
    }
  };
  label(setOnchange, 'set onchange', 1);
  Object.defineProperty(DevicePosture.prototype, 'onchange', {
    get: getOnchange,
    set: setOnchange,
    enumerable: true,
    configurable: true,
  });
  handlers.set(postureObject, null);

  Object.defineProperty(globalThis, 'DevicePosture', {
    value: DevicePosture,
    writable: true,
    enumerable: false,
    configurable: true,
  });

  var navigatorObject = (globalThis as unknown as { navigator?: object }).navigator;
  if (navigatorObject !== undefined && navigatorObject !== null) {
    var navigatorPrototype = Object.getPrototypeOf(navigatorObject) as object | null;
    if (navigatorPrototype !== null && navigatorPrototype !== Object.prototype) {
      var getDevicePosture = function (this: unknown) {
        if (this !== navigatorObject) {
          throw new TypeError('Illegal invocation');
        }
        return postureObject;
      };
      label(getDevicePosture, 'get devicePosture', 0);
      Object.defineProperty(navigatorPrototype, 'devicePosture', {
        get: getDevicePosture,
        enumerable: true,
        configurable: true,
      });
    }
  }

  // ---- page state and change dispatch ------------------------------------

  function syncPosture(): void {
    var next = currentPosture();
    if (next === lastPosture) {
      return;
    }
    lastPosture = next;
    if (eventCtor === undefined || eventCtor === null) {
      return;
    }
    try {
      var event = new (eventCtor as unknown as new (type: string) => unknown)('change');
      (postureObject as { dispatchEvent: (event: unknown) => boolean }).dispatchEvent(event);
    } catch (error) {}
  }

  var shared = pageState();
  shared['devicePostureType'] = lastPosture;
  postureObservers().push({ notify: syncPosture });

  if (typeof shared['setDevicePostureType'] !== 'function') {
    shared['setDevicePostureType'] = function (value: unknown): void {
      var next: Posture = value === 'folded' ? 'folded' : 'continuous';
      pageState()['devicePostureType'] = next;
      var observers = postureObservers().slice();
      for (var index = 0; index < observers.length; index += 1) {
        try {
          observers[index]!.notify();
        } catch (error) {}
      }
    };
  }

  var localState = windowState(globalThis);
  localState['setDevicePosture'] = function (value: unknown): void {
    var setter = pageState()['setDevicePostureType'] as ((posture: unknown) => void) | undefined;
    if (typeof setter === 'function') {
      setter(value);
    }
  };
  localState['clearDevicePosture'] = function (): void {
    var setter = pageState()['setDevicePostureType'] as ((posture: unknown) => void) | undefined;
    if (typeof setter === 'function') {
      setter('continuous');
    }
  };
})();
