// CSS inline layout parsing for baseline-shift and the vertical-align
// shorthand.

import { fmtNum, normalizeLength } from './normalize-length';
import { evaluateLengthText } from './zoom-value';
import { mathValueKind } from './math-canonical';
import { WIDE_KEYWORDS } from './declaration-grammars';
import type { StyleCtx } from './state';

var ALIGNMENT_BASELINE: Record<string, boolean> = {
  baseline: true,
  'text-bottom': true,
  alphabetic: true,
  ideographic: true,
  middle: true,
  central: true,
  mathematical: true,
  hanging: true,
  'text-top': true,
};

var BASELINE_SHIFT_KEYWORDS: Record<string, boolean> = {
  sub: true,
  super: true,
  bottom: true,
  center: true,
  top: true,
};

function splitInlineTokens(text: string): string[] | null {
  var tokens: string[] = [];
  var current = '';
  var depth = 0;
  var quote = '';
  for (var i = 0; i < text.length; i++) {
    var ch = text.charAt(i);
    if (quote !== '') {
      current += ch;
      if (ch === '\\' && i + 1 < text.length) {
        i++;
        current += text.charAt(i);
      } else if (ch === quote) {
        quote = '';
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '(') depth++;
    if (ch === ')') {
      depth--;
      if (depth < 0) return null;
    }
    if (depth === 0 && /\s/.test(ch)) {
      if (current !== '') tokens.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  if (depth !== 0 || quote !== '') return null;
  if (current !== '') tokens.push(current);
  return tokens;
}

function canonicalShiftLength(token: string): string | null {
  var text = token.trim();
  if (text === '') return null;
  return normalizeLength(
    {
      kind: 'length',
      initial: '0px',
      allowPercent: true,
      allowUnitlessZero: true,
    },
    text,
    'specified',
    null,
  );
}

export function prepareBaselineShiftValue(text: string): string | null {
  var trimmed = text.trim();
  var lower = trimmed.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (BASELINE_SHIFT_KEYWORDS[lower] === true) return lower;
  return canonicalShiftLength(trimmed);
}

interface VerticalAlignParts {
  source: string | null;
  alignment: string | null;
  shift: string | null;
}

function parseVerticalAlign(text: string): VerticalAlignParts | null {
  var tokens = splitInlineTokens(text.trim());
  if (tokens === null || tokens.length === 0) return null;
  var source: string | null = null;
  var alignment: string | null = null;
  var shift: string | null = null;
  for (var i = 0; i < tokens.length; i++) {
    var token = tokens[i]!;
    var lower = token.toLowerCase();
    if (lower === 'first' || lower === 'last') {
      if (source !== null) return null;
      source = lower;
      continue;
    }
    if (ALIGNMENT_BASELINE[lower] === true) {
      if (alignment !== null) return null;
      alignment = lower;
      continue;
    }
    if (BASELINE_SHIFT_KEYWORDS[lower] === true) {
      if (shift !== null) return null;
      shift = lower;
      continue;
    }
    if (shift !== null) return null;
    var length = canonicalShiftLength(token);
    if (length === null) return null;
    shift = length;
  }
  return { source: source, alignment: alignment, shift: shift };
}

function formatVerticalAlign(parts: VerticalAlignParts): string {
  var output: string[] = [];
  if (parts.source !== null) output.push(parts.source);
  if (parts.alignment !== null && parts.alignment !== 'baseline') output.push(parts.alignment);
  if (parts.shift !== null && parts.shift !== '0px') output.push(parts.shift);
  if (output.length === 0) return 'baseline';
  return output.join(' ');
}

export function prepareVerticalAlignValue(text: string): string | null {
  var trimmed = text.trim();
  var lower = trimmed.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  var parts = parseVerticalAlign(trimmed);
  if (parts === null) return null;
  return formatVerticalAlign(parts);
}

function computedShift(
  shift: string,
  ctx: StyleCtx,
  element: Element | null,
): string | null {
  if (BASELINE_SHIFT_KEYWORDS[shift] === true) return shift;
  if (shift === '0px') return shift;
  if (/%$/.test(shift)) return shift;
  if (/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)px$/i.test(shift)) return shift;
  if (/^(?:calc|min|max|clamp)\(/i.test(shift)) {
    var kind = mathValueKind(shift);
    if (kind !== 'length') return shift;
    var value = evaluateLengthText(shift, ctx, element);
    if (value === null || !isFinite(value)) return shift;
    return fmtNum(value) + 'px';
  }
  var resolved = evaluateLengthText(shift, ctx, element);
  if (resolved === null || !isFinite(resolved)) return shift;
  return fmtNum(resolved) + 'px';
}

export function computeVerticalAlignValue(
  specified: string,
  ctx: StyleCtx,
  element: Element | null,
): string {
  var parts = parseVerticalAlign(specified);
  if (parts === null) return specified;
  if (parts.shift !== null) {
    var computed = computedShift(parts.shift, ctx, element);
    if (computed !== null) parts.shift = computed;
    if (parts.shift === '0px') parts.shift = null;
  }
  return formatVerticalAlign(parts);
}
