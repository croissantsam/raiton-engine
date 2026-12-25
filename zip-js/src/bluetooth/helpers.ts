// Shared WebIDL installation helpers for the Web Bluetooth interfaces.
// Each interface object, prototype and member is defined the way the WebIDL
// bindings describe: non-enumerable global, writable/configurable members,
// getters named `get x` with length 0, and brand checks that throw `TypeError`
// on a wrong receiver.

export type Brand = (self: unknown) => object;

export function defineGlobal(name: string, value: unknown): void {
  Object.defineProperty(globalThis, name, {
    value: value,
    writable: true,
    enumerable: false,
    configurable: true,
  });
}

export function setName(fn: object, name: string, length: number): void {
  Object.defineProperty(fn, 'name', { value: name, configurable: true });
  Object.defineProperty(fn, 'length', { value: length, configurable: true });
}

export function eventTarget(): { prototype: object } | null {
  var ctor = (globalThis as unknown as { EventTarget?: { prototype: object } }).EventTarget;
  return typeof ctor === 'function' ? ctor : null;
}

export function permissionStatus(): { prototype: object } | null {
  var ctor = (globalThis as unknown as { PermissionStatus?: { prototype: object } })
    .PermissionStatus;
  return typeof ctor === 'function' ? ctor : null;
}

export function eventCtor(): { prototype: object } | null {
  var ctor = (globalThis as unknown as { Event?: { prototype: object } }).Event;
  return typeof ctor === 'function' ? ctor : null;
}

export function domException(message: string, name: string): object {
  return new DOMException(message, name);
}

// Creates the prototype of an interface, links it to its parent and installs
// the interface object on the global.
export function installInterface(
  name: string,
  ctor: object,
  parent: { prototype: object } | null,
): object {
  var proto = Object.create(parent !== null ? parent.prototype : Object.prototype) as object;
  if (parent !== null) {
    Object.setPrototypeOf(ctor, parent);
  }
  Object.defineProperty(ctor, 'prototype', {
    value: proto,
    writable: false,
    enumerable: false,
    configurable: false,
  });
  Object.defineProperty(proto, 'constructor', {
    value: ctor,
    writable: true,
    enumerable: false,
    configurable: true,
  });
  Object.defineProperty(proto, Symbol.toStringTag, {
    value: name,
    configurable: true,
  });
  defineGlobal(name, ctor);
  return proto;
}

export function defineMethod(proto: object, name: string, fn: object, length: number): void {
  setName(fn, name, length);
  Object.defineProperty(proto, name, {
    value: fn,
    writable: true,
    enumerable: true,
    configurable: true,
  });
}

export function defineGetter(proto: object, attribute: string, getter: object): void {
  setName(getter, 'get ' + attribute, 0);
  Object.defineProperty(proto, attribute, {
    get: getter as unknown as () => unknown,
    enumerable: true,
    configurable: true,
  });
}

export function defineAccessor(
  proto: object,
  attribute: string,
  getter: object,
  setter: object,
): void {
  setName(getter, 'get ' + attribute, 0);
  setName(setter, 'set ' + attribute, 1);
  Object.defineProperty(proto, attribute, {
    get: getter as unknown as () => unknown,
    set: setter as unknown as (value: unknown) => void,
    enumerable: true,
    configurable: true,
  });
}

// Reads the state of a receiver without throwing: a Promise-returning
// operation reports a wrong receiver as a rejected `TypeError`, as a browser
// does, while an attribute getter throws it.
export function findState<T>(states: WeakMap<object, T>, self: unknown): T | undefined {
  if (self === null || (typeof self !== 'object' && typeof self !== 'function')) {
    return undefined;
  }
  return states.get(self as object);
}

export function requireState<T>(states: WeakMap<object, T>, self: unknown): T {
  if (self === null || (typeof self !== 'object' && typeof self !== 'function')) {
    throw new TypeError('Illegal invocation');
  }
  var state = states.get(self as object);
  if (state === undefined) {
    throw new TypeError('Illegal invocation');
  }
  return state;
}

// Reads the event handler of one attribute from the shared handler table.
var handlers = new WeakMap<object, Record<string, unknown>>();

export function defineHandler(proto: object, attribute: string, brand: Brand): void {
  var getter = function (this: unknown): unknown {
    var self = brand(this);
    var table = handlers.get(self);
    return table === undefined || table[attribute] === undefined ? null : table[attribute];
  };
  var setter = function (this: unknown, value: unknown): void {
    var self = brand(this);
    var table = handlers.get(self);
    if (table === undefined) {
      table = {};
      handlers.set(self, table);
    }
    table[attribute] = typeof value === 'function' ? value : null;
  };
  defineAccessor(proto, attribute, getter, setter);
}

export function topLevelOpaque(): boolean {
  try {
    var top = (globalThis as unknown as { top?: unknown }).top;
    if (top === null || top === undefined || typeof top !== 'object') return false;
    var topRecord = top as {
      origin?: unknown;
      location?: { origin?: unknown };
      [key: symbol]: unknown;
    };
    var state = topRecord[Symbol.for('zip.window.state')] as Record<string, unknown> | undefined;
    if (state !== undefined && state['opaqueOrigin'] === true) return true;
    if (topRecord.origin === 'null') return true;
    var location = topRecord.location;
    if (location !== undefined && location !== null && location.origin === 'null') return true;
  } catch (error) {}
  return false;
}
