import type { HeaderState, IteratorLike } from './types';
import { HEADERS, ITERATORS } from './state';
import { toByteString } from './bytes';
import {
  FORBIDDEN_RESPONSE,
  METHOD_OVERRIDE,
  carriesForbiddenMethod,
  corsSafelisted,
  isForbidden,
  normalizeName,
  normalizeValue,
} from './guards';
// ----------------------------------------------------------- header list --

export function stateOf(headers: object): HeaderState {
  var state = HEADERS.get(headers);
  if (state === undefined) {
    throw new TypeError('Illegal invocation');
  }
  return state;
}

export function combinedValue(list: [string, string][], name: string): string | null {
  var parts: string[] = [];
  for (var index = 0; index < list.length; index++) {
    if (list[index]![0] === name) {
      parts.push(list[index]![1]);
    }
  }
  return parts.length === 0 ? null : parts.join(', ');
}

// The names of a list, sorted the way the standard sorts them.
export function sortedNames(list: [string, string][]): string[] {
  var names: string[] = [];
  for (var index = 0; index < list.length; index++) {
    if (names.indexOf(list[index]![0]) === -1) {
      names.push(list[index]![0]);
    }
  }
  names.sort();
  return names;
}

// The iterator order: names sorted, values of one name combined, except
// `set-cookie`, whose values stay apart and keep their order.
export function sortedEntries(list: [string, string][]): [string, string][] {
  var names = sortedNames(list);
  var entries: [string, string][] = [];
  for (var index = 0; index < names.length; index++) {
    var name = names[index]!;
    if (name === 'set-cookie') {
      for (var position = 0; position < list.length; position++) {
        if (list[position]![0] === name) {
          entries.push([name, list[position]![1]]);
        }
      }
    } else {
      entries.push([name, combinedValue(list, name) as string]);
    }
  }
  return entries;
}

// Remembers the case of the first name the page wrote for a header, so the
// request can carry that case on the wire while the list keeps the lowercase
// form of the standard.
export function rememberName(state: HeaderState, raw: string, name: string) {
  if (state.names === undefined) {
    state.names = Object.create(null) as Record<string, string>;
  }
  if (state.names[name] === undefined) {
    state.names[name] = raw;
  }
}

// Adds one header when its guard allows it. A header list keeps every pair
// in order; the getters and the iterator combine repeated names with `, `.
export function appendHeader(state: HeaderState, name: unknown, value: unknown) {
  var raw = toByteString(name);
  name = normalizeName(raw);
  value = normalizeValue(value);
  if (!guardAllows(state, name as string, value as string, true)) {
    return;
  }
  rememberName(state, raw, name as string);
  state.list.push([name as string, value as string]);
}

export function setHeader(state: HeaderState, name: unknown, value: unknown) {
  var raw = toByteString(name);
  name = normalizeName(raw);
  value = normalizeValue(value);
  if (!guardAllows(state, name as string, value as string, false)) {
    return;
  }
  rememberName(state, raw, name as string);
  var first = -1;
  for (var index = state.list.length - 1; index >= 0; index--) {
    if (state.list[index]![0] === name) {
      first = index;
      state.list.splice(index, 1);
    }
  }
  if (first === -1) {
    state.list.push([name as string, value as string]);
  } else {
    state.list.splice(first, 0, [name as string, value as string]);
  }
}

export function guardAllows(
  state: HeaderState,
  name: string,
  value: string,
  appending: boolean,
): boolean {
  var guard = state.guard;
  if (guard === 'none') {
    return true;
  }
  if (guard === 'immutable') {
    throw new TypeError('Headers are immutable');
  }
  if (guard === 'request') {
    if (isForbidden(name)) {
      return false;
    }
    if (METHOD_OVERRIDE[name] === true && carriesForbiddenMethod(value)) {
      return false;
    }
    return true;
  }
  if (guard === 'request-no-cors') {
    var candidate = value;
    if (appending) {
      var existing = combinedValue(state.list, name);
      if (existing !== null) {
        candidate = existing + ', ' + value;
      }
    }
    return corsSafelisted(name, candidate);
  }
  return FORBIDDEN_RESPONSE[name] !== true;
}

export function fillList(state: HeaderState, init: unknown) {
  if (init === null) {
    throw new TypeError('HeadersInit must not be null');
  }
  var kind = typeof init;
  if (kind !== 'object' && kind !== 'function') {
    throw new TypeError('HeadersInit is not an object');
  }
  // The union of a sequence and a record is resolved by reading @@iterator
  // once, and only once: a proxy logs that read.
  var method = (init as { [Symbol.iterator]?: unknown })[Symbol.iterator];
  if (method !== undefined && method !== null) {
    if (typeof method !== 'function') {
      throw new TypeError('The iterator of HeadersInit is not callable');
    }
    var iterator = method.call(init) as IteratorLike;
    if (iterator === null || typeof iterator !== 'object') {
      throw new TypeError('The iterator of HeadersInit is not an object');
    }
    for (;;) {
      var step = iterator.next();
      if (step === null || typeof step !== 'object') {
        throw new TypeError('The iterator result is not an object');
      }
      if (step.done) {
        return;
      }
      var items = toSequence(step.value);
      if (items.length !== 2) {
        throw new TypeError('A header pair needs exactly two items');
      }
      appendHeader(state, items[0], items[1]);
    }
  }
  // The record rule: every own key, its descriptor, then its value.
  var keys = Reflect.ownKeys(init as object);
  for (var position = 0; position < keys.length; position++) {
    var key = keys[position]!;
    var descriptor = Object.getOwnPropertyDescriptor(init as object, key);
    if (descriptor === undefined || descriptor.enumerable !== true) {
      continue;
    }
    if (typeof key === 'symbol') {
      // An enumerable symbol key has no byte string, so the conversion of
      // the key throws before the value is read.
      throw new TypeError('A header name cannot be a symbol');
    }
    // The name is checked before the value is read, as the suite observes.
    normalizeName(key);
    appendHeader(state, key, (init as Record<string, unknown>)[key]);
  }
}

