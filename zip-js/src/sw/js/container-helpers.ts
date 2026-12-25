// DOM helpers, value cloning and URL helpers for the ServiceWorkerContainer module.

import { windowState } from '../../shared/window-state';
import { checkTransferPort, isTransferablePlatformObject } from '../../worker/js/transfer';

var eventCtor = globalThis.Event as unknown as new (type: string) => Event;

export function transferArrayBuffers(transfer: unknown): unknown[] {
  var result: unknown[] = [];
  if (transfer === undefined || transfer === null || typeof transfer !== 'object') return result;
  var options = transfer as { transfer?: unknown; length?: unknown };
  if (typeof options.length !== 'number' && options.transfer !== undefined) {
    transfer = options.transfer;
    if (transfer === undefined || transfer === null || typeof transfer !== 'object') {
      return result;
    }
  }
  var list = transfer as { length?: number; [index: number]: unknown };
  var length = typeof list.length === 'number' ? list.length : 0;
  for (var index = 0; index < length; index += 1) {
    var item = list[index];
    if (item instanceof ArrayBuffer) result.push(item);
  }
  return result;
}
export function cloneClientValue(
  value: unknown,
  seen: Map<object, unknown>,
  transfers: unknown[],
  detach: unknown[],
): unknown {
  if (value === null || typeof value !== 'object') return value;
  var key = value as object;
  var existing = seen.get(key);
  if (existing !== undefined) return existing;
  if (value instanceof ArrayBuffer) {
    if (transfers.indexOf(value) >= 0) detach.push(value);
    var bufferCopy = value.slice(0);
    seen.set(key, bufferCopy);
    return bufferCopy;
  }
  if (ArrayBuffer.isView(value)) {
    var view = value as { buffer: ArrayBuffer; byteOffset: number; byteLength: number };
    var copiedBuffer = cloneClientValue(view.buffer, seen, transfers, detach) as ArrayBuffer;
    var clonedView: unknown;
    if (Object.prototype.toString.call(value) === '[object DataView]') {
      clonedView = new DataView(copiedBuffer, view.byteOffset, view.byteLength);
    } else {
      var viewCtor = (
        value as unknown as { constructor: new (b: ArrayBuffer, o: number, l: number) => unknown }
      ).constructor;
      var viewLength = (value as { length?: number }).length;
      clonedView = new viewCtor(copiedBuffer, view.byteOffset, viewLength as number);
    }
    seen.set(key, clonedView);
    return clonedView;
  }
  if (Array.isArray(value)) {
    var copy: unknown[] = [];
    seen.set(key, copy);
    for (var index = 0; index < value.length; index += 1) {
      if (index in value) copy[index] = cloneClientValue(value[index], seen, transfers, detach);
    }
    return copy;
  }
  var proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return value;
  var plain: Record<string, unknown> = {};
  seen.set(key, plain);
  var keys = Object.keys(value as Record<string, unknown>);
  for (var keyIndex = 0; keyIndex < keys.length; keyIndex += 1) {
    var name = keys[keyIndex]!;
    plain[name] = cloneClientValue(
      (value as Record<string, unknown>)[name],
      seen,
      transfers,
      detach,
    );
  }
  return plain;
}

export function newEvent(type: string): Event {
  return new eventCtor(type);
}
export function fire(target: object, type: string): void {
  var targetRecord = target as unknown as {
    dispatchEvent?: (event: Event) => boolean;
    [key: string]: unknown;
  };
  var event = newEvent(type);
  if (typeof targetRecord.dispatchEvent === 'function') {
    try {
      targetRecord.dispatchEvent(event);
    } catch (error) {}
  }
  var handler = targetRecord['on' + type];
  if (typeof handler === 'function') {
    try {
      (handler as (this: object, event: Event) => unknown).call(target, event);
    } catch (error) {}
  }
}

