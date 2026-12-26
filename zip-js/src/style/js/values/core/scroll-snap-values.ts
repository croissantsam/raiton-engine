// Parsing, shorthand expansion and computed serialization for CSS Scroll Snap
// properties (scroll-padding, scroll-margin, scroll-snap-*).

import { splitValueTokens } from './env';
import { WIDE_KEYWORDS } from './declaration-grammars';
import { canonicalMathValue, computedMathValue, mathValueKind } from './math-canonical';
import {
  fmtNum,
  isLengthUnit,
  lengthFactor,
  numericToken,
} from './normalize-length';
import type { StyleCtx } from './state';
import type { StyleItem } from './computed-values-types';

var SPECIFIED_CTX: StyleCtx = { fontSize: 16 };
var LENGTH_MATH = /^(?:calc|min|max|clamp|abs|sign|round|mod|rem|sqrt|hypot|pow|exp|log|progress)\(/i;

var PHYSICAL_MARGIN = [
  'scroll-margin-top',
  'scroll-margin-right',
  'scroll-margin-bottom',
  'scroll-margin-left',
];
var PHYSICAL_PADDING = [
  'scroll-padding-top',
  'scroll-padding-right',
  'scroll-padding-bottom',
  'scroll-padding-left',
];
var LOGICAL_MARGIN_START = ['scroll-margin-block-start', 'scroll-margin-inline-start'];
var LOGICAL_MARGIN_END = ['scroll-margin-block-end', 'scroll-margin-inline-end'];
var LOGICAL_PADDING_START = ['scroll-padding-block-start', 'scroll-padding-inline-start'];
var LOGICAL_PADDING_END = ['scroll-padding-block-end', 'scroll-padding-inline-end'];
var SCROLL_SNAP_PROPERTIES: Record<string, boolean> = {
  'scroll-margin-top': true,
  'scroll-margin-right': true,
  'scroll-margin-bottom': true,
  'scroll-margin-left': true,
  'scroll-margin-block-start': true,
  'scroll-margin-block-end': true,
  'scroll-margin-inline-start': true,
  'scroll-margin-inline-end': true,
  'scroll-padding-top': true,
  'scroll-padding-right': true,
  'scroll-padding-bottom': true,
  'scroll-padding-left': true,
  'scroll-padding-block-start': true,
  'scroll-padding-block-end': true,
  'scroll-padding-inline-start': true,
  'scroll-padding-inline-end': true,
  'scroll-snap-align': true,
  'scroll-snap-stop': true,
  'scroll-snap-type': true,
};

function normalizeLengthComponent(
  token: string,
  allowPercent: boolean,
  allowNegative: boolean,
  mode: 'specified' | 'computed',
  ctx: StyleCtx,
  element: Element | null,
): string | null {
  var text = token.trim();
  if (text === '') return null;
  if (LENGTH_MATH.test(text)) {
    var kind = mathValueKind(text);
    if (kind === null) return null;
    if (
      kind !== 'length' &&
      kind !== 'percentage' &&
      kind !== 'mixed'
    ) {
      return null;
    }
    if (!allowPercent && (kind === 'percentage' || kind === 'mixed' || text.indexOf('%') !== -1)) {
      return null;
    }
    if (mode === 'computed') {
      var computed = computedMathValue(text, ctx);
      if (computed === null) return null;
      if (!allowPercent && computed.indexOf('%') !== -1) return null;
      if (!allowNegative && /^-/.test(computed)) return '0px';
      return computed;
    }
    var canonical = canonicalMathValue(text);
    if (canonical === null) return null;
    if (!allowPercent && canonical.indexOf('%') !== -1) return null;
    if (!allowNegative && /^-/.test(canonical)) return null;
    return canonical;
  }
  var numeric = numericToken(text);
  if (numeric === null) return null;
  var value = Number(numeric[1]);
  if (!isFinite(value)) return null;
  var unit = numeric[2]!.toLowerCase();
  if (unit === '') {
    return value === 0 ? '0px' : null;
  }
  if (unit === '%') {
    if (!allowPercent) return null;
    if (value < 0 && !allowNegative) return null;
    return fmtNum(value) + '%';
  }
  if (!isLengthUnit(unit)) return null;
  if (value < 0 && !allowNegative) return null;
  if (mode === 'computed') {
    var factor = lengthFactor(unit, ctx);
    if (factor === null) return null;
    var px = value * factor;
    if (px < 0 && !allowNegative) return '0px';
    return fmtNum(px) + 'px';
  }
  return fmtNum(value) + unit;
}

export function prepareScrollSnapDeclaration(
  name: string,
  text: string,
): string | null | undefined {
  if (SCROLL_SNAP_PROPERTIES[name] !== true) return undefined;
  var trimmed = text.trim();
  if (trimmed === '') return null;
  var lower = trimmed.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (name.indexOf('scroll-margin-') === 0) {
    return normalizeLengthComponent(trimmed, false, true, 'specified', SPECIFIED_CTX, null);
  }
  if (name.indexOf('scroll-padding-') === 0) {
    if (lower === 'auto') return 'auto';
    return normalizeLengthComponent(trimmed, true, false, 'specified', SPECIFIED_CTX, null);
  }
  if (name === 'scroll-snap-align') {
    var alignTokens = splitValueTokens(trimmed);
    if (alignTokens.length === 0 || alignTokens.length > 2) return null;
    var alignAllowed: Record<string, boolean> = {
      none: true,
      start: true,
      end: true,
      center: true,
    };
    var out: string[] = [];
    for (var i = 0; i < alignTokens.length; i++) {
      var tokenLower = alignTokens[i]!.toLowerCase();
      if (alignAllowed[tokenLower] !== true) return null;
      out.push(tokenLower);
    }
    if (out.length === 2 && out[0] === out[1]) return out[0]!;
    return out.join(' ');
  }
  if (name === 'scroll-snap-stop') {
    if (lower === 'normal' || lower === 'always' || lower === 'before') return lower;
    return null;
  }
  if (name === 'scroll-snap-type') {
    var typeTokens = splitValueTokens(trimmed);
    if (typeTokens.length === 0 || typeTokens.length > 2) return null;
    var first = typeTokens[0]!.toLowerCase();
    if (first === 'none') return typeTokens.length === 1 ? 'none' : null;
    var axisAllowed: Record<string, boolean> = {
      x: true,
      y: true,
      block: true,
      inline: true,
      both: true,
      pair: true,
    };
    if (axisAllowed[first] !== true) return null;
    if (typeTokens.length === 2) {
      var strict = typeTokens[1]!.toLowerCase();
      if (strict !== 'mandatory' && strict !== 'proximity') return null;
      if (strict === 'mandatory') return first + ' mandatory';
    }
    return first;
  }
  return undefined;
}

function expandBox(
  name: string,
  names: string[],
  text: string,
  lower: string,
  allowPercent: boolean,
  allowNegative: boolean,
): Array<[string, string]> | null {
  if (WIDE_KEYWORDS[lower] === true) {
    return names.map(function (longhand): [string, string] {
      return [longhand, lower];
    });
  }
  var tokens = splitValueTokens(text);
  if (tokens.length === 0 || tokens.length > names.length) return null;
  var values: string[] = [];
  for (var i = 0; i < tokens.length; i++) {
    var rawToken = tokens[i]!;
    var value: string | null;
    if (allowPercent && rawToken.toLowerCase() === 'auto') value = 'auto';
    else value = normalizeLengthComponent(rawToken, allowPercent, allowNegative, 'specified', SPECIFIED_CTX, null);
    if (value === null) return null;
    values.push(value);
  }
  if (names.length === 2) {
    var start = values[0]!;
    var end = values.length > 1 ? values[1]! : start;
    return [
      [names[0]!, start],
      [names[1]!, end],
    ];
  }
  var top = values[0]!;
  var right = values.length > 1 ? values[1]! : top;
  var bottom = values.length > 2 ? values[2]! : top;
  var left = values.length > 3 ? values[3]! : right;
  return [
    [names[0]!, top],
    [names[1]!, right],
    [names[2]!, bottom],
    [names[3]!, left],
  ];
}

export function expandScrollSnapShorthand(
  name: string,
  text: string,
): Array<[string, string]> | null {
  var trimmed = text.trim();
  var lower = trimmed.toLowerCase();
  if (trimmed === '') return null;
  if (name === 'scroll-margin') {
    return expandBox(name, PHYSICAL_MARGIN, trimmed, lower, false, true);
  }
  if (name === 'scroll-padding') {
    return expandBox(name, PHYSICAL_PADDING, trimmed, lower, true, false);
  }
  if (name === 'scroll-margin-block') {
    return expandBox(name, LOGICAL_MARGIN_START.slice(0, 1).concat(LOGICAL_MARGIN_END.slice(0, 1)), trimmed, lower, false, true);
  }
  if (name === 'scroll-margin-inline') {
    return expandBox(name, LOGICAL_MARGIN_START.slice(1).concat(LOGICAL_MARGIN_END.slice(1)), trimmed, lower, false, true);
  }
  if (name === 'scroll-padding-block') {
    return expandBox(name, LOGICAL_PADDING_START.slice(0, 1).concat(LOGICAL_PADDING_END.slice(0, 1)), trimmed, lower, true, false);
  }
  if (name === 'scroll-padding-inline') {
    return expandBox(name, LOGICAL_PADDING_START.slice(1).concat(LOGICAL_PADDING_END.slice(1)), trimmed, lower, true, false);
  }
  return null;
}

function serializeBox(get: (name: string) => string, names: string[]): string {
  var values: string[] = [];
  for (var i = 0; i < names.length; i++) {
    var value = get(names[i]!);
    if (value === '') return '';
    values.push(value);
  }
  if (names.length === 2) {
    return values[0] === values[1] ? values[0]! : values[0] + ' ' + values[1];
  }
  var top = values[0]!;
  var right = values[1]!;
  var bottom = values[2]!;
  var left = values[3]!;
  if (top === right && right === bottom && bottom === left) return top;
  if (top === bottom && right === left) return top + ' ' + right;
  if (right === left) return top + ' ' + right + ' ' + bottom;
  return top + ' ' + right + ' ' + bottom + ' ' + left;
}

export function scrollSnapShorthandValue(
  name: string,
  get: (longhand: string) => string,
): string {
  if (name === 'scroll-margin') return serializeBox(get, PHYSICAL_MARGIN);
  if (name === 'scroll-padding') return serializeBox(get, PHYSICAL_PADDING);
  if (name === 'scroll-margin-block') {
    return serializeBox(get, ['scroll-margin-block-start', 'scroll-margin-block-end']);
  }
  if (name === 'scroll-margin-inline') {
    return serializeBox(get, ['scroll-margin-inline-start', 'scroll-margin-inline-end']);
  }
  if (name === 'scroll-padding-block') {
    return serializeBox(get, ['scroll-padding-block-start', 'scroll-padding-block-end']);
  }
  if (name === 'scroll-padding-inline') {
    return serializeBox(get, ['scroll-padding-inline-start', 'scroll-padding-inline-end']);
  }
  return '';
}

export function finalizeScrollSnapValues(
  items: StyleItem[],
  ctx: StyleCtx,
  element: Element | null,
): void {
  for (var i = 0; i < items.length; i++) {
    var item = items[i]!;
    var name = item.name;
    if (SCROLL_SNAP_PROPERTIES[name] !== true) continue;
    var value = String(item.value).trim();
    if (value === '') continue;
    var lower = value.toLowerCase();
    if (WIDE_KEYWORDS[lower] === true) continue;
    if (name.indexOf('scroll-margin-') === 0) {
      var marginComputed = normalizeLengthComponent(value, false, true, 'computed', ctx, element);
      if (marginComputed !== null) item.value = marginComputed;
      continue;
    }
    if (name.indexOf('scroll-padding-') === 0) {
      if (lower === 'auto') continue;
      var paddingComputed = normalizeLengthComponent(value, true, false, 'computed', ctx, element);
      if (paddingComputed !== null) item.value = paddingComputed;
      continue;
    }
    var prepared = prepareScrollSnapDeclaration(name, value);
    if (prepared !== null && prepared !== undefined) item.value = prepared;
  }
}
