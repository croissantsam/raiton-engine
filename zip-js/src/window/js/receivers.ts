// WebIDL receiver checks for the members of the `Window` interface that a realm
// installs on its global object.
//
// A member of `Window` accepts the window as `this`, or `null` and `undefined`
// which name the window of the realm. Any other receiver, including a proxy of
// the window and an object that inherits from it, throws the `TypeError` of
// the realm that owns the member.
//
// The pass runs once per realm after every module installed its globals. It
// wraps the accessors the modules defined and turns the `Window` attributes
// that a module installed as data properties into guarded accessors, so a
// cross-realm script and a proxy receiver see the same rule. A module that
// defines a member later, such as the frame builder for `name` and `opener`,
// calls `guardWindowAccessors` on the window state of the realm.

import { windowState } from '../../shared/window-state';

const view = globalThis;

// The `Window` attributes that a module may install as a data property.
const ATTRIBUTES = [
  'window',
  'self',
  'top',
  'parent',
  'length',
  'name',
  'status',
  'closed',
  'opener',
  'document',
  'location',
  'origin',
  'history',
  'screen',
  'navigator',
  'frames',
  'crypto',
  'performance',
  'localStorage',
  'sessionStorage',
  'customElements',
  'innerWidth',
  'innerHeight',
  'outerWidth',
  'outerHeight',
  'screenX',
  'screenY',
  'screenLeft',
  'screenTop',
  'scrollX',
  'scrollY',
  'pageXOffset',
  'pageYOffset',
  'devicePixelRatio',
  'visualViewport',
  'viewport',
  'event',
  'isSecureContext',
  'crossOriginIsolated',
];

// The `Window` operations that may live on the global or its prototype chain.
const OPERATIONS = [
  'setTimeout',
  'setInterval',
  'clearTimeout',
  'clearInterval',
  'queueMicrotask',
  'requestAnimationFrame',
  'cancelAnimationFrame',
  'btoa',
  'atob',
  'fetch',
  'open',
  'close',
  'focus',
  'blur',
  'stop',
  'postMessage',
  'getComputedStyle',
  'matchMedia',
  'scroll',
  'scrollTo',
  'scrollBy',
  'alert',
  'confirm',
  'prompt',
  'print',
  'moveTo',
  'resizeTo',
  'getSelection',
];

function isWindowReceiver(value: unknown): boolean {
  if (value === view) return true;
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) {
    return false;
  }
  // An opened window is a proxy that carries its window identifier.
  return Object.prototype.hasOwnProperty.call(value, '__zipWindowId');
}

function guardedReceiver(receiver: unknown, name: string): object {
  const target = receiver === null || receiver === undefined ? view : receiver;
  if (!isWindowReceiver(target)) {
    throw new TypeError("Failed to execute '" + name + "': Illegal invocation");
  }
  return target as object;
}

// The original function behind a guard wrapper, so a module that defined an
// accessor can still recognize its own getter after the guard pass wrapped it.
const GUARD_TARGET = Symbol.for('zip.guardTarget');
function guardGetter(name: string, read: (this: unknown) => unknown) {
  const wrapped = function (this: unknown): unknown {
    const target = guardedReceiver(this, name);
    return read.call(target);
  };
  Object.defineProperty(wrapped, GUARD_TARGET, { value: read });
  return wrapped;
}

function guardSetter(name: string, write: (this: unknown, value: unknown) => void) {
  const wrapped = function (this: unknown, value: unknown): void {
    const target = guardedReceiver(this, name);
    write.call(target, value);
  };
  Object.defineProperty(wrapped, GUARD_TARGET, { value: write });
  return wrapped;
}

function guardOperation(name: string, operation: (this: unknown, ...args: unknown[]) => unknown) {
  const wrapped = function (this: unknown, ...args: unknown[]): unknown {
    const target = guardedReceiver(this, name);
    return operation.apply(target, args);
  };
  Object.defineProperty(wrapped, GUARD_TARGET, { value: operation });
  return wrapped;
}

