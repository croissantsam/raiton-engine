import type { ElementLike } from './types';
import {
  ELEMENTS,
  MAPS,
  MAP_BRAND,
  XHTML_NS,
  inHtmlDocument,
  isIndex,
  requireElement,
} from './state';
import { NamedNodeMap, mapElement, mapRows } from './named-node-map';
import { attributeFor, findAttribute } from './attributes';

export var mapHandler: ProxyHandler<object> = {
  get: function (target: object, key: PropertyKey, receiver: object) {
    if (key === 'length') {
      return mapRows(receiver).length;
    }
    var rows = mapRows(receiver);
    if (isIndex(key)) {
      var position = Number(key);
      if (position >= rows.length) {
        return undefined;
      }
      return attributeFor(mapElement(receiver), rows[position]!);
    }
    if (typeof key === 'string') {
      if (Reflect.getOwnPropertyDescriptor(target, key) || key in NamedNodeMap.prototype) {
        return Reflect.get(target, key, receiver);
      }
      var found = findAttribute(mapElement(receiver), rows, key, false);
      if (found !== null) {
        return found;
      }
    }
    return Reflect.get(target, key, receiver);
  },
  has: function (target: object, key: PropertyKey) {
    if (key === 'length' || isIndex(key)) {
      return true;
    }
    if (typeof key === 'string' && supportedKey(target, key)) {
      return true;
    }
    return Reflect.has(target, key);
  },
  set: function (target: object, key: PropertyKey, value: unknown, receiver: object) {
    if (receiver === proxyOf(target) && supportedKey(target, key)) {
      return false;
    }
    return Reflect.set(target, key, value);
  },
  deleteProperty: function (target: object, key: PropertyKey) {
    return !supportedKey(target, key) && Reflect.deleteProperty(target, key);
  },
  ownKeys: function (target: object) {
    return supportedKeys(target);
  },
  getOwnPropertyDescriptor: function (target: object, key: PropertyKey) {
    if (!supportedKey(target, key) && !isIndexKey(target, key)) {
      return Reflect.getOwnPropertyDescriptor(target, key);
    }
    var element = ELEMENTS.get(target);
    var rows = element === undefined ? [] : requireElement(element);
    if (isIndex(key)) {
      var position = Number(key);
      if (position >= rows.length) {
        return undefined;
      }
      return {
        value: attributeFor(element!, rows[position]!),
        writable: false,
        enumerable: true,
        configurable: true,
      };
    }
    var found = findAttribute(element!, rows, key as unknown as string, false);
    if (found === null) {
      return undefined;
    }
    return { value: found, writable: false, enumerable: false, configurable: true };
  },
};

export function proxyOf(target: object): object | null {
  var element = ELEMENTS.get(target);
  return element === undefined ? null : (MAPS.get(element) ?? null);
}

export function isIndexKey(target: object, key: PropertyKey): boolean {
  if (!isIndex(key)) {
    return false;
  }
  var element = ELEMENTS.get(target);
  return element !== undefined && Number(key) < requireElement(element).length;
}

// The names the map answers: the qualified name of each attribute. An HTML
// element in an HTML document answers only the names that are all lowercase,
// because its stored names were lowercased; any other element answers every
// name as it stands. Matching the list keeps `ownKeys`, `has` and
// `getOwnPropertyDescriptor` in step, as a proxy needs.
export function nameKeys(element: Element): string[] {
  var rows = requireElement(element);
  var lowerOnly = element.namespaceURI === XHTML_NS && inHtmlDocument(element);
  var names: string[] = [];
  for (var index = 0; index < rows.length; index++) {
    var name = String(rows[index]![0]);
    if (lowerOnly && name !== name.toLowerCase()) {
      continue;
    }
    if (names.indexOf(name) === -1) {
      names.push(name);
    }
  }
  return names;
}

export function supportedKey(target: object, key: PropertyKey): boolean {
  if (isIndexKey(target, key)) {
    return true;
  }
  if (typeof key !== 'string' || key === '') {
    return false;
  }
  var element = ELEMENTS.get(target);
  if (element === undefined) {
    return false;
  }
  return nameKeys(element).indexOf(key) !== -1;
}

export function supportedKeys(target: object): (string | symbol)[] {
  var keys: (string | symbol)[] = [];
  var element = ELEMENTS.get(target);
  if (element === undefined) {
    return Reflect.ownKeys(target);
  }
  var rows = requireElement(element);
  for (var index = 0; index < rows.length; index++) {
    keys.push(String(index));
  }
  var names = nameKeys(element);
  for (index = 0; index < names.length; index++) {
    var name = names[index]!;
    if (keys.indexOf(name) === -1) {
      keys.push(name);
    }
  }
  var extra = Reflect.ownKeys(target);
  for (index = 0; index < extra.length; index++) {
    var extraKey = extra[index]!;
    if (typeof extraKey === 'string' && keys.indexOf(extraKey) === -1) {
      keys.push(extraKey);
    }
  }
  // Symbols of the object itself come after every string key.
  for (index = 0; index < extra.length; index++) {
    var symbolKey: PropertyKey = extra[index]!;
    if (typeof symbolKey === 'symbol' && keys.indexOf(symbolKey) === -1) {
      keys.push(symbolKey);
    }
  }
  return keys;
}

export function namedMap(element: Element): object {
  var existing = MAPS.get(element);
  if (existing) {
    return existing;
  }
  var target = Object.create(NamedNodeMap.prototype) as object;
  var proxy = new Proxy(target, mapHandler);
  MAPS.set(element, proxy);
  ELEMENTS.set(proxy, element);
  ELEMENTS.set(target, element);
  MAP_BRAND.add(proxy);
  return proxy;
}
