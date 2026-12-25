import type { XNode, XTest, XValue } from './types';
import { attributesOf, childrenOf, nodeSet, parentOf, rootOf, typeError } from './tree';

export function stringOf(node: XNode): string {
  if (node.nodeType === 2) {
    var attribute = node.value === undefined ? node.nodeValue : node.value;
    return attribute === null || attribute === undefined ? '' : String(attribute);
  }
  if (node.nodeType === 3 || node.nodeType === 4 || node.nodeType === 7 || node.nodeType === 8) {
    return node.nodeValue === null || node.nodeValue === undefined ? '' : String(node.nodeValue);
  }
  var out = '';
  var walk = function (parent: XNode): void {
    var child = parent.firstChild;
    while (child !== null && child !== undefined) {
      if (child.nodeType === 3 || child.nodeType === 4) {
        out += child.nodeValue === null ? '' : String(child.nodeValue);
      } else if (child.nodeType === 1) {
        walk(child);
      }
      child = child.nextSibling;
    }
  };
  walk(node);
  return out;
}

export function truthOf(value: XValue): boolean {
  if (value.k === 'nodes') {
    return value.items!.length > 0;
  }
  if (value.k === 'string') {
    return (value.v as string).length > 0;
  }
  if (value.k === 'number') {
    return value.v !== 0 && !isNaN(value.v as number);
  }
  return value.v as boolean;
}

export function stringOfValue(value: XValue): string {
  if (value.k === 'nodes') {
    return value.items!.length === 0 ? '' : stringOf(value.items![0]!);
  }
  if (value.k === 'number') {
    return String(value.v);
  }
  if (value.k === 'boolean') {
    return value.v ? 'true' : 'false';
  }
  return value.v as string;
}

export function nodesOf(value: XValue): XNode[] {
  if (value.k !== 'nodes') {
    throw typeError('the expression is not a node-set');
  }
  return value.items!;
}

export function testNode(node: XNode, test: XTest, axis: string): boolean {
  if (test.k === 'any') {
    return axis === 'attribute' ? node.nodeType === 2 : node.nodeType === 1;
  }
  if (test.k === 'name') {
    if (axis === 'attribute') {
      return node.nodeType === 2 && node.localName === test.name;
    }
    return node.nodeType === 1 && node.localName === test.name;
  }
  switch (test.name) {
    case 'text':
      return node.nodeType === 3;
    case 'comment':
      return node.nodeType === 8;
    case 'processing-instruction':
      return node.nodeType === 7;
    case 'node':
      return true;
    default:
      return false;
  }
}

export function axisNodes(node: XNode, axis: string): XNode[] {
  var out: XNode[] = [];
  var index: number;
  switch (axis) {
    case 'self':
      out.push(node);
      break;
    case 'child':
      return childrenOf(node);
    case 'attribute':
      return attributesOf(node);
    case 'parent': {
      var parent = parentOf(node);
      if (parent !== null) {
        out.push(parent);
      }
      break;
    }
    case 'ancestor': {
      var current = parentOf(node);
      while (current !== null) {
        out.push(current);
        current = parentOf(current);
      }
      break;
    }
    case 'ancestor-or-self': {
      out.push(node);
      var walk = parentOf(node);
      while (walk !== null) {
        out.push(walk);
        walk = parentOf(walk);
      }
      break;
    }
    case 'descendant': {
      var gather = function (parent: XNode): void {
        var child = parent.firstChild;
        while (child !== null && child !== undefined) {
          out.push(child);
          gather(child);
          child = child.nextSibling;
        }
      };
      gather(node);
      break;
    }
    case 'descendant-or-self': {
      out.push(node);
      var descend = function (parent: XNode): void {
        var child = parent.firstChild;
        while (child !== null && child !== undefined) {
          out.push(child);
          descend(child);
          child = child.nextSibling;
        }
      };
      descend(node);
      break;
    }
    case 'following-sibling': {
      var sibling = node.nextSibling;
      while (sibling !== null && sibling !== undefined) {
        out.push(sibling);
        sibling = sibling.nextSibling;
      }
      break;
    }
    case 'preceding-sibling': {
      var previous = node.previousSibling;
      while (previous !== null && previous !== undefined) {
        out.push(previous);
        previous = previous.previousSibling;
      }
      break;
    }
    case 'following':
    case 'preceding': {
      var all: XNode[] = axisNodes(rootOf(node), 'descendant-or-self');
      var position = all.indexOf(node);
      if (position < 0) {
        return out;
      }
      var self = node;
      for (index = 0; index < all.length; index += 1) {
        var candidate = all[index]!;
        var inside = candidate === self;
        var walkUp: XNode | null = candidate;
        while (!inside && walkUp !== null) {
          walkUp = parentOf(walkUp);
          inside = walkUp === self;
        }
        if (inside) {
          continue;
        }
        if (axis === 'following' && index > position) {
          out.push(candidate);
        }
        if (axis === 'preceding' && index < position) {
          out.push(candidate);
        }
      }
      break;
    }
    default:
      break;
  }
  return out;
}

