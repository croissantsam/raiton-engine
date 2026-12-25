import type { MathNode, CNode, SumTerm } from './math-canonical-types';
import {
  ABSOLUTE_LENGTHS,
  ANGLE_FACTORS,
  TIME_FACTORS,
  RESOLUTION_FACTORS,
} from './math-canonical-types';
import { nodeKind, sameKindList } from './math-canonical-kind';

export type UnitResolver = (value: number, unit: string) => { value: number; unit: string } | null;

function canonicalUnit(
  value: number,
  rawUnit: string,
  resolve?: UnitResolver,
): { value: number; unit: string } {
  var unit = rawUnit.toLowerCase();
  if (unit === '' || unit === '%') return { value: value, unit: unit };
  if (ABSOLUTE_LENGTHS[unit] !== undefined) {
    return { value: value * ABSOLUTE_LENGTHS[unit]!, unit: 'px' };
  }
  if (ANGLE_FACTORS[unit] !== undefined) {
    return { value: value * ANGLE_FACTORS[unit]!, unit: 'deg' };
  }
  if (TIME_FACTORS[unit] !== undefined) {
    return { value: value * TIME_FACTORS[unit]!, unit: 's' };
  }
  if (RESOLUTION_FACTORS[unit] !== undefined) {
    return { value: value * RESOLUTION_FACTORS[unit]!, unit: 'dppx' };
  }
  if (resolve !== undefined) {
    var resolved = resolve(value, unit);
    if (resolved !== null) return resolved;
  }
  return { value: value, unit: unit };
}

function unitRank(unit: string): number {
  if (unit === '') return 0;
  if (unit === '%') return 1;
  return 2;
}

