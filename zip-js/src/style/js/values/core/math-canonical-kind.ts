import { isLengthUnit } from './normalize-length';
import type { CNode } from './math-canonical-types';

export function sameKindList(args: CNode[]): string | null {
  var common: string | null = null;
  for (var index = 0; index < args.length; index++) {
    var kind = nodeKind(args[index]!);
    if (kind === null) return null;
    common = common === null ? kind : combineSumKind(common, kind);
    if (common === null) return null;
  }
  return common;
}

function combineSumKind(left: string | null, right: string | null): string | null {
  if (left === null || right === null) return null;
  if (left === right) return left;
  if (
    (left === 'length' && right === 'percentage') ||
    (left === 'percentage' && right === 'length') ||
    (left === 'mixed' && (right === 'length' || right === 'percentage')) ||
    (right === 'mixed' && (left === 'length' || left === 'percentage'))
  ) {
    return 'mixed';
  }
  return null;
}

function combineProductKind(left: string | null, right: string | null): string | null {
  if (left === null || right === null) return null;
  if (left === 'number') return right;
  if (right === 'number') return left;
  return null;
}

export function nodeKind(node: CNode): string | null {
  if (node.kind === 'num') {
    if (node.unit === '') return 'number';
    if (node.unit === '%') return 'percentage';
    if (node.unit === 'deg') return 'angle';
    if (node.unit === 's') return 'time';
    if (node.unit === 'dppx') return 'resolution';
    if (isLengthUnit(node.unit)) return 'length';
    return null;
  }
  if (node.kind === 'word') return node.word === 'pi' || node.word === 'e' ? 'number' : null;
  if (node.kind === 'group') return nodeKind(node.node);
  if (node.kind === 'neg') return nodeKind(node.node);
  if (node.kind === 'sum') {
    var sumKind: string | null = null;
    for (var index = 0; index < node.terms.length; index++) {
      var termKind = nodeKind(node.terms[index]!.node);
      sumKind = sumKind === null ? termKind : combineSumKind(sumKind, termKind);
      if (sumKind === null) return null;
    }
    return sumKind;
  }
  if (node.kind === 'product') {
    var productKind: string | null = 'number';
    for (var factorIndex = 0; factorIndex < node.factors.length; factorIndex++) {
      productKind = combineProductKind(productKind, nodeKind(node.factors[factorIndex]!));
      if (productKind === null) return null;
    }
    return productKind;
  }
  if (node.kind === 'quotient') {
    var leftKind = nodeKind(node.left);
    var rightKind = nodeKind(node.right);
    if (leftKind === null || rightKind === null) return null;
    if (rightKind === 'number') return leftKind;
    if (leftKind === rightKind) return 'number';
    return null;
  }
  if (node.kind === 'call') {
    var argCount = node.args.length;
    if (node.name === 'progress' || node.name === 'progress-no-clamp') {
      return argCount === 3 ? 'number' : null;
    }
    if (node.name === 'sibling-index') return argCount === 0 ? 'number' : null;
    if (node.name === 'sign')
      return argCount === 1 && nodeKind(node.args[0]!) !== null ? 'number' : null;
    if (node.name === 'sin' || node.name === 'cos' || node.name === 'tan') {
      if (argCount !== 1) return null;
      var trigKind = nodeKind(node.args[0]!);
      return trigKind === 'number' || trigKind === 'angle' ? 'number' : null;
    }
    if (node.name === 'asin' || node.name === 'acos' || node.name === 'atan') {
      return argCount === 1 && nodeKind(node.args[0]!) === 'number' ? 'angle' : null;
    }
    if (node.name === 'atan2') {
      if (argCount !== 2) return null;
      return sameKindList(node.args) === null ? null : 'angle';
    }
    if (node.name === 'pow') {
      if (argCount !== 2) return null;
      return nodeKind(node.args[0]!) === 'number' && nodeKind(node.args[1]!) === 'number'
        ? 'number'
        : null;
    }
    if (node.name === 'sqrt' || node.name === 'exp') {
      return argCount === 1 && nodeKind(node.args[0]!) === 'number' ? 'number' : null;
    }
    if (node.name === 'log') {
      if (argCount !== 1 && argCount !== 2) return null;
      if (nodeKind(node.args[0]!) !== 'number') return null;
      if (argCount === 2 && nodeKind(node.args[1]!) !== 'number') return null;
      return 'number';
    }
    if (node.name === 'min' || node.name === 'max' || node.name === 'clamp') {
      if (node.name === 'clamp' && argCount !== 3) return null;
      if (node.name !== 'clamp' && argCount < 1) return null;
      return sameKindList(node.args);
    }
    if (node.name === 'abs') {
      return argCount === 1 ? nodeKind(node.args[0]!) : null;
    }
    if (node.name === 'hypot') {
      if (argCount < 1) return null;
      return sameKindList(node.args);
    }
    if (node.name === 'round') {
      if (argCount !== 1 && argCount !== 2) return null;
      return sameKindList(node.args);
    }
    if (node.name === 'mod' || node.name === 'rem') {
      if (argCount !== 2) return null;
      return sameKindList(node.args);
    }
    return null;
  }
  return null;
}

/** Returns the CSS type of one math function value, or null when invalid. */
