// Parsing and serialization of the alignment longhands, the gap longhands and
// the `gap`, `place-content`, `place-items` and `place-self` shorthands. The
// legacy `grid-gap`, `grid-row-gap` and `grid-column-gap` names are aliases of
// the modern properties.

import { splitValueTokens } from './env';
import {
  calcExpression,
  fmtNum,
  isLengthUnit,
  lengthFactor,
  normalizeLength,
  numericToken,
} from './normalize-length';
import { canonicalMathFunction } from './math-canonical';
import type { StyleCtx, SvgDef } from './state';
import type { StyleItem } from './computed-values';
import {
  expandGridShorthand,
  gridShorthandValue,
  isGridLonghand,
  isGridShorthand,
  prepareGridValue,
} from './grid';
import {
  parseAnimationRange,
  parseInsetList,
  scrollTimelineShorthand,
  viewTimelineShorthand,
} from './timeline-props';
import { expandListStyleShorthand, listStyleShorthandValue } from './list-values';
import {
  MASK_SHORTHAND_LONGHANDS,
  expandMaskShorthand,
  maskShorthandValue,
} from './mask-values';
import {
  expandScrollSnapShorthand,
  scrollSnapShorthandValue,
} from './scroll-snap-values';
import { containerShorthandValue, expandContainerShorthand } from './container-values';
import { blockStepShorthandValue, expandBlockStepShorthand } from './block-step';
import { SIZE_PROPERTIES, checkSizeToken } from './declaration-grammars';

var WIDE = /^(?:inherit|initial|unset|revert|revert-layer)$/;

var WEBKIT_ALIASES: Record<string, string> = {
  '-webkit-align-content': 'align-content',
  '-webkit-align-items': 'align-items',
  '-webkit-align-self': 'align-self',
  '-webkit-flex': 'flex',
  '-webkit-flex-basis': 'flex-basis',
  '-webkit-flex-direction': 'flex-direction',
  '-webkit-flex-flow': 'flex-flow',
  '-webkit-flex-grow': 'flex-grow',
  '-webkit-flex-shrink': 'flex-shrink',
  '-webkit-flex-wrap': 'flex-wrap',
  '-webkit-justify-content': 'justify-content',
  '-webkit-order': 'order',
};

export function canonicalProperty(name: string): string {
  if (name === 'grid-row-gap') return 'row-gap';
  if (name === 'grid-column-gap') return 'column-gap';
  if (name === 'grid-gap') return 'gap';
  if (name === 'color-adjust') return 'print-color-adjust';
  var alias = WEBKIT_ALIASES[name];
  return alias === undefined ? name : alias;
}

export function isShorthand(name: string): boolean {
  return (
    name === 'gap' ||
    name === 'place-content' ||
    name === 'place-items' ||
    name === 'place-self' ||
    name === 'flex' ||
    name === 'flex-flow' ||
    name === 'margin' ||
    name === 'padding' ||
    name === 'container' ||
    name === 'list-style' ||
    name === 'mask' ||
    name === 'scroll-margin' ||
    name === 'scroll-margin-block' ||
    name === 'scroll-margin-inline' ||
    name === 'scroll-padding' ||
    name === 'scroll-padding-block' ||
    name === 'scroll-padding-inline' ||
    name === 'block-step' ||
    name === 'size' ||
    name === 'min-size' ||
    name === 'max-size' ||
    name === 'grid-template' ||
    name === 'scroll-timeline' ||
    name === 'view-timeline' ||
    name === 'animation-range' ||
    name === 'overscroll-behavior' ||
    isGridShorthand(name)
  );
}