function compareUnits(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function negateNode(node: CNode): CNode {
  if (node.kind === 'num') return { kind: 'num', value: -node.value, unit: node.unit };
  if (node.kind === 'sum') {
    return {
      kind: 'sum',
      terms: node.terms.map(function (term) {
        return { sign: -term.sign, node: term.node };
      }),
    };
  }
  if (node.kind === 'neg') return node.node;
  if (node.kind === 'product') {
    return normalizeProduct([{ kind: 'num', value: -1, unit: '' }, node]);
  }
  return { kind: 'neg', node: node };
}

function applySign(node: CNode, sign: number): CNode {
  return sign < 0 ? negateNode(node) : node;
}

function foldSum(rawTerms: SumTerm[]): CNode {
  var numeric: Array<{ unit: string; total: number; order: number }> = [];
  var byUnit: Record<string, number> = Object.create(null);
  var others: SumTerm[] = [];
  for (var termIndex = 0; termIndex < rawTerms.length; termIndex++) {
    var term = rawTerms[termIndex]!;
    if (term.node.kind === 'num') {
      var unit = term.node.unit;
      var signed = term.sign * term.node.value;
      if (byUnit[unit] === undefined) {
        byUnit[unit] = numeric.length;
        numeric.push({ unit: unit, total: signed, order: numeric.length });
      } else {
        numeric[byUnit[unit]!]!.total += signed;
      }
    } else {
      others.push(term);
    }
  }
  var entries: Array<{
    sign: number;
    node: CNode;
    rank: number;
    unit: string;
    order: number;
  }> = [];
  for (var numericIndex = 0; numericIndex < numeric.length; numericIndex++) {
    var entry = numeric[numericIndex]!;
    var total = entry.total;
    var sign = 1;
    if (total < 0) {
      sign = -1;
      total = -total;
    } else if (Object.is(total, -0)) {
      total = 0;
    }
    if (total === 0) sign = 1;
    entries.push({
      sign: sign,
      node: { kind: 'num', value: total, unit: entry.unit },
      rank: unitRank(entry.unit),
      unit: entry.unit,
      order: entry.order,
    });
  }
  entries.sort(function (left, right) {
    if (left.rank !== right.rank) return left.rank - right.rank;
    if (left.rank === 2) {
      var byUnitOrder = compareUnits(left.unit, right.unit);
      if (byUnitOrder !== 0) return byUnitOrder;
    }
    return left.order - right.order;
  });
  for (var otherIndex = 0; otherIndex < others.length; otherIndex++) {
    entries.push({
      sign: others[otherIndex]!.sign,
      node: others[otherIndex]!.node,
      rank: 3,
      unit: '',
      order: numeric.length + otherIndex,
    });
  }
  if (entries.length === 1) {
    return applySign(entries[0]!.node, entries[0]!.sign);
  }
  return {
    kind: 'sum',
    terms: entries.map(function (item) {
      return { sign: item.sign, node: item.node };
    }),
  };
}

function flattenSum(node: CNode, sign: number, terms: SumTerm[]): void {
  if (node.kind === 'sum') {
    for (var index = 0; index < node.terms.length; index++) {
      var term = node.terms[index]!;
      terms.push({ sign: sign * term.sign, node: term.node });
    }
    return;
  }
  terms.push({ sign: sign, node: node });
}

function distributeGroup(inner: CNode, factor: number): CNode | null {
  if (inner.kind === 'num') {
    return { kind: 'num', value: inner.value * factor, unit: inner.unit };
  }
  if (inner.kind === 'sum') {
    var allNumeric = inner.terms.every(function (term) {
      return term.node.kind === 'num';
    });
    if (!allNumeric) return null;
    var scaled: SumTerm[] = [];
    for (var index = 0; index < inner.terms.length; index++) {
      var term = inner.terms[index]!;
      var numeric = term.node as { kind: 'num'; value: number; unit: string };
      var value = numeric.value * factor;
      var sign = term.sign;
      if (value < 0) {
        sign = -sign;
        value = -value;
      }
      scaled.push({ sign: sign, node: { kind: 'num', value: value, unit: numeric.unit } });
    }
    return foldSum(scaled);
  }
  return null;
}

function normalizeProduct(inputs: CNode[]): CNode {
  var flat: CNode[] = [];
  for (var index = 0; index < inputs.length; index++) {
    var input = inputs[index]!;
    if (input.kind === 'product') {
      for (var innerIndex = 0; innerIndex < input.factors.length; innerIndex++) {
        flat.push(input.factors[innerIndex]!);
      }
    } else if (input.kind === 'group' && input.node.kind === 'product') {
      for (var groupIndex = 0; groupIndex < input.node.factors.length; groupIndex++) {
        flat.push(input.node.factors[groupIndex]!);
      }
    } else {
      flat.push(input);
    }
  }
  var numeric = 1;
  var hasNumeric = false;
  var others: CNode[] = [];
  for (var factorIndex = 0; factorIndex < flat.length; factorIndex++) {
    var factor = flat[factorIndex]!;
    if (factor.kind === 'num' && factor.unit === '') {
      numeric *= factor.value;
      hasNumeric = true;
    } else {
      others.push(factor);
    }
  }
  if (hasNumeric) {
    if (others.length === 0) return { kind: 'num', value: numeric, unit: '' };
    if (others.length === 1 && others[0]!.kind === 'num') {
      return {
        kind: 'num',
        value: others[0]!.value * numeric,
        unit: others[0]!.unit,
      };
    }
    if (others.length === 1 && others[0]!.kind === 'group') {
      var distributed = distributeGroup(others[0]!.node, numeric);
      if (distributed !== null) return distributed;
    }
  }
  var ordered: CNode[] = [];
  if (hasNumeric) ordered.push({ kind: 'num', value: numeric, unit: '' });
  for (var literalIndex = 0; literalIndex < others.length; literalIndex++) {
    if (others[literalIndex]!.kind === 'num') ordered.push(others[literalIndex]!);
  }
  for (var restIndex = 0; restIndex < others.length; restIndex++) {
    if (others[restIndex]!.kind !== 'num') ordered.push(others[restIndex]!);
  }
  if (ordered.length === 1) return ordered[0]!;
  return { kind: 'product', factors: ordered };
}

function isNoneNode(node: CNode): boolean {
  return node.kind === 'word' && node.word === 'none';
}

function hasNoneNode(node: CNode): boolean {
  if (isNoneNode(node)) return true;
  if (node.kind === 'neg') return hasNoneNode(node.node);
  if (node.kind === 'group') return hasNoneNode(node.node);
  if (node.kind === 'sum') {
    return node.terms.some(function (term) {
      return hasNoneNode(term.node);
    });
  }
  if (node.kind === 'product') {
    return node.factors.some(function (factor) {
      return hasNoneNode(factor);
    });
  }
  if (node.kind === 'quotient') return hasNoneNode(node.left) || hasNoneNode(node.right);
  if (node.kind === 'call') {
    return node.args.some(function (arg) {
      return hasNoneNode(arg);
    });
  }
  return false;
}

function foldNumeric(name: string, args: CNode[]): CNode | null {
  if (name === 'clamp') {
    if (args.length !== 3) return null;
    if (args[0]!.kind !== 'num' || args[1]!.kind !== 'num' || args[2]!.kind !== 'num') return null;
    var clampMin = args[0] as { kind: 'num'; value: number; unit: string };
    var clampMiddle = args[1] as { kind: 'num'; value: number; unit: string };
    var clampMax = args[2] as { kind: 'num'; value: number; unit: string };
    if (clampMin.unit !== clampMiddle.unit || clampMin.unit !== clampMax.unit) return null;
    if (!foldableUnit(clampMin.unit)) return null;
    return {
      kind: 'num',
      value: Math.max(clampMin.value, Math.min(clampMiddle.value, clampMax.value)),
      unit: clampMin.unit,
    };
  }
  if (args.length === 0) return null;
  if (args[0]!.kind !== 'num') return null;
  var first = args[0] as { kind: 'num'; value: number; unit: string };
  if (!foldableUnit(first.unit)) return null;
  var folded = first.value;
  for (var index = 0; index < args.length; index++) {
    var arg = args[index]!;
    if (arg.kind !== 'num' || arg.unit !== first.unit) return null;
    var numeric = arg as { kind: 'num'; value: number; unit: string };
    folded = name === 'min' ? Math.min(folded, numeric.value) : Math.max(folded, numeric.value);
  }
  return { kind: 'num', value: folded, unit: first.unit };
}

function foldableUnit(unit: string): boolean {
  return unit === '' || unit === 'px' || unit === 'deg' || unit === 's' || unit === 'dppx';
}

export function normalize(node: MathNode, resolve?: UnitResolver): CNode | null {
  if (node.kind === 'num') {
    var canonical = canonicalUnit(node.value, node.unit, resolve);
    return { kind: 'num', value: canonical.value, unit: canonical.unit };
  }
  if (node.kind === 'word') {
    if (node.word === 'nan') return { kind: 'num', value: NaN, unit: '' };
    if (node.word === 'infinity') return { kind: 'num', value: Infinity, unit: '' };
    if (node.word === 'pi' || node.word === 'e' || node.word === 'none') {
      return { kind: 'word', word: node.word };
    }
    return null;
  }
  if (node.kind === 'group') {
    var innerGroup = normalize(node.node, resolve);
    if (innerGroup === null) return null;
    if (innerGroup.kind === 'num' || innerGroup.kind === 'word') return innerGroup;
    return { kind: 'group', node: innerGroup };
  }
  if (node.kind === 'neg') {
    var operand = normalize(node.operand, resolve);
    if (operand === null) return null;
    return negateNode(operand);
  }
  if (node.kind === 'call') {
    if (node.name === 'calc') {
      if (node.args.length !== 1) return null;
      return normalize(node.args[0]!, resolve);
    }
    if (node.name === 'progress' || node.name === 'progress-no-clamp') {
      if (node.args.length !== 3) return null;
      var progressArgs: CNode[] = [];
      for (var pi = 0; pi < node.args.length; pi++) {
        var progressArg = normalize(node.args[pi]!, resolve);
        if (progressArg === null || hasNoneNode(progressArg)) return null;
        progressArgs.push(progressArg);
      }
      if (sameKindList(progressArgs) === null) return null;
      var progressFold = foldProgress(node.name === 'progress-no-clamp', progressArgs);
      if (progressFold !== null) return progressFold;
      return { kind: 'call', name: node.name, args: progressArgs };
    }
    if (node.name === 'min' || node.name === 'max' || node.name === 'clamp') {
      if (node.args.length === 0) return null;
      if (node.name === 'clamp' && node.args.length !== 3) return null;
      var args: CNode[] = [];
      for (var ai = 0; ai < node.args.length; ai++) {
        var argNode = normalize(node.args[ai]!, resolve);
        if (argNode === null) return null;
        args.push(argNode);
      }
      if (node.name === 'clamp') {
        if (isNoneNode(args[1]!)) return null;
        var minNone = isNoneNode(args[0]!);
        var maxNone = isNoneNode(args[2]!);
        if (minNone || maxNone) {
          var middleArg = args[1]!;
          var otherArg = minNone ? args[2]! : args[0]!;
          if (minNone && maxNone) return middleArg;
          var rebuilt = minNone ? 'min' : 'max';
          var pair = minNone ? [middleArg, otherArg] : [otherArg, middleArg];
          if (sameKindList(pair) === null) return null;
          var pairFold = foldNumeric(rebuilt, pair);
          if (pairFold !== null) return pairFold;
          return { kind: 'call', name: rebuilt, args: pair };
        }
      }
      if (hasNoneNode({ kind: 'call', name: node.name, args: args })) return null;
      if (sameKindList(args) === null) return null;
      if (node.name !== 'clamp' && args.length === 1) return args[0]!;
      var folded = foldNumeric(node.name, args);
      if (folded !== null) return folded;
      return { kind: 'call', name: node.name, args: args };
    }
    var normalizedArgs: CNode[] = [];
    for (var argIndex = 0; argIndex < node.args.length; argIndex++) {
      var normalizedArg = normalize(node.args[argIndex]!, resolve);
      if (normalizedArg === null) return null;
      normalizedArgs.push(normalizedArg);
    }
    if (node.name === 'abs' && normalizedArgs.length === 1) {
      var absArg = normalizedArgs[0]!;
      if (absArg.kind === 'num') {
        return { kind: 'num', value: Math.abs(absArg.value), unit: absArg.unit };
      }
      if (nodeKind(absArg) === null) return null;
      return { kind: 'call', name: 'abs', args: normalizedArgs };
    }
    var callNode: CNode = { kind: 'call', name: node.name, args: normalizedArgs };
    if (hasNoneNode(callNode)) return null;
    if (nodeKind(callNode) === null) return null;
    return callNode;
  }
  if (node.op === '+') {
    var leftSum = normalize(node.left, resolve);
    var rightSum = normalize(node.right, resolve);
    if (leftSum === null || rightSum === null) return null;
    var sumTerms: SumTerm[] = [];
    flattenSum(leftSum, 1, sumTerms);
    flattenSum(rightSum, 1, sumTerms);
    return foldSum(sumTerms);
  }
  if (node.op === '-') {
    var leftDiff = normalize(node.left, resolve);
    var rightDiff = normalize(node.right, resolve);
    if (leftDiff === null || rightDiff === null) return null;
    var diffTerms: SumTerm[] = [];
    flattenSum(leftDiff, 1, diffTerms);
    flattenSum(rightDiff, -1, diffTerms);
    return foldSum(diffTerms);
  }
  if (node.op === '*') {
    var leftProd = normalize(node.left, resolve);
    var rightProd = normalize(node.right, resolve);
    if (leftProd === null || rightProd === null) return null;
    return normalizeProduct([leftProd, rightProd]);
  }
  var leftDiv = normalize(node.left, resolve);
  var rightDiv = normalize(node.right, resolve);
  if (leftDiv === null || rightDiv === null) return null;
  if (rightDiv.kind === 'num') {
    if (leftDiv.kind === 'num' && leftDiv.unit === rightDiv.unit) {
      return { kind: 'num', value: leftDiv.value / rightDiv.value, unit: '' };
    }
    if (rightDiv.unit !== '') return { kind: 'quotient', left: leftDiv, right: rightDiv };
    if (rightDiv.value === 0) {
      return {
        kind: 'num',
        value: leftDiv.kind === 'num' ? leftDiv.value / 0 : NaN,
        unit: leftDiv.kind === 'num' ? leftDiv.unit : '',
      };
    }
    return normalizeProduct([leftDiv, { kind: 'num', value: 1 / rightDiv.value, unit: '' }]);
  }
  return { kind: 'quotient', left: leftDiv, right: rightDiv };
}

function foldProgress(noClamp: boolean, args: CNode[]): CNode | null {
  if (args[0]!.kind !== 'num' || args[1]!.kind !== 'num' || args[2]!.kind !== 'num') return null;
  var valueArg = args[0] as { kind: 'num'; value: number; unit: string };
  var startArg = args[1] as { kind: 'num'; value: number; unit: string };
  var endArg = args[2] as { kind: 'num'; value: number; unit: string };
  if (valueArg.unit !== startArg.unit || valueArg.unit !== endArg.unit) return null;
  var span = endArg.value - startArg.value;
  var offset = valueArg.value - startArg.value;
  var result: number;
  if (span === 0) {
    if (!noClamp) return { kind: 'num', value: 0, unit: '' };
    if (offset > 0) result = Infinity;
    else if (offset < 0) result = -Infinity;
    else result = 0;
  } else {
    result = offset / span;
    if (!noClamp) result = Math.min(1, Math.max(0, result));
  }
  return { kind: 'num', value: result, unit: '' };
}
