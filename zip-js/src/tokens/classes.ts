import { host as zipHost } from 'zip:host';
interface TokenElement {
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  localName: string;
  namespaceURI: string | null;
}

interface TokenState {
  element: TokenElement;
  attribute: string;
}

(function () {
  'use strict';

  var INDEX_LIMIT = 4294967295;
  var STATE = new WeakMap<object, TokenState>();
  var LISTS = new WeakMap<object, Record<string, object>>();

  function DOMTokenList() {
    throw new TypeError('Illegal constructor');
  }
  Object.defineProperty(DOMTokenList.prototype, Symbol.toStringTag, {
    value: 'DOMTokenList',
    configurable: true,
  });

  function whitespace(code: number): boolean {
    return code === 9 || code === 10 || code === 12 || code === 13 || code === 32;
  }

  function split(value: string): string[] {
    var tokens: string[] = [];
    var start = -1;
    var i;
    function take(token: string) {
      if (tokens.indexOf(token) === -1) {
        tokens.push(token);
      }
    }
    for (i = 0; i < value.length; i++) {
      if (whitespace(value.charCodeAt(i))) {
        if (start >= 0) {
          take(value.slice(start, i));
          start = -1;
        }
      } else if (start < 0) {
        start = i;
      }
    }
    if (start >= 0) {
      take(value.slice(start));
    }
    return tokens;
  }

  function attribute(state: TokenState): string {
    var value = state.element.getAttribute(state.attribute);
    return value === null ? '' : value;
  }

  function tokensOf(state: TokenState): string[] {
    return split(attribute(state));
  }

  // The update steps: nothing to write when the attribute is absent and the
  // token set is empty; otherwise the attribute takes the serialized set.
  function update(state: TokenState, tokens: string[]) {
    if (tokens.length === 0 && state.element.getAttribute(state.attribute) === null) {
      return;
    }
    state.element.setAttribute(state.attribute, tokens.join(' '));
  }

  function requireList(list: object): TokenState {
    var state = STATE.get(list);
    if (state === undefined) {
      throw new TypeError('Illegal invocation');
    }
    return state;
  }

  function isEmpty(value: string): boolean {
    return value === '';
  }

  function hasWhitespace(value: string): boolean {
    for (var i = 0; i < value.length; i++) {
      if (whitespace(value.charCodeAt(i))) {
        return true;
      }
    }
    return false;
  }

  function syntaxError(): DOMException {
    return new DOMException('The token provided must not be empty.', 'SyntaxError');
  }

  function invalidCharacterError(): DOMException {
    return new DOMException('The token provided contains whitespace.', 'InvalidCharacterError');
  }

  function token(argument: unknown): string {
    var value = String(argument);
    if (isEmpty(value)) {
      throw syntaxError();
    }
    if (hasWhitespace(value)) {
      throw invalidCharacterError();
    }
    return value;
  }

  // `replace` validates both tokens, and every empty token reports before any
  // token with whitespace.
  function tokenPair(first: unknown, second: unknown): [string, string] {
    var left = String(first);
    var right = String(second);
    if (isEmpty(left) || isEmpty(right)) {
      throw syntaxError();
    }
    if (hasWhitespace(left) || hasWhitespace(right)) {
      throw invalidCharacterError();
    }
    return [left, right];
  }

  function toUnsignedLong(value: unknown): number {
    var number = Number(value);
    if (!isFinite(number) || number === 0) {
      return 0;
    }
    number = Math.trunc(number) % 4294967296;
    return number < 0 ? number + 4294967296 : number;
  }

  function isIndex(key: PropertyKey): boolean {
    if (typeof key !== 'string') {
      return false;
    }
    if (key === '' || String(toUnsignedLong(key)) !== key) {
      return false;
    }
    return Number(key) < INDEX_LIMIT;
  }

  function item(this: object, index: unknown): string | null {
    var tokens = tokensOf(requireList(this));
    var position = toUnsignedLong(index);
    return position < tokens.length ? tokens[position]! : null;
  }

  // `contains` does not validate the token: an empty or spaced token is
  // simply absent from the list.
  function contains(this: object, argument: unknown): boolean {
    var tokens = tokensOf(requireList(this));
    return tokens.indexOf(String(argument)) !== -1;
  }

  function add(this: object) {
    var state = requireList(this);
    var wanted: string[] = [];
    var i;
    for (i = 0; i < arguments.length; i++) {
      wanted.push(token(arguments[i]));
    }
    var next = tokensOf(state);
    for (i = 0; i < wanted.length; i++) {
      if (next.indexOf(wanted[i]!) === -1) {
        next.push(wanted[i]!);
      }
    }
    update(state, next);
  }

  function remove(this: object) {
    var state = requireList(this);
    var unwanted: string[] = [];
    var i;
    for (i = 0; i < arguments.length; i++) {
      unwanted.push(token(arguments[i]));
    }
    var next = tokensOf(state).filter(function (value) {
      return unwanted.indexOf(value) === -1;
    });
    update(state, next);
  }

  function toggle(this: object, argument: unknown, force?: unknown): boolean {
    var state = requireList(this);
    var value = token(argument);
    var tokens = tokensOf(state);
    var present = tokens.indexOf(value) !== -1;
    var wanted = force === undefined ? !present : Boolean(force);
    if (wanted === present) {
      return present;
    }
    var next = tokens.slice();
    if (wanted) {
      next.push(value);
    } else {
      next.splice(next.indexOf(value), 1);
    }
    update(state, next);
    return wanted;
  }

  function replace(this: object, argument: unknown, replacement: unknown): boolean {
    var state = requireList(this);
    var pair = tokenPair(argument, replacement);
    var value = pair[0];
    var other = pair[1];
    var tokens = tokensOf(state);
    var position = tokens.indexOf(value);
    if (position === -1) {
      return false;
    }
    // The token takes the place of `token` in the ordered set, and the set
    // keeps the first occurrence of each name.
    var next: string[] = [];
    for (var i = 0; i < tokens.length; i++) {
      var candidate = tokens[i] === value ? other : tokens[i]!;
      if (next.indexOf(candidate) === -1) {
        next.push(candidate);
      }
    }
    update(state, next);
    return true;
  }

  var HTML_LINK_TYPES = [
    'alternate',
    'author',
    'canonical',
    'dns-prefetch',
    'help',
    'icon',
    'license',
    'manifest',
    'modulepreload',
    'next',
    'pingback',
    'preconnect',
    'prefetch',
    'preload',
    'prerender',
    'search',
    'stylesheet',
  ];

  // The Web Monetization specification adds `monetization` to the link types
  // of `<link>`. `<a>`, `<area>` and `<form>` keep their own sets.
  var LINK_REL_TYPES = HTML_LINK_TYPES.concat(['monetization']);
  var FORM_LINK_TYPES = ['noreferrer', 'noopener', 'opener'];

  var FOCUSGROUP_TOKENS = [
    'toolbar',
    'tablist',
    'radiogroup',
    'listbox',
    'menu',
    'menubar',
    'wrap',
    'nowrap',
    'inline',
    'block',
    'nomemory',
    'none',
    'feed',
    'grid',
    'itemcontrols',
    'noitemcontrols',
    'manual',
    'rowwrap',
    'colwrap',
    'flow',
    'rowflow',
    'colflow',
  ];

  var SANDBOX_TOKENS: string[] = [
    'allow-downloads',
    'allow-forms',
    'allow-modals',
    'allow-orientation-lock',
    'allow-pointer-lock',
    'allow-popups',
    'allow-popups-to-escape-sandbox',
    'allow-presentation',
    'allow-same-origin',
    'allow-scripts',
    'allow-storage-access-by-user-activation',
    'allow-top-navigation',
    'allow-top-navigation-by-user-activation',
    'allow-top-navigation-to-custom-protocols',
  ];

  function supports(this: object, argument: unknown): boolean {
    var state = requireList(this);
    var element = state.element;
    var value = String(argument).toLowerCase();
    if (
      state.attribute === 'rel' &&
      element &&
      element.namespaceURI === 'http://www.w3.org/1999/xhtml' &&
      (element.localName === 'link' ||
        element.localName === 'a' ||
        element.localName === 'area' ||
        element.localName === 'form')
    ) {
      if (element.localName === 'link') {
        return LINK_REL_TYPES.indexOf(value) !== -1;
      }
      if (element.localName === 'form') {
        return FORM_LINK_TYPES.indexOf(value) !== -1;
      }
      return (
        value === 'noreferrer' ||
        value === 'noopener' ||
        value === 'opener' ||
        HTML_LINK_TYPES.indexOf(value) !== -1
      );
    }
    if (
      state.attribute === 'rel' &&
      element &&
      (element.namespaceURI === 'http://www.w3.org/2000/svg' ||
        element.namespaceURI === 'http://www.w3.org/1998/Math/MathML') &&
      element.localName === 'a'
    ) {
      return value === 'noreferrer' || value === 'noopener' || value === 'opener';
    }
    if (state.attribute === 'blocking') {
      return value === 'render';
    }
    if (state.attribute === 'focusgroup') {
      return FOCUSGROUP_TOKENS.indexOf(value) !== -1;
    }
    if (state.attribute === 'sandbox') {
      return SANDBOX_TOKENS.indexOf(value) !== -1;
    }
    throw new TypeError('No supported tokens.');
  }

  var methods: Record<string, unknown> = {
    item: item,
    contains: contains,
    add: add,
    remove: remove,
    toggle: toggle,
    replace: replace,
    supports: supports,
    toString: function (this: object) {
      return attribute(requireList(this));
    },
  };
  Object.keys(methods).forEach(function (name: string) {
    Object.defineProperty(DOMTokenList.prototype, name, {
      value: methods[name],
      writable: true,
      configurable: true,
    });
  });

  // An iterable interface takes `entries`, `forEach`, `keys`, `values` and
  // `@@iterator` from `Array.prototype`; the proxy supplies the indices.
  var ITERABLE: string[] = ['entries', 'forEach', 'keys', 'values'];
  ITERABLE.forEach(function (name: string) {
    Object.defineProperty(DOMTokenList.prototype, name, {
      value: (Array.prototype as unknown as Record<string, unknown>)[name],
      writable: true,
      configurable: true,
    });
  });
  Object.defineProperty(DOMTokenList.prototype, Symbol.iterator, {
    value:
      typeof Array.prototype.values === 'function'
        ? Array.prototype.values
        : Array.prototype[Symbol.iterator],
    writable: true,
    configurable: true,
  });
  Object.defineProperty(DOMTokenList.prototype, 'length', {
    get: function (this: object): number {
      return tokensOf(requireList(this)).length;
    },
    configurable: true,
  });
  Object.defineProperty(DOMTokenList.prototype, 'value', {
    get: function (this: object): string {
      return attribute(requireList(this));
    },
    set: function (this: object, given: unknown) {
      var state = requireList(this);
      state.element.setAttribute(state.attribute, String(given));
    },
    configurable: true,
  });

  function createList(element: TokenElement, name: string): object {
    var target = Object.create(DOMTokenList.prototype);
    function live(): string[] {
      return tokensOf(STATE.get(list)!);
    }
    var list: object = new Proxy(target, {
      get: function (self: object, key: PropertyKey, receiver: unknown) {
        if (isIndex(key)) {
          var tokens = live();
          return Number(key) < tokens.length ? tokens[Number(key)] : undefined;
        }
        return Reflect.get(self, key, receiver);
      },
      has: function (self: object, key: PropertyKey) {
        if (isIndex(key)) {
          return Number(key) < live().length;
        }
        return Reflect.has(self, key);
      },
      set: function (self: object, key: PropertyKey, value: unknown, receiver: unknown) {
        // No indexed setter: an index write fails, which throws in strict mode.
        if (isIndex(key)) {
          return false;
        }
        return Reflect.set(self, key, value, receiver);
      },
      defineProperty: function (self: object, key: PropertyKey, descriptor: PropertyDescriptor) {
        if (isIndex(key)) {
          return false;
        }
        return Reflect.defineProperty(self, key, descriptor);
      },
      deleteProperty: function (self: object, key: PropertyKey) {
        if (isIndex(key) && Number(key) < live().length) {
          return false;
        }
        return Reflect.deleteProperty(self, key);
      },
      ownKeys: function (self: object) {
        var keys: (string | symbol)[] = [];
        var tokens = live();
        for (var i = 0; i < tokens.length; i++) {
          keys.push(String(i));
        }
        return keys.concat(Reflect.ownKeys(self));
      },
      getOwnPropertyDescriptor: function (self: object, key: PropertyKey) {
        if (isIndex(key)) {
          var tokens = live();
          if (Number(key) < tokens.length) {
            return {
              value: tokens[Number(key)],
              writable: false,
              enumerable: true,
              configurable: true,
            };
          }
          return undefined;
        }
        var descriptor = Reflect.getOwnPropertyDescriptor(self, key);
        if (descriptor !== undefined) {
          descriptor.configurable = true;
        }
        return descriptor;
      },
    });
    STATE.set(list, { element: element, attribute: name });
    return list;
  }

  // The list of one element and one attribute, made on the first read and kept
  // live afterwards.
  function listOf(element: TokenElement, attribute: string): object {
    var lists = LISTS.get(element);
    if (lists === undefined) {
      lists = Object.create(null) as Record<string, object>;
      LISTS.set(element, lists);
    }
    var list = lists[attribute];
    if (list === undefined) {
      list = createList(element, attribute);
      lists[attribute] = list;
    }
    return list;
  }

  function defineTokenList(
    name: string,
    attribute: string,
    supported: (element: TokenElement) => boolean,
    reflect?: boolean,
    interfaces?: string[],
  ) {
    var descriptor = {
      get: function (this: TokenElement) {
        // The getter is on `Element.prototype` and on the interface
        // prototypes, so an element that the interface does not cover reads
        // `undefined` and not a list.
        if (!supported(this)) {
          return undefined;
        }
        return listOf(this, attribute);
      },
      // An assignment is ignored, so a strict-mode write does not throw,
      // unless the attribute forwards its value to the content attribute.
      set: function (this: TokenElement, value: unknown) {
        if (reflect === true && supported(this) && typeof this.setAttribute === 'function') {
          this.setAttribute(attribute, String(value));
        }
      },
      enumerable: true,
      configurable: true,
    };
    Object.defineProperty(
      (zipHost.__zipPrototypes as unknown as { element: object }).element,
      name,
      descriptor,
    );
    var names = interfaces || [];
    if (names.length > 0) {
      TOKEN_INTERFACES.push({ name: name, interfaces: names, descriptor: descriptor });
      defineTokenInterfaces();
    }
  }

  // The interface constructors are installed after this module, so the mixin
  // accessors that WebIDL puts on an interface prototype wait for the hook
  // that the interfaces module calls once its globals exist.
  var TOKEN_INTERFACES: Array<{
    name: string;
    interfaces: string[];
    descriptor: PropertyDescriptor;
  }> = [];
  function defineTokenInterfaces(): void {
    for (var entry = 0; entry < TOKEN_INTERFACES.length; entry += 1) {
      var record = TOKEN_INTERFACES[entry]!;
      for (var index = 0; index < record.interfaces.length; index += 1) {
        var interfaceName = record.interfaces[index]!;
        var constructor = (globalThis as unknown as Record<string, { prototype?: object }>)[
          interfaceName
        ];
        if (
          constructor &&
          constructor.prototype &&
          !Object.prototype.hasOwnProperty.call(constructor.prototype, record.name)
        ) {
          Object.defineProperty(constructor.prototype, record.name, record.descriptor);
        }
      }
    }
  }
  (
    zipHost as unknown as { __zipDefineTokenInterfaceAccessors?: () => void }
  ).__zipDefineTokenInterfaceAccessors = defineTokenInterfaces;

  var HTML = 'http://www.w3.org/1999/xhtml';
  var SVG = 'http://www.w3.org/2000/svg';
  var MATHML = 'http://www.w3.org/1998/Math/MathML';
  function isOneOf(element: TokenElement, names: string[]): boolean {
    return names.indexOf(element.localName) !== -1;
  }

  // `classList` is on every element, in every namespace.
  defineTokenList('classList', 'class', function () {
    return true;
  });
  // `relList` follows the link elements of HTML, `form` (HTML defines `rel`
  // and `relList` on HTMLFormElement), and `a` in SVG and MathML, as the HTML
  // and SVG standards split it.
  defineTokenList(
    'relList',
    'rel',
    function (element: TokenElement) {
      if (
        isOneOf(element, ['a']) &&
        (element.namespaceURI === SVG || element.namespaceURI === MATHML)
      ) {
        return true;
      }
      return element.namespaceURI === HTML && isOneOf(element, ['a', 'area', 'link', 'form']);
    },
    true,
    [
      'HTMLAnchorElement',
      'HTMLAreaElement',
      'HTMLLinkElement',
      'HTMLFormElement',
      'SVGAElement',
      'MathMLAnchorElement',
    ],
  );
  defineTokenList(
    'htmlFor',
    'for',
    function (element: TokenElement) {
      return element.namespaceURI === HTML && isOneOf(element, ['output']);
    },
    true,
  );
  defineTokenList(
    'sandbox',
    'sandbox',
    function (element: TokenElement) {
      return element.namespaceURI === HTML && isOneOf(element, ['iframe']);
    },
    true,
  );
  defineTokenList('sizes', 'sizes', function (element: TokenElement) {
    return element.namespaceURI === HTML && isOneOf(element, ['link']);
  });
  defineTokenList(
    'blocking',
    'blocking',
    function (element: TokenElement) {
      return element.namespaceURI === HTML && isOneOf(element, ['link', 'script', 'style']);
    },
    true,
    ['HTMLLinkElement', 'HTMLScriptElement', 'HTMLStyleElement'],
  );
  // `focusGroup` is on the HTMLOrSVGOrMathMLElement mixin, so every element.
  defineTokenList(
    'focusGroup',
    'focusgroup',
    function () {
      return true;
    },
    true,
  );
  // The interface object is a global of its own, though a page reaches a list
  // through `classList`.
  (globalThis as unknown as { DOMTokenList: unknown }).DOMTokenList = DOMTokenList;
  (
    zipHost as unknown as {
      __zipTokenListFor: (element: TokenElement, attribute: string) => object;
    }
  ).__zipTokenListFor = function (element: TokenElement, attribute: string) {
    return listOf(element, attribute);
  };
})();