export function installInterface(name: string, ctor: unknown, parentCtor: unknown): object {
  var parent = parentCtor as { prototype: object } | null;
  var proto = Object.create(parent === null ? Object.prototype : parent.prototype);
  (ctor as { prototype: object }).prototype = proto;
  Object.defineProperty(ctor, 'prototype', { writable: false });
  if (parent !== null) {
    Object.setPrototypeOf(ctor, parent);
  }
  Object.defineProperty(proto, 'constructor', {
    value: ctor,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(proto, Symbol.toStringTag, {
    value: name,
    configurable: true,
  });
  Object.defineProperty(globalThis, name, {
    value: ctor,
    writable: true,
    enumerable: true,
    configurable: true,
  });
  return proto;
}
export function defineGetter(proto: object, name: string, get: () => unknown): void {
  if (get.name !== 'get ' + name) {
    Object.defineProperty(get, 'name', { value: 'get ' + name, configurable: true });
  }
  Object.defineProperty(proto, name, {
    get: get,
    enumerable: true,
    configurable: true,
  });
}
export function defineMethod(
  proto: object,
  name: string,
  method: (...args: unknown[]) => unknown,
  length?: number,
): void {
  if (method.name !== name) {
    Object.defineProperty(method, 'name', { value: name, configurable: true });
  }
  if (length !== undefined && method.length !== length) {
    Object.defineProperty(method, 'length', { value: length, configurable: true });
  }
  Object.defineProperty(proto, name, {
    value: method,
    writable: true,
    enumerable: true,
    configurable: true,
  });
}
export function defineHandler(
  proto: object,
  handlers: WeakMap<object, unknown>,
  name: string,
  valid: (target: object) => boolean,
): void {
  Object.defineProperty(proto, name, {
    get: Object.defineProperty(
      function (this: object) {
        if (!valid(this)) throw new TypeError('Illegal invocation');
        var handler = handlers.get(this);
        return handler === undefined ? null : handler;
      },
      'name',
      { value: 'get ' + name, configurable: true },
    ),
    set: Object.defineProperty(
      function (this: object, value: unknown) {
        if (!valid(this)) throw new TypeError('Illegal invocation');
        handlers.set(this, typeof value === 'function' ? value : null);
      },
      'name',
      { value: 'set ' + name, configurable: true },
    ),
    enumerable: true,
    configurable: true,
  });
}
export function requireArgument(value: unknown, count: number, name: string): void {
  if (count < 1 || value === undefined) {
    throw new TypeError(
      "Failed to execute '" + name + "': 1 argument required, but only " + count + ' present.',
    );
  }
}

export function baseHref(): string {
  var doc = (globalThis as { document?: { baseURI?: string } }).document;
  if (doc !== undefined && doc !== null && typeof doc.baseURI === 'string' && doc.baseURI !== '') {
    return doc.baseURI;
  }
  var locationObject = (globalThis as { location?: { href?: string } }).location;
  if (locationObject !== undefined && typeof locationObject.href === 'string') {
    return locationObject.href;
  }
  return '';
}
export function withoutFragment(href: string): string {
  var hash = href.indexOf('#');
  return hash === -1 ? href : href.slice(0, hash);
}
export function originOf(href: string): string {
  try {
    return new URL(href).origin;
  } catch (error) {
    return '';
  }
}
export function inScope(url: string, scope: string): boolean {
  return url === scope || url.indexOf(scope) === 0;
}

export function collectPorts(transfer: unknown): unknown[] {
  if (transfer === undefined || transfer === null) return [];
  if (typeof transfer !== 'object') {
    throw new TypeError('The transfer list is not a sequence.');
  }
  var options = transfer as { transfer?: unknown; length?: unknown };
  if (typeof options.length !== 'number' && options.transfer !== undefined) {
    transfer = options.transfer;
    if (transfer === undefined || transfer === null) return [];
    if (typeof transfer !== 'object') {
      throw new TypeError('The transfer list is not a sequence.');
    }
  }
  var list = transfer as { length?: unknown; [index: number]: unknown };
  var length = typeof list.length === 'number' ? list.length : NaN;
  if (!Number.isFinite(length) || length < 0) {
    throw new TypeError('The transfer list is not a sequence.');
  }
  var ports: unknown[] = [];
  for (var index = 0; index < length; index += 1) {
    var item = list[index];
    if (item === null || item === undefined) {
      throw new TypeError('The transfer list has a null entry.');
    }
    if (isTransferablePlatformObject(item)) {
      checkTransferPort(item);
      ports.push(item);
      continue;
    }
    if (
      typeof globalThis.ArrayBuffer === 'function' &&
      (item instanceof globalThis.ArrayBuffer || globalThis.ArrayBuffer.isView(item))
    ) {
      continue;
    }
    throw new globalThis.DOMException('The object cannot be transferred.', 'DataCloneError');
  }
  return ports;
}

export function installServiceWorkerNavigator(container: object, hasDocument: boolean): void {
  var navigatorObject = (globalThis as { navigator?: object }).navigator;
  var exposeServiceWorker = true;
  if (hasDocument) {
    var secureContextOf = windowState(globalThis)['secureContextOf'] as
      | ((doc?: unknown) => unknown)
      | undefined;
    var doc = (globalThis as { document?: unknown }).document;
    exposeServiceWorker =
      typeof secureContextOf === 'function' ? secureContextOf(doc) === true : true;
  }
  function serviceWorkerGetter(this: object): object {
    if (navigatorObject === undefined || this !== navigatorObject) {
      throw new TypeError('Illegal invocation');
    }
    return container;
  }
  if (hasDocument) {
    function Navigator() {
      throw new TypeError('Illegal constructor');
    }
    installInterface('Navigator', Navigator, null);
    if (exposeServiceWorker) {
      defineGetter(Navigator.prototype, 'serviceWorker', serviceWorkerGetter);
    }
    if (navigatorObject !== undefined && navigatorObject !== null) {
      Object.setPrototypeOf(navigatorObject, Navigator.prototype);
    }
  } else {
    function WorkerNavigator() {
      throw new TypeError('Illegal constructor');
    }
    installInterface('WorkerNavigator', WorkerNavigator, null);
    defineGetter(WorkerNavigator.prototype, 'serviceWorker', serviceWorkerGetter);
    if (navigatorObject !== undefined && navigatorObject !== null) {
      Object.setPrototypeOf(navigatorObject, WorkerNavigator.prototype);
    }
  }
}
