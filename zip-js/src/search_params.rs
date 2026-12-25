//! `URLSearchParams` and the `searchParams` view of a `URL`.
//!
//! The feature-module contract is in [`super`]. A parameter list is plain
//! JavaScript data: it needs no node and no host call, so the class lives here
//! with the URL area it belongs to.
//!
//! The encoding is `application/x-www-form-urlencoded`: a space becomes `+`,
//! and every byte outside the ASCII alphanumeric set and `*`, `-`, `.` and `_`
//! becomes `%XX`. A `URL.searchParams` object writes its list back to the
//! `search` of its URL on every mutation, and it re-reads that `search` when the
//! URL changed under it.

use crate::ScriptError;
use crate::bindings::error;
use v8::PinScope;

/// The `URLSearchParams` class and the `URL.searchParams` view of one realm.
const CLASSES: &str = r#"
(function (zipHost) {
  'use strict';

  if (zipHost.__zipSearchParams === true) {
    return;
  }
  zipHost.__zipSearchParams = true;

  var LISTS = new WeakMap();
  var VIEWS = new WeakMap();

  function hex(byte) {
    return '%' + (byte < 0x10 ? '0' : '') + byte.toString(16).toUpperCase();
  }

  function encode(text) {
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
      } else if ((code >= 0x30 && code <= 0x39) || (code >= 0x41 && code <= 0x5a) ||
                 (code >= 0x61 && code <= 0x7a) ||
                 code === 0x2a || code === 0x2d || code === 0x2e || code === 0x5f) {
        out += String.fromCharCode(code);
      } else if (code < 0x80) {
        out += hex(code);
      } else if (code < 0x800) {
        out += hex(0xc0 | (code >> 6)) + hex(0x80 | (code & 0x3f));
      } else if (code < 0x10000) {
        out += hex(0xe0 | (code >> 12)) + hex(0x80 | ((code >> 6) & 0x3f)) +
               hex(0x80 | (code & 0x3f));
      } else {
        out += hex(0xf0 | (code >> 18)) + hex(0x80 | ((code >> 12) & 0x3f)) +
               hex(0x80 | ((code >> 6) & 0x3f)) + hex(0x80 | (code & 0x3f));
      }
    }
    return out;
  }

  // The bytes of a percent-encoded run, as text. A malformed run keeps its
  // characters, as the standard decoder leaves them.
  function decode(text) {
    var bytes = [];
    for (var index = 0; index < text.length; index++) {
      var character = text.charAt(index);
      if (character === '+') {
        bytes.push(0x20);
      } else if (character === '%' && index + 2 < text.length &&
                 /^[0-9A-Fa-f]{2}$/.test(text.slice(index + 1, index + 3))) {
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
      out += String.fromCharCode(bytes[position]);
    }
    return out;
  }

  function parseList(text) {
    var list = [];
    var source = String(text);
    if (source.charAt(0) === '?') {
      source = source.slice(1);
    }
    if (source === '') {
      return list;
    }
    var pairs = source.split('&');
    for (var index = 0; index < pairs.length; index++) {
      if (pairs[index] === '') {
        continue;
      }
      var split = pairs[index].indexOf('=');
      if (split === -1) {
        list.push([decode(pairs[index]), '']);
      } else {
        list.push([decode(pairs[index].slice(0, split)), decode(pairs[index].slice(split + 1))]);
      }
    }
    return list;
  }

  function serialize(list) {
    var parts = [];
    for (var index = 0; index < list.length; index++) {
      parts.push(encode(list[index][0]) + '=' + encode(list[index][1]));
    }
    return parts.join('&');
  }

  function listOf(params) {
    var list = LISTS.get(params);
    if (list === undefined) {
      throw new TypeError('Illegal invocation');
    }
    return list;
  }

  // The view of a URL keeps its list and rewrites the `search` of that URL.
  function bind(url, params) {
    VIEWS.set(params, url);
    return params;
  }

  function commit(params) {
    var url = VIEWS.get(params);
    if (url === undefined) {
      return;
    }
    var text = serialize(LISTS.get(params));
    url.search = text === '' ? '' : '?' + text;
    params.__zipSearch = url.search;
  }

  function URLSearchParams(init) {
    if (!new.target) {
      throw new TypeError("Failed to construct 'URLSearchParams': use 'new'");
    }
    var list = [];
    LISTS.set(this, list);
    if (init === undefined || init === null) {
      return;
    }
    if (typeof init === 'string') {
      LISTS.set(this, parseList(init));
      return;
    }
    if (typeof init === 'object' && LISTS.get(init) !== undefined) {
      var source = LISTS.get(init);
      for (var index = 0; index < source.length; index++) {
        list.push([source[index][0], source[index][1]]);
      }
      return;
    }
    var method = typeof init === 'object' ? init[Symbol.iterator] : undefined;
    if (typeof method === 'function') {
      var iterator = method.call(init);
      if (iterator === null || typeof iterator !== 'object') {
        throw new TypeError('The init object has no iterator');
      }
      var next = iterator.next;
      if (typeof next !== 'function') {
        throw new TypeError('The iterator has no next method');
      }
      for (;;) {
        var step = next.call(iterator);
        if (step === null || typeof step !== 'object') {
          throw new TypeError('The iterator result is not an object');
        }
        if (step.done) {
          return;
        }
        var pair = step.value;
        if (pair === null || pair === undefined || typeof pair !== 'object') {
          throw new TypeError('Each search parameter must be a pair');
        }
        var pairMethod = pair[Symbol.iterator];
        if (typeof pairMethod !== 'function') {
          throw new TypeError('Each search parameter must be a pair');
        }
        var pairIterator = pairMethod.call(pair);
        if (pairIterator === null || typeof pairIterator !== 'object') {
          throw new TypeError('Each search parameter must be a pair');
        }
        var pairValues = [];
        for (;;) {
          var pairStep = pairIterator.next();
          if (pairStep === null || typeof pairStep !== 'object') {
            throw new TypeError('The iterator result is not an object');
          }
          if (pairStep.done) {
            break;
          }
          pairValues.push(String(pairStep.value));
        }
        if (pairValues.length !== 2) {
          throw new TypeError('Each search parameter must be a pair');
        }
        list.push([pairValues[0], pairValues[1]]);
      }
    }
    var keys = Reflect.ownKeys(init);
    for (var position = 0; position < keys.length; position++) {
      if (typeof keys[position] === 'symbol') {
        continue;
      }
      list.push([String(keys[position]), String(init[keys[position]])]);
    }
  }

  function define(object, name, value) {
    Object.defineProperty(object, name, {
      value: value, writable: true, enumerable: true, configurable: true
    });
  }

  define(URLSearchParams.prototype, 'append', function append(name, value) {
    var list = listOf(this);
    list.push([String(name), String(value)]);
    commit(this);
  });
  define(URLSearchParams.prototype, 'delete', function (name) {
    var list = listOf(this);
    var target = String(name);
    for (var index = list.length - 1; index >= 0; index--) {
      if (list[index][0] === target) {
        list.splice(index, 1);
      }
    }
    commit(this);
  });
  define(URLSearchParams.prototype, 'get', function get(name) {
    var list = listOf(this);
    var target = String(name);
    for (var index = 0; index < list.length; index++) {
      if (list[index][0] === target) {
        return list[index][1];
      }
    }
    return null;
  });
  define(URLSearchParams.prototype, 'getAll', function getAll(name) {
    var list = listOf(this);
    var target = String(name);
    var values = [];
    for (var index = 0; index < list.length; index++) {
      if (list[index][0] === target) {
        values.push(list[index][1]);
      }
    }
    return values;
  });
  define(URLSearchParams.prototype, 'has', function has(name) {
    var list = listOf(this);
    var target = String(name);
    var value = arguments[1];
    var expected = value === undefined ? null : String(value);
    for (var index = 0; index < list.length; index++) {
      if (list[index][0] === target && (expected === null || list[index][1] === expected)) {
        return true;
      }
    }
    return false;
  });
  define(URLSearchParams.prototype, 'set', function (name, value) {
    var list = listOf(this);
    var target = String(name);
    var text = String(value);
    var first = -1;
    for (var index = 0; index < list.length; index++) {
      if (list[index][0] !== target) {
        continue;
      }
      if (first === -1) {
        first = index;
        list[index][1] = text;
      } else {
        list.splice(index, 1);
        index -= 1;
      }
    }
    if (first === -1) {
      list.push([target, text]);
    }
    commit(this);
  });
  define(URLSearchParams.prototype, 'sort', function sort() {
    var list = listOf(this);
    var order = list.slice();
    order.sort(function (left, right) {
      return left[0] < right[0] ? -1 : (left[0] > right[0] ? 1 : 0);
    });
    list.length = 0;
    for (var index = 0; index < order.length; index++) {
      list.push(order[index]);
    }
    commit(this);
  });
  // Every interface has its own iterator: its prototype inherits the ES
  // %IteratorPrototype% and carries the class string of the interface.
  var ITERATOR_STATES = new WeakMap();
  var iteratorPrototype = Object.create(
    Object.getPrototypeOf(Object.getPrototypeOf([][Symbol.iterator]()))
  );
  define(iteratorPrototype, 'next', function next() {
    var state = ITERATOR_STATES.get(this);
    if (state === undefined) {
      throw new TypeError('Illegal invocation');
    }
    var list = listOf(state.params);
    if (state.index >= list.length) {
      return { value: undefined, done: true };
    }
    var pair = list[state.index];
    state.index += 1;
    var value = state.kind === 'key' ? pair[0] :
      state.kind === 'value' ? pair[1] : [pair[0], pair[1]];
    return { value: value, done: false };
  });
  Object.defineProperty(iteratorPrototype, Symbol.toStringTag, {
    value: 'URLSearchParams Iterator',
    writable: false,
    enumerable: false,
    configurable: true
  });
  function makeIterator(params, kind) {
    var iterator = Object.create(iteratorPrototype);
    ITERATOR_STATES.set(iterator, { params: params, index: 0, kind: kind });
    return iterator;
  }
  define(URLSearchParams.prototype, 'keys', function keys() {
    listOf(this);
    return makeIterator(this, 'key');
  });
  define(URLSearchParams.prototype, 'values', function values() {
    listOf(this);
    return makeIterator(this, 'value');
  });
  define(URLSearchParams.prototype, 'entries', function entries() {
    listOf(this);
    return makeIterator(this, 'entry');
  });
  define(URLSearchParams.prototype, Symbol.iterator, URLSearchParams.prototype.entries);
  define(URLSearchParams.prototype, 'forEach', function forEach(callback, thisArg) {
    if (typeof callback !== 'function') {
      throw new TypeError('The callback of forEach is not a function');
    }
    var list = listOf(this);
    var index = 0;
    while (index < list.length) {
      var pair = list[index];
      callback.call(thisArg, pair[1], pair[0], this);
      // A pair still in the list advances the cursor; a removed pair lets
      // the next pair take its place and the cursor stays.
      if (list.indexOf(pair) !== -1) {
        index += 1;
      }
    }
  });
  define(URLSearchParams.prototype, 'toString', function toString() {
    return serialize(listOf(this));
  });
  Object.defineProperty(URLSearchParams.prototype, 'size', {
    get: function () { return listOf(this).length; },
    configurable: true
  });
  Object.defineProperty(URLSearchParams.prototype, Symbol.toStringTag, {
    value: 'URLSearchParams', configurable: true
  });

  globalThis.URLSearchParams = URLSearchParams;

  if (typeof URL !== 'function' || typeof URL.prototype.searchParams !== 'undefined') {
    return;
  }
  function searchText(url) {
    var search = url.search;
    return typeof search === 'string' ? search : '';
  }
  Object.defineProperty(URL.prototype, 'searchParams', {
    get: function () {
      var text = searchText(this);
      var params = VIEWS.get(this);
      if (params === undefined) {
        params = new URLSearchParams(text);
        VIEWS.set(this, params);
        VIEWS.set(params, this);
        return params;
      }
      // The URL may have changed under the view: a new `search` rebuilds it.
      if (params.__zipSearch !== text) {
        LISTS.set(params, parseList(text));
      }
      return params;
    },
    configurable: true
  });
})
"#;

/// Installs `URLSearchParams` and `URL.prototype.searchParams` into the realm.
///
/// It runs after the `URL` module, because the view hangs off `URL.prototype`.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run_with_host(scope, CLASSES)
        .ok_or_else(|| error("cannot install URLSearchParams"))
}