export function shorthandLonghands(name: string): string[] | null {
  if (name === 'gap') return ['row-gap', 'column-gap'];
  if (name === 'place-content') return ['align-content', 'justify-content'];
  if (name === 'place-items') return ['align-items', 'justify-items'];
  if (name === 'place-self') return ['align-self', 'justify-self'];
  if (name === 'flex') return ['flex-grow', 'flex-shrink', 'flex-basis'];
  if (name === 'flex-flow') return ['flex-direction', 'flex-wrap'];
  if (name === 'margin' || name === 'padding') {
    return [name + '-top', name + '-right', name + '-bottom', name + '-left'];
  }
  if (name === 'container') return ['container-name', 'container-type'];
  if (name === 'list-style') return ['list-style-position', 'list-style-image', 'list-style-type'];
  if (name === 'mask') return MASK_SHORTHAND_LONGHANDS.slice();
  if (name === 'scroll-margin') {
    return ['scroll-margin-top', 'scroll-margin-right', 'scroll-margin-bottom', 'scroll-margin-left'];
  }
  if (name === 'scroll-padding') {
    return ['scroll-padding-top', 'scroll-padding-right', 'scroll-padding-bottom', 'scroll-padding-left'];
  }
  if (name === 'scroll-margin-block') return ['scroll-margin-block-start', 'scroll-margin-block-end'];
  if (name === 'scroll-margin-inline') return ['scroll-margin-inline-start', 'scroll-margin-inline-end'];
  if (name === 'scroll-padding-block') return ['scroll-padding-block-start', 'scroll-padding-block-end'];
  if (name === 'scroll-padding-inline') return ['scroll-padding-inline-start', 'scroll-padding-inline-end'];
  if (name === 'block-step') {
    return ['block-step-size', 'block-step-insert', 'block-step-align', 'block-step-round'];
  }
  if (name === 'size') return ['width', 'height'];
  if (name === 'min-size') return ['min-width', 'min-height'];
  if (name === 'max-size') return ['max-width', 'max-height'];
  if (name === 'grid-row') return ['grid-row-start', 'grid-row-end'];
  if (name === 'grid-column') return ['grid-column-start', 'grid-column-end'];
  if (name === 'grid-area') {
    return ['grid-row-start', 'grid-column-start', 'grid-row-end', 'grid-column-end'];
  }
  if (name === 'grid-template') {
    return ['grid-template-rows', 'grid-template-columns', 'grid-template-areas'];
  }
  if (name === 'scroll-timeline') return ['scroll-timeline-name', 'scroll-timeline-axis'];
  if (name === 'view-timeline') {
    return ['view-timeline-name', 'view-timeline-axis', 'view-timeline-inset'];
  }
  if (name === 'animation-range') return ['animation-range-start', 'animation-range-end'];
  if (name === 'overscroll-behavior') {
    return ['overscroll-behavior-x', 'overscroll-behavior-y'];
  }
  if (name === 'grid') {
    return [
      'grid-template-rows',
      'grid-template-columns',
      'grid-template-areas',
      'grid-auto-rows',
      'grid-auto-columns',
      'grid-auto-flow',
    ];
  }
  return null;
}

export function gapShorthandValue(row: string, column: string): string {
  if (row === '' || column === '') return '';
  if (row === column) return row;
  if (WIDE.test(row.toLowerCase()) || WIDE.test(column.toLowerCase())) return '';
  return row + ' ' + column;
}

export function shorthandFromValues(name: string, get: (longhand: string) => string): string {
  if (name === 'container') return containerShorthandValue(get);
  if (isGridShorthand(name)) return gridShorthandValue(name, get);
  if (name === 'scroll-timeline') return scrollTimelineShorthand(get);
  if (name === 'view-timeline') return viewTimelineShorthand(get);
  if (name === 'list-style') return listStyleShorthandValue(get);
  if (name === 'mask') return maskShorthandValue(get);
  if (name === 'scroll-margin' || name === 'scroll-padding' ||
      name === 'scroll-margin-block' || name === 'scroll-margin-inline' ||
      name === 'scroll-padding-block' || name === 'scroll-padding-inline') {
    return scrollSnapShorthandValue(name, get);
  }
  if (name === 'block-step') return blockStepShorthandValue(get);
  if (name === 'size' || name === 'min-size' || name === 'max-size') {
    var sizeNames = shorthandLonghands(name)!;
    var sizeFirst = get(sizeNames[0]!);
    var sizeSecond = get(sizeNames[1]!);
    if (sizeFirst === '' || sizeSecond === '') return '';
    if (sizeFirst === sizeSecond) return sizeFirst;
    if (WIDE.test(sizeFirst.toLowerCase()) || WIDE.test(sizeSecond.toLowerCase())) return '';
    return sizeFirst + ' ' + sizeSecond;
  }
  if (name === 'flex') {
    var grow = get('flex-grow');
    var shrink = get('flex-shrink');
    var basis = get('flex-basis');
    if (grow === '' || shrink === '' || basis === '') return '';
    if (WIDE.test(grow.toLowerCase()) && grow === shrink && grow === basis) return grow;
    return grow + ' ' + shrink + ' ' + basis;
  }
  if (name === 'flex-flow') {
    var direction = get('flex-direction');
    var wrap = get('flex-wrap');
    if (direction === '' || wrap === '') return '';
    var directionLower = direction.toLowerCase();
    var wrapLower = wrap.toLowerCase();
    if (WIDE.test(directionLower) && directionLower === wrapLower) return direction;
    if (WIDE.test(directionLower) || WIDE.test(wrapLower)) return '';
    var flowParts: string[] = [];
    if (directionLower !== 'row') flowParts.push(direction);
    if (wrapLower !== 'nowrap') flowParts.push(wrap);
    return flowParts.length === 0 ? 'row' : flowParts.join(' ');
  }
  if (name === 'margin' || name === 'padding') {
    var boxTop = get(name + '-top');
    var boxRight = get(name + '-right');
    var boxBottom = get(name + '-bottom');
    var boxLeft = get(name + '-left');
    if (boxTop === '' || boxRight === '' || boxBottom === '' || boxLeft === '') return '';
    if (boxTop === boxRight && boxRight === boxBottom && boxBottom === boxLeft) return boxTop;
    if (boxTop === boxBottom && boxRight === boxLeft) return boxTop + ' ' + boxRight;
    if (boxRight === boxLeft) return boxTop + ' ' + boxRight + ' ' + boxBottom;
    return boxTop + ' ' + boxRight + ' ' + boxBottom + ' ' + boxLeft;
  }
  var names = shorthandLonghands(name);
  if (names === null) return '';
  var first = get(names[0]!);
  var second = get(names[1]!);
  if (first === '' || second === '') return '';
  if (name === 'gap') return gapShorthandValue(first, second);
  if (first === second) return first;
  if (WIDE.test(first.toLowerCase()) || WIDE.test(second.toLowerCase())) return '';
  return first + ' ' + second;
}

