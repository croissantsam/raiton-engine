import { host as zipHost } from 'zip:host';
function isCharacter(node: Node) {
  var type = node.nodeType;
  return type === 3 || type === 4 || type === 7 || type === 8;
}
function isText(node: Node) {
  return node.nodeType === 3 || node.nodeType === 4;
}
function data(node: Node) {
  return node.nodeValue === null ? '' : node.nodeValue;
}
// Replaces the data through the binding, so the mutation is announced even
// when the page has replaced a data accessor on a node or its prototype.
function replaceData(node: Node, text: string) {
  var before = data(node).length;
  zipHost.__zipSetData(node, text);
  (
    zipHost.__zipRangeUpdates as unknown as {
      replacedData: (node: unknown, start: number, oldEnd: number, newEnd: number) => void;
    }
  ).replacedData(node, 0, before, text.length);
}
// A processing instruction and a comment are character data too, and their
// `length` is the length of their data. A document type has none, so the
// data read is the one that every character-data node shares.
function nodeLength(node: Node) {
  return isCharacter(node) ? data(node).length : node.childNodes.length;
}
function rootOf(node: Node): Node {
  var current: Node = node;
  while (current.parentNode !== null) {
    current = current.parentNode;
  }
  return current;
}
function indexOf(node: Node) {
  var parent = node.parentNode;
  if (parent === null) {
    return -1;
  }
  var siblings = parent.childNodes;
  for (var i = 0; i < siblings.length; i++) {
    if (siblings[i] === node) {
      return i;
    }
  }
  return -1;
}
function childAt(node: Node, index: number): Node | null {
  var children = node.childNodes;
  return index < children.length ? (children[index] ?? null) : null;
}
function isElement(node: Node) {
  return node.nodeType === 1;
}
function isDoctype(node: Node) {
  return node.nodeType === 10;
}
function childrenWhere(node: Node, test: (node: Node) => boolean): Node[] {
  var children = node.childNodes;
  var found: Node[] = [];
  for (var i = 0; i < children.length; i++) {
    if (test(children[i]!)) {
      found.push(children[i]!);
    }
  }
  return found;
}
// The pre-insertion validity of the standard, in its order, so a rejection
// happens before the tree changes. `insertBefore` runs the same checks in the
// same order; this copy exists only because `insertNode` splits a text node
// before it inserts, and a split is a change.
function preInsertFailure(node: Node, parent: Node, child: Node | null): string | null {
  var parentType = parent.nodeType;
  if (parentType !== 1 && parentType !== 9 && parentType !== 11) {
    return 'HierarchyRequestError';
  }
  if (isInclusiveAncestor(node, parent)) {
    return 'HierarchyRequestError';
  }
  if (child !== null && child.parentNode !== parent) {
    return 'NotFoundError';
  }
  var type = node.nodeType;
  if (
    type !== 1 &&
    type !== 3 &&
    type !== 4 &&
    type !== 7 &&
    type !== 8 &&
    type !== 10 &&
    type !== 11
  ) {
    return 'HierarchyRequestError';
  }
  if ((isText(node) && parentType === 9) || (type === 10 && parentType !== 9)) {
    return 'HierarchyRequestError';
  }
  if (parentType !== 9) {
    return null;
  }
  var trailing = function (): Node[] {
    if (child === null) {
      return [];
    }
    var siblings = parent.childNodes;
    var after: Node[] = [];
    for (var i = indexOf(child) + 1; i < siblings.length; i++) {
      after.push(siblings[i]!);
    }
    return after;
  };
  if (type === 11) {
    if (childrenWhere(node, isElement).length > 1) {
      return 'HierarchyRequestError';
    }
    if (childrenWhere(node, isText).length > 0) {
      return 'HierarchyRequestError';
    }
    if (childrenWhere(node, isElement).length === 1) {
      if (childrenWhere(parent, isElement).length > 0) {
        return 'HierarchyRequestError';
      }
      if (child !== null && isDoctype(child)) {
        return 'HierarchyRequestError';
      }
      if (trailing().some(isDoctype)) {
        return 'HierarchyRequestError';
      }
    }
  } else if (type === 1) {
    if (childrenWhere(parent, isElement).length > 0) {
      return 'HierarchyRequestError';
    }
    if (child !== null && isDoctype(child)) {
      return 'HierarchyRequestError';
    }
    if (trailing().some(isDoctype)) {
      return 'HierarchyRequestError';
    }
  } else if (type === 10) {
    if (childrenWhere(parent, isDoctype).length > 0) {
      return 'HierarchyRequestError';
    }
    if (child !== null && childrenWhere(parent, isElement).length > 0) {
      return 'HierarchyRequestError';
    }
  }
  return null;
}
function isInclusiveAncestor(ancestor: Node, node: Node) {
  var current: Node | null = node;
  while (current !== null) {
    if (current === ancestor) {
      return true;
    }
    current = current.parentNode;
  }
  return false;
}
function pathOf(node: Node): Node[] {
  var path: Node[] = [];
  var current: Node | null = node;
  while (current !== null) {
    path.unshift(current);
    current = current.parentNode;
  }
  return path;
}
function isPreceding(nodeA: Node, nodeB: Node) {
  var pathA = pathOf(nodeA);
  var pathB = pathOf(nodeB);
  if (pathA[0] !== pathB[0]) {
    return false;
  }
  var depth = 0;
  while (depth < pathA.length && depth < pathB.length && pathA[depth] === pathB[depth]) {
    depth++;
  }
  if (depth === pathA.length || depth === pathB.length) {
    return false;
  }
  return indexOf(pathA[depth]!) < indexOf(pathB[depth]!);
}
function comparePoints(nodeA: Node, offsetA: number, nodeB: Node, offsetB: number) {
  if (nodeA === nodeB) {
    if (offsetA === offsetB) {
      return 0;
    }
    return offsetA < offsetB ? -1 : 1;
  }
  if (isInclusiveAncestor(nodeA, nodeB)) {
    var child: Node = nodeB;
    while (child.parentNode !== nodeA) {
      child = child.parentNode!;
    }
    return indexOf(child) < offsetA ? 1 : -1;
  }
  if (isInclusiveAncestor(nodeB, nodeA)) {
    var container: Node = nodeA;
    while (container.parentNode !== nodeB) {
      container = container.parentNode!;
    }
    return offsetB > indexOf(container) ? -1 : 1;
  }
  return isPreceding(nodeA, nodeB) ? -1 : 1;
}
function nextInTreeOrder(node: Node, root: Node): Node | null {
  if (node.firstChild !== null) {
    return node.firstChild;
  }
  var current: Node | null = node;
  while (current !== null && current !== root) {
    if (current.nextSibling !== null) {
      return current.nextSibling;
    }
    current = current.parentNode;
  }
  return null;
}
function toUnsignedLong(value: unknown): number {
  var number = Number(value);
  if (!isFinite(number)) {
    return 0;
  }
  number = Math.trunc(number) % 4294967296;
  return number < 0 ? number + 4294967296 : number;
}
// WebIDL converts an `unsigned short` argument this way: NaN, the zeros and
// the infinities become +0, and the other numbers wrap modulo 2^16.
function toUnsignedShort(value: unknown): number {
  var number = Number(value);
  if (!isFinite(number) || number === 0) {
    return 0;
  }
  number = Math.trunc(number) % 65536;
  return number < 0 ? number + 65536 : number;
}
function fail(name: string, message: string) {
  return new DOMException(message, name);
}
// A node is a node in every realm: a page that holds a node of a frame, or a
// frame that holds a node of the page, gets the wrapper of the other realm,
// and `instanceof` answers false for it. The node type is the portable test.
function isNodeValue(value: unknown): value is Node {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  if (value instanceof Node) {
    return true;
  }
  var type = (value as { nodeType?: unknown }).nodeType;
  return typeof type === 'number' && type >= 1 && type <= 12;
}
function classify(what: unknown): Node {
  var node = what;
  if (!isNodeValue(node)) {
    throw new TypeError('The value must be a node.');
  }
  return node;
}
function checkBoundaryPoint(node: Node, offset: number) {
  if (node.nodeType === 10) {
    throw fail('InvalidNodeTypeError', 'The node is a doctype.');
  }
  if (offset > nodeLength(node)) {
    throw fail('IndexSizeError', 'The offset is larger than the node.');
  }
}
function cutAfter(node: Node, offset: number) {
  if (isCharacter(node)) {
    replaceData(node, data(node).slice(0, offset));
    return;
  }
  var children = node.childNodes;
  for (var i = children.length - 1; i >= offset; i--) {
    node.removeChild(children[i]!);
  }
}
function cutBefore(node: Node, offset: number) {
  if (isCharacter(node)) {
    replaceData(node, data(node).slice(offset));
    return;
  }
  var children = node.childNodes;
  for (var i = offset - 1; i >= 0; i--) {
    node.removeChild(children[i]!);
  }
}
function precedingSiblings(node: Node): Node[] {
  var siblings: Node[] = [];
  var previous = node.previousSibling;
  while (previous !== null) {
    siblings.unshift(previous);
    previous = previous.previousSibling;
  }
  return siblings;
}
function followingSiblings(node: Node): Node[] {
  var siblings: Node[] = [];
  var next = node.nextSibling;
  while (next !== null) {
    siblings.push(next);
    next = next.nextSibling;
  }
  return siblings;
}
function cloneWithData(node: Node, text: string): Node {
  var copy = node.cloneNode(false);
  replaceData(copy, text);
  return copy;
}

export {
  isCharacter,
  isText,
  data,
  replaceData,
  nodeLength,
  rootOf,
  indexOf,
  childAt,
  isElement,
  isDoctype,
  childrenWhere,
  preInsertFailure,
  isInclusiveAncestor,
  pathOf,
  isPreceding,
  comparePoints,
  nextInTreeOrder,
  toUnsignedLong,
  toUnsignedShort,
  fail,
  isNodeValue,
  classify,
  checkBoundaryPoint,
  cutAfter,
  cutBefore,
  precedingSiblings,
  followingSiblings,
  cloneWithData,
};