// Reads one value as a sequence of items, like WebIDL does.
export function toSequence(value: unknown): unknown[] {
  if (value === null || typeof value !== 'object') {
    throw new TypeError('A header pair is not an object');
  }
  var method = (value as { [Symbol.iterator]?: unknown })[Symbol.iterator];
  if (typeof method !== 'function') {
    throw new TypeError('A header pair is not iterable');
  }
  var iterator = method.call(value) as IteratorLike;
  if (iterator === null || typeof iterator !== 'object') {
    throw new TypeError('A header pair has no iterator');
  }
  var items: unknown[] = [];
  for (;;) {
    var step = iterator.next();
    if (step === null || typeof step !== 'object') {
      throw new TypeError('The iterator result is not an object');
    }
    if (step.done) {
      return items;
    }
    items.push(step.value);
  }
}

// ------------------------------------------------------------- iterator --

export var ARRAY_ITERATOR = Object.getPrototypeOf(Object.getPrototypeOf([][Symbol.iterator]()));

export var ITERATOR = Object.create(ARRAY_ITERATOR);
Object.defineProperty(ITERATOR, 'next', {
  value: function next(this: object) {
    var state = ITERATORS.get(this);
    if (state === undefined) {
      throw new TypeError('Illegal invocation');
    }
    // The header list is live: a write between two steps is visible, and
    // the iterator keeps its place in the new order.
    var entries = sortedEntries(state.list);
    if (state.index >= entries.length) {
      return { value: undefined, done: true };
    }
    var entry = entries[state.index]!;
    state.index += 1;
    if (state.kind === 'key') {
      return { value: entry[0], done: false };
    }
    if (state.kind === 'value') {
      return { value: entry[1], done: false };
    }
    return { value: entry, done: false };
  },
  writable: true,
  enumerable: true,
  configurable: true,
});
Object.defineProperty(ITERATOR, Symbol.toStringTag, {
  value: 'Headers Iterator',
  configurable: true,
});
Object.defineProperty(ITERATOR, Symbol.iterator, {
  value: function (this: object) {
    return this;
  },
  writable: true,
  configurable: true,
});

export function makeIterator(state: HeaderState, kind: string): object {
  var iterator = Object.create(ITERATOR);
  ITERATORS.set(iterator, { list: state.list, kind: kind, index: 0 });
  return iterator;
}

// --------------------------------------------------------------- Headers --

export function Headers(this: object, init?: unknown) {
  if (!new.target) {
    throw new TypeError("Failed to construct 'Headers': use 'new'");
  }
  var state: HeaderState = { list: [], guard: 'none' };
  HEADERS.set(this, state);
  if (init !== undefined) {
    fillList(state, init);
  }
}

// One Headers object for a host object that owns a guarded list.
export function headersFor(state: HeaderState): object {
  var headers = Object.create(Headers.prototype);
  HEADERS.set(headers, state);
  return headers;
}

export function defineMethod(object: object, name: PropertyKey, method: unknown) {
  Object.defineProperty(object, name, {
    value: method,
    writable: true,
    enumerable: true,
    configurable: true,
  });
}

defineMethod(
  Headers.prototype,
  'append',
  function append(this: object, name: unknown, value: unknown) {
    appendHeader(stateOf(this), name, value);
  },
);
defineMethod(Headers.prototype, 'delete', function (this: object, name: unknown) {
  var state = stateOf(this);
  var target = normalizeName(name);
  if (state.guard === 'immutable') {
    throw new TypeError('Headers are immutable');
  }
  for (var index = state.list.length - 1; index >= 0; index--) {
    if (state.list[index]![0] === target) {
      state.list.splice(index, 1);
    }
  }
});
defineMethod(Headers.prototype, 'get', function get(this: object, name: unknown) {
  return combinedValue(stateOf(this).list, normalizeName(name));
});
defineMethod(Headers.prototype, 'getSetCookie', function getSetCookie(this: object) {
  var values: string[] = [];
  var list = stateOf(this).list;
  for (var index = 0; index < list.length; index++) {
    if (list[index]![0] === 'set-cookie') {
      values.push(list[index]![1]);
    }
  }
  return values;
});
defineMethod(Headers.prototype, 'has', function has(this: object, name: unknown) {
  return combinedValue(stateOf(this).list, normalizeName(name)) !== null;
});
defineMethod(Headers.prototype, 'set', function set(this: object, name: unknown, value: unknown) {
  setHeader(stateOf(this), name, value);
});
defineMethod(Headers.prototype, 'keys', function keys(this: object) {
  return makeIterator(stateOf(this), 'key');
});
defineMethod(Headers.prototype, 'values', function values(this: object) {
  return makeIterator(stateOf(this), 'value');
});
defineMethod(Headers.prototype, 'entries', function entries(this: object) {
  return makeIterator(stateOf(this), 'entry');
});
defineMethod(
  Headers.prototype,
  'forEach',
  function forEach(this: object, callback: unknown, thisArg?: unknown) {
    if (typeof callback !== 'function') {
      throw new TypeError('The callback of forEach is not a function');
    }
    var entries = sortedEntries(stateOf(this).list);
    for (var index = 0; index < entries.length; index++) {
      callback.call(thisArg, entries[index]![1], entries[index]![0], this);
    }
  },
);
defineMethod(Headers.prototype, Symbol.iterator, Headers.prototype.entries);
Object.defineProperty(Headers.prototype, Symbol.toStringTag, {
  value: 'Headers',
  configurable: true,
});
