// The `URLPattern` class of the URL Pattern API.
//
// The compiler, matcher, generator and comparator live in Rust under
// `src/urlpattern/`; this module only converts arguments and calls the host
// functions.
import { host as zipHost } from 'zip:host';

(function () {
  'use strict';

  interface URLPatternHost {
    __zipUrlPatternCreate?: (
      kind: number,
      text: string,
      init: Record<string, unknown> | null,
      base: string | null,
      ignoreCase: boolean,
    ) => unknown;
    __zipUrlPatternMatch?: (
      id: unknown,
      kind: number,
      text: string,
      init: Record<string, unknown> | null,
      base: string | null,
      original: unknown,
      testOnly: boolean,
    ) => unknown;
    __zipUrlPatternGenerate?: (id: unknown, component: string, groups: unknown) => unknown;
    __zipUrlPatternCompare?: (component: string, left: unknown, right: unknown) => unknown;
  }
  interface URLPatternObject {
    [key: string]: unknown;
  }
  interface Meta {
    id: number;
    hasRegExpGroups: unknown;
    [key: string]: unknown;
  }
  interface NormalizedInput {
    kind: number;
    text: string;
    init: Record<string, unknown> | null;
    original: unknown;
  }
  interface URLPatternConstructor {
    new (input?: unknown, arg2?: unknown, arg3?: unknown): URLPatternObject;
    prototype: URLPatternObject;
  }

  var host = zipHost as unknown as URLPatternHost;

  var FIELDS = [
    'protocol',
    'username',
    'password',
    'hostname',
    'port',
    'pathname',
    'search',
    'hash',
  ];
  var META = new WeakMap<object, Meta>();
  function readInit(value: unknown, withBase: boolean): Record<string, unknown> {
    var out: Record<string, unknown> = {};
    var list = withBase ? FIELDS.concat(['baseURL']) : FIELDS;
    var source = value as Record<string, unknown>;
    for (var i = 0; i < list.length; i++) {
      var name = list[i]!;
      var member = source[name];
      if (member !== undefined) out[name] = String(member);
    }
    return out;
  }
  function isPlatformObject(value: unknown): boolean {
    return Object.prototype.toString.call(value) !== '[object Object]';
  }
  var URLPattern = function (
    this: URLPatternObject,
    input?: unknown,
    arg2?: unknown,
    arg3?: unknown,
  ) {
    if (!new.target) throw new TypeError("Failed to construct 'URLPattern': use 'new'");
    var base: string | null = null;
    var options: unknown = null;
    if (typeof arg2 === 'string') {
      base = arg2;
      if (arg3 !== undefined && arg3 !== null) options = arg3;
    } else if (arg2 !== undefined && arg2 !== null) {
      options = arg2;
    }
    var ignoreCase = false;
    if (options !== null && (typeof options === 'object' || typeof options === 'function')) {
      ignoreCase = Boolean((options as Record<string, unknown>)['ignoreCase']);
    }
    var kind = 0;
    var text = '';
    var init: Record<string, unknown> | null = null;
    if (input === undefined) {
      init = {};
    } else if (typeof input === 'string') {
      kind = 1;
      text = input;
    } else if (input === null) {
      kind = 1;
      text = 'null';
    } else if (typeof input === 'object') {
      if (isPlatformObject(input)) {
        throw new TypeError("Failed to construct 'URLPattern': the input is not a dictionary");
      }
      init = readInit(input, true);
    } else {
      kind = 1;
      text = String(input);
    }
    var meta = host.__zipUrlPatternCreate!(kind, text, init, base, ignoreCase);
    META.set(this, meta as Meta);
  } as unknown as URLPatternConstructor;

  var proto = URLPattern.prototype as unknown as Record<string, unknown>;
  FIELDS.forEach(function (name) {
    var getter = function (this: URLPatternObject) {
      var meta = META.get(this);
      if (meta === undefined) throw new TypeError('Illegal invocation');
      return meta[name];
    };
    Object.defineProperty(proto, name, { get: getter, enumerable: true, configurable: true });
  });
  Object.defineProperty(proto, 'hasRegExpGroups', {
    get: function (this: URLPatternObject) {
      var meta = META.get(this);
      if (meta === undefined) throw new TypeError('Illegal invocation');
      return meta['hasRegExpGroups'];
    },
    enumerable: true,
    configurable: true,
  });
  function idOf(pattern: unknown): unknown {
    var meta = META.get(pattern as object);
    if (meta === undefined) throw new TypeError('Illegal invocation');
    return meta['id'];
  }
  function normalizeInput(input: unknown): NormalizedInput {
    if (input === undefined) return { kind: 0, text: '', init: {}, original: {} };
    if (typeof input === 'string') return { kind: 1, text: input, init: null, original: input };
    if (input === null) return { kind: 1, text: 'null', init: null, original: 'null' };
    if (typeof input === 'object') {
      if (isPlatformObject(input)) throw new TypeError('The input is not a dictionary');
      var init = readInit(input, true);
      return { kind: 0, text: '', init: init, original: init };
    }
    var text = String(input);
    return { kind: 1, text: text, init: null, original: text };
  }
  function baseText(baseURL: unknown): string | null {
    if (baseURL === undefined) return null;
    return String(baseURL);
  }
  proto['test'] = function test(this: URLPatternObject, input: unknown, baseURL: unknown) {
    var n = normalizeInput(input);
    return host.__zipUrlPatternMatch!(
      idOf(this),
      n.kind,
      n.text,
      n.init,
      baseText(baseURL),
      n.original,
      true,
    );
  };
  proto['exec'] = function exec(this: URLPatternObject, input: unknown, baseURL: unknown) {
    var n = normalizeInput(input);
    return host.__zipUrlPatternMatch!(
      idOf(this),
      n.kind,
      n.text,
      n.init,
      baseText(baseURL),
      n.original,
      false,
    );
  };
  proto['generate'] = function generate(
    this: URLPatternObject,
    component: unknown,
    groups: unknown,
  ) {
    if (arguments.length < 2) {
      throw new TypeError("Failed to execute 'generate': 2 arguments required");
    }
    return host.__zipUrlPatternGenerate!(idOf(this), String(component), groups);
  };
  (URLPattern as unknown as Record<string, unknown>)['compareComponent'] =
    function compareComponent(component: unknown, left: unknown, right: unknown) {
      if (arguments.length < 3) {
        throw new TypeError("Failed to execute 'compareComponent': 3 arguments required");
      }
      return host.__zipUrlPatternCompare!(String(component), idOf(left), idOf(right));
    };
  Object.defineProperty(proto, 'constructor', {
    value: URLPattern,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(proto, Symbol.toStringTag, {
    value: 'URLPattern',
    configurable: true,
  });
  Object.defineProperty(URLPattern, 'prototype', {
    value: URLPattern.prototype,
    writable: false,
    enumerable: false,
    configurable: false,
  });
  (globalThis as unknown as Record<string, unknown>)['URLPattern'] = URLPattern;
})();
