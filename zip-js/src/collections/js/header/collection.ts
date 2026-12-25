import type { CollectionIterator, CollectionLookup, CollectionNode } from './types';
import { BRAND, INDEX_LIMIT, ITEMS, NAMED, XHTML_NS } from './state';

export function intrinsic(object: object, name: string): unknown {
  var record = object as Record<string, unknown>;
  var value = record['__zip$' + name];
  return value === undefined ? record[name] : value;
}

export function HTMLCollection() {
  throw new TypeError('Illegal constructor');
}
Object.defineProperty(HTMLCollection.prototype, Symbol.toStringTag, {
  value: 'HTMLCollection',
  configurable: true,
});

export function toUnsignedLong(value: unknown): number {
  var number = Number(value);
  if (!isFinite(number)) {
    return 0;
  }
  number = Math.trunc(number) % 4294967296;
  return number < 0 ? number + 4294967296 : number;
}

export function requireArgument(name: string, given: number): void {
  if (given < 1) {
    throw new TypeError(
      "Failed to execute '" + name + "': 1 argument required, but only 0 present.",
    );
  }
}

export function itemsOf(collection: object): CollectionNode[] {
  var items = ITEMS.get(collection);
  if (!items) {
    throw new TypeError('Illegal invocation');
  }
  return items();
}

export function namedOf(collection: object): CollectionLookup {
  var named = NAMED.get(collection);
  if (!named) {
    throw new TypeError('Illegal invocation');
  }
  return named;
}

export function isIndex(key: unknown): boolean {
  if (typeof key !== 'string') {
    return false;
  }
  var number = Number(key);
  if (!isFinite(number) || Math.floor(number) !== number) {
    return false;
  }
  if (number < 0 || number >= INDEX_LIMIT) {
    return false;
  }
  return String(number) === key;
}

export function isHtmlElement(element: CollectionNode): boolean {
  return intrinsic(element, 'nodeType') === 1 && intrinsic(element, 'namespaceURI') === XHTML_NS;
}

export function supportedNames(list: CollectionNode[]): string[] {
  var names: string[] = [];
  for (var index = 0; index < list.length; index++) {
    var element = list[index]!;
    var id = element.getAttribute('id');
    if (id && names.indexOf(id) === -1) {
      names.push(id);
    }
    if (isHtmlElement(element)) {
      var name = element.getAttribute('name');
      if (name && names.indexOf(name) === -1) {
        names.push(name);
      }
    }
  }
  return names;
}

export function findNamed(list: CollectionNode[], name: unknown): CollectionNode | null {
  if (typeof name !== 'string' || name === '') {
    return null;
  }
  for (var index = 0; index < list.length; index++) {
    if (list[index]!.getAttribute('id') === name) {
      return list[index]!;
    }
  }
  for (var other = 0; other < list.length; other++) {
    if (isHtmlElement(list[other]!) && list[other]!.getAttribute('name') === name) {
      return list[other]!;
    }
  }
  return null;
}

