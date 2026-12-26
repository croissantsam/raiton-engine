// `DOMStringMap` and `Element.dataset`.
//
// The map is a platform object over the `data-*` attributes, so every read
// walks the element's attributes and the map stays live. The named properties
// live in a V8 named property handler: a JavaScript `Proxy` cannot ignore the
// `configurable` flag of a data define, which WebIDL asks of a named property
// setter.
//
// The name conversion follows the HTML standard: an attribute name loses its
// `data-` prefix and each `-` followed by an ASCII lower alpha becomes the
// upper-case letter. Writing a key runs the conversion backwards, and the
// local name it gives must be valid.
import { host as zipHost } from 'zip:host';

(function () {
  'use strict';

  interface DatasetHost {
    __zipAttributeList?: (element: unknown) => unknown;
    __zipIsValidAttributeName?: (name: string) => boolean;
    __zipAttributeSet?: (element: unknown, name: string, value: string) => void;
    __zipAttributeRemove?: (element: unknown, name: string, prefix: boolean) => void;
    __zipCreateDataset?: () => object;
    __zipDatasetGet?: (map: unknown, key: string) => unknown;
    __zipDatasetHas?: (map: unknown, key: string) => boolean;
    __zipDatasetKeys?: (map: unknown) => string[];
    __zipDatasetIndexKeys?: (map: unknown) => number[];
    __zipDatasetDescriptor?: (map: unknown, key: string) => unknown;
    __zipDatasetSet?: (map: unknown, key: string, value: unknown) => boolean;
    __zipDatasetDefine?: (map: unknown, key: string, value: unknown) => boolean;
    __zipDatasetDelete?: (map: unknown, key: string) => boolean;
  }

  interface DatasetElement {
    namespaceURI?: unknown;
  }

  var host = zipHost as unknown as DatasetHost;

  var MAPS = new WeakMap<object, object>();
  var ELEMENTS = new WeakMap<object, DatasetElement>();

  function isUpper(character: string): boolean {
    return character >= 'A' && character <= 'Z';
  }

  function isLower(character: string): boolean {
    return character >= 'a' && character <= 'z';
  }

  // Attribute suffix to property name: each "-x" becomes "X".
  function propertyName(suffix: string): string {
    var output = '';
    for (var index = 0; index < suffix.length; index++) {
      var character = suffix[index]!;
      if (character === '-' && index + 1 < suffix.length && isLower(suffix[index + 1]!)) {
        output += suffix[index + 1]!.toUpperCase();
        index++;
      } else {
        output += character;
      }
    }
    return output;
  }

  // Property name to attribute name: each "X" becomes "-x".
  function attributeName(name: string): string {
    var output = '';
    for (var index = 0; index < name.length; index++) {
      var character = name[index]!;
      output += isUpper(character) ? '-' + character.toLowerCase() : character;
    }
    return 'data-' + output;
  }

  function elementOf(target: unknown): DatasetElement {
    var element = ELEMENTS.get(target as object);
    if (element === undefined) {
      throw new TypeError('Illegal invocation');
    }
    return element;
  }

  // The name-value pairs, in attribute order.
  function pairsOf(element: DatasetElement): [string, unknown][] {
    var rows = host.__zipAttributeList?.(element);
    if (rows === null || rows === undefined) {
      throw new TypeError('Illegal invocation');
    }
    var list = rows as unknown[][];
    var pairs: [string, unknown][] = [];
    for (var index = 0; index < list.length; index++) {
      var row = list[index]!;
      var qualified = row[0] as string;
      var prefix = row[2];
      if (prefix !== null || qualified.length < 5 || qualified.slice(0, 5) !== 'data-') {
        continue;
      }
      var suffix = qualified.slice(5);
      var upper = false;
      for (var offset = 0; offset < suffix.length; offset++) {
        if (isUpper(suffix[offset]!)) {
          upper = true;
          break;
        }
      }
      if (upper) {
        continue;
      }
      pairs.push([propertyName(suffix), row[3]]);
    }
    return pairs;
  }

  function valueOfName(element: DatasetElement, name: string): unknown {
    var pairs = pairsOf(element);
    for (var index = 0; index < pairs.length; index++) {
      if (pairs[index]![0] === name) {
        return pairs[index]![1];
      }
    }
    return undefined;
  }

  function write(element: DatasetElement, name: string, value: unknown): void {
    for (var index = 0; index < name.length; index++) {
      if (name[index] === '-' && index + 1 < name.length && isLower(name[index + 1]!)) {
        throw new DOMException(
          "The property name ('" + name + "') contains a '-' followed by a lower case letter.",
          'SyntaxError',
        );
      }
    }
    var attribute = attributeName(name);
    if (!host.__zipIsValidAttributeName?.(attribute)) {
      throw new DOMException(
        "The attribute name '" + attribute + "' is not a valid attribute name.",
        'InvalidCharacterError',
      );
    }
    host.__zipAttributeSet?.(element, attribute, String(value));
  }

  // The named property operations, called by the host handler of the map.
  host.__zipDatasetGet = function (map: unknown, key: string) {
    return valueOfName(elementOf(map), key);
  };
  host.__zipDatasetHas = function (map: unknown, key: string) {
    return valueOfName(elementOf(map), key) !== undefined;
  };
  host.__zipDatasetKeys = function (map: unknown) {
    var pairs = pairsOf(elementOf(map));
    var names: string[] = [];
    for (var index = 0; index < pairs.length; index++) {
      names.push(pairs[index]![0]);
    }
    return names;
  };
  host.__zipDatasetIndexKeys = function (map: unknown) {
    var pairs = pairsOf(elementOf(map));
    var indices: number[] = [];
    for (var index = 0; index < pairs.length; index++) {
      var name = pairs[index]![0];
      if (name.length === 0 || name.length > 10) continue;
      if (name.length > 1 && name[0] === '0') continue;
      var number = 0;
      var digits = true;
      for (var offset = 0; offset < name.length; offset++) {
        var digit = name.charCodeAt(offset) - 48;
        if (digit < 0 || digit > 9) {
          digits = false;
          break;
        }
        number = number * 10 + digit;
      }
      if (digits && number <= 4294967294) {
        indices.push(number);
      }
    }
    return indices;
  };
  host.__zipDatasetDescriptor = function (map: unknown, key: string) {
    var found = valueOfName(elementOf(map), key);
    if (found === undefined) {
      return undefined;
    }
    return { value: found, writable: true, enumerable: true, configurable: true };
  };
  host.__zipDatasetSet = function (map: unknown, key: string, value: unknown) {
    write(elementOf(map), key, value);
    return true;
  };
  host.__zipDatasetDefine = function (map: unknown, key: string, value: unknown) {
    write(elementOf(map), key, value);
    return true;
  };
  host.__zipDatasetDelete = function (map: unknown, key: string) {
    for (var index = 0; index < key.length; index++) {
      if (key[index] === '-' && index + 1 < key.length && isLower(key[index + 1]!)) {
        return true;
      }
    }
    var attribute = attributeName(key);
    if (!host.__zipIsValidAttributeName?.(attribute)) {
      return true;
    }
    host.__zipAttributeRemove?.(elementOf(map), attribute, false);
    return true;
  };

  function DOMStringMap(this: unknown): never {
    throw new TypeError('Illegal constructor');
  }
  Object.defineProperty(DOMStringMap.prototype, 'constructor', {
    value: DOMStringMap,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(DOMStringMap.prototype, Symbol.toStringTag, {
    value: 'DOMStringMap',
    configurable: true,
  });

  var elementPrototype = (globalThis as unknown as { Element: { prototype: object } }).Element
    .prototype;
  Object.defineProperty(elementPrototype, 'dataset', {
    get: function (this: unknown) {
      if (this === null || typeof this !== 'object') return undefined;
      var space = (this as DatasetElement).namespaceURI;
      if (
        space !== 'http://www.w3.org/1999/xhtml' &&
        space !== 'http://www.w3.org/2000/svg' &&
        space !== 'http://www.w3.org/1998/Math/MathML'
      ) {
        return undefined;
      }
      var map = MAPS.get(this);
      if (map !== undefined) {
        return map;
      }
      map = host.__zipCreateDataset?.() as object;
      ELEMENTS.set(map, this as DatasetElement);
      MAPS.set(this, map);
      return map;
    },
    enumerable: true,
    configurable: true,
  });

  var globalRecord = globalThis as unknown as Record<string, unknown>;
  globalRecord['DOMStringMap'] = DOMStringMap;
})();