function findItem(items: StyleItem[], name: string): number {
  for (var index = 0; index < items.length; index++) {
    if (items[index]!.name === name) return index;
  }
  return -1;
}

function putItem(items: StyleItem[], name: string, value: string, important: boolean): void {
  var position = findItem(items, name);
  if (position !== -1) {
    items[position]!.value = value;
    items[position]!.important = important;
    return;
  }
  items.push({ name: name, value: value, important: important });
}

function removeItem(items: StyleItem[], name: string): void {
  var position = findItem(items, name);
  if (position !== -1) items.splice(position, 1);
}

// `normal` or a non-negative `<length-percentage>`. A unitless zero becomes
// `0px`; the specified form of a `calc()` keeps its written order and its
// negative terms are clamped when the value computes.
export function prepareGapValue(text: string): string | null {
  var trimmed = text.trim();
  var lower = trimmed.toLowerCase();
  if (lower === '') return null;
  if (WIDE.test(lower)) return lower;
  if (lower === 'normal') return 'normal';
  if (/var\(|env\(|attr\(/.test(lower)) return trimmed;
  if (lower.slice(0, 5) === 'calc(') {
    if (lower.charAt(lower.length - 1) !== ')' || !balanced(lower)) return null;
    var calc = calcExpression(lower.slice(5, -1), true, { fontSize: 16 });
    return calc === null ? null : trimmed;
  }
  var match = numericToken(trimmed);
  if (match === null) return null;
  var number = Number(match[1]!);
  var unit = match[2]!.toLowerCase();
  if (!isFinite(number) || number < 0) return null;
  if (unit === '') {
    if (number !== 0) return null;
    return '0px';
  }
  if (unit !== '%' && lengthFactor(unit, { fontSize: 16 }) === null) return null;
  return fmtNum(number) + unit;
}

function balanced(text: string): boolean {
  var depth = 0;
  for (var index = 0; index < text.length; index++) {
    var ch = text.charAt(index);
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth < 0) return false;
    }
  }
  return depth === 0;
}

export function prepareAlignmentValue(name: string, text: string): string | null {
  var lower = text.trim().toLowerCase().replace(/\s+/g, ' ');
  if (WIDE.test(lower)) return lower;
  var parts = lower.split(' ');
  var isItems = name === 'justify-items';
  var isSelf = name === 'justify-self';
  var selfPositions = [
    'center',
    'start',
    'end',
    'self-start',
    'self-end',
    'flex-start',
    'flex-end',
    'flow-start',
    'flow-end',
  ];
  var contentPositions = [
    'center',
    'start',
    'end',
    'flex-start',
    'flex-end',
    'flow-start',
    'flow-end',
  ];
  var mainPositions =
    name === 'justify-items' || name === 'justify-self'
      ? selfPositions.concat(['left', 'right'])
      : selfPositions;
  var baselineAllowed = name !== 'justify-content';
  var legacyAllowed = isItems;
  var autoAllowed = isSelf || name === 'align-self';
  var singleKeyword = function (word: string): boolean {
    if (word === 'normal' || word === 'stretch') return true;
    if (word === 'baseline' && baselineAllowed) return true;
    if (autoAllowed && word === 'auto') return true;
    if (legacyAllowed && word === 'legacy') return true;
    if (name === 'align-content' || name === 'justify-content') {
      if (word === 'space-between' || word === 'space-around' || word === 'space-evenly') {
        return true;
      }
      return (
        contentPositions.indexOf(word) !== -1 ||
        (name === 'justify-content' && (word === 'left' || word === 'right'))
      );
    }
    return mainPositions.indexOf(word) !== -1;
  };
  var overflowPosition = function (position: string): boolean {
    if (name === 'align-content' || name === 'justify-content') {
      return (
        contentPositions.indexOf(position) !== -1 ||
        (name === 'justify-content' && (position === 'left' || position === 'right'))
      );
    }
    if (position === 'normal') return true;
    if (name === 'justify-items' || name === 'justify-self') {
      if (position === 'left' || position === 'right') return true;
    }
    return selfPositions.indexOf(position) !== -1;
  };
  if (parts.length === 1) {
    return singleKeyword(parts[0]!) ? parts[0]! : null;
  }
  var first = parts[0]!;
  var second = parts[1]!;
  if (parts.length === 2) {
    if (first === 'first' && second === 'baseline' && baselineAllowed) return 'baseline';
    if (first === 'last' && second === 'baseline' && baselineAllowed) return 'last baseline';
    if ((first === 'safe' || first === 'unsafe') && overflowPosition(second)) {
      return first + ' ' + second;
    }
    if (legacyAllowed) {
      if (first === 'legacy' && (second === 'left' || second === 'right' || second === 'center')) {
        return 'legacy ' + second;
      }
      if (second === 'legacy' && (first === 'left' || first === 'right' || first === 'center')) {
        return 'legacy ' + first;
      }
    }
  }
  return null;
}

// The type of one CSS math function or expression: `number`, `length`,
// `percentage` or `mixed` for a length-percentage sum. `null` is invalid.
function combineSum(left: string | null, right: string | null): string | null {
  if (left === null || right === null) return null;
  if (left === 'number' && right === 'number') return 'number';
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

function combineProduct(left: string | null, right: string | null): string | null {
  if (left === null || right === null) return null;
  if (left === 'number') return right;
  if (right === 'number') return left;
  return null;
}

function splitTopLevel(text: string, operators: string): string[] {
  var parts: string[] = [];
  var current = '';
  var depth = 0;
  for (var index = 0; index < text.length; index++) {
    var ch = text.charAt(index);
    if (ch === '(') depth++;
    else if (ch === ')' && depth > 0) depth--;
    if (depth === 0 && operators.indexOf(ch) !== -1) {
      var trimmedCurrent = current.trim();
      var unarySign = false;
      if (ch === '+' || ch === '-') {
        var previous = index - 1;
        while (previous >= 0 && /\s/.test(text.charAt(previous))) previous--;
        if (previous < 0 || '+-*/(,'.indexOf(text.charAt(previous)) !== -1) {
          unarySign = true;
        }
      }
      if (trimmedCurrent !== '' && !unarySign) {
        parts.push(current);
        current = ch === ',' ? '' : ch;
        continue;
      }
    }
    current += ch;
  }
  if (current !== '') parts.push(current);
  return parts;
}

var ANGLE_UNITS = /^(?:deg|rad|grad|turn)$/;
var TIME_UNITS = /^(?:s|ms)$/;
var RESOLUTION_UNITS = /^(?:x|dppx|dpi|dpcm)$/;

function dimensionType(unit: string): string | null {
  if (unit === '') return 'number';
  if (unit === '%') return 'percentage';
  if (isLengthUnit(unit)) return 'length';
  if (ANGLE_UNITS.test(unit)) return 'angle';
  if (TIME_UNITS.test(unit)) return 'time';
  if (RESOLUTION_UNITS.test(unit)) return 'resolution';
  return null;
}

function expressionType(inner: string): string | null {
  var terms = splitTopLevel(inner, '+-');
  var sum: string | null = null;
  for (var index = 0; index < terms.length; index++) {
    var term = terms[index]!.trim();
    while (term.charAt(0) === '+' || term.charAt(0) === '-') {
      term = term.slice(1).trim();
    }
    if (term === '') return null;
    var factors = splitTopLevel(term, '*/');
    var product: string | null = 'number';
    for (var factorIndex = 0; factorIndex < factors.length; factorIndex++) {
      var factor = factors[factorIndex]!.trim();
      while (factor.charAt(0) === '*' || factor.charAt(0) === '/') {
        factor = factor.slice(1).trim();
      }
      while (factor.charAt(0) === '+' || factor.charAt(0) === '-') {
        factor = factor.slice(1).trim();
      }
      var factorType: string | null;
      var numeric = numericToken(factor);
      if (numeric !== null) {
        factorType = dimensionType(numeric[2]!.toLowerCase());
      } else if (/^(?:nan|infinity)$/i.test(factor)) {
        factorType = 'number';
      } else if (factor.charAt(0) === '(' && factor.charAt(factor.length - 1) === ')') {
        factorType = expressionType(factor.slice(1, -1));
      } else {
        factorType = mathType(factor);
      }
      product = combineProduct(product, factorType);
      if (product === null) return null;
    }
    sum = sum === null ? product : combineSum(sum, product);
    if (sum === null) return null;
  }
  return sum;
}

export function mathType(token: string): string | null {
  var trimmed = token.trim();
  var lower = trimmed.toLowerCase();
  var open = lower.indexOf('(');
  if (open === -1 || trimmed.charAt(trimmed.length - 1) !== ')') return null;
  var fn = lower.slice(0, open).trim();
  if (!balanced(lower)) return null;
  var inner = trimmed.slice(open + 1, -1);
  if (fn === 'calc') return expressionType(inner);
  if (fn === 'sign') return 'number';
  if (
    fn === 'sin' ||
    fn === 'cos' ||
    fn === 'tan' ||
    fn === 'atan' ||
    fn === 'atan2' ||
    fn === 'pow' ||
    fn === 'sqrt' ||
    fn === 'log' ||
    fn === 'exp'
  ) {
    return 'number';
  }
  if (fn === 'asin' || fn === 'acos') return 'angle';
  if (fn === 'abs' || fn === 'min' || fn === 'max' || fn === 'clamp' || fn === 'hypot') {
    var args = splitTopLevel(inner, ',');
    var common: string | null = null;
    for (var argIndex = 0; argIndex < args.length; argIndex++) {
      var arg = args[argIndex]!.trim();
      var argType = expressionType(arg);
      if (common === null) common = argType;
      else common = combineSum(common, argType);
      if (common === null) return null;
    }
    return common;
  }
  return null;
}

function flexNumber(token: string): string | null {
  var trimmed = token.trim();
  var lower = trimmed.toLowerCase();
  if (/^(?:calc|min|max|clamp)\(/.test(lower)) {
    if (mathType(trimmed) !== 'number') return null;
    if (lower.slice(0, 5) === 'calc(') {
      var canonicalNumberCalc = canonicalMathFunction(trimmed);
      if (canonicalNumberCalc === null) return null;
      trimmed = canonicalNumberCalc;
    }
    return trimmed;
  }
  var match = numericToken(trimmed);
  if (match === null || match[2] !== '') return null;
  var number = Number(match[1]);
  if (!isFinite(number) || number < 0) return null;
  return fmtNum(number);
}

function prepareBasisLength(text: string): string | null {
  var trimmed = text.trim();
  var lower = trimmed.toLowerCase();
  if (trimmed === '') return null;
  if (/var\(|env\(|attr\(/i.test(lower)) return trimmed;
  if (/^(?:calc|min|max|clamp)\(/.test(lower)) {
    if (!balanced(lower)) return null;
    var type = mathType(trimmed);
    if (type !== 'length' && type !== 'percentage' && type !== 'mixed') return null;
    if (lower.slice(0, 5) === 'calc(') {
      var canonicalLengthCalc = canonicalMathFunction(trimmed);
      return canonicalLengthCalc === null ? trimmed : canonicalLengthCalc;
    }
    return trimmed;
  }
  var match = numericToken(trimmed);
  if (match === null) return null;
  var number = Number(match[1]);
  var unit = match[2]!.toLowerCase();
  if (!isFinite(number) || number < 0) return null;
  if (unit === '') {
    if (number !== 0) return null;
    return '0px';
  }
  if (unit !== '%' && lengthFactor(unit, { fontSize: 16 }) === null) return null;
  return fmtNum(number) + unit;
}

export function prepareFlexBasis(text: string): string | null {
  var trimmed = text.trim();
  var lower = trimmed.toLowerCase();
  if (trimmed === '') return null;
  if (WIDE.test(lower)) return lower;
  if (/var\(|env\(|attr\(/i.test(lower)) return trimmed;
  if (
    lower === 'auto' ||
    lower === 'content' ||
    lower === 'min-content' ||
    lower === 'max-content' ||
    lower === 'fit-content' ||
    lower === 'stretch'
  ) {
    return lower;
  }
  var fn = /^(fit-content|stretch)\(([\s\S]*)\)$/i.exec(trimmed);
  if (fn !== null && balanced(trimmed)) {
    var inner = fn[2]!.trim();
    if (inner === '') return null;
    var prepared = prepareBasisLength(inner);
    if (prepared === null) return null;
    return fn[1]!.toLowerCase() + '(' + prepared + ')';
  }
  return prepareBasisLength(trimmed);
}

function expandFlexValue(text: string, lower: string): Array<[string, string]> | null {
  if (/var\(|env\(|attr\(/i.test(text)) return null;
  if (WIDE.test(lower)) {
    return [
      ['flex-grow', lower],
      ['flex-shrink', lower],
      ['flex-basis', lower],
    ];
  }
  if (lower === 'none') {
    return [
      ['flex-grow', '0'],
      ['flex-shrink', '0'],
      ['flex-basis', 'auto'],
    ];
  }
  var tokens = splitValueTokens(text);
  if (tokens.length === 0 || tokens.length > 3) return null;
  var nums = tokens.map(function (token) {
    return flexNumber(token);
  });
  var bases = tokens.map(function (token) {
    return prepareFlexBasis(token);
  });
  function assemble(grow: string | null, shrink: string | null, basis: string | null) {
    if (grow === null || shrink === null || basis === null) return null;
    return [
      ['flex-grow', grow],
      ['flex-shrink', shrink],
      ['flex-basis', basis],
    ] as Array<[string, string]>;
  }
  function roles(pattern: string): Array<[string, string]> | null {
    var grow: string | null = null;
    var shrink: string | null = null;
    var basis: string | null = null;
    for (var index = 0; index < tokens.length; index++) {
      var role = pattern.charAt(index);
      if (role === 'n') {
        var number = nums[index];
        if (number === undefined || number === null) return null;
        if (grow === null) grow = number;
        else shrink = number;
      } else {
        var value = bases[index];
        if (value === undefined || value === null) return null;
        basis = value;
      }
    }
    return assemble(grow, shrink, basis);
  }
  if (tokens.length === 1) {
    if (nums[0] !== null && nums[0] !== undefined) {
      return assemble(nums[0], '1', '0%');
    }
    if (bases[0] !== null && bases[0] !== undefined) {
      return assemble('1', '1', bases[0]);
    }
    return null;
  }
  if (tokens.length === 2) {
    if (nums[0] !== null && nums[0] !== undefined && nums[1] !== null && nums[1] !== undefined) {
      return assemble(nums[0], nums[1], '0%');
    }
    if (nums[0] !== null && nums[0] !== undefined && bases[1] !== null && bases[1] !== undefined) {
      return assemble(nums[0], '1', bases[1]);
    }
    if (bases[0] !== null && bases[0] !== undefined && nums[1] !== null && nums[1] !== undefined) {
      return assemble(nums[1], '1', bases[0]);
    }
    return null;
  }
  var ordered = roles('nnb');
  if (ordered !== null) return ordered;
  if (nums[0] === null || nums[0] === undefined) return roles('bnn');
  return null;
}

function expandFlexFlowValue(text: string, lower: string): Array<[string, string]> | null {
  if (/var\(|env\(|attr\(/i.test(text)) return null;
  if (WIDE.test(lower)) {
    return [
      ['flex-direction', lower],
      ['flex-wrap', lower],
    ];
  }
  var tokens = splitValueTokens(text);
  if (tokens.length === 0 || tokens.length > 2) return null;
  var directions = ['row', 'row-reverse', 'column', 'column-reverse'];
  var wraps = ['nowrap', 'wrap', 'wrap-reverse'];
  var direction: string | null = null;
  var wrap: string | null = null;
  for (var index = 0; index < tokens.length; index++) {
    var token = tokens[index]!.toLowerCase();
    if (directions.indexOf(token) !== -1) {
      if (direction !== null) return null;
      direction = token;
    } else if (wraps.indexOf(token) !== -1) {
      if (wrap !== null) return null;
      wrap = token;
    } else {
      return null;
    }
  }
  return [
    ['flex-direction', direction === null ? 'row' : direction],
    ['flex-wrap', wrap === null ? 'nowrap' : wrap],
  ];
}

function expandSizeShorthand(
  name: string,
  trimmed: string,
  lower: string,
): Array<[string, string]> | null {
  var names = shorthandLonghands(name)!;
  if (WIDE.test(lower)) {
    return [
      [names[0]!, lower],
      [names[1]!, lower],
    ];
  }
  if (/var\(|env\(|attr\(/i.test(trimmed)) return null;
  var grammarName = name === 'size' ? 'width' : name === 'min-size' ? 'min-width' : 'max-width';
  var grammar = SIZE_PROPERTIES[grammarName]!;
  if (name === 'max-size') {
    // The shorthand grammar has no obsolete `available` or box keyword.
    grammar = { ...grammar, allowBox: false, allowAvailable: false };
  }
  var tokens = splitValueTokens(trimmed);
  if (tokens.length === 0 || tokens.length > 2) return null;
  var first = checkSizeToken(tokens[0]!.toLowerCase(), grammar);
  if (first === null) return null;
  var second = tokens.length === 1 ? first : checkSizeToken(tokens[1]!.toLowerCase(), grammar);
  if (second === null) return null;
  return [
    [names[0]!, first],
    [names[1]!, second],
  ];
}

export function expandShorthand(name: string, text: string): Array<[string, string]> | null {
  var trimmed = text.trim();
  var lower = trimmed.toLowerCase();
  if (lower === '') return null;
  if (name === 'size' || name === 'min-size' || name === 'max-size') {
    return expandSizeShorthand(name, trimmed, lower);
  }
  if (name === 'list-style') return expandListStyleShorthand(trimmed);
  if (name === 'mask') return expandMaskShorthand(trimmed);
  if (name === 'scroll-margin' || name === 'scroll-padding' ||
      name === 'scroll-margin-block' || name === 'scroll-margin-inline' ||
      name === 'scroll-padding-block' || name === 'scroll-padding-inline') {
    return expandScrollSnapShorthand(name, trimmed);
  }
  if (name === 'block-step') return expandBlockStepShorthand(trimmed);
  if (isGridShorthand(name)) return expandGridShorthand(name, trimmed);
  if (name === 'container') return expandContainerShorthand(trimmed);
  if (name === 'flex') return expandFlexValue(trimmed, lower);
  if (name === 'flex-flow') return expandFlexFlowValue(trimmed, lower);
  if (name === 'scroll-timeline' || name === 'view-timeline') {
    return expandTimelineShorthand(name, trimmed);
  }
  if (name === 'animation-range') {
    return expandAnimationRangeShorthand(trimmed);
  }
  if (name === 'margin' || name === 'padding') {
    if (WIDE.test(lower)) {
      return [
        [name + '-top', lower],
        [name + '-right', lower],
        [name + '-bottom', lower],
        [name + '-left', lower],
      ];
    }
    var boxTokens = splitValueTokens(trimmed);
    if (boxTokens.length === 0 || boxTokens.length > 4) return null;
    var boxDef = {
      kind: 'length',
      allowUnitlessZero: true,
      allowPercent: true,
      allowAuto: name === 'margin',
      nonneg: name === 'padding',
      initial: '0px',
    } as unknown as SvgDef;
    var boxValues: string[] = [];
    for (var boxIndex = 0; boxIndex < boxTokens.length; boxIndex++) {
      var boxValue = normalizeLength(boxDef, boxTokens[boxIndex]!, 'specified');
      if (boxValue === null) return null;
      boxValues.push(boxValue);
    }
    var boxTopValue = boxValues[0]!;
    var boxRightValue = boxValues.length > 1 ? boxValues[1]! : boxTopValue;
    var boxBottomValue = boxValues.length > 2 ? boxValues[2]! : boxTopValue;
    var boxLeftValue = boxValues.length > 3 ? boxValues[3]! : boxRightValue;
    return [
      [name + '-top', boxTopValue],
      [name + '-right', boxRightValue],
      [name + '-bottom', boxBottomValue],
      [name + '-left', boxLeftValue],
    ];
  }
  if (name === 'overscroll-behavior') {
    var overscrollTokens = splitValueTokens(trimmed);
    if (overscrollTokens.length === 0 || overscrollTokens.length > 2) return null;
    var allowedOverscroll = ['contain', 'none', 'auto', 'chain'];
    for (var osIndex = 0; osIndex < overscrollTokens.length; osIndex++) {
      if (allowedOverscroll.indexOf(overscrollTokens[osIndex]!.toLowerCase()) === -1) return null;
    }
    var osx = overscrollTokens[0]!.toLowerCase();
    var osy = overscrollTokens.length > 1 ? overscrollTokens[1]!.toLowerCase() : osx;
    return [
      ['overscroll-behavior-x', osx],
      ['overscroll-behavior-y', osy],
    ];
  }
  var names = shorthandLonghands(name);
  if (names === null) return null;
  if (WIDE.test(lower)) {
    return [
      [names[0]!, lower],
      [names[1]!, lower],
    ];
  }
  if (name === 'gap') {
    var tokens = splitValueTokens(trimmed);
    if (tokens.length === 0 || tokens.length > 2) return null;
    var row = prepareGapValue(tokens[0]!);
    if (row === null) return null;
    var column = tokens.length === 1 ? row : prepareGapValue(tokens[1]!);
    if (column === null) return null;
    return [
      ['row-gap', row],
      ['column-gap', column],
    ];
  }
  var alignName = names[0]!;
  var justifyName = names[1]!;
  var placeTokens = splitValueTokens(trimmed);
  if (placeTokens.length === 0) return null;
  for (var count = 1; count <= placeTokens.length && count <= 4; count++) {
    var alignText = placeTokens.slice(0, count).join(' ');
    var align = prepareAlignmentValue(alignName, alignText);
    if (align === null) continue;
    var rest = placeTokens.slice(count).join(' ');
    var justify: string | null;
    if (rest === '') {
      if (name === 'place-content' && /^(?:baseline|last baseline)$/.test(align)) {
        justify = 'start';
      } else {
        justify = align;
      }
    } else {
      justify = prepareAlignmentValue(justifyName, rest);
      if (justify === null) continue;
    }
    return [
      [alignName, align],
      [justifyName, justify],
    ];
  }
  return null;
}

// Sets or clears a shorthand in a declaration list. Returns false when the
// value is invalid and must leave the list unchanged.
export function setShorthand(
  items: StyleItem[],
  name: string,
  text: string,
  important: boolean,
): boolean {
  var names = shorthandLonghands(name);
  if (names === null) return true;
  if (text.trim() === '') {
    removeItem(items, name);
    for (var clear = 0; clear < names.length; clear++) removeItem(items, names[clear]!);
    return true;
  }
  if ((name === 'flex' || name === 'flex-flow') && /var\(|env\(|attr\(/i.test(text)) {
    removeItem(items, name);
    for (var pending = 0; pending < names.length; pending++) removeItem(items, names[pending]!);
    putItem(items, name, text.trim(), important);
    return true;
  }
  var expansion = expandShorthand(name, text);
  if (expansion === null) return false;
  removeItem(items, name);
  for (var put = 0; put < expansion.length; put++) {
    putItem(items, expansion[put]![0], expansion[put]![1], important);
  }
  return true;
}

var GAP_DEF = {
  kind: 'length',
  allowUnitlessZero: true,
  allowPercent: true,
  nonneg: true,
  initial: 'normal',
} as unknown as SvgDef;

// Computes the gap lengths against the element font size and clamps a negative
// calc() result to zero.
export function computeGapLengths(items: StyleItem[], ctx: StyleCtx): void {
  var names = ['row-gap', 'column-gap'];
  for (var index = 0; index < names.length; index++) {
    var position = findItem(items, names[index]!);
    if (position === -1) continue;
    var raw = String(items[position]!.value).trim();
    var lower = raw.toLowerCase();
    if (lower === 'normal' || /var\(|env\(|attr\(/.test(lower)) continue;
    var computed = normalizeLength(GAP_DEF, raw, 'computed', ctx);
    if (computed === null) {
      items.splice(position, 1);
      continue;
    }
    items[position]!.value = computed;
  }
}

// Expands the shorthands and legacy aliases that arrive from a stylesheet or a
// style attribute into their longhands. An invalid shorthand is dropped.
export function expandShorthandItems(items: StyleItem[], keepPageSize?: boolean): void {
  for (var index = 0; index < items.length;) {
    var item = items[index]!;
    var canonical = canonicalProperty(item.name);
    if (keepPageSize === true && canonical === 'size') {
      index++;
      continue;
    }
    if (isShorthand(canonical)) {
      var expansion = expandShorthand(canonical, item.value);
      if (expansion === null && /var\(|env\(|attr\(/i.test(item.value)) {
        item.name = canonical;
        index++;
        continue;
      }
      items.splice(index, 1);
      if (expansion === null) continue;
      var inserted: StyleItem[] = [];
      for (var expanded = 0; expanded < expansion.length; expanded++) {
        inserted.push({
          name: expansion[expanded]![0],
          value: expansion[expanded]![1],
          important: item.important,
        });
      }
      items.splice(index, 0, ...inserted);
      index += inserted.length;
      continue;
    }
    if (canonical !== item.name) {
      item.name = canonical;
    }
    if (isGridLonghand(canonical)) {
      var gridPrepared = prepareGridValue(canonical, item.value);
      if (gridPrepared === null) {
        items.splice(index, 1);
        continue;
      }
      item.value = gridPrepared;
    }
    index++;
  }
  var seenGrid: Record<string, boolean> = {};
  for (var reverse = items.length - 1; reverse >= 0; reverse--) {
    var reverseName = items[reverse]!.name;
    if (!isGridLonghand(reverseName)) continue;
    if (seenGrid[reverseName]) {
      items.splice(reverse, 1);
      continue;
    }
    seenGrid[reverseName] = true;
  }
}

// Expands `scroll-timeline` and `view-timeline` into their longhand lists.
function expandTimelineShorthand(name: string, trimmed: string): Array<[string, string]> | null {
  var lower = trimmed.toLowerCase();
  var names: string[];
  var axes: string[];
  var insets: string[] = [];
  if (WIDE.test(lower)) {
    if (name === 'scroll-timeline') {
      return [
        ['scroll-timeline-name', lower],
        ['scroll-timeline-axis', lower],
      ];
    }
    return [
      ['view-timeline-name', lower],
      ['view-timeline-axis', lower],
      ['view-timeline-inset', lower],
    ];
  }
  names = [];
  axes = [];
  var items = splitValueTokens(trimmed.replace(/,/g, ' , '));
  var groups: string[][] = [[]];
  for (var i = 0; i < items.length; i++) {
    if (items[i] === ',') {
      if (groups[groups.length - 1]!.length === 0) return null;
      groups.push([]);
    } else {
      groups[groups.length - 1]!.push(items[i]!);
    }
  }
  if (groups[groups.length - 1]!.length === 0) return null;
  for (var g = 0; g < groups.length; g++) {
    var tokens = groups[g]!;
    var itemName = tokens[0]!;
    if (itemName.toLowerCase() !== 'none' && !/^--[A-Za-z0-9_-]+$/.test(itemName)) return null;
    var axis: string | null = null;
    var insetTokens: string[] = [];
    for (var t = 1; t < tokens.length; t++) {
      var token = tokens[t]!;
      var tokenLower = token.toLowerCase();
      var axisKeyword =
        tokenLower === 'block' ||
        tokenLower === 'inline' ||
        tokenLower === 'x' ||
        tokenLower === 'y';
      if (axisKeyword) {
        if (axis !== null) return null;
        axis = tokenLower;
      } else if (name === 'view-timeline') {
        insetTokens.push(token);
      } else {
        return null;
      }
    }
    axis = axis === null ? 'block' : axis;
    names.push(itemName);
    axes.push(axis);
    if (name === 'view-timeline') {
      var inset =
        insetTokens.length === 0 ? 'auto' : parseInsetList(insetTokens.join(' '), false, null);
      if (inset === null) return null;
      insets.push(inset);
    }
  }
  if (name === 'scroll-timeline') {
    return [
      ['scroll-timeline-name', names.join(', ')],
      ['scroll-timeline-axis', axes.join(', ')],
    ];
  }
  return [
    ['view-timeline-name', names.join(', ')],
    ['view-timeline-axis', axes.join(', ')],
    ['view-timeline-inset', insets.join(', ')],
  ];
}

function splitTopLevelCommas(text: string): string[] {
  var parts: string[] = [];
  var current = '';
  var depth = 0;
  for (var i = 0; i < text.length; i++) {
    var ch = text.charAt(i);
    if (ch === '(') depth++;
    else if (ch === ')' && depth > 0) depth--;
    if (ch === ',' && depth === 0) {
      parts.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  parts.push(current.trim());
  return parts;
}

function expandAnimationRangeShorthand(trimmed: string): Array<[string, string]> | null {
  var lower = trimmed.toLowerCase();
  if (WIDE.test(lower)) {
    return [
      ['animation-range-start', lower],
      ['animation-range-end', lower],
    ];
  }
  var parts = splitTopLevelCommas(trimmed);
  var starts: string[] = [];
  var ends: string[] = [];
  for (var i = 0; i < parts.length; i++) {
    var tokens = splitValueTokens(parts[i]!);
    if (tokens.length === 0 || tokens.length > 4) return null;
    var split = tokens.length === 1 ? 1 : tokens.length === 2 ? 1 : 2;
    var startText = tokens.slice(0, split).join(' ');
    var endText = split === tokens.length ? 'normal' : tokens.slice(split).join(' ');
    var start = parseAnimationRange(startText, false, null);
    var end = parseAnimationRange(endText, false, null);
    if (start === null || end === null) return null;
    starts.push(start);
    ends.push(end);
  }
  return [
    ['animation-range-start', starts.join(', ')],
    ['animation-range-end', ends.join(', ')],
  ];
}
