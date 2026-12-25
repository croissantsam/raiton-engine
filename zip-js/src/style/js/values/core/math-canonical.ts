// Canonical serialization of a CSS math expression.
//
// The simplifier follows the CSS Values 4 `calc()` serialization rules:
// nested `calc()` calls are removed, numeric terms of one unit fold together,
// absolute units convert to their canonical unit, a sum puts numbers first,
// then percentages, then dimensions sorted by unit ASCII case-insensitively,
// and a product puts its numeric factors before the other factors. A number
// factor distributes over a parenthesized sum of numeric values. Groups stay
// for the other cases, as in the computed style of a flex or flex-basis value.

import { lengthFactor } from './normalize-length';
import type { CNode } from './math-canonical-types';
import type { UnitResolver } from './math-canonical-normalize';
import { tokenize, parseNode } from './math-canonical-parse';
import { normalize } from './math-canonical-normalize';
import { nodeKind } from './math-canonical-kind';
import { serialize } from './math-canonical-serialize';

export function mathValueKind(token: string): string | null {
  var trimmed = token.trim();
  if (trimmed === '') return null;
  var tokens = tokenize(trimmed);
  if (tokens === null || tokens.length === 0) return null;
  var node = parseNode(tokens);
  if (node === null) return null;
  var normalized = normalize(node);
  if (normalized === null) return null;
  return nodeKind(normalized);
}

function outerMathSerialization(normalized: CNode, computed: boolean): string {
  var body = serialize(normalized);
  if (
    normalized.kind === 'num' ||
    normalized.kind === 'word' ||
    normalized.kind === 'call' ||
    normalized.kind === 'neg'
  ) {
    if (computed || normalized.kind !== 'num') return body;
    return 'calc(' + body + ')';
  }
  return 'calc(' + body + ')';
}

/** Returns the canonical serialization of one `calc()` value, or null. */
export function canonicalMathFunction(token: string): string | null {
  var trimmed = token.trim();
  var lower = trimmed.toLowerCase();
  if (lower.slice(0, 5) !== 'calc(' || trimmed.charAt(trimmed.length - 1) !== ')') return null;
  var tokens = tokenize(trimmed.slice(5, -1));
  if (tokens === null || tokens.length === 0) return null;
  var node = parseNode(tokens);
  if (node === null) return null;
  var normalized = normalize(node);
  if (normalized === null) return null;
  if (normalized.kind === 'call') return serialize(normalized);
  return 'calc(' + serialize(normalized) + ')';
}

/** Returns the canonical serialization of one math function value, or null. */
export function canonicalMathValue(token: string): string | null {
  var trimmed = token.trim();
  var lower = trimmed.toLowerCase();
  if (lower.slice(0, 5) === 'calc(') return canonicalMathFunction(trimmed);
  var tokens = tokenize(trimmed);
  if (tokens === null || tokens.length === 0) return null;
  var node = parseNode(tokens);
  if (node === null) return null;
  var normalized = normalize(node);
  if (normalized === null) return null;
  return outerMathSerialization(normalized, false);
}

/** Returns the computed serialization of one math value, resolving relative
 * lengths with the supplied font context and keeping percentages. */
export function computedMathValue(
  token: string,
  ctx: { fontSize?: number; rootFontSize?: number; lineHeight?: number; rootLineHeight?: number },
): string | null {
  var trimmed = token.trim();
  if (trimmed === '') return null;
  var inner = trimmed;
  if (trimmed.toLowerCase().slice(0, 5) === 'calc(' && trimmed.charAt(trimmed.length - 1) === ')') {
    inner = trimmed.slice(5, -1);
  }
  var tokens = tokenize(inner);
  if (tokens === null || tokens.length === 0) return null;
  var node = parseNode(tokens);
  if (node === null) return null;
  var resolver: UnitResolver = function (value: number, unit: string) {
    if (unit === '' || unit === '%' || unit === 'fr') return null;
    var factor = lengthFactor(unit, ctx);
    if (factor === null) return null;
    return { value: value * factor, unit: 'px' };
  };
  var normalized = normalize(node, resolver);
  if (normalized === null) return null;
  return outerMathSerialization(normalized, true);
}
