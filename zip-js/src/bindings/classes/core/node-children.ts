import { host as zipHost } from 'zip:host';
import type { NodeRecord } from './types';
import { Node, NodeList } from './constructors';
import { childLists, listMethods, liveHosts } from './state';

export function installNodeChildren(): void {
  function childList(node: NodeRecord) {
    var existing = childLists.get(node);
    if (existing) {
      return existing;
    }
    var target = Object.create(NodeList.prototype);
    var list = new Proxy(target, {
      get: function (object, key) {
        if (key === 'length') {
          return zipHost.__zipChildCount(node);
        }
        if (key === 'item') {
          return NodeList.prototype.item;
        }
        if (typeof key === 'string' && /^\d+$/.test(key)) {
          var child = zipHost.__zipChildAt(node, Number(key));
          return child === null ? undefined : child;
        }
        if (key === Symbol.iterator) {
          return Array.prototype[Symbol.iterator];
        }
        if (listMethods[key] !== undefined) {
          return listMethods[key];
        }
        return object[key];
      },
      has: function (object, key) {
        if (key === 'length') {
          return true;
        }
        if (typeof key === 'string' && /^\d+$/.test(key)) {
          return Number(key) < (zipHost.__zipChildCount(node) as number);
        }
        return key in object;
      },
      getOwnPropertyDescriptor: function (object, key) {
        if (key === 'length') {
          return {
            value: zipHost.__zipChildCount(node) as number,
            writable: false,
            enumerable: false,
            configurable: true,
          };
        }
        if (typeof key === 'string' && /^\d+$/.test(key)) {
          var index = Number(key);
          if (index >= (zipHost.__zipChildCount(node) as number)) {
            return undefined;
          }
          return {
            value: zipHost.__zipChildAt(node, index),
            writable: false,
            enumerable: true,
            configurable: true,
          };
        }
        return Object.getOwnPropertyDescriptor(object, key);
      },
      set: function (object, key, value, receiver) {
        // No indexed setter: an index write fails, which throws in strict mode.
        if (key === 'length' || key === 'item' || (typeof key === 'string' && /^\d+$/.test(key))) {
          return false;
        }
        return Reflect.set(object, key, value, receiver);
      },
      defineProperty: function (object, key, descriptor) {
        if (key === 'length' || key === 'item' || (typeof key === 'string' && /^\d+$/.test(key))) {
          return false;
        }
        return Reflect.defineProperty(object, key, descriptor);
      },
      ownKeys: function (object) {
        var count = zipHost.__zipChildCount(node) as number;
        var keys: (string | symbol)[] = [];
        for (var index = 0; index < count; index++) {
          keys.push(String(index));
        }
        var extra = Reflect.ownKeys(object);
        for (index = 0; index < extra.length; index++) {
          if (keys.indexOf(extra[index]!) === -1) {
            keys.push(extra[index]!);
          }
        }
        return keys;
      },
    });
    liveHosts.set(list, node);
    childLists.set(node, list);
    return list;
  }
  Object.defineProperty(Node.prototype, 'childNodes', {
    get: function () {
      return childList(this);
    },
    configurable: true,
  });
}
