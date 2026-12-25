import type { XhrState, ZipXhrRequest } from './types';

export var STATE = new WeakMap<object, XhrState>();

// The two attributes that refuse a value once a request is in flight, and
// the one that a blocking request must not carry.
export var TIMEOUT = new WeakMap<object, number>();
export var CREDENTIALS = new WeakMap<object, boolean>();
// The asynchronous requests whose events can still arrive, so
// `window.stop()` can abort them.
export var ACTIVE = new Set<ZipXhrRequest>();

export function stateOf(request: object): XhrState {
  var state = STATE.get(request);
  if (state === undefined) {
    throw new TypeError('Illegal invocation');
  }
  return state;
}

export function domException(message: string, name: string): Error {
  if (typeof globalThis.DOMException === 'function') {
    return new globalThis.DOMException(message, name);
  }
  var fallback = new Error(message);
  fallback.name = name;
  return fallback;
}

// The token rule of a header name, and the value rule of a header value.
export function validName(name: string): boolean {
  return /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(name);
}

// A header value keeps no leading or trailing HTTP whitespace. LF, CR and a
// space are that whitespace, so a value that holds only one of them becomes
// empty and is accepted; NUL always throws.
export function normalizeValue(value: string): string {
  return value.replace(/^[\u0009\u000a\u000d\u0020]+|[\u0009\u000a\u000d\u0020]+$/g, '');
}

export function invalidValue(value: string): boolean {
  return value.indexOf('\u0000') !== -1 || value.indexOf('\r') !== -1 || value.indexOf('\n') !== -1;
}