export function idNodes(document: XNode | null | undefined, argument: unknown): XValue {
  if (document === null || document === undefined) {
    return nodeSet([]);
  }
  var wanted = String(argument).split(/\s+/);
  var set = new Set<string>();
  wanted.forEach(function (token: string) {
    if (token.length > 0) {
      set.add(token);
    }
  });
  if (set.size === 0) {
    return nodeSet([]);
  }
  var found: XNode[] = [];
  var walk = function (node: XNode): void {
    if (node.nodeType === 1) {
      var id = node.getAttribute ? node.getAttribute('id') : null;
      if (id !== null && set.has(id)) {
        found.push(node);
      }
    }
    var child = node.firstChild;
    while (child !== null && child !== undefined) {
      walk(child);
      child = child.nextSibling;
    }
  };
  walk(document);
  return nodeSet(found);
}

export function numbersOf(value: XValue): number {
  if (value.k === 'number') {
    return value.v as number;
  }
  if (value.k === 'boolean') {
    return value.v ? 1 : 0;
  }
  return Number(stringOfValue(value));
}

export function compareValues(op: string, left: XValue, right: XValue): XValue {
  if (op === '=' || op === '!=') {
    var equal: boolean;
    if (left.k === 'nodes' && right.k === 'nodes') {
      equal = false;
      for (var outer = 0; outer < left.items!.length && !equal; outer += 1) {
        for (var inner = 0; inner < right.items!.length; inner += 1) {
          if (stringOf(left.items![outer]!) === stringOf(right.items![inner]!)) {
            equal = true;
            break;
          }
        }
      }
    } else if (left.k === 'nodes' || right.k === 'nodes') {
      var nodes: XValue = left.k === 'nodes' ? left : right;
      var other: XValue = left.k === 'nodes' ? right : left;
      var wanted = stringOfValue(other);
      equal = false;
      for (var index = 0; index < nodes.items!.length; index += 1) {
        if (stringOf(nodes.items![index]!) === wanted) {
          equal = true;
          break;
        }
      }
    } else if (left.k === 'boolean' || right.k === 'boolean') {
      equal = truthOf(left) === truthOf(right);
    } else if (left.k === 'number' || right.k === 'number') {
      equal = numbersOf(left) === numbersOf(right);
    } else {
      equal = stringOfValue(left) === stringOfValue(right);
    }
    return { k: 'boolean', v: op === '=' ? equal : !equal };
  }
  var a = numbersOf(left);
  var b = numbersOf(right);
  switch (op) {
    case '<':
      return { k: 'boolean', v: a < b };
    case '>':
      return { k: 'boolean', v: a > b };
    case '<=':
      return { k: 'boolean', v: a <= b };
    default:
      return { k: 'boolean', v: a >= b };
  }
}
