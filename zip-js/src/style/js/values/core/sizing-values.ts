// Computed values of the min/max size properties: lengths compute against
// the element font context, percentages stay, and negative results clamp to
// zero. `fit-content()` and `stretch()` compute their inner argument.

import type { SvgDef, StyleCtx } from './state';
import { normalizeLength } from './normalize-length';
import { computedMathValue, mathValueKind } from './math-canonical';

var SIZE_COMPUTED_DEF = {
  kind: 'length',
  allowUnitlessZero: true,
  allowPercent: true,
  nonneg: true,
} as unknown as SvgDef;

var SIZE_COMPUTED_PROPERTIES: Record<string, boolean> = {
  'min-width': true,
  'min-height': true,
  'max-width': true,
  'max-height': true,
};

export function isSizingComputedProperty(name: string): boolean {
  return SIZE_COMPUTED_PROPERTIES[name] === true;
}

function computeSizeInner(text: string, ctx: StyleCtx): string | null {
  var trimmed = text.trim();
  if (trimmed === '') return null;
  if (/var\(|env\(|attr\(/i.test(trimmed)) return null;
  if (/^(?:calc|min|max|clamp|progress)\(/i.test(trimmed)) {
    if (trimmed.charAt(trimmed.length - 1) !== ')') return null;
    var kind = mathValueKind(trimmed);
    if (kind !== 'length' && kind !== 'percentage' && kind !== 'mixed') return null;
    var computedMath = computedMathValue(trimmed, ctx);
    if (computedMath === null) return null;
    var pxMatch = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)px$/i.exec(computedMath);
    if (pxMatch !== null) {
      var px = Number(pxMatch[1]);
      if (isFinite(px) && px < 0) return '0px';
    }
    return computedMath;
  }
  var normalized = normalizeLength(SIZE_COMPUTED_DEF, trimmed, 'computed', ctx);
  if (normalized === null) return null;
  if (normalized === '0') return '0px';
  return normalized;
}

export function computeSizeValue(raw: string, ctx: StyleCtx): string | null {
  var text = raw.trim();
  var lower = text.toLowerCase();
  if (text === '') return null;
  if (
    lower === 'inherit' ||
    lower === 'initial' ||
    lower === 'unset' ||
    lower === 'revert' ||
    lower === 'revert-layer'
  ) {
    return null;
  }
  if (
    lower === 'auto' ||
    lower === 'none' ||
    lower === 'min-content' ||
    lower === 'max-content' ||
    lower === 'fit-content' ||
    lower === 'available' ||
    lower === 'content-box' ||
    lower === 'border-box'
  ) {
    return null;
  }
  var boxMatch = /^([\s\S]+)\s+(content-box|border-box)$/i.exec(text);
  if (boxMatch !== null) {
    var boxed = computeSizeInner(boxMatch[1]!, ctx);
    return boxed === null ? null : boxed + ' ' + boxMatch[2]!.toLowerCase();
  }
  var fn = /^(fit-content|stretch)\(([\s\S]*)\)$/i.exec(text);
  if (fn !== null) {
    if (text.charAt(text.length - 1) !== ')' || text.indexOf('(') !== lower.indexOf('(')) {
      return null;
    }
    var inner = computeSizeInner(fn[2]!, ctx);
    return inner === null ? null : fn[1]!.toLowerCase() + '(' + inner + ')';
  }
  return computeSizeInner(text, ctx);
}

