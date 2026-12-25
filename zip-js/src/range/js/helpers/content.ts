import type { DocumentNode, RangeBoundaryPoint, RangeStateLike, TextNode } from './types';
import {
  cloneWithData,
  comparePoints,
  cutAfter,
  cutBefore,
  data,
  followingSiblings,
  indexOf,
  isCharacter,
  isInclusiveAncestor,
  nodeLength,
  pathOf,
  precedingSiblings,
  replaceData,
  rootOf,
} from './nodes';

function commonAncestor(range: RangeStateLike): Node | null {
  var container: Node | null = range.__start.node;
  while (!isInclusiveAncestor(container, range.__end.node)) {
    container = container.parentNode;
    if (container === null) {
      return null;
    }
  }
  return container;
}

function containedIn(node: Node, range: RangeStateLike) {
  if (rootOf(node) !== rootOf(range.__start.node)) {
    return false;
  }
  return (
    comparePoints(node, 0, range.__start.node, range.__start.offset) > 0 &&
    comparePoints(node, nodeLength(node), range.__end.node, range.__end.offset) < 0
  );
}

// The children of the common ancestor that contain a boundary node.
function partialChildren(range: RangeStateLike): {
  common: Node | null;
  first: Node | null;
  last: Node | null;
} {
  var common = commonAncestor(range);
  var startNode = range.__start.node;
  var endNode = range.__end.node;
  var first: Node | null = null;
  var last: Node | null = null;
  if (startNode !== common) {
    first = startNode;
    while (first.parentNode !== common) {
      first = first.parentNode!;
    }
  }
  if (endNode !== common) {
    last = endNode;
    while (last.parentNode !== common) {
      last = last.parentNode!;
    }
  }
  return { common: common, first: first, last: last };
}

function containedChildren(
  range: RangeStateLike,
  common: Node,
  first: Node | null,
  last: Node | null,
): Node[] {
  var children: Node[] = [];
  var from = first === null ? range.__start.offset : indexOf(first) + 1;
  var to = last === null ? range.__end.offset : indexOf(last);
  var all = common.childNodes;
  for (var i = from; i < to && i < all.length; i++) {
    children.push(all[i]!);
  }
  return children;
}

// The containers of the levels below `root`, one per ancestor of the
// boundary node, nested from `target` down to the level of the boundary.
//
// A boundary that sits inside a chain of elements keeps that chain in the
// fragment: the standard wraps the content of each level in a shallow clone
// of the ancestor of that level. One flat container drops the ancestors
// between the partially contained child and the boundary node.
function levelContainers(
  root: Node,
  node: Node,
  target: Node,
): { path: Node[]; rootDepth: number; containers: Node[] } | null {
  var path = pathOf(node);
  var rootDepth = path.lastIndexOf(root);
  if (rootDepth === -1) {
    return null;
  }
  // A character-data node holds no child, so its clone is the data of the
  // boundary slice and the levels stop at its parent.
  var limit = isCharacter(node) ? path.length - 1 : path.length;
  var containers: Node[] = [target];
  for (var depth = rootDepth + 1; depth < limit; depth++) {
    var clone = path[depth]!.cloneNode(false);
    containers[containers.length - 1]!.appendChild(clone);
    containers.push(clone);
  }
  return { path: path, rootDepth: rootDepth, containers: containers };
}

// Moves the suffix of `root` after the boundary point into `target`.
function moveAfter(root: Node, node: Node, offset: number, target: Node) {
  var levels = levelContainers(root, node, target);
  if (levels === null) {
    return;
  }
  var deepest = levels.containers[levels.containers.length - 1]!;
  if (isCharacter(node)) {
    deepest.appendChild(cloneWithData(node, data(node).slice(offset)));
    replaceData(node, data(node).slice(0, offset));
  } else {
    var children = node.childNodes;
    while (children.length > offset) {
      deepest.appendChild(children[offset]!);
    }
  }
  for (var level = levels.path.length - 1; level > levels.rootDepth; level--) {
    var container = levels.containers[level - levels.rootDepth - 1]!;
    followingSiblings(levels.path[level]!).forEach(function (sibling) {
      container.appendChild(sibling);
    });
  }
}

// The container of the prefix side of a boundary: the siblings of each level
// come before the clone of the element of that level, so the levels are built
// in order. The prefix side cannot use [`levelContainers`]: it would put the
// clone of the boundary ancestor ahead of the siblings that come before it.
function prefixContainer(root: Node, node: Node, target: Node, move: boolean): Node | null {
  var path = pathOf(node);
  var rootDepth = path.lastIndexOf(root);
  if (rootDepth === -1) {
    return null;
  }
  var container = target;
  for (var depth = rootDepth + 1; depth < path.length; depth++) {
    precedingSiblings(path[depth]!).forEach(function (sibling) {
      container.appendChild(move ? sibling : sibling.cloneNode(true));
    });
    // The boundary content belongs to the container of its parent, so a
    // character-data node adds no level of its own.
    if (isCharacter(node) && depth === path.length - 1) {
      break;
    }
    var clone = path[depth]!.cloneNode(false);
    container.appendChild(clone);
    container = clone;
  }
  return container;
}

