import { host as zipHost } from 'zip:host';
import type { TransportState } from './webtransport-types';

export const STATES = new Map<number, TransportState>();

export function hostFunction(name: string): unknown {
  return (zipHost as unknown as Record<string, unknown>)[name];
}

export function latin1ToBytes(text: string): Uint8Array {
  var length = text.length;
  var bytes = new Uint8Array(length);
  for (var index = 0; index < length; index += 1) {
    bytes[index] = text.charCodeAt(index) & 0xff;
  }
  return bytes;
}

export function bytesToLatin1(bytes: Uint8Array): string {
  var chunks: string[] = [];
  var step = 8192;
  for (var start = 0; start < bytes.length; start += step) {
    var piece = bytes.subarray(start, Math.min(bytes.length, start + step));
    chunks.push(String.fromCharCode.apply(null, piece as unknown as number[]));
  }
  return chunks.join('');
}

export function toBytes(chunk: unknown): Uint8Array {
  if (chunk instanceof Uint8Array) {
    return new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength);
  }
  if (chunk instanceof ArrayBuffer) {
    return new Uint8Array(chunk);
  }
  if (ArrayBuffer.isView(chunk)) {
    var view = chunk as ArrayBufferView;
    return new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  }
  throw new TypeError('The chunk must be a BufferSource');
}

export function domSyntaxError(message: string): unknown {
  return new DOMException(message, 'SyntaxError');
}

export function headerError(message: string): unknown {
  return new TypeError(message);
}

export function parseHeaderList(init: unknown): [string, string][] {
  var pairs: [string, string][] = [];
  if (init === undefined) return pairs;
  if (init === null) throw headerError('HeadersInit must not be null');
  var g = globalThis as unknown as Record<string, unknown>;
  var HeadersCtor = g['Headers'] as (new () => unknown) | undefined;
  if (typeof HeadersCtor === 'function' && init instanceof HeadersCtor) {
    var entries = (init as { entries: () => Iterator<[string, string]> }).entries();
    for (;;) {
      var next = entries.next();
      if (next.done) break;
      pairs.push([String(next.value[0]), String(next.value[1])]);
    }
  } else if (
    typeof init === 'object' &&
    typeof (init as Record<symbol, unknown>)[Symbol.iterator] === 'function'
  ) {
    var iterator = (init as Iterable<unknown>)[Symbol.iterator]();
    for (;;) {
      var step = iterator.next();
      if (step.done) break;
      var record = step.value;
      var items: unknown[];
      if (Array.isArray(record)) {
        items = record;
      } else if (
        record !== null &&
        typeof record === 'object' &&
        typeof (record as Record<symbol, unknown>)[Symbol.iterator] === 'function'
      ) {
        items = Array.from(record as Iterable<unknown>);
      } else {
        throw headerError('Each header pair must be a sequence');
      }
      if (items.length !== 2) throw headerError('Each header pair must have two items');
      pairs.push([String(items[0]), String(items[1])]);
    }
  } else if (typeof init === 'object') {
    var keys = Object.keys(init as Record<string, unknown>);
    for (var index = 0; index < keys.length; index += 1) {
      pairs.push([keys[index]!, String((init as Record<string, unknown>)[keys[index]!])]);
    }
  } else {
    throw headerError('HeadersInit is not an object');
  }
  var result: [string, string][] = [];
  var token = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
  for (var position = 0; position < pairs.length; position += 1) {
    var name = pairs[position]![0].trim().toLowerCase();
    var value = pairs[position]![1].trim();
    if (
      !token.test(name) ||
      value.indexOf('\r') !== -1 ||
      value.indexOf('\n') !== -1 ||
      value.indexOf('\0') !== -1
    ) {
      throw headerError('Invalid header name or value');
    }
    if (name === 'wt-available-protocols') {
      throw headerError("'wt-available-protocols' cannot be set in the headers option");
    }
    if (
      name === 'cookie' ||
      name === 'host' ||
      name === 'referer' ||
      name.startsWith('sec-') ||
      name === 'connection' ||
      name === 'keep-alive' ||
      name === 'proxy-connection' ||
      name === 'transfer-encoding' ||
      name === 'upgrade' ||
      name === 'te' ||
      name === 'trailer' ||
      name === 'expect' ||
      name === 'date'
    ) {
      continue;
    }
    result.push([name, value]);
  }
  return result;
}

export function headersToText(pairs: [string, string][]): string {
  var lines: string[] = [];
  for (var index = 0; index < pairs.length; index += 1) {
    lines.push(pairs[index]![0] + '\t' + pairs[index]![1]);
  }
  return lines.join('\n');
}

