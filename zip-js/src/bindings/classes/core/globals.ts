import { host as zipHost } from 'zip:host';
import type { NodeRecord } from './types';
import {
  Node,
  CharacterData,
  Element,
  Comment,
  Text,
  CDATASection,
  DocumentFragment,
  NodeList,
} from './constructors';
import { DOMException, QuotaExceededError, installQuotaExceededError } from './dom-exception';
import { genericLiveNodes, listMethods } from './state';

export function installGlobals(): void {
  (globalThis as unknown as { Node: unknown }).Node = Node;
  (globalThis as unknown as { CharacterData: unknown }).CharacterData = CharacterData;
  (globalThis as unknown as { Element: unknown }).Element = Element;
  (globalThis as unknown as { Comment: unknown }).Comment = Comment;
  (globalThis as unknown as { Text: unknown }).Text = Text;
  (globalThis as unknown as { CDATASection: unknown }).CDATASection = CDATASection;
  (globalThis as unknown as { DocumentFragment: unknown }).DocumentFragment = DocumentFragment;
  var LIST_MEMBERS = ['keys', 'values', 'entries', 'forEach'];
  for (var member = 0; member < LIST_MEMBERS.length; member++) {
    if (
      (Array.prototype as unknown as Record<string, unknown>)[LIST_MEMBERS[member]!] === undefined
    ) {
      continue;
    }
    Object.defineProperty(NodeList.prototype, LIST_MEMBERS[member]!, {
      value: (Array.prototype as unknown as Record<string, unknown>)[LIST_MEMBERS[member]!],
      writable: true,
      enumerable: true,
      configurable: true,
    });
  }
  Object.defineProperty(NodeList.prototype, Symbol.iterator, {
    value: Array.prototype[Symbol.iterator],
    writable: true,
    enumerable: false,
    configurable: true,
  });
  // A live NodeList backed by an `items` function, such as the result of
  // `document.getElementsByName`. Every read walks `items()` again.
  (
    zipHost as unknown as { __zipLiveNodeList: (items: () => NodeRecord[]) => unknown }
  ).__zipLiveNodeList = function (items: () => NodeRecord[]) {
    function isIndex(key: unknown): boolean {
      return typeof key === 'string' && /^(0|[1-9][0-9]*)$/.test(key);
    }
    var target = Object.create(NodeList.prototype);
    var list = new Proxy(target, {
      get: function (object, key, receiver) {
        if (key === 'length') {
          return items().length;
        }
        if (key === 'item') {
          return NodeList.prototype.item;
        }
        if (isIndex(key)) {
          var nodes = items();
          var index = Number(key);
          return index < nodes.length ? nodes[index] : undefined;
        }
        if (key === Symbol.iterator) {
          return Array.prototype[Symbol.iterator];
        }
        if (listMethods[key] !== undefined) {
          return listMethods[key];
        }
        return Reflect.get(object, key, receiver);
      },
      has: function (object, key) {
        if (key === 'length' || key === 'item') {
          return true;
        }
        if (isIndex(key)) {
          return Number(key) < items().length;
        }
        return Reflect.has(object, key);
      },
      getOwnPropertyDescriptor: function (object, key) {
        if (isIndex(key)) {
          var nodes = items();
          var index = Number(key);
          if (index >= nodes.length) {
            return undefined;
          }
          return { value: nodes[index], writable: false, enumerable: true, configurable: true };
        }
        return Reflect.getOwnPropertyDescriptor(object, key);
      },
      ownKeys: function (object) {
        var nodes = items();
        var keys = [];
        for (var index = 0; index < nodes.length; index++) {
          keys.push(String(index));
        }
        return keys;
      },
    });
    genericLiveNodes.set(list, items);
    return list;
  };
  (globalThis as unknown as { NodeList: unknown }).NodeList = NodeList;
  (globalThis as unknown as { DOMException: unknown }).DOMException = DOMException;
  installQuotaExceededError();
  (globalThis as unknown as { QuotaExceededError: unknown }).QuotaExceededError =
    QuotaExceededError;
  (zipHost as unknown as { __zipPrototypes: unknown }).__zipPrototypes = {
    node: Node.prototype,
    element: Element.prototype,
    text: Text.prototype,
    cdata: CDATASection.prototype,
    comment: Comment.prototype,
    fragment: DocumentFragment.prototype,
    domException: DOMException.prototype,
    domExceptionConstructor: DOMException,
    quotaExceededError: QuotaExceededError.prototype,
    quotaExceededErrorConstructor: QuotaExceededError,
  };
}
