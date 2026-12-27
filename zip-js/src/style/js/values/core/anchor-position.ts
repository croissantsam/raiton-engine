// Parsing, shorthand expansion and serialization for CSS Anchor Positioning
// properties.

import { splitValueTokens } from './env';
import { WIDE_KEYWORDS } from './declaration-grammars';

var DASHED_IDENT = /^--[A-Za-z0-9_-]+$/;
var POSITION_TRY_ORDER = [
  'normal',
  'most-width',
  'most-height',
  'most-block-size',
  'most-inline-size',
];
var TRY_TACTICS = ['flip-block', 'flip-inline', 'flip-start', 'flip-x', 'flip-y'];
var VISIBILITY_ORDER = ['anchor-valid', 'anchor-visible', 'no-overflow'];
var HORIZONTAL = [
  'left',
  'right',
  'span-left',
  'span-right',
  'x-start',
  'x-end',
  'span-x-start',
  'span-x-end',
  'self-x-start',
  'self-x-end',
  'span-self-x-start',
  'span-self-x-end',
];
var VERTICAL = [
  'top',
  'bottom',
  'span-top',
  'span-bottom',
  'y-start',
  'y-end',
  'span-y-start',
  'span-y-end',
  'self-y-start',
  'self-y-end',
  'span-self-y-start',
  'span-self-y-end',
];
var INLINE = ['inline-start', 'inline-end', 'span-inline-start', 'span-inline-end'];
var BLOCK = ['block-start', 'block-end', 'span-block-start', 'span-block-end'];
var SELF_INLINE = [
  'self-inline-start',
  'self-inline-end',
  'span-self-inline-start',
  'span-self-inline-end',
];
var SELF_BLOCK = [
  'self-block-start',
  'self-block-end',
  'span-self-block-start',
  'span-self-block-end',
];
var START_END = ['start', 'end', 'span-start', 'span-end'];
var SELF_START_END = ['self-start', 'self-end', 'span-self-start', 'span-self-end'];
var AREA_SINGLE = HORIZONTAL.concat(
  VERTICAL,
  INLINE,
  BLOCK,
  SELF_INLINE,
  SELF_BLOCK,
  START_END,
  SELF_START_END,
  ['center', 'span-all'],
);

function listLower(text: string): string | null {
  var lower = text.trim().toLowerCase();
  return WIDE_KEYWORDS[lower] === true ? lower : null;
}

function splitCommas(text: string): string[] {
  return text.split(',').map(function (part) {
    return part.trim();
  });
}

function prepareAnchorScope(text: string): string | null {
  var wide = listLower(text);
  if (wide !== null) return wide;
  var lower = text.trim().toLowerCase();
  if (lower === 'none' || lower === 'all') return lower;
  var parts = splitCommas(text.trim());
  if (parts.length === 0) return null;
  for (var i = 0; i < parts.length; i++) {
    if (!DASHED_IDENT.test(parts[i]!)) return null;
  }
  return parts.join(', ');
}

function prepareTryOrder(text: string): string | null {
  var wide = listLower(text);
  if (wide !== null) return wide;
  var lower = text.trim().toLowerCase();
  return POSITION_TRY_ORDER.indexOf(lower) === -1 ? null : lower;
}

function prepareVisibility(text: string): string | null {
  var wide = listLower(text);
  if (wide !== null) return wide;
  var lower = text.trim().toLowerCase();
  if (lower === 'always') return 'always';
  var tokens = splitValueTokens(lower);
  if (tokens.length === 0) return null;
  var seen: Record<string, boolean> = {};
  for (var i = 0; i < tokens.length; i++) {
    var token = tokens[i]!;
    if (VISIBILITY_ORDER.indexOf(token) === -1 || seen[token] === true) return null;
    seen[token] = true;
  }
  var out: string[] = [];
  for (var order = 0; order < VISIBILITY_ORDER.length; order++) {
    if (seen[VISIBILITY_ORDER[order]!] === true) out.push(VISIBILITY_ORDER[order]!);
  }
  return out.join(' ');
}

function preparePositionArea(tokens: string[]): string | null {
  if (tokens.length === 1) {
    var single = tokens[0]!.toLowerCase();
    return AREA_SINGLE.indexOf(single) === -1 ? null : single;
  }
  if (tokens.length !== 2) return null;
  var first = tokens[0]!.toLowerCase();
  var second = tokens[1]!.toLowerCase();
  if (first === second) {
    return START_END.indexOf(first) !== -1 ||
      SELF_START_END.indexOf(first) !== -1 ||
      first === 'center' ||
      first === 'span-all'
      ? first
      : null;
  }
  if (first === 'span-all' && AREA_SINGLE.indexOf(second) !== -1) return second;
  if (second === 'span-all' && AREA_SINGLE.indexOf(first) !== -1) return first;
  if (first === 'center' || second === 'center') return first + ' ' + second;
  var pair = function (left: string[], right: string[], a: string, b: string): string | null {
    if (left.indexOf(a) !== -1 && right.indexOf(b) !== -1) return a + ' ' + b;
    if (right.indexOf(a) !== -1 && left.indexOf(b) !== -1) return b + ' ' + a;
    return null;
  };
  return (
    pair(HORIZONTAL, VERTICAL, first, second) ||
    pair(BLOCK, INLINE, first, second) ||
    pair(SELF_BLOCK, SELF_INLINE, first, second) ||
    (START_END.indexOf(first) !== -1 && START_END.indexOf(second) !== -1
      ? first + ' ' + second
      : null) ||
    (SELF_START_END.indexOf(first) !== -1 && SELF_START_END.indexOf(second) !== -1
      ? first + ' ' + second
      : null)
  );
}

