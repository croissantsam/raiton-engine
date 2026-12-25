// HTMLAllCollection and the legacy `document.all` collection.

import { host as zipHost } from 'zip:host';
import type { CollectionNode } from './types';
import { collectionFrom, HTMLCollection, intrinsic, isHtmlElement, isIndex } from './collection';
import { descendants } from './queries';

export function HTMLAllCollection() {
  throw new TypeError('Illegal constructor');
}
Object.defineProperty(HTMLAllCollection.prototype, Symbol.toStringTag, {
  value: 'HTMLAllCollection',
  configurable: true,
});
(globalThis as unknown as { HTMLAllCollection: unknown }).HTMLAllCollection = HTMLAllCollection;
export var ALL_DOCS = new WeakMap<object, CollectionNode>();
export var DOCUMENT_ALL = new WeakMap<object, object>();
export var ALL_NAMED_TAGS: Record<string, boolean> = {
  a: true,
  applet: true,
  area: true,
  embed: true,
  form: true,
  frameset: true,
  iframe: true,
  img: true,
  meta: true,
  object: true,
};
export function allElements(doc: CollectionNode): CollectionNode[] {
  return descendants(doc, function (element) {
    return intrinsic(element, 'nodeType') === 1;
  });
}
export function allNamedElements(doc: CollectionNode, name: unknown): CollectionNode[] {
  return descendants(doc, function (element) {
    if (intrinsic(element, 'nodeType') !== 1) return false;
    if (element.getAttribute('id') === name) return true;
    if (!isHtmlElement(element)) return false;
    if (ALL_NAMED_TAGS[intrinsic(element, 'localName') as string] !== true) return false;
    return element.getAttribute('name') === name;
  });
}
export function allNamed(doc: CollectionNode, name: unknown): unknown {
  if (typeof name !== 'string' || name === '') return null;
  var elements = allNamedElements(doc, name);
  if (elements.length === 0) return null;
  if (elements.length === 1) return elements[0];
  return collectionFrom(function () {
    return allNamedElements(doc, name);
  });
}
export function allIndexed(doc: CollectionNode, value: number): CollectionNode | null | undefined {
  var list = allElements(doc);
  if (value < 0 || value >= list.length || Math.floor(value) !== value) return null;
  return list[value];
}
export function allItem(doc: CollectionNode, args: ArrayLike<unknown>): unknown {
  if (args.length < 1) return null;
  var name = args[0];
  if (name === undefined) return null;
  if (typeof name === 'number') {
    if (!isFinite(name)) return null;
    return allIndexed(doc, name);
  }
  if (typeof name === 'string' && isIndex(name)) return allIndexed(doc, Number(name));
  return allNamed(doc, String(name));
}
export function allDocumentOf(object: object): CollectionNode {
  var doc = ALL_DOCS.get(object);
  return doc === undefined ? (globalThis.document as unknown as CollectionNode) : doc;
}
Object.defineProperty(HTMLAllCollection.prototype, 'item', {
  value: function item(this: object) {
    return allItem(allDocumentOf(this), arguments);
  },
  writable: true,
  configurable: true,
});
Object.defineProperty(HTMLAllCollection.prototype, 'namedItem', {
  value: function namedItem(this: object, name: unknown) {
    if (arguments.length < 1) {
      throw new TypeError(
        "Failed to execute 'namedItem': 1 argument required, but only 0 present.",
      );
    }
    return allNamed(allDocumentOf(this), String(name));
  },
  writable: true,
  configurable: true,
});
(zipHost as unknown as { __zipDocumentAll: unknown }).__zipDocumentAll = function (
  doc: CollectionNode,
) {
  var cached = DOCUMENT_ALL.get(doc);
  if (cached !== undefined) return cached;
  var target = (...args: unknown[]) => allItem(doc, args);
  Object.setPrototypeOf(target, HTMLAllCollection.prototype);
  var proxy = new Proxy(target, {
    get: function (object, key, receiver) {
      if (key === 'length') return allElements(doc).length;
      if (key === Symbol.iterator) {
        return function () {
          return allElements(doc)[Symbol.iterator]();
        };
      }
      if (typeof key === 'string' && isIndex(key)) {
        var list = allElements(doc);
        var at = Number(key);
        return at < list.length ? list[at] : undefined;
      }
      if (typeof key === 'string' && key !== '') {
        var existing = Reflect.get(object, key, receiver);
        if (existing !== undefined || key in object) return existing;
        var named = allNamed(doc, key);
        return named === null ? undefined : named;
      }
      return Reflect.get(object, key, receiver);
    },
    has: function (object, key) {
      if (key === 'length') return true;
      if (typeof key === 'string' && isIndex(key)) {
        return Number(key) < allElements(doc).length;
      }
      if (typeof key === 'string' && key !== '' && allNamedElements(doc, key).length > 0)
        return true;
      return Reflect.has(object, key);
    },
    getOwnPropertyDescriptor: function (object, key) {
      if (key === 'length') {
        return {
          value: allElements(doc).length,
          writable: false,
          enumerable: false,
          configurable: true,
        };
      }
      if (typeof key === 'string' && isIndex(key)) {
        var list = allElements(doc);
        var at = Number(key);
        if (at < list.length) {
          return { value: list[at], writable: false, enumerable: true, configurable: true };
        }
        return undefined;
      }
      return Reflect.getOwnPropertyDescriptor(object, key);
    },
  });
  ALL_DOCS.set(proxy, doc);
  DOCUMENT_ALL.set(doc, proxy);
  return proxy;
};

(globalThis as unknown as { HTMLCollection: unknown }).HTMLCollection = HTMLCollection;
