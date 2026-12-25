// `Node.compareDocumentPosition` and `Node.isEqualNode`.
//
// The tree order is computed in JavaScript by walking the ancestors of the two
// nodes, so the module needs no new document access. The doctype identifiers
// come from one host function, because the wrapper of a doctype has no getter
// for them yet.
import { host as zipHost } from 'zip:host';

(function () {
  'use strict';

  interface OrderAttribute {
    localName: string | null;
    namespaceURI: string | null;
    value: string;
  }

  interface OrderNode {
    nodeType: number;
    parentNode: OrderNode | null;
    previousSibling: OrderNode | null;
    lastChild: OrderNode | null;
    firstChild: OrderNode | null;
    ownerElement?: OrderNode | null;
    attributes?: ArrayLike<OrderAttribute>;
    childNodes?: ArrayLike<OrderNode>;
    namespaceURI?: string | null;
    prefix?: string | null;
    localName?: string | null;
    value?: string;
    target?: string;
    data?: string;
  }

  interface OrderHost {
    __zipDoctypeInfo?: (node: unknown) => unknown;
  }

  var host = zipHost as unknown as OrderHost;

  var DISCONNECTED = 1;
  var PRECEDING = 2;
  var FOLLOWING = 4;
  var CONTAINS = 8;
  var CONTAINED_BY = 16;
  var IMPLEMENTATION_SPECIFIC = 32;
  var ATTRIBUTE_NODE = 2;
  var ELEMENT_NODE = 1;
  var DOCTYPE_NODE = 10;
  var PROCESSING_INSTRUCTION_NODE = 7;

  // One stable number per node, so the order of two disconnected nodes is the
  // same in both directions.
  var ids = new WeakMap<object, number>();
  var nextId = 1;

  function idOf(node: OrderNode): number {
    var nodeObject = node as unknown as object;
    var id = ids.get(nodeObject);
    if (id === undefined) {
      id = nextId;
      nextId += 1;
      ids.set(nodeObject, id);
    }
    return id;
  }

  function rootOf(node: OrderNode): OrderNode {
    var root = node;
    while (root.parentNode !== null) {
      root = root.parentNode;
    }
    return root;
  }

  function disconnected(reference: OrderNode, other: OrderNode): number {
    var flag = idOf(other) < idOf(reference) ? PRECEDING : FOLLOWING;
    return DISCONNECTED + IMPLEMENTATION_SPECIFIC + flag;
  }

  // The node before `node` in tree order, or null at the start of the tree.
  function previousNode(node: OrderNode): OrderNode | null {
    if (node.previousSibling !== null) {
      node = node.previousSibling;
      while (node.lastChild !== null) {
        node = node.lastChild;
      }
      return node;
    }
    return node.parentNode;
  }

  function isAncestor(ancestor: OrderNode, node: OrderNode): boolean {
    var parent = node.parentNode;
    while (parent !== null) {
      if (parent === ancestor) {
        return true;
      }
      parent = parent.parentNode;
    }
    return false;
  }

  // The position of the attribute in its element, or -1.
  function attributeIndex(attribute: OrderNode): number {
    var element = attribute.ownerElement;
    if (element === null || element === undefined) {
      return -1;
    }
    var list = element.attributes;
    if (list === undefined) {
      return -1;
    }
    for (var index = 0; index < list.length; index++) {
      if (list[index] === (attribute as unknown)) {
        return index;
      }
    }
    return -1;
  }

  function comparePositions(reference: OrderNode, other: OrderNode): number {
    if (reference === other) {
      return 0;
    }
    var refIsAttribute = reference.nodeType === ATTRIBUTE_NODE;
    var otherIsAttribute = other.nodeType === ATTRIBUTE_NODE;
    var refElement = refIsAttribute ? reference.ownerElement : reference;
    var otherElement = otherIsAttribute ? other.ownerElement : other;
    if (
      refElement === null ||
      refElement === undefined ||
      otherElement === null ||
      otherElement === undefined
    ) {
      return disconnected(reference, other);
    }
    if (refIsAttribute && otherIsAttribute) {
      if (refElement !== otherElement) {
        return disconnected(reference, other);
      }
      var refIndex = attributeIndex(reference);
      var otherIndex = attributeIndex(other);
      if (refIndex === -1 || otherIndex === -1) {
        return disconnected(reference, other);
      }
      return refIndex < otherIndex ? FOLLOWING : PRECEDING;
    }
    if (rootOf(refElement) !== rootOf(otherElement)) {
      return disconnected(reference, other);
    }
    // An attribute stands inside its element, before its children.
    if (refIsAttribute && other === refElement) {
      return CONTAINS + PRECEDING;
    }
    if (otherIsAttribute && refElement === otherElement) {
      return CONTAINED_BY + FOLLOWING;
    }
    if (isAncestor(otherElement, refElement)) {
      return CONTAINS + PRECEDING;
    }
    if (isAncestor(refElement, otherElement)) {
      return CONTAINED_BY + FOLLOWING;
    }
    var walk = previousNode(reference);
    while (walk !== null && walk !== other) {
      walk = previousNode(walk);
    }
    return walk === other ? PRECEDING : FOLLOWING;
  }

  function doctypeInfo(node: OrderNode): unknown {
    var read = host.__zipDoctypeInfo;
    return read === undefined ? null : read(node);
  }

  function sameAttributes(left: OrderNode, right: OrderNode): boolean {
    if (left.nodeType !== ELEMENT_NODE) {
      return true;
    }
    var mine = left.attributes!;
    var theirs = right.attributes!;
    if (mine.length !== theirs.length) {
      return false;
    }
    for (var index = 0; index < mine.length; index++) {
      var attribute = mine[index]!;
      var found = false;
      for (var other = 0; other < theirs.length; other++) {
        var candidate = theirs[other]!;
        if (
          candidate.localName === attribute.localName &&
          candidate.namespaceURI === attribute.namespaceURI
        ) {
          found = candidate.value === attribute.value;
          break;
        }
      }
      if (!found) {
        return false;
      }
    }
    return true;
  }

  function equalNodes(
    left: OrderNode | null | undefined,
    right: OrderNode | null | undefined,
  ): boolean {
    if (left === right) {
      return true;
    }
    if (!left || !right || left.nodeType !== right.nodeType) {
      return false;
    }
    switch (left.nodeType) {
      case DOCTYPE_NODE: {
        var mine = doctypeInfo(left);
        return mine !== null && mine === doctypeInfo(right);
      }
      case ELEMENT_NODE:
        if (
          left.namespaceURI !== right.namespaceURI ||
          left.prefix !== right.prefix ||
          left.localName !== right.localName ||
          !sameAttributes(left, right)
        ) {
          return false;
        }
        break;
      case ATTRIBUTE_NODE:
        if (
          left.namespaceURI !== right.namespaceURI ||
          left.localName !== right.localName ||
          left.value !== right.value
        ) {
          return false;
        }
        break;
      case PROCESSING_INSTRUCTION_NODE:
        if (left.target !== right.target || left.data !== right.data) {
          return false;
        }
        break;
      default:
        if (left.data !== right.data) {
          return false;
        }
        break;
    }
    var mineChildren = left.childNodes!;
    var theirChildren = right.childNodes!;
    if (mineChildren.length !== theirChildren.length) {
      return false;
    }
    for (var index = 0; index < mineChildren.length; index++) {
      if (!equalNodes(mineChildren[index], theirChildren[index])) {
        return false;
      }
    }
    return true;
  }

  Object.defineProperty(Node.prototype, 'compareDocumentPosition', {
    value: function (this: OrderNode, other: unknown) {
      if (
        other === null ||
        typeof other !== 'object' ||
        typeof (other as { nodeType?: unknown }).nodeType !== 'number'
      ) {
        throw new TypeError('The argument is not a node.');
      }
      return comparePositions(this, other as OrderNode);
    },
    writable: true,
    configurable: true,
  });

  Object.defineProperty(Node.prototype, 'isEqualNode', {
    value: function (this: OrderNode, other: unknown) {
      if (other === null || other === undefined) {
        return false;
      }
      return equalNodes(this, other as OrderNode);
    },
    writable: true,
    configurable: true,
  });

  if (
    (Node.prototype as unknown as Record<string, unknown>)['DOCUMENT_POSITION_DISCONNECTED'] ===
    undefined
  ) {
    var constants: Array<[string, number]> = [
      ['DOCUMENT_POSITION_DISCONNECTED', DISCONNECTED],
      ['DOCUMENT_POSITION_PRECEDING', PRECEDING],
      ['DOCUMENT_POSITION_FOLLOWING', FOLLOWING],
      ['DOCUMENT_POSITION_CONTAINS', CONTAINS],
      ['DOCUMENT_POSITION_CONTAINED_BY', CONTAINED_BY],
      ['DOCUMENT_POSITION_IMPLEMENTATION_SPECIFIC', IMPLEMENTATION_SPECIFIC],
    ];
    constants.forEach(function (pair) {
      Object.defineProperty(Node.prototype, pair[0], {
        value: pair[1],
        writable: false,
        configurable: true,
      });
    });
  }
})();