function wrapAccessor(name: string): void {
  const desc = Object.getOwnPropertyDescriptor(view, name);
  if (desc === undefined || desc.configurable === false) return;
  if (desc.get === undefined && desc.set === undefined) {
    if (name === 'window' || name === 'self') {
      Object.defineProperty(view, name, {
        get: guardGetter(name, () => view),
        set: guardSetter(name, function (value: unknown) {
          Object.defineProperty(view, name, {
            value: value,
            writable: true,
            enumerable: desc.enumerable === true,
            configurable: true,
          });
        }),
        enumerable: desc.enumerable === true,
        configurable: true,
      });
      return;
    }
    if (desc.writable === false) {
      Object.defineProperty(view, name, {
        get: guardGetter(name, () => desc.value),
        enumerable: desc.enumerable === true,
        configurable: true,
      });
      return;
    }
    let stored = desc.value;
    Object.defineProperty(view, name, {
      get: guardGetter(name, () => stored),
      set: guardSetter(name, function (value: unknown) {
        stored = value;
      }),
      enumerable: desc.enumerable === true,
      configurable: true,
    });
    return;
  }
  const next: PropertyDescriptor = {
    enumerable: desc.enumerable === true,
    configurable: true,
  };
  if (desc.get !== undefined) next.get = guardGetter(name, desc.get);
  if (desc.set !== undefined) next.set = guardSetter(name, desc.set);
  Object.defineProperty(view, name, next);
}

function installAccessors(): void {
  const names = new Set<string>(ATTRIBUTES);
  for (const key of Object.getOwnPropertyNames(view)) {
    if (key.slice(0, 6) === '__zip') continue;
    const desc = Object.getOwnPropertyDescriptor(view, key);
    if (desc !== undefined && (desc.get !== undefined || desc.set !== undefined)) {
      names.add(key);
    }
  }
  for (const name of names) {
    wrapAccessor(name);
  }
}

function inheritedFunction(name: string): ((this: unknown, ...args: unknown[]) => unknown) | null {
  let holder: object | null = view as unknown as object;
  while (holder !== null) {
    const desc = Object.getOwnPropertyDescriptor(holder, name);
    if (desc !== undefined) {
      return typeof desc.value === 'function'
        ? (desc.value as (this: unknown, ...args: unknown[]) => unknown)
        : null;
    }
    holder = Object.getPrototypeOf(holder) as object | null;
  }
  return null;
}

function installOperations(): void {
  for (const name of OPERATIONS) {
    const desc = Object.getOwnPropertyDescriptor(view, name);
    if (desc !== undefined) {
      if (desc.configurable === false || typeof desc.value !== 'function') continue;
      Object.defineProperty(view, name, {
        value: guardOperation(name, desc.value as (this: unknown, ...args: unknown[]) => unknown),
        writable: desc.writable === true,
        enumerable: desc.enumerable === true,
        configurable: true,
      });
      continue;
    }
    const inherited = inheritedFunction(name);
    if (inherited === null) continue;
    Object.defineProperty(view, name, {
      value: guardOperation(name, inherited),
      writable: true,
      enumerable: false,
      configurable: true,
    });
  }
}

function wrapOperationName(name: string): void {
  const desc = Object.getOwnPropertyDescriptor(view, name);
  if (desc === undefined || desc.configurable === false || typeof desc.value !== 'function') return;
  Object.defineProperty(view, name, {
    value: guardOperation(name, desc.value as (this: unknown, ...args: unknown[]) => unknown),
    writable: desc.writable === true,
    enumerable: desc.enumerable === true,
    configurable: true,
  });
}

installAccessors();
installOperations();
windowState(view)['guardWindowAccessors'] = function (names: unknown): void {
  if (!Array.isArray(names)) return;
  for (const name of names) {
    const key = String(name);
    const desc = Object.getOwnPropertyDescriptor(view, key);
    if (
      desc !== undefined &&
      desc.get === undefined &&
      desc.set === undefined &&
      typeof desc.value === 'function'
    ) {
      wrapOperationName(key);
    } else {
      wrapAccessor(key);
    }
  }
};