export function responseHeadersFromText(text: string): unknown {
  var list: [string, string][] = [];
  var lines = text.split('\n');
  for (var index = 0; index < lines.length; index += 1) {
    var line = lines[index]!;
    var cut = line.indexOf('\u0000');
    if (cut <= 0) continue;
    var name = line.slice(0, cut).toLowerCase();
    var value = line.slice(cut + 1);
    if (name === 'wt-protocol' || name === 'set-cookie' || name.startsWith(':')) continue;
    list.push([name, value]);
  }
  var make = hostFunction('__zipMakeHeaders') as
    | ((this: unknown, pairs: [string, string][], guard: string) => unknown)
    | undefined;
  if (typeof make === 'function') {
    return make.call(zipHost, list, 'immutable');
  }
  var HeadersCtor = (globalThis as unknown as { Headers?: new (init: unknown) => unknown }).Headers;
  if (typeof HeadersCtor === 'function') {
    return new HeadersCtor(list);
  }
  return null;
}

export function parseStreamCount(value: unknown, label: string): number | null {
  if (value === null || value === undefined) return null;
  var number = Number(value);
  if (!Number.isInteger(number) || number < 0 || number > 65535) {
    throw new TypeError(
      "Failed to construct 'WebTransport': '" + label + "' must be an unsigned short",
    );
  }
  return number;
}

/// Data hidden on an object, read through a WebIDL member of its prototype.
export function requireRecord<T>(target: unknown, key: string): T {
  if (target === null || target === undefined) {
    throw new TypeError('Illegal invocation');
  }
  var record = (target as Record<string, unknown>)[key];
  if (record === undefined || record === null) {
    throw new TypeError('Illegal invocation');
  }
  return record as T;
}

/// Returns the state of a `WebTransport`, or `undefined` for another receiver.
export function maybeState(target: unknown): TransportState | undefined {
  if (target === null || target === undefined) return undefined;
  return (target as { __zipWebTransport?: TransportState }).__zipWebTransport;
}

export function stateOf(target: unknown): TransportState {
  var state = maybeState(target);
  if (state === undefined) {
    throw new TypeError('Illegal invocation');
  }
  return state;
}

/// Defines one WebIDL operation on an interface prototype.
export function defineOperation(
  target: object,
  name: string,
  fn: (...args: never[]) => unknown,
  length: number,
): void {
  Object.defineProperty(fn, 'name', { value: name, configurable: true });
  Object.defineProperty(fn, 'length', { value: length, configurable: true });
  Object.defineProperty(target, name, {
    value: fn,
    writable: true,
    enumerable: true,
    configurable: true,
  });
}

/// Defines one WebIDL attribute on an interface prototype.
export function defineAccessor(
  target: object,
  name: string,
  getter: (this: unknown) => unknown,
  setter?: (this: unknown, value: unknown) => void,
): void {
  Object.defineProperty(getter, 'name', { value: 'get ' + name, configurable: true });
  Object.defineProperty(getter, 'length', { value: 0, configurable: true });
  var descriptor: PropertyDescriptor = {
    get: getter,
    enumerable: true,
    configurable: true,
  };
  if (setter !== undefined) {
    Object.defineProperty(setter, 'name', { value: 'set ' + name, configurable: true });
    Object.defineProperty(setter, 'length', { value: 1, configurable: true });
    descriptor.set = setter;
  }
  Object.defineProperty(target, name, descriptor);
}

export function rejectedInvocation(): Promise<never> {
  return Promise.reject(new TypeError('Illegal invocation'));
}

export function defineClass(
  name: string,
  parent: { prototype?: object } | undefined,
): { prototype: object } {
  function Ctor(this: unknown) {
    throw new TypeError('Illegal constructor');
  }
  var proto = Object.create(
    parent === undefined || parent.prototype === undefined ? Object.prototype : parent.prototype,
  );
  Object.defineProperty(Ctor, 'prototype', { value: proto, writable: false, configurable: false });
  Object.defineProperty(Ctor, 'name', { value: name, configurable: true });
  if (parent !== undefined) {
    Object.setPrototypeOf(Ctor, parent);
  }
  Object.defineProperty(Ctor.prototype, 'constructor', {
    value: Ctor,
    writable: true,
    enumerable: false,
    configurable: true,
  });
  Object.defineProperty(Ctor.prototype, Symbol.toStringTag, {
    value: name,
    writable: false,
    enumerable: false,
    configurable: true,
  });
  Object.defineProperty(globalThis, name, {
    value: Ctor,
    writable: true,
    configurable: true,
  });
  return Ctor as unknown as { prototype: object };
}

export function datagramMaxAge(value: number): number | null {
  var number = Number(value);
  if (Number.isNaN(number) || number < 0) {
    throw new RangeError('The max age must be a non-negative number');
  }
  return number === 0 ? null : number;
}

export function bufferedDatagrams(value: number): number {
  var number = Number(value) >>> 0;
  return number < 1 ? 1 : number;
}
