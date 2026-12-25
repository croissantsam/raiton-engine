// `URLSearchParams` and the `URL.searchParams` view of a `URL`.
//
// The classes live here, in JavaScript, because a parameter list is plain
// data: it needs no node and no host call. The Rust bridge is in
// `src/search_params.rs`.
import { host as zipHost } from 'zip:host';

(function () {
  'use strict';

  interface SearchParamsHost {
    __zipSearchParams?: boolean;
  }

  var host = zipHost as unknown as SearchParamsHost;
  if (host.__zipSearchParams === true) {
    return;
  }
  host.__zipSearchParams = true;

  type Pair = [string, string];
  interface ParamsObject {
    __zipSearch?: string;
    [key: string]: unknown;
  }
  interface ParamsConstructor {
    new (init?: unknown): ParamsObject;
    prototype: ParamsObject;
  }
  interface IteratorState {
    params: ParamsObject;
    index: number;
    kind: 'key' | 'value' | 'entry';
  }
  interface UrlLike {
    search: string;
  }

  var LISTS = new WeakMap<object, Pair[]>();
  var VIEWS = new WeakMap<object, UrlLike>();

  function hex(byte: number): string {
    return '%' + (byte < 0x10 ? '0' : '') + byte.toString(16).toUpperCase();
  }

  function encode(text: string): string {
    var out = '';
    for (var index = 0; index < text.length; index++) {
      var code = text.charCodeAt(index);
      if (code >= 0xd800 && code <= 0xdbff && index + 1 < text.length) {
        var low = text.charCodeAt(index + 1);
        if (low >= 0xdc00 && low <= 0xdfff) {
          code = 0x10000 + ((code - 0xd800) << 10) + (low - 0xdc00);
          index += 1;
        }
      }
      if (code === 0x20) {
        out += '+';
      } else if (
        (code >= 0x30 && code <= 0x39) ||
        (code >= 0x41 && code <= 0x5a) ||
        (code >= 0x61 && code <= 0x7a) ||
        code === 0x2a ||
        code === 0x2d ||
        code === 0x2e ||
        code === 0x5f
      ) {
        out += String.fromCharCode(code);
      } else if (code < 0x80) {
        out += hex(code);
      } else if (code < 0x800) {
        out += hex(0xc0 | (code >> 6)) + hex(0x80 | (code & 0x3f));
      } else if (code < 0x10000) {
        out +=
          hex(0xe0 | (code >> 12)) + hex(0x80 | ((code >> 6) & 0x3f)) + hex(0x80 | (code & 0x3f));
      } else {
        out +=
          hex(0xf0 | (code >> 18)) +
          hex(0x80 | ((code >> 12) & 0x3f)) +
          hex(0x80 | ((code >> 6) & 0x3f)) +
          hex(0x80 | (code & 0x3f));
      }
    }
    return out;
  }

  // The bytes of a percent-encoded run, as text. A malformed run keeps its
  // characters, as the standard decoder leaves them.
  function decode(text: string): string {
    var bytes: number[] = [];
    for (var index = 0; index < text.length; index++) {
      var character = text.charAt(index);
      if (character === '+') {
        bytes.push(0x20);
      } else if (
        character === '%' &&
        index + 2 < text.length &&
        /^[0-9A-Fa-f]{2}$/.test(text.slice(index + 1, index + 3))
      ) {
        bytes.push(parseInt(text.slice(index + 1, index + 3), 16));
        index += 2;
      } else {
        var code = text.charCodeAt(index);
        if (code < 0x80) {
          bytes.push(code);
        } else {
          var encoded = encode(character);
          for (var part = 0; part < encoded.length; part += 3) {
            bytes.push(parseInt(encoded.slice(part + 1, part + 3), 16));
          }
        }
      }
    }
    if (typeof TextDecoder === 'function') {
      return new TextDecoder('utf-8').decode(new Uint8Array(bytes));
    }
    var out = '';
    for (var position = 0; position < bytes.length; position++) {
      out += String.fromCharCode(bytes[position]!);
    }
    return out;
  }

  function parseList(text: unknown): Pair[] {
    var list: Pair[] = [];
    var source = String(text);
    if (source.charAt(0) === '?') {
      source = source.slice(1);
    }
    if (source === '') {
      return list;
    }
    var pairs = source.split('&');
    for (var index = 0; index < pairs.length; index++) {
      var pair = pairs[index]!;
      if (pair === '') {
        continue;
      }
      var split = pair.indexOf('=');
      if (split === -1) {
        list.push([decode(pair), '']);
      } else {
        list.push([decode(pair.slice(0, split)), decode(pair.slice(split + 1))]);
      }
    }
    return list;
  }

  function serialize(list: Pair[]): string {
    var parts: string[] = [];
    for (var index = 0; index < list.length; index++) {
      var pair = list[index]!;
      parts.push(encode(pair[0]) + '=' + encode(pair[1]));
    }
    return parts.join('&');
  }

  function listOf(params: unknown): Pair[] {
    var list = LISTS.get(params as object);
    if (list === undefined) {
      throw new TypeError('Illegal invocation');
    }
    return list;
  }

  // The view of a URL keeps its list and rewrites the `search` of that URL.
  function bind(url: UrlLike, params: ParamsObject): ParamsObject {
    VIEWS.set(params, url);
    return params;
  }

  function commit(params: ParamsObject): void {
    var url = VIEWS.get(params);
    if (url === undefined) {
      return;
    }
    var text = serialize(LISTS.get(params)!);
    url.search = text === '' ? '' : '?' + text;
    params.__zipSearch = url.search;
  }

  var URLSearchParams = function (this: ParamsObject, init?: unknown) {
    if (!new.target) {
      throw new TypeError("Failed to construct 'URLSearchParams': use 'new'");
    }
    var list: Pair[] = [];
    LISTS.set(this, list);
    if (init === undefined || init === null) {
      return;
    }
    if (typeof init === 'string') {
      LISTS.set(this, parseList(init));
      return;
    }
    if (typeof init === 'object' && LISTS.get(init as object) !== undefined) {
      var source = LISTS.get(init as object)!;
      for (var index = 0; index < source.length; index++) {
        var item = source[index]!;
        list.push([item[0], item[1]]);
      }
      return;
    }
    var method =
      typeof init === 'object'
        ? ((init as Record<PropertyKey, unknown>)[Symbol.iterator] as unknown)
        : undefined;
    if (typeof method === 'function') {
      var iterator = (method as (this: unknown) => unknown).call(init);
      if (iterator === null || typeof iterator !== 'object') {
        throw new TypeError('The init object has no iterator');
      }
      var next = (iterator as { next?: unknown }).next;
      if (typeof next !== 'function') {
        throw new TypeError('The iterator has no next method');
      }
      for (;;) {
        var step = (next as (this: unknown) => unknown).call(iterator);
        if (step === null || typeof step !== 'object') {
          throw new TypeError('The iterator result is not an object');
        }
        var stepObject = step as { done?: unknown; value?: unknown };
        if (stepObject.done) {
          return;
        }
        var pair = stepObject.value;
        if (pair === null || pair === undefined || typeof pair !== 'object') {
          throw new TypeError('Each search parameter must be a pair');
        }
        var pairMethod = (pair as Record<PropertyKey, unknown>)[Symbol.iterator];
        if (typeof pairMethod !== 'function') {
          throw new TypeError('Each search parameter must be a pair');
        }
        var pairIterator = (pairMethod as (this: unknown) => unknown).call(pair);
        if (pairIterator === null || typeof pairIterator !== 'object') {
          throw new TypeError('Each search parameter must be a pair');
        }
        var pairNext = (pairIterator as { next?: unknown }).next;
        if (typeof pairNext !== 'function') {
          throw new TypeError('The iterator has no next method');
        }
        var pairValues: string[] = [];
        for (;;) {
          var pairStep = (pairNext as (this: unknown) => unknown).call(pairIterator);
          if (pairStep === null || typeof pairStep !== 'object') {
            throw new TypeError('The iterator result is not an object');
          }
          var pairStepObject = pairStep as { done?: unknown; value?: unknown };
          if (pairStepObject.done) {
            break;
          }
          pairValues.push(String(pairStepObject.value));
        }
        if (pairValues.length !== 2) {
          throw new TypeError('Each search parameter must be a pair');
        }
        list.push([pairValues[0]!, pairValues[1]!]);
      }
    }
    var keys = Reflect.ownKeys(init as object);
    for (var position = 0; position < keys.length; position++) {
      var key = keys[position]!;
      if (typeof key === 'symbol') {
        continue;
      }
      list.push([String(key), String((init as Record<string, unknown>)[key])]);
    }
  } as unknown as ParamsConstructor;

  function define(object: object, name: PropertyKey, value: unknown): void {
    Object.defineProperty(object, name, {
      value: value,
      writable: true,
      enumerable: true,
      configurable: true,
    });
  }

  define(
    URLSearchParams.prototype,
    'append',
    function append(this: ParamsObject, name: unknown, value: unknown) {
      var list = listOf(this);
      list.push([String(name), String(value)]);
      commit(this);
    },
  );
  define(URLSearchParams.prototype, 'delete', function (this: ParamsObject, name: unknown) {
    var list = listOf(this);
    var target = String(name);
    for (var index = list.length - 1; index >= 0; index--) {
      if (list[index]![0] === target) {
        list.splice(index, 1);
      }
    }
    commit(this);
  });
  define(URLSearchParams.prototype, 'get', function get(this: ParamsObject, name: unknown) {
    var list = listOf(this);
    var target = String(name);
    for (var index = 0; index < list.length; index++) {
      if (list[index]![0] === target) {
        return list[index]![1];
      }
    }
    return null;
  });
  define(URLSearchParams.prototype, 'getAll', function getAll(this: ParamsObject, name: unknown) {
    var list = listOf(this);
    var target = String(name);
    var values: string[] = [];
    for (var index = 0; index < list.length; index++) {
      if (list[index]![0] === target) {
        values.push(list[index]![1]);
      }
    }
    return values;
  });
  define(URLSearchParams.prototype, 'has', function has(this: ParamsObject, name: unknown) {
    var list = listOf(this);
    var target = String(name);
    var value = arguments[1];
    var expected = value === undefined ? null : String(value);
    for (var index = 0; index < list.length; index++) {
      if (list[index]![0] === target && (expected === null || list[index]![1] === expected)) {
        return true;
      }
    }
    return false;
  });
  define(
    URLSearchParams.prototype,
    'set',
    function (this: ParamsObject, name: unknown, value: unknown) {
      var list = listOf(this);
      var target = String(name);
      var text = String(value);
      var first = -1;
      for (var index = 0; index < list.length; index++) {
        if (list[index]![0] !== target) {
          continue;
        }
        if (first === -1) {
          first = index;
          list[index]![1] = text;
        } else {
          list.splice(index, 1);
          index -= 1;
        }
      }
      if (first === -1) {
        list.push([target, text]);
      }
      commit(this);
    },
  );
  define(URLSearchParams.prototype, 'sort', function sort(this: ParamsObject) {
    var list = listOf(this);
    var order = list.slice();
    order.sort(function (left, right) {
      return left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0;
    });
    list.length = 0;
    for (var index = 0; index < order.length; index++) {
      list.push(order[index]!);
    }
    commit(this);
  });
  // Every interface has its own iterator: its prototype inherits the ES
  // %IteratorPrototype% and carries the class string of the interface.
  var ITERATOR_STATES = new WeakMap<object, IteratorState>();
  var iteratorPrototype = Object.create(
    Object.getPrototypeOf(Object.getPrototypeOf([][Symbol.iterator]())),
  ) as object;
  define(iteratorPrototype, 'next', function next(this: object) {
    var state = ITERATOR_STATES.get(this);
    if (state === undefined) {
      throw new TypeError('Illegal invocation');
    }
    var list = listOf(state.params);
    if (state.index >= list.length) {
      return { value: undefined, done: true };
    }
    var pair = list[state.index]!;
    state.index += 1;
    var value =
      state.kind === 'key' ? pair[0] : state.kind === 'value' ? pair[1] : [pair[0], pair[1]];
    return { value: value, done: false };
  });
  Object.defineProperty(iteratorPrototype, Symbol.toStringTag, {
    value: 'URLSearchParams Iterator',
    writable: false,
    enumerable: false,
    configurable: true,
  });
  function makeIterator(params: ParamsObject, kind: IteratorState['kind']): object {
    var iterator = Object.create(iteratorPrototype) as object;
    ITERATOR_STATES.set(iterator, { params: params, index: 0, kind: kind });
    return iterator;
  }
  define(URLSearchParams.prototype, 'keys', function keys(this: ParamsObject) {
    listOf(this);
    return makeIterator(this, 'key');
  });
  define(URLSearchParams.prototype, 'values', function values(this: ParamsObject) {
    listOf(this);
    return makeIterator(this, 'value');
  });
  define(URLSearchParams.prototype, 'entries', function entries(this: ParamsObject) {
    listOf(this);
    return makeIterator(this, 'entry');
  });
  define(
    URLSearchParams.prototype,
    Symbol.iterator,
    (URLSearchParams.prototype as Record<PropertyKey, unknown>)['entries'],
  );
  define(
    URLSearchParams.prototype,
    'forEach',
    function forEach(this: ParamsObject, callback: unknown, thisArg: unknown) {
      if (typeof callback !== 'function') {
        throw new TypeError('The callback of forEach is not a function');
      }
      var list = listOf(this);
      var index = 0;
      while (index < list.length) {
        var pair = list[index]!;
        (callback as (this: unknown, value: string, key: string, object: object) => void).call(
          thisArg,
          pair[1],
          pair[0],
          this,
        );
        // A pair still in the list advances the cursor; a removed pair lets
        // the next pair take its place and the cursor stays.
        if (list.indexOf(pair) !== -1) {
          index += 1;
        }
      }
    },
  );
  define(URLSearchParams.prototype, 'toString', function toString(this: ParamsObject) {
    return serialize(listOf(this));
  });
  Object.defineProperty(URLSearchParams.prototype, 'size', {
    get: function (this: ParamsObject) {
      return listOf(this).length;
    },
    configurable: true,
  });
  Object.defineProperty(URLSearchParams.prototype, Symbol.toStringTag, {
    value: 'URLSearchParams',
    configurable: true,
  });

  (globalThis as unknown as Record<string, unknown>)['URLSearchParams'] = URLSearchParams;

  if (
    typeof URL !== 'function' ||
    typeof (URL.prototype as unknown as Record<string, unknown>)['searchParams'] !== 'undefined'
  ) {
    return;
  }
  function searchText(url: UrlLike): string {
    var search = url.search;
    return typeof search === 'string' ? search : '';
  }
  Object.defineProperty(URL.prototype, 'searchParams', {
    get: function (this: UrlLike) {
      var text = searchText(this);
      var params = VIEWS.get(this) as ParamsObject | undefined;
      if (params === undefined) {
        var created = new URLSearchParams(text);
        VIEWS.set(this, created as unknown as UrlLike);
        VIEWS.set(created, this);
        return created;
      }
      // The URL may have changed under the view: a new `search` rebuilds it.
      if (params.__zipSearch !== text) {
        LISTS.set(params, parseList(text));
      }
      return params;
    },
    configurable: true,
  });
})();
