import { host as zipHost } from 'zip:host';
import { imageNaturalSize } from '../../../../shared/image-natural-size';
import type { ReflectSpec, ReflectElement } from './tables';
import {
  ARIA,
  TABLE,
  attrRemove,
  writeReflected,
  getAttr,
  XHTML,
  MAX_INT,
  MIN_INT,
  COMMON,
  asciiLower,
  parseInteger,
  parseNonnegative,
  parseFloating,
  toLong,
  toUnsignedLong,
  documentBase,
  documentUrl,
  resolveValue,
  enumValue,
} from './tables';

(function () {
  'use strict';

  if ((zipHost.__zipReflectInstalled as unknown) === true) {
    return;
  }
  (zipHost as unknown as { __zipReflectInstalled: boolean }).__zipReflectInstalled = true;

  var PREVIOUS: Record<string, PropertyDescriptor | null> = {};
  // A nonce lives in an internal slot: the IDL setter never writes the
  // content attribute, so the attribute keeps the value of the markup.
  var NONCE: WeakMap<object, string | undefined> = new WeakMap();

  function nonceRead(element: ReflectElement): string | null | undefined {
    if (NONCE.has(element)) return NONCE.get(element);
    var raw = getAttr(element, 'nonce');
    return raw === null ? '' : String(raw);
  }

  (zipHost as unknown as { __zipHideNonceElement: unknown }).__zipHideNonceElement = function (
    element: ReflectElement | null | undefined,
  ) {
    if (element === null || typeof element !== 'object' || element.nodeType !== 1) return;
    var doc = element.ownerDocument;
    if (!doc || doc.__zipCSPHasHeaderPolicy !== true) return;
    var raw = getAttr(element, 'nonce');
    if (raw === null) return;
    if (String(raw) === '' && NONCE.has(element)) return;
    var value = String(raw);
    writeReflected(element, 'nonce', '');
    NONCE.set(element, value);
  };

  (zipHost as unknown as { __zipSyncNonceFromAttribute: unknown }).__zipSyncNonceFromAttribute =
    function (element: ReflectElement | null | undefined) {
      if (element === null || typeof element !== 'object' || element.nodeType !== 1) return;
      var raw = getAttr(element, 'nonce');
      NONCE.set(element, raw === null ? '' : String(raw));
    };

  (zipHost as unknown as { __zipCopyNonce: unknown }).__zipCopyNonce = function (
    source: unknown,
    copy: unknown,
  ) {
    if (
      source !== null &&
      typeof source === 'object' &&
      copy !== null &&
      typeof copy === 'object' &&
      NONCE.has(source)
    ) {
      NONCE.set(copy, NONCE.get(source));
    }
  };
  // A nullable enumerated attribute that the page set to null or undefined
  // answers null, even when its missing value default is a keyword.
  var ENUM_NULL: WeakMap<object, Set<string>> = new WeakMap();

  function nullMarked(element: ReflectElement, name: string): boolean {
    var marked = ENUM_NULL.get(element);
    return marked !== undefined && marked.has(name);
  }

  function markNull(element: ReflectElement, name: string): void {
    var marked = ENUM_NULL.get(element);
    if (marked === undefined) {
      marked = new Set<string>();
      ENUM_NULL.set(element, marked);
    }
    marked.add(name);
  }

  function clearNull(element: ReflectElement, name: string): void {
    var marked = ENUM_NULL.get(element);
    if (marked !== undefined) marked.delete(name);
  }

  // An HTML content attribute name is lowercase.
  function contentName(name: string, spec: ReflectSpec): string {
    return (spec.a !== undefined ? spec.a : name).toLowerCase();
  }

  function reflectRead(element: ReflectElement, name: string, spec: ReflectSpec | string): unknown {
    if (typeof spec === 'string') spec = { t: spec };
    if (name === 'nonce' && NONCE.has(element)) {
      return NONCE.get(element);
    }
    if (spec.c === 1) {
      var previous = PREVIOUS[name];
      if (previous !== null && previous !== undefined && typeof previous.get === 'function') {
        var custom = previous.get.call(element);
        if (custom !== undefined) return custom;
      }
    }
    var kind = spec.t;
    var attr = contentName(name, spec);
    // `hidden` keeps `until-found`: the boolean rule would drop it.
    if (name === 'hidden') {
      var hidden = getAttr(element, 'hidden');
      if (hidden !== null && asciiLower(String(hidden)) === 'until-found') {
        return 'until-found';
      }
    }
    var raw = getAttr(element, attr);
    if (kind === 's' || kind === 's0') {
      return raw === null ? '' : String(raw);
    }
    if (kind === 'S') {
      return raw === null ? null : String(raw);
    }
    if (kind === 'u') {
      if (raw === null || (spec.fb === 1 && String(raw) === '')) {
        return spec.fb === 1 ? documentUrl(element) : '';
      }
      return resolveValue(element, String(raw));
    }
    if (kind === 'b') {
      return raw !== null;
    }
    if (kind === 'e') {
      if (raw === null) {
        if (spec.q === 1 && nullMarked(element, name)) return null;
        var fallback = spec.d !== undefined ? spec.d : '';
        if (fallback === null) return null;
        if (typeof fallback === 'object') {
          return spec.k!.length > 0 ? spec.k![spec.k!.length - 1] : '';
        }
        if (
          typeof fallback === 'string' &&
          spec.nc !== undefined &&
          spec.nc !== null &&
          spec.nc[fallback] !== undefined
        ) {
          return spec.nc[fallback];
        }
        return fallback;
      }
      clearNull(element, name);
      return enumValue(spec, String(raw));
    }
    if (kind === 'i') {
      var parsed = raw === null ? null : parseInteger(raw);
      if (name === 'loop' && element.localName === 'marquee') {
        if (parsed === null || parsed > MAX_INT || parsed < 1) return -1;
        return parsed;
      }
      if (parsed === null || parsed > MAX_INT || parsed < MIN_INT) {
        return spec.d !== undefined ? spec.d : 0;
      }
      return parsed;
    }
    if (kind === 'I') {
      var parsed = raw === null ? null : parseNonnegative(raw);
      if (parsed === null || parsed > MAX_INT || parsed < MIN_INT) {
        return spec.d !== undefined ? spec.d : -1;
      }
      return parsed;
    }
    if (kind === 'n') {
      var parsed = raw === null ? null : parseNonnegative(raw);
      if (parsed === null || parsed > MAX_INT) {
        // An `img` with no width or height attribute reports its natural size.
        if (
          raw === null &&
          element.localName === 'img' &&
          (name === 'width' || name === 'height')
        ) {
          var natural = imageNaturalSize(element);
          // The reader belongs to the lazy canvas domain: load it on first use.
          if (natural === null) {
            var trigger = (zipHost as unknown as { __zipCanvasLazy?: () => void }).__zipCanvasLazy;
            if (typeof trigger === 'function') {
              trigger();
              natural = imageNaturalSize(element);
            }
          }
          if (natural !== null) return Math.round(natural[name]);
        }
        return spec.d !== undefined ? spec.d : 0;
      }
      return parsed;
    }
    if (kind === 'N') {
      var parsed = raw === null ? null : parseNonnegative(raw);
      if (parsed === null || parsed < 1 || parsed > MAX_INT) {
        return spec.d !== undefined ? spec.d : 1;
      }
      return parsed;
    }
    if (kind === 'F') {
      var parsed = raw === null ? null : parseNonnegative(raw);
      var fallback = spec.d !== undefined ? spec.d : 1;
      if (parsed === null || parsed < 1 || parsed > MAX_INT) return fallback;
      return parsed;
    }
    if (kind === 'c') {
      var parsed = raw === null ? null : parseNonnegative(raw);
      if (parsed === null) return spec.d !== undefined ? spec.d : spec.lo;
      if (parsed < spec.lo!) return spec.lo;
      if (parsed > spec.hi!) return spec.hi;
      return parsed;
    }
    if (kind === 'd') {
      var parsed = raw === null ? null : parseFloating(raw);
      if (parsed === null) return spec.d !== undefined ? spec.d : 0;
      return parsed;
    }
    if (kind === 'p') {
      var parsed = raw === null ? null : parseFloating(raw);
      var fallback = spec.d !== undefined ? spec.d : 0;
      if (parsed === null || parsed <= 0) return fallback;
      return parsed;
    }
    return undefined;
  }

  function reflectWrite(
    element: ReflectElement,
    name: string,
    spec: ReflectSpec | string,
    value: unknown,
  ): void {
    if (typeof spec === 'string') spec = { t: spec };
    if (name === 'nonce') {
      NONCE.set(element, String(value));
      return;
    }
    var kind = spec.t;
    var attr = contentName(name, spec);
    if (name === 'hidden' && typeof value === 'string' && asciiLower(value) === 'until-found') {
      writeReflected(element, 'hidden', 'until-found');
      return;
    }
    if (kind === 's' || kind === 's0') {
      var text;
      if (value === null) text = kind === 's0' ? '' : 'null';
      else text = String(value);
      writeReflected(element, attr, text);
      return;
    }
    if (kind === 'S') {
      if (value === null || value === undefined) {
        attrRemove(element, attr, false);
        return;
      }
      writeReflected(element, attr, String(value));
      return;
    }
    if (kind === 'u') {
      writeReflected(element, attr, String(value));
      if (
        element.localName === 'img' &&
        attr === 'src' &&
        typeof zipHost.__zipImageSourceChanged === 'function'
      ) {
        (zipHost.__zipImageSourceChanged as unknown as (el: ReflectElement) => void)(element);
      }
      return;
    }
    if (kind === 'b') {
      if (value) writeReflected(element, attr, '');
      else attrRemove(element, attr, false);
      return;
    }
    if (kind === 'e') {
      if (spec.q === 1 && (value === null || value === undefined)) {
        attrRemove(element, attr, false);
        markNull(element, name);
        return;
      }
      clearNull(element, name);
      writeReflected(element, attr, String(value));
      return;
    }
    if (kind === 'i') {
      var integer = toLong(value);
      if (name === 'loop' && element.localName === 'marquee' && integer < 1) integer = -1;
      writeReflected(element, attr, String(integer));
      return;
    }
    if (kind === 'I') {
      var number = toLong(value);
      if (number < 0) throw new DOMException('The value is negative.', 'IndexSizeError');
      writeReflected(element, attr, String(number));
      return;
    }
    if (kind === 'n') {
      var number = toUnsignedLong(value);
      if (number > MAX_INT) number = (spec.d !== undefined ? spec.d : 0) as number;
      writeReflected(element, attr, String(number));
      return;
    }
    if (kind === 'N') {
      var number = toUnsignedLong(value);
      if (number === 0) throw new DOMException('The value is zero.', 'IndexSizeError');
      if (number > MAX_INT) number = (spec.d !== undefined ? spec.d : 1) as number;
      writeReflected(element, attr, String(number));
      return;
    }
    if (kind === 'F') {
      var fallback: number = spec.d !== undefined ? (spec.d as number) : 1;
      var number = toUnsignedLong(value);
      if (number < 1 || number > MAX_INT) number = fallback;
      writeReflected(element, attr, String(number));
      return;
    }
    if (kind === 'c') {
      var number = toUnsignedLong(value);
      if (number > MAX_INT) number = (spec.d !== undefined ? spec.d : spec.lo) as number;
      writeReflected(element, attr, String(number));
      return;
    }
    if (kind === 'd' || kind === 'p') {
      var number = Number(value);
      if (kind === 'p' && !(number > 0)) return;
      if (!isFinite(number)) return;
      writeReflected(element, attr, String(number));
      return;
    }
  }

  var MATHML = 'http://www.w3.org/1998/Math/MathML';
  function entryFor(element: ReflectElement, name: string): ReflectSpec | string | undefined {
    if (element === null || typeof element !== 'object') return undefined;
    if (element.nodeType !== 1) return undefined;
    if (element.namespaceURI === MATHML) {
      if (element.localName === 'a') return TABLE['a']![name];
      if (name === 'autofocus') return COMMON['autofocus'];
      if (ARIA[name] !== undefined) return ARIA[name];
      return undefined;
    }
    if (element.namespaceURI !== XHTML) {
      if (ARIA[name] !== undefined) return ARIA[name];
      return undefined;
    }
    var tag = element.localName;
    if (typeof tag !== 'string') return undefined;
    var row = TABLE[tag];
    if (row === undefined) return COMMON[name];
    return row[name];
  }

  var NAMES: Record<string, boolean> = Object.create(null);
  for (var tagName in TABLE) {
    var entries = TABLE[tagName]!;
    for (var key in entries) {
      NAMES[key] = true;
    }
  }

  function installAccessor(prototype: object, name: string): void {
    var old = Object.getOwnPropertyDescriptor(prototype, name);
    PREVIOUS[name] = old === undefined ? null : old;
    var descriptor = {
      configurable: true,
      enumerable: ARIA[name] !== undefined || (old !== undefined && old.enumerable === true),
      get: function (this: ReflectElement) {
        if (this === null || typeof this !== 'object' || this.nodeType !== 1) {
          if (NAMES[name] === true) throw new TypeError('Illegal invocation');
          return undefined;
        }
        if (
          name === 'type' &&
          old !== undefined &&
          typeof old.get === 'function' &&
          (this.localName === 'input' || this.localName === 'button')
        ) {
          return old.get.call(this);
        }
        var spec = entryFor(this, name);
        if (spec !== undefined) return reflectRead(this, name, spec);
        if (old !== undefined && typeof old.get === 'function') return old.get.call(this);
        return undefined;
      },
      set: function (this: ReflectElement, value: unknown) {
        if (this === null || typeof this !== 'object' || this.nodeType !== 1) {
          if (NAMES[name] === true) throw new TypeError('Illegal invocation');
          return;
        }
        if (
          name === 'type' &&
          old !== undefined &&
          typeof old.set === 'function' &&
          (this.localName === 'input' || this.localName === 'button')
        ) {
          old.set.call(this, value);
          return;
        }
        var spec = entryFor(this, name);
        if (spec !== undefined) {
          reflectWrite(this, name, spec, value);
          return;
        }
        if (old !== undefined && typeof old.set === 'function') {
          old.set.call(this, value);
          return;
        }
        // The attribute is not reflected for this element, so an ordinary
        // assignment creates an own data property, as it does when no
        // accessor exists (an `h7` keeps its own `align`, for example).
        if (this !== null && typeof this === 'object') {
          try {
            Object.defineProperty(this, name, {
              value: value,
              writable: true,
              enumerable: true,
              configurable: true,
            });
          } catch (error) {}
        }
      },
    };
    try {
      Object.defineProperty(descriptor.get, 'name', { value: 'get ' + name, configurable: true });
      Object.defineProperty(descriptor.set, 'name', { value: 'set ' + name, configurable: true });
    } catch (error) {}
    Object.defineProperty(prototype, name, descriptor);
  }

  // `media` reflects only on `link`, `meta`, `source` and `style`. Installing
  // it on `Element.prototype` would make `'media' in document.createElement('a')`
  // true, so the accessor sits on the interfaces that own it.
  for (var name in NAMES) {
    if (name === 'media' || name === 'text' || name === 'nonce') continue;
    installAccessor(Element.prototype, name);
  }
  // `nonce` is on every element in the HTML, SVG and MathML namespaces, not
  // only on the tags whose reflection table names it.
  Object.defineProperty(Element.prototype, 'nonce', {
    configurable: true,
    enumerable: true,
    get: function (this: ReflectElement) {
      if (this === null || typeof this !== 'object' || this.nodeType !== 1) {
        throw new TypeError('Illegal invocation');
      }
      return nonceRead(this);
    },
    set: function (this: ReflectElement, value: unknown) {
      if (this === null || typeof this !== 'object' || this.nodeType !== 1) {
        throw new TypeError('Illegal invocation');
      }
      NONCE.set(this, String(value));
    },
  });
  if (typeof globalThis.HTMLIFrameElement === 'function') {
    installAccessor(globalThis.HTMLIFrameElement.prototype, 'csp');
    var cspDescriptor = Object.getOwnPropertyDescriptor(
      globalThis.HTMLIFrameElement.prototype,
      'csp',
    );
    if (cspDescriptor !== undefined) {
      cspDescriptor.enumerable = true;
      if (typeof cspDescriptor.get === 'function') {
        Object.defineProperty(cspDescriptor.get, 'name', {
          value: 'get csp',
          configurable: true,
        });
      }
      if (typeof cspDescriptor.set === 'function') {
        Object.defineProperty(cspDescriptor.set, 'name', {
          value: 'set csp',
          configurable: true,
        });
      }
      Object.defineProperty(globalThis.HTMLIFrameElement.prototype, 'csp', cspDescriptor);
    }
    // `privateToken` is a `[SecureContext]` string attribute that reflects the
    // `privatetoken` content attribute. It keeps no state and starts nothing.
    if ((globalThis as unknown as { isSecureContext?: unknown }).isSecureContext === true) {
      Object.defineProperty(globalThis.HTMLIFrameElement.prototype, 'privateToken', {
        enumerable: true,
        configurable: true,
        get: function (this: ReflectElement) {
          if (this === null || typeof this !== 'object' || this.nodeType !== 1) {
            throw new TypeError('Illegal invocation');
          }
          var raw = getAttr(this, 'privatetoken');
          return raw === null ? '' : String(raw);
        },
        set: function (this: ReflectElement, value: unknown) {
          if (this === null || typeof this !== 'object' || this.nodeType !== 1) {
            throw new TypeError('Illegal invocation');
          }
          writeReflected(this, 'privatetoken', String(value));
        },
      });
    }
  }
  if (typeof globalThis.HTMLBodyElement === 'function') {
    installAccessor(globalThis.HTMLBodyElement.prototype, 'text');
  }
  ['HTMLSourceElement', 'HTMLLinkElement', 'HTMLMetaElement', 'HTMLStyleElement'].forEach(function (
    interfaceName: string,
  ) {
    var constructor = (globalThis as unknown as Record<string, unknown>)[interfaceName];
    if (typeof constructor === 'function') {
      installAccessor((constructor as { prototype: object }).prototype, 'media');
    }
  });

  // ----- `translate`: a boolean that reads the attribute and inherits -----

  // The translation mode of an element: its own `translate` attribute when it
  // names `yes` or `no`, otherwise the mode of its parent element; a node
  // that is not an element ends the walk and gives translate-enabled. A
  // shadow root, a fragment and a document are not elements, so the walk
  // stops there and does not cross to the host.
  function translationMode(element: ReflectElement): boolean {
    var node: ReflectElement | null | undefined = element;
    for (var depth = 0; depth < 64 && node !== null && node !== undefined; depth++) {
      if (node.nodeType !== 1) break;
      var raw: string | null | undefined =
        typeof node.getAttribute === 'function' ? node.getAttribute('translate') : null;
      if (raw !== null && raw !== undefined) {
        var value = asciiLower(String(raw));
        // The empty string maps to the `yes` state, as the standard says.
        if (value === 'yes' || value === '') return true;
        if (value === 'no') return false;
      }
      node = node.parentNode;
    }
    return true;
  }

  Object.defineProperty(Element.prototype, 'translate', {
    configurable: true,
    enumerable: true,
    get: function (this: Element) {
      if (this === null || typeof this !== 'object' || this.nodeType !== 1) return undefined;
      if (this.namespaceURI !== XHTML) return undefined;
      return translationMode(this);
    },
    set: function (this: Element, value: unknown) {
      if (this === null || typeof this !== 'object' || this.nodeType !== 1) return;
      if (this.namespaceURI !== XHTML) return;
      writeReflected(this, 'translate', value ? 'yes' : 'no');
    },
  });

  // ----- URL parts of a link -----

  var LINKS: Record<string, boolean> = { a: true, area: true };

  function isLink(element: ReflectElement | Element | null | undefined): boolean {
    return (
      element !== null &&
      element !== undefined &&
      typeof element === 'object' &&
      element.nodeType === 1 &&
      element.namespaceURI === XHTML &&
      LINKS[String(element.localName)] === true
    );
  }

  function linkURL(element: ReflectElement): URL | null {
    var raw = getAttr(element, 'href');
    if (raw === null) return null;
    try {
      if (typeof URL === 'function') return new URL(String(raw), documentBase(element));
    } catch (error) {}
    return null;
  }

  var PARTS = [
    'protocol',
    'username',
    'password',
    'host',
    'hostname',
    'port',
    'pathname',
    'search',
    'hash',
  ];
  PARTS.forEach(function (part: string) {
    var old = Object.getOwnPropertyDescriptor(Element.prototype, part);
    Object.defineProperty(Element.prototype, part, {
      configurable: true,
      get: function (this: Element) {
        if (isLink(this)) {
          var url = linkURL(this);
          if (url === null) return part === 'protocol' ? ':' : '';
          return String((url as unknown as Record<string, string>)[part]);
        }
        if (old !== undefined && typeof old.get === 'function') return old.get.call(this);
        return undefined;
      },
      set: function (this: Element, value: string) {
        if (isLink(this)) {
          var url = linkURL(this);
          if (url === null) return;
          try {
            var next = new URL(String(getAttr(this, 'href')), documentBase(this));
            (next as unknown as Record<string, string>)[part] = String(value);
            writeReflected(this, 'href', next.href);
          } catch (error) {}
          return;
        }
        if (old !== undefined && typeof old.set === 'function') old.set.call(this, value);
      },
    });
  });
  Object.defineProperty(Element.prototype, 'origin', {
    configurable: true,
    get: function (this: Element) {
      if (!isLink(this)) return undefined;
      var url = linkURL(this);
      return url === null ? '' : String(url.origin);
    },
  });

  // ----- The reflected properties of a document -----

  (zipHost as unknown as { __zipReflectDocument: unknown }).__zipReflectDocument = function (
    document: (Document & { __zipReflectDocument?: boolean }) | null | undefined,
  ) {
    if (document === null || typeof document !== 'object') return;
    if (document.__zipReflectDocument === true) return;
    Object.defineProperty(document!, '__zipReflectDocument', { value: true });
    function onRoot(idlName: string, attribute: string, spec: ReflectSpec | string): void {
      Object.defineProperty(document!, idlName, {
        configurable: true,
        enumerable: false,
        get: function () {
          var element = document!.documentElement;
          if (element === null || element === undefined) return '';
          return reflectRead(element, attribute, spec);
        },
        set: function (value: unknown) {
          var element = document!.documentElement;
          if (element === null || element === undefined) return;
          reflectWrite(element, attribute, spec, value);
        },
      });
    }
    function onBody(idlName: string, attribute: string): void {
      var spec = { t: 's0', a: attribute };
      Object.defineProperty(document!, idlName, {
        configurable: true,
        enumerable: false,
        get: function () {
          var body = document!.body;
          if (body === null || body === undefined) return '';
          if (String(body.localName).toLowerCase() !== 'body') return '';
          return reflectRead(body, attribute, spec);
        },
        set: function (value: unknown) {
          var body = document!.body;
          if (body === null || body === undefined) return;
          if (String(body.localName).toLowerCase() !== 'body') return;
          reflectWrite(body, attribute, spec, value);
        },
      });
    }
    onRoot('dir', 'dir', { t: 'e', k: ['ltr', 'rtl', 'auto'] });
    onBody('fgColor', 'text');
    onBody('linkColor', 'link');
    onBody('vlinkColor', 'vlink');
    onBody('alinkColor', 'alink');
    onBody('bgColor', 'bgcolor');
  };
})();
