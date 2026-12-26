// Parsing and computed values of the CSS Color HDR `dynamic-range-limit`
// property.

import { splitValueTokens } from './env';
import { fmtNum } from './normalize-length';
import { evaluateMathNumberText } from './zoom-value';
import type { StyleCtx } from './state';

var WIDE = /^(?:inherit|initial|unset|revert|revert-layer)$/;
var RANGE_KEYWORDS = ['standard', 'constrained', 'no-limit'];
var MIX_PREFIX = 'dynamic-range-limit-mix(';
var MATH_FUNCTION =
  /^(?:calc|min|max|clamp|progress|round|mod|rem|abs|sign|pow|sqrt|hypot|log|exp|sin|cos|tan|asin|acos|atan|atan2)\(.*\)$/;

function splitTopLevelCommas(text: string): string[] {
  var parts: string[] = [];
  var current = '';
  var depth = 0;
  for (var index = 0; index < text.length; index++) {
    var ch = text.charAt(index);
    if (ch === '(') depth++;
    else if (ch === ')' && depth > 0) depth--;
    if (ch === ',' && depth === 0) {
      parts.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  parts.push(current);
  return parts;
}

function isMixText(text: string): boolean {
  return (
    text.length > MIX_PREFIX.length &&
    text.slice(0, MIX_PREFIX.length).toLowerCase() === MIX_PREFIX &&
    text.charAt(text.length - 1) === ')'
  );
}

function parsePercentText(
  text: string,
  ctx: StyleCtx,
  element: Element | null | undefined,
): string | null {
  var trimmed = text.trim();
  var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)%$/i.exec(trimmed);
  if (match !== null) {
    var number = Number(match[1]!);
    if (!isFinite(number) || number < 0 || number > 100) return null;
    return fmtNum(number) + '%';
  }
  if (!MATH_FUNCTION.test(trimmed) || trimmed.indexOf('%') === -1) return null;
  var value = evaluateMathNumberText(trimmed, ctx, element, true);
  if (value === null || !isFinite(value) || value < 0 || value > 1) return null;
  return trimmed;
}

interface MixEntry {
  value: string;
  percent: string;
}

function parseMix(
  text: string,
  ctx: StyleCtx,
  element: Element | null | undefined,
): Array<MixEntry> | null {
  if (!isMixText(text)) return null;
  var inner = text.slice(MIX_PREFIX.length, -1).trim();
  if (inner === '') return null;
  var parts = splitTopLevelCommas(inner);
  if (parts.length < 2) return null;
  var entries: Array<MixEntry> = [];
  var total = 0;
  for (var index = 0; index < parts.length; index++) {
    var tokens = splitValueTokens(parts[index]!.trim());
    if (tokens.length !== 2) return null;
    var valueToken = tokens[0]!;
    var valueLower = valueToken.toLowerCase();
    if (RANGE_KEYWORDS.indexOf(valueLower) !== -1) {
      valueToken = valueLower;
    } else if (isMixText(valueToken)) {
      var nested = parseMix(valueToken, ctx, element);
      if (nested === null) return null;
      valueToken = serializeMix(nested);
    } else {
      return null;
    }
    var percent = parsePercentText(tokens[1]!, ctx, element);
    if (percent === null) return null;
    var plain = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)%$/i.exec(percent);
    if (plain !== null) total += Number(plain[1]!);
    entries.push({ value: valueToken, percent: percent });
  }
  if (total <= 0) {
    // Invalid when every weight is a known zero.
    var allZero = true;
    for (var zeroIndex = 0; zeroIndex < entries.length; zeroIndex++) {
      var zeroPlain = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)%$/i.exec(
        entries[zeroIndex]!.percent,
      );
      if (zeroPlain !== null && Number(zeroPlain[1]!) !== 0) allZero = false;
      if (zeroPlain === null) allZero = false;
    }
    if (allZero) return null;
  }
  return entries;
}

