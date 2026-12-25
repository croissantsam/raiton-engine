import type { XKey, XNode, XOrderState, XValue } from './types';

export function typeError(message: string): TypeError {
  return new TypeError(message);
}

// ---- the tree, read through the bindings -------------------------------

export function parentOf(node: XNode): XNode | null {
  if (node.nodeType === 2) {
    var owner = node.ownerElement;
    return owner === undefined ? null : owner;
  }
  var parent = node.parentNode;
  return parent === undefined ? null : parent;
}

export function childrenOf(node: XNode): XNode[] {
  var out: XNode[] = [];
  if (node.nodeType === 2) {
    return out;
  }
  var child = node.firstChild;
  while (child !== null && child !== undefined) {
    out.push(child);
    child = child.nextSibling;
  }
  return out;
}

export function attributesOf(node: XNode): XNode[] {
  var out: XNode[] = [];
  if (node.nodeType !== 1) {
    return out;
  }
  var list = node.attributes;
  if (!list) {
    return out;
  }
  for (var index = 0; index < list.length; index += 1) {
    var item = typeof list.item === 'function' ? list.item(index) : list[index];
    if (item !== null && item !== undefined) {
      out.push(item);
    }
  }
  return out;
}

export function rootOf(node: XNode): XNode {
  var current: XNode = node;
  for (;;) {
    var parent = parentOf(current);
    if (parent === null) {
      return current;
    }
    current = parent;
  }
}

export function documentOf(node: XNode): XNode {
  if (node.nodeType === 9) {
    return node;
  }
  return node.ownerDocument || node;
}

// ---- document order ----------------------------------------------------

var orderState: XOrderState | null = null;

export function orderStateOf(): XOrderState {
  if (orderState === null) {
    orderState = {
      indexes: new Map<XNode, Map<XNode, number>>(),
      roots: new Map<XNode, number>(),
      nextRoot: 0,
    };
  }
  return orderState;
}

export function indexInParent(state: XOrderState, node: XNode): number {
  var parent = parentOf(node);
  if (parent === null) {
    return 0;
  }
  var table = state.indexes.get(parent);
  if (table === undefined) {
    table = new Map<XNode, number>();
    var index = 0;
    var child = parent.firstChild;
    while (child !== null && child !== undefined) {
      table.set(child, index);
      index += 1;
      child = child.nextSibling;
    }
    state.indexes.set(parent, table);
  }
  var found = table.get(node);
  return found === undefined ? 0 : found;
}

export function rootId(state: XOrderState, root: XNode): number {
  var id = state.roots.get(root);
  if (id === undefined) {
    id = state.nextRoot;
    state.nextRoot += 1;
    state.roots.set(root, id);
  }
  return id;
}

// An element comes before its attributes, and an attribute before the
// children of its element: the path of an attribute is the path of its
// element, so a shorter path sorts first, and the rank orders the attributes
// of one element.
export function orderKey(node: XNode): XKey {
  var state = orderStateOf();
  var path: number[] = [];
  var rank = 0;
  var current: XNode = node;
  if (node.nodeType === 2) {
    rank = 1;
    var owner = node.ownerElement;
    if (owner !== null && owner !== undefined) {
      current = owner;
    }
  }
  while (current !== null) {
    var parent = parentOf(current);
    if (parent === null) {
      break;
    }
    path.push(indexInParent(state, current));
    current = parent;
  }
  path.reverse();
  return { root: rootId(state, current), path: path, rank: rank };
}

export function compareKeys(a: XKey, b: XKey): number {
  if (a.root !== b.root) {
    return a.root - b.root;
  }
  var shared = Math.min(a.path.length, b.path.length);
  for (var index = 0; index < shared; index += 1) {
    if (a.path[index] !== b.path[index]) {
      return a.path[index]! - b.path[index]!;
    }
  }
  if (a.path.length !== b.path.length) {
    return a.path.length - b.path.length;
  }
  return a.rank - b.rank;
}

export function nodeSet(items: XNode[]): XValue {
  var unique: XNode[] = [];
  var seen = new Set<XNode>();
  for (var index = 0; index < items.length; index += 1) {
    var node = items[index];
    if (node && !seen.has(node)) {
      seen.add(node);
      unique.push(node);
    }
  }
  var keys = new Map<XNode, XKey>();
  unique.forEach(function (item) {
    keys.set(item, orderKey(item));
  });
  unique.sort(function (left: XNode, right: XNode) {
    return compareKeys(keys.get(left)!, keys.get(right)!);
  });
  return { k: 'nodes', items: unique };
}

export function resetOrderState(): void {
  orderState = null;
}
