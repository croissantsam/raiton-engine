export var SVG_NS = 'http://www.w3.org/2000/svg';
export var MAX_FLOAT = 3.4028234663852886e38;

export interface InterfaceConstructor {
  (this: unknown, ...args: unknown[]): unknown;
  prototype: Record<string, unknown>;
  name: string;
  length: number;
}

export type Callback = (this: object, ...args: unknown[]) => unknown;

export function define(target: object, name: string, value: Callback): void;
export function define(target: object, name: string, value: unknown): void;
export function define(target: object, name: string, value: unknown): void {
  if (typeof value === 'function') {
    if (value.name !== name) {
      try {
        Object.defineProperty(value, 'name', { value: name, configurable: true });
      } catch (error) {}
    }
    Object.defineProperty(target, name, {
      value: value,
      writable: true,
      enumerable: true,
      configurable: true,
    });
    return;
  }
  Object.defineProperty(target, name, {
    value: value,
    writable: false,
    enumerable: true,
    configurable: false,
  });
}

export function namedFunction(name: string, length: number, body: Callback) {
  var wrapper = function (this: object) {
    return body.apply(this, arguments as unknown as unknown[]);
  };
  Object.defineProperty(wrapper, 'name', { value: name, configurable: true });
  Object.defineProperty(wrapper, 'length', { value: length, configurable: true });
  return wrapper;
}

export function accessor(target: object, name: string, read: Callback, write?: Callback) {
  var descriptor: PropertyDescriptor = {
    configurable: true,
    enumerable: true,
    get: namedFunction('get ' + name, 0, read),
  };
  if (write !== undefined) {
    descriptor.set = namedFunction('set ' + name, 1, write);
  }
  Object.defineProperty(target, name, descriptor);
}

export function illegal(name: string): InterfaceConstructor {
  var constructor = function () {
    throw new TypeError('Illegal constructor');
  };
  Object.defineProperty(constructor, 'name', { value: name, configurable: true });
  Object.defineProperty(constructor, 'length', { value: 0, configurable: true });
  return constructor;
}

export function interfaceNamed(name: string): InterfaceConstructor {
  var constructor = illegal(name);
  var prototype = constructor.prototype;
  Object.defineProperty(prototype, 'constructor', {
    value: constructor,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(prototype, Symbol.toStringTag, {
    value: name,
    configurable: true,
  });
  Object.defineProperty(constructor, 'prototype', {
    value: prototype,
    writable: false,
    enumerable: false,
    configurable: false,
  });
  Object.defineProperty(globalThis, name, {
    value: constructor,
    writable: true,
    enumerable: false,
    configurable: true,
  });
  return constructor;
}

export function toFloat(value: unknown): number {
  var number = Number(value);
  if (!Number.isFinite(number) || Math.abs(number) > MAX_FLOAT) {
    throw new TypeError('The provided number is not a finite float.');
  }
  return number === 0 ? 0 : number;
}

export function clampFloat(number: number): number {
  if (number > MAX_FLOAT) return MAX_FLOAT;
  if (number < -MAX_FLOAT) return -MAX_FLOAT;
  return number === 0 ? 0 : number;
}

export function toUint16(value: unknown): number {
  var number = Number(value);
  if (!Number.isFinite(number)) return 0;
  number = Math.trunc(number);
  number = number % 65536;
  if (number < 0) number += 65536;
  return number;
}

export function formatNumber(number: number): string {
  if (number === 0) return '0';
  return String(number);
}

export var TRIM = /^[\t\n\f\r ]+|[\t\n\f\r ]+$/g;
export var NUMBER_RE = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?)([a-zA-Z%]*)$/;

export function parseNumberWithUnit(text: unknown): { value: number; unit: string } | null {
  var input = String(text).replace(TRIM, '');
  if (input === '') return null;
  var match = NUMBER_RE.exec(input);
  if (match === null) return null;
  var number = Number(match[1]!);
  if (!Number.isFinite(number)) return null;
  return { value: number, unit: match[2]!.toLowerCase() };
}

export function parseNumber(text: unknown): number | null {
  var parsed = parseNumberWithUnit(text);
  if (parsed === null || parsed.unit !== '') return null;
  return parsed.value;
}

export function parseInteger(text: unknown): number | null {
  var input = String(text).replace(TRIM, '');
  if (!/^[+-]?\d+$/.test(input)) return null;
  var number = Number(input);
  if (!Number.isFinite(number)) return null;
  return number;
}

// ----- SVGNumber -------------------------------------------------------