function serializeMix(entries: Array<MixEntry>): string {
  var parts: string[] = [];
  for (var index = 0; index < entries.length; index++) {
    parts.push(entries[index]!.value + ' ' + entries[index]!.percent);
  }
  return MIX_PREFIX + parts.join(', ') + ')';
}

export function prepareDynamicRangeLimit(text: string): string | null {
  var trimmed = text.trim();
  var lower = trimmed.toLowerCase();
  if (trimmed === '') return null;
  if (WIDE.test(lower)) return lower;
  if (/var\(|env\(|attr\(/i.test(lower)) return trimmed;
  if (RANGE_KEYWORDS.indexOf(lower) !== -1) return lower;
  if (isMixText(trimmed)) {
    if (trimmed.slice(0, MIX_PREFIX.length) !== MIX_PREFIX) return null;
    var entries = parseMix(trimmed, { fontSize: 16 }, null);
    if (entries === null) return null;
    return serializeMix(entries);
  }
  return null;
}

function addWeights(
  weights: number[],
  value: string,
  scale: number,
  ctx: StyleCtx,
  element: Element | null | undefined,
): boolean {
  var keywordIndex = RANGE_KEYWORDS.indexOf(value);
  if (keywordIndex !== -1) {
    weights[keywordIndex] = weights[keywordIndex]! + scale;
    return true;
  }
  var entries = parseMix(value, ctx, element);
  if (entries === null) return false;
  var nested = [0, 0, 0];
  if (!accumulateMix(nested, entries, 1, ctx, element)) return false;
  var nestedTotal = nested[0]! + nested[1]! + nested[2]!;
  if (nestedTotal <= 0) return false;
  for (var nestedIndex = 0; nestedIndex < weights.length; nestedIndex++) {
    weights[nestedIndex] = weights[nestedIndex]! + scale * (nested[nestedIndex]! / nestedTotal);
  }
  return true;
}

function accumulateMix(
  weights: number[],
  entries: Array<MixEntry>,
  scale: number,
  ctx: StyleCtx,
  element: Element | null | undefined,
): boolean {
  for (var index = 0; index < entries.length; index++) {
    var entry = entries[index]!;
    var fractionText = entry.percent.slice(0, -1);
    var fraction: number | null;
    if (/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/i.test(fractionText)) {
      fraction = Number(fractionText) / 100;
    } else {
      fraction = evaluateMathNumberText(entry.percent, ctx, element, true);
    }
    if (fraction === null || !isFinite(fraction)) return false;
    if (!addWeights(weights, entry.value, scale * fraction, ctx, element)) return false;
  }
  return true;
}

export function computeDynamicRangeLimit(
  text: string,
  ctx: StyleCtx,
  element: Element | null | undefined,
): string | null {
  var trimmed = text.trim();
  var lower = trimmed.toLowerCase();
  if (RANGE_KEYWORDS.indexOf(lower) !== -1) return lower;
  if (WIDE.test(lower)) return null;
  var entries = parseMix(trimmed, ctx, element);
  if (entries === null) return null;
  var weights = [0, 0, 0];
  if (!accumulateMix(weights, entries, 1, ctx, element)) return null;
  var total = weights[0]! + weights[1]! + weights[2]!;
  if (total <= 0) return null;
  var parts: string[] = [];
  var nonzero = 0;
  var onlyKeyword = '';
  for (var index = 0; index < RANGE_KEYWORDS.length; index++) {
    var weight = weights[index]!;
    if (weight <= 0) continue;
    nonzero++;
    onlyKeyword = RANGE_KEYWORDS[index]!;
    parts.push(RANGE_KEYWORDS[index]! + ' ' + fmtNum((weight / total) * 100) + '%');
  }
  if (nonzero === 0) return null;
  if (nonzero === 1) return onlyKeyword;
  return MIX_PREFIX + parts.join(', ') + ')';
}