function prepareTryFallbackComponent(part: string): string | null {
  var tokens = splitValueTokens(part);
  if (tokens.length === 0) return null;
  var firstLower = tokens[0]!.toLowerCase();
  var lastIndex = tokens.length - 1;
  var dashed = '';
  var dashedIndex = -1;
  var hasArea = false;
  for (var i = 0; i < tokens.length; i++) {
    var tokenLower = tokens[i]!.toLowerCase();
    if (tokenLower.slice(0, 2) === '--') {
      if (!DASHED_IDENT.test(tokens[i]!) || dashedIndex !== -1) return null;
      dashed = tokens[i]!;
      dashedIndex = i;
    } else if (TRY_TACTICS.indexOf(tokenLower) === -1) {
      hasArea = true;
    }
  }
  if (dashedIndex !== -1) {
    if (hasArea || (dashedIndex !== 0 && dashedIndex !== lastIndex)) return null;
    var seenDashedTactics: Record<string, boolean> = {};
    var dashedOut: string[] = [];
    for (var d = 0; d < tokens.length; d++) {
      if (d === dashedIndex) continue;
      var dashedToken = tokens[d]!.toLowerCase();
      if (TRY_TACTICS.indexOf(dashedToken) === -1 || seenDashedTactics[dashedToken] === true) {
        return null;
      }
      seenDashedTactics[dashedToken] = true;
      dashedOut.push(dashedToken);
    }
    return dashedOut.length === 0 ? dashed : dashed + ' ' + dashedOut.join(' ');
  }
  if (!hasArea) {
    var seenTactics: Record<string, boolean> = {};
    var tacticOut: string[] = [];
    for (var t = 0; t < tokens.length; t++) {
      var tacticToken = tokens[t]!.toLowerCase();
      if (TRY_TACTICS.indexOf(tacticToken) === -1 || seenTactics[tacticToken] === true) {
        return null;
      }
      seenTactics[tacticToken] = true;
      tacticOut.push(tacticToken);
    }
    return tacticOut.join(' ');
  }
  if (firstLower.slice(0, 2) === '--') return null;
  return preparePositionArea(tokens);
}

export function preparePositionTryFallbacks(text: string): string | null {
  var wide = listLower(text);
  if (wide !== null) return wide;
  var trimmed = text.trim();
  if (trimmed.toLowerCase() === 'none') return 'none';
  var parts = splitCommas(trimmed);
  if (parts.length === 0) return null;
  var out: string[] = [];
  for (var i = 0; i < parts.length; i++) {
    if (parts[i] === '') return null;
    var component = prepareTryFallbackComponent(parts[i]!);
    if (component === null) return null;
    out.push(component);
  }
  return out.join(', ');
}

export function prepareAnchorPositionDeclaration(
  name: string,
  text: string,
): string | null | undefined {
  if (name === 'anchor-scope') return prepareAnchorScope(text);
  if (name === 'position-try-order') return prepareTryOrder(text);
  if (name === 'position-try-fallbacks') return preparePositionTryFallbacks(text);
  if (name === 'position-visibility') return prepareVisibility(text);
  return undefined;
}

export function expandPositionTryShorthand(text: string): Array<[string, string]> | null {
  var trimmed = text.trim();
  var wide = listLower(trimmed);
  if (wide !== null) {
    return [
      ['position-try-order', wide],
      ['position-try-fallbacks', wide],
    ];
  }
  var tokens = splitValueTokens(trimmed);
  if (tokens.length === 0) return null;
  var firstLower = tokens[0]!.toLowerCase();
  var order = 'normal';
  var fallbackText = trimmed;
  if (POSITION_TRY_ORDER.indexOf(firstLower) !== -1) {
    order = firstLower;
    if (tokens.length === 1) {
      fallbackText = 'none';
    } else {
      fallbackText = trimmed.slice(tokens[0]!.length).trim();
    }
  }
  var fallbacks = preparePositionTryFallbacks(fallbackText);
  if (fallbacks === null) return null;
  return [
    ['position-try-order', order],
    ['position-try-fallbacks', fallbacks],
  ];
}

export function positionTryShorthandValue(get: (longhand: string) => string): string {
  var order = get('position-try-order');
  var fallbacks = get('position-try-fallbacks');
  if (order === '' || fallbacks === '') return '';
  var orderLower = order.toLowerCase();
  var fallbackLower = fallbacks.toLowerCase();
  if (WIDE_KEYWORDS[orderLower] === true || WIDE_KEYWORDS[fallbackLower] === true) {
    return orderLower === fallbackLower ? orderLower : '';
  }
  if (orderLower === 'normal') return fallbacks;
  return order + ' ' + fallbacks;
}