export function collectionFrom(
  items: () => CollectionNode[],
  proto?: object,
  named?: CollectionLookup,
) {
  var prototype: object = proto || HTMLCollection.prototype;
  var lookup: CollectionLookup = named || findNamed;
  var target: object = Object.create(prototype) as object;
  var proxy = new Proxy(target, {
    get: function (object, key, receiver) {
      if (receiver !== proxy) {
        var own = Reflect.getOwnPropertyDescriptor(receiver, key);
        if (own) {
          return own.value;
        }
      }
      if (key === Symbol.iterator) {
        return (prototype as { [key: symbol]: unknown })[Symbol.iterator];
      }
      if (!isIndex(key) && Reflect.getOwnPropertyDescriptor(object, key)) {
        return Reflect.get(object, key, receiver);
      }
      if (key === 'length') {
        if (!BRAND.has(receiver)) {
          throw new TypeError('Illegal invocation');
        }
        return items().length;
      }
      if (isIndex(key)) {
        var list = items();
        var index = Number(key);
        return index < list.length ? list[index] : undefined;
      }
      if (typeof key === 'string' && key !== '') {
        var found = lookup(items(), key as string);
        if (found !== null) {
          return found;
        }
      }
      return Reflect.get(object, key, receiver);
    },
    has: function (object, key) {
      if (key === 'length' || key === 'item' || key === 'namedItem') {
        return true;
      }
      if (isIndex(key)) {
        return Number(key) < items().length;
      }
      if (typeof key === 'string' && key !== '') {
        return lookup(items(), key) !== null;
      }
      return Reflect.has(object, key);
    },
    set: function (object, key, value, receiver) {
      var supported =
        isIndex(key) || (typeof key === 'string' && lookup(items(), key as string) !== null);
      if (supported && receiver === proxy) {
        return false;
      }
      if (receiver !== proxy) {
        return Reflect.defineProperty(receiver, key, {
          value: value,
          writable: true,
          enumerable: true,
          configurable: true,
        });
      }
      return Reflect.set(object, key, value);
    },
    deleteProperty: function (object, key) {
      // An expando set before the name appeared is an ordinary own property:
      // it hides the named property, and deleting it brings the named
      // property back.
      if (Reflect.getOwnPropertyDescriptor(object, key) !== undefined) {
        return Reflect.deleteProperty(object, key);
      }
      if (isIndex(key) && Number(key) < items().length) {
        return false;
      }
      if (typeof key === 'string' && lookup(items(), key as string) !== null) {
        return false;
      }
      return Reflect.deleteProperty(object, key);
    },
    ownKeys: function (object) {
      var list = items();
      var keys: (string | symbol)[] = [];
      var index: number;
      for (index = 0; index < list.length; index++) {
        keys.push(String(index));
      }
      var names = supportedNames(list);
      for (index = 0; index < names.length; index++) {
        keys.push(names[index]!);
      }
      var extra = Reflect.ownKeys(object);
      for (index = 0; index < extra.length; index++) {
        if (keys.indexOf(extra[index]!) === -1) {
          keys.push(extra[index]!);
        }
      }
      return keys;
    },
    getOwnPropertyDescriptor: function (object, key) {
      var own = Reflect.getOwnPropertyDescriptor(object, key);
      if (own !== undefined) {
        return own;
      }
      if (isIndex(key)) {
        var list = items();
        var index = Number(key);
        if (index >= list.length) {
          return undefined;
        }
        return {
          value: list[index],
          writable: false,
          enumerable: true,
          configurable: true,
        };
      }
      if (typeof key === 'string' && lookup(items(), key as string) !== null) {
        return {
          value: lookup(items(), key as string),
          writable: false,
          enumerable: false,
          configurable: true,
        };
      }
      return Reflect.getOwnPropertyDescriptor(object, key);
    },
    defineProperty: function (object, key, descriptor) {
      if (isIndex(key)) {
        return false;
      }
      if (typeof key === 'string' && lookup(items(), key as string) !== null) {
        return false;
      }
      return Reflect.defineProperty(object, key, descriptor);
    },
  });
  BRAND.add(proxy);
  ITEMS.set(proxy, items);
  NAMED.set(proxy, lookup);
  return proxy;
}

Object.defineProperty(HTMLCollection.prototype, 'length', {
  get: function (this: object) {
    return itemsOf(this).length;
  },
  enumerable: true,
  configurable: true,
});
Object.defineProperty(HTMLCollection.prototype, 'item', {
  value: function (this: object, index: unknown) {
    var list = itemsOf(this);
    var number = toUnsignedLong(index);
    return number < list.length ? list[number] : null;
  },
  writable: true,
  enumerable: true,
  configurable: true,
});
Object.defineProperty(HTMLCollection.prototype, 'namedItem', {
  value: function (this: object, name: unknown) {
    return namedOf(this)(itemsOf(this), String(name));
  },
  writable: true,
  enumerable: true,
  configurable: true,
});
// The iterator reads the live list on every step, so an element inserted
// after the iterator was made is still visited.
Object.defineProperty(HTMLCollection.prototype, Symbol.iterator, {
  value: function (this: object) {
    var collection: object = this;
    var index = 0;
    itemsOf(collection);
    var iterator: CollectionIterator = {
      next: function () {
        var list = itemsOf(collection);
        if (index < list.length) {
          var value = list[index];
          index += 1;
          return { value: value, done: false };
        }
        return { value: undefined, done: true };
      },
    };
    iterator[Symbol.iterator] = function () {
      return iterator;
    };
    return iterator;
  },
  writable: true,
  configurable: true,
});
