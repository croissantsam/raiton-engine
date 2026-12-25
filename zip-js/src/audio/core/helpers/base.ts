import type { AudioHandlerHolder } from './types';

export var QUANTUM = 128;
export var MAX_CHANNELS = 32;
export var MIN_SAMPLE_RATE = 3000;
export var MAX_SAMPLE_RATE = 768000;
export var MOST_POSITIVE_FLOAT = 3.4028234663852886e38;

// Creation tokens for interfaces that have no public constructor in WebIDL.
export var __audioInternal = {};

export function audioTypeError(message: string): TypeError {
  return new TypeError(message);
}

export function audioRangeError(message: string): RangeError {
  return new RangeError(message);
}

export function audioDomError(name: string, message?: string): DOMException {
  var error = new DOMException(message || name, name);
  return error;
}

// A WebIDL `unsigned long`: a negative or fractional value wraps, a value
// past the end clamps.
export function toULong(value: unknown): number {
  var number = Number(value);
  if (number !== number || number === 0) {
    return 0;
  }
  if (number === Infinity || number >= 4294967295) {
    return 4294967295;
  }
  if (number === -Infinity || number <= 0) {
    return 4294967295;
  }
  number = Math.floor(number);
  if (number < 0) {
    number += 4294967296;
  }
  return number % 4294967296;
}

export function toFiniteNumber(value: unknown, message?: string): number {
  var number = Number(value);
  if (!isFinite(number)) {
    throw audioTypeError(message || 'The provided value is not finite');
  }
  return number;
}

// The single-precision rounding the specification's arithmetic uses. Every
// stored sample and every computed parameter value goes through this, so a
// test that compares against float32 reference math sees the same numbers.
export function toFloat(value: unknown, message?: string): number {
  var number = Number(value);
  if (!isFinite(number) || !isFinite(Math.fround(number))) {
    throw audioTypeError(message || 'The provided value is not finite');
  }
  return Math.fround(number);
}

export function f32(value: number): number {
  return Math.fround(value);
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && (typeof value === 'object' || typeof value === 'function');
}
export function installEventHandlerAttribute(prototype: object, name: string, type: string) {
  var slot = '__handler_' + name;
  Object.defineProperty(prototype, name, {
    get: function (this: AudioHandlerHolder) {
      return this[slot] === undefined ? null : this[slot];
    },
    set: function (this: AudioHandlerHolder, value: unknown) {
      var handler = typeof value === 'function' ? value : null;
      var previous = this[slot];
      if (previous) {
        this.removeEventListener(type, previous);
      }
      this[slot] = handler;
      if (handler) {
        this.addEventListener(type, handler);
      }
    },
    configurable: true,
  });
}

// Reads one dictionary member, `undefined` when the dictionary is absent.
export function dictMember(options: unknown, name: string): unknown {
  if (!isObject(options)) {
    return undefined;
  }
  return options[name];
}

export function hasMember(options: unknown, name: string): boolean {
  return isObject(options) && name in options;
}

// A view backed by a `SharedArrayBuffer` is not an acceptable curve or copy
// target, because a worker could change it while the audio thread reads it.
export function isSharedBufferView(view: unknown): boolean {
  return (
    typeof SharedArrayBuffer === 'function' &&
    (view as { buffer?: unknown }).buffer instanceof SharedArrayBuffer
  );
}

// A Web Audio curve value: a `Float32Array` or a WebIDL `sequence<float>`.
// The values are copied so a later page write does not change a scheduled
// automation, and every value must be finite.
export function toCurveValues(values: unknown, message?: string) {
  var length: number;
  var source: ArrayLike<number>;
  if (values instanceof Float32Array) {
    if (isSharedBufferView(values)) {
      throw audioTypeError('The curve shares its buffer');
    }
    source = values;
    length = values.length;
  } else if (
    Array.isArray(values) ||
    (typeof ArrayBuffer === 'function' && ArrayBuffer.isView(values))
  ) {
    if (isSharedBufferView(values)) {
      throw audioTypeError('The curve shares its buffer');
    }
    source = values as unknown as ArrayLike<number>;
    length = toULong((values as unknown as ArrayLike<number>).length);
  } else {
    throw audioTypeError(message || 'The curve is not a sequence of numbers');
  }
  var copy = new Float32Array(length);
  for (var index = 0; index < length; ++index) {
    var number = Number(source[index]);
    if (!isFinite(number)) {
      throw audioTypeError(message || 'The curve holds a non-finite value');
    }
    copy[index] = f32(number);
  }
  return copy;
}