// Moves the prefix of `root` before the boundary point into `target`.
function moveBefore(root: Node, node: Node, offset: number, target: Node) {
  var container = prefixContainer(root, node, target, true);
  if (container === null) {
    return;
  }
  if (isCharacter(node)) {
    container.appendChild(cloneWithData(node, data(node).slice(0, offset)));
    replaceData(node, data(node).slice(offset));
  } else {
    for (var index = 0; index < offset && node.childNodes.length > 0; index++) {
      container.appendChild(node.childNodes[0]!);
    }
  }
}

function deleteAfter(root: Node, node: Node, offset: number) {
  cutAfter(node, offset);
  var current: Node = node;
  while (current !== root) {
    followingSiblings(current).forEach(function (sibling) {
      sibling.parentNode!.removeChild(sibling);
    });
    current = current.parentNode!;
  }
}

function deleteBefore(root: Node, node: Node, offset: number) {
  cutBefore(node, offset);
  var path = pathOf(node);
  var rootDepth = path.lastIndexOf(root);
  if (rootDepth === -1) {
    return;
  }
  for (var depth = rootDepth + 1; depth < path.length; depth++) {
    precedingSiblings(path[depth]!).forEach(function (sibling) {
      sibling.parentNode!.removeChild(sibling);
    });
  }
}

// A boundary character-data node is cloned even when the slice is empty.
//
// The standard clones the partially contained child and sets its data to the
// substring, and a substring of length zero is still a node: a range that
// ends at offset 0 of a text node leaves an empty text node in the fragment,
// as the suite checks. Dropping it changes the child count of the clone.
function cloneAfter(root: Node, node: Node, offset: number, target: Node) {
  var levels = levelContainers(root, node, target);
  if (levels === null) {
    return;
  }
  var deepest = levels.containers[levels.containers.length - 1]!;
  if (isCharacter(node)) {
    deepest.appendChild(cloneWithData(node, data(node).slice(offset)));
  } else {
    var children = node.childNodes;
    for (var index = offset; index < children.length; index++) {
      deepest.appendChild(children[index]!.cloneNode(true));
    }
  }
  for (var level = levels.path.length - 1; level > levels.rootDepth; level--) {
    var container = levels.containers[level - levels.rootDepth - 1]!;
    followingSiblings(levels.path[level]!).forEach(function (sibling) {
      container.appendChild(sibling.cloneNode(true));
    });
  }
}

function cloneBefore(root: Node, node: Node, offset: number, target: Node) {
  var container = prefixContainer(root, node, target, false);
  if (container === null) {
    return;
  }
  if (isCharacter(node)) {
    container.appendChild(cloneWithData(node, data(node).slice(0, offset)));
  } else {
    var children = node.childNodes;
    for (var index = 0; index < offset; index++) {
      container.appendChild(children[index]!.cloneNode(true));
    }
  }
}

// The point a range collapses to once its content is removed.
//
// The standard keeps the start when the start node is an ancestor container
// of the end node, and otherwise names the ancestor of the start node that
// sits just above the end node. The point is read before the tree changes.
function collapsePoint(startNode: Node, startOffset: number, endNode: Node): RangeBoundaryPoint {
  if (startNode === endNode || isInclusiveAncestor(startNode, endNode)) {
    return { node: startNode, offset: startOffset };
  }
  var reference: Node = startNode;
  while (reference.parentNode !== null && !isInclusiveAncestor(reference.parentNode, endNode)) {
    reference = reference.parentNode;
  }
  return { node: reference.parentNode!, offset: indexOf(reference) + 1 };
}
// Splits a character-data node the way the standard does.
//
// `splitText` owns the move of every live boundary point past the cut; a
// manual data write would report a data replacement instead, and that record
// collapses a point that sits past the cut to the offset of the write, which
// is 0 here.
function splitAt(node: Node, offset: number): Node {
  if (typeof (node as TextNode).splitText === 'function') {
    return (node as TextNode).splitText!(offset);
  }
  var text = data(node);
  var tail = (node.ownerDocument as unknown as DocumentNode).createTextNode(text.slice(offset));
  replaceData(node, text.slice(0, offset));
  if (node.parentNode !== null) {
    node.parentNode.insertBefore(tail, node.nextSibling);
  }
  return tail;
}

// Live ranges. Each mutation is appended to one log, and a range applies the
// records that happened since its last read. Cost then follows the reads of a
// range, not the number of ranges alive at the same time, which the range
// matrices make very large.

export {
  commonAncestor,
  containedIn,
  partialChildren,
  containedChildren,
  levelContainers,
  moveAfter,
  prefixContainer,
  moveBefore,
  deleteAfter,
  deleteBefore,
  cloneAfter,
  cloneBefore,
  collapsePoint,
  splitAt,
};
