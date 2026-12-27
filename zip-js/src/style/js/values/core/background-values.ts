// Parsing, expansion, serialization and computed values for the CSS
// Backgrounds properties and `box-shadow`.

import { fmtNum } from './normalize-length';
import { canonicalMathValue, computedMathValue, mathValueKind } from './math-canonical';
import { evaluateLengthText, evaluateMathNumberText } from './zoom-value';
import { WIDE_KEYWORDS, checkColorToken, MATH_FUNCTION } from './declaration-grammars';
import { namedColorToRgb, normalizeColor } from './normalize-color';
import { computedColorOf } from './computed-values-color';
import { prepareBackgroundImageValue, computeBackgroundImageValue } from './gradient-values';
import type { StyleCtx } from './state';

var POSITION_KEYWORDS: Record<string, boolean> = {
  left: true,
  right: true,
  top: true,
  bottom: true,
  center: true,
  'x-start': true,
  'x-end': true,
  'y-start': true,
  'y-end': true,
};
var HORIZONTAL_KEYWORDS: Record<string, boolean> = {
  left: true,
  right: true,
  'x-start': true,
  'x-end': true,
};
var VERTICAL_KEYWORDS: Record<string, boolean> = {
  top: true,
  bottom: true,
  'y-start': true,
  'y-end': true,
};
var REPEAT_KEYWORDS: Record<string, boolean> = {
  repeat: true,
  'no-repeat': true,
  space: true,
  round: true,
};
var ATTACHMENT_KEYWORDS: Record<string, boolean> = {
  scroll: true,
  fixed: true,
  local: true,
};
var VISUAL_BOX_KEYWORDS: Record<string, boolean> = {
  'border-box': true,
  'padding-box': true,
  'content-box': true,
};
var CLIP_ONLY_KEYWORDS: Record<string, boolean> = {
  'border-area': true,
  text: true,
};
var IMAGE_FUNCTION_NAMES: Record<string, boolean> = {
  'linear-gradient': true,
  'repeating-linear-gradient': true,
  'radial-gradient': true,
  'repeating-radial-gradient': true,
  'conic-gradient': true,
  'repeating-conic-gradient': true,
  url: true,
  image: true,
  'image-set': true,
  'cross-fade': true,
  'light-dark': true,
};
var BACKGROUND_LONGHANDS = [
  'background-image',
  'background-position-x',
  'background-position-y',
  'background-size',
  'background-repeat',
  'background-attachment',
  'background-origin',
  'background-clip',
  'background-color',
];

function isWide(text: string): boolean {
  return WIDE_KEYWORDS[text.toLowerCase()] === true;
}

function splitCommaParts(text: string): string[] | null {
  var parts: string[] = [];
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
    else if (ch === ')') {
      depth--;
      if (depth < 0) return null;
    }
    if (depth === 0 && ch === ',') {
      var part = current.trim();
      if (part === '') return null;
      parts.push(part);
      current = '';
      continue;
    }
    current += ch;
  }
  if (depth !== 0 || quote !== '') return null;
  var last = current.trim();
  if (last === '') return null;
  parts.push(last);
  return parts;
}

function splitLayerTokens(text: string): string[] | null {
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
    if (ch === '(') {
      depth++;
      current += ch;
      continue;
    }
    if (ch === ')') {
      depth--;
      if (depth < 0) return null;
      current += ch;
      continue;
    }
    if (depth === 0 && (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f')) {
      if (current !== '') {
        tokens.push(current);
        current = '';
      }
      continue;
    }
    if (depth === 0 && ch === '/') {
      if (current !== '') {
        tokens.push(current);
        current = '';
      }
      tokens.push('/');
      continue;
    }
    current += ch;
  }
  if (depth !== 0 || quote !== '') return null;
  if (current !== '') tokens.push(current);
  return tokens;
}

function balancedText(text: string): boolean {
  var depth = 0;
  var quote = '';
  for (var i = 0; i < text.length; i++) {
    var ch = text.charAt(i);
    if (quote !== '') {
      if (ch === '\\' && i + 1 < text.length) i++;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth < 0) return false;
    }
  }
  return depth === 0 && quote === '';
}

var LENGTH_UNIT_PATTERN: Record<string, boolean> = {
  px: true,
  em: true,
  rem: true,
  ex: true,
  ch: true,
  cap: true,
  ic: true,
  lh: true,
  rlh: true,
  vw: true,
  vh: true,
  vi: true,
  vb: true,
  vmin: true,
  vmax: true,
  svw: true,
  svh: true,
  svmin: true,
  svmax: true,
  lvw: true,
  lvh: true,
  lvmin: true,
  lvmax: true,
  dvw: true,
  dvh: true,
  dvmin: true,
  dvmax: true,
  cqw: true,
  cqh: true,
  cqi: true,
  cqb: true,
  cqmin: true,
  cqmax: true,
  cm: true,
  mm: true,
  q: true,
  in: true,
  pt: true,
  pc: true,
};

function canonicalLength(token: string, allowPercent: boolean): string | null {
  var text = token.trim();
  if (text === '') return null;
  if (MATH_FUNCTION.test(text)) {
    if (!balancedText(text)) return null;
    var kind = mathValueKind(text);
    if (kind === 'length' || (allowPercent && (kind === 'percentage' || kind === 'mixed'))) {
      var canonical = canonicalMathValue(text);
      return canonical === null ? null : canonical;
    }
    return null;
  }
  var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)([a-z%]*)$/i.exec(text);
  if (match === null) return null;
  var value = Number(match[1]);
  if (!isFinite(value)) return null;
  var unit = match[2]!.toLowerCase();
  if (unit === '') return value === 0 ? '0px' : null;
  if (unit === '%') return allowPercent ? fmtNum(value) + '%' : null;
  if (LENGTH_UNIT_PATTERN[unit] === true) return fmtNum(value) + unit;
  return null;
}

function computedLength(
  token: string,
  allowPercent: boolean,
  ctx: StyleCtx,
  element: Element | null,
  clampNonneg: boolean,
): string | null {
  var text = token.trim();
  if (text === '') return null;
  if (MATH_FUNCTION.test(text)) {
    if (!balancedText(text)) return null;
    var kind = mathValueKind(text);
    if (kind === 'length') {
      var resolved = evaluateLengthText(text, ctx, element);
      if (resolved !== null && isFinite(resolved)) {
        return fmtNum(clampNonneg ? Math.max(0, resolved) : resolved) + 'px';
      }
    }
    if (allowPercent && kind === 'percentage') {
      var pct = evaluateMathNumberText(text, ctx, element, true);
      if (pct !== null && isFinite(pct)) {
        var pctValue = clampNonneg ? Math.max(0, pct * 100) : pct * 100;
        return fmtNum(pctValue) + '%';
      }
    }
    if (allowPercent && kind === 'mixed') {
      return computedMathValue(text, ctx);
    }
    if (!allowPercent) return null;
    return computedMathValue(text, ctx);
  }
  var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)([a-z%]*)$/i.exec(text);
  if (match === null) return null;
  var value = Number(match[1]);
  if (!isFinite(value)) return null;
  var unit = match[2]!.toLowerCase();
  if (unit === '') return value === 0 ? '0px' : null;
  if (unit === '%') {
    if (!allowPercent) return null;
    return fmtNum(clampNonneg ? Math.max(0, value) : value) + '%';
  }
  if (LENGTH_UNIT_PATTERN[unit] !== true) return null;
  var px = evaluateLengthText(text, ctx, element);
  if (px === null || !isFinite(px)) return null;
  return fmtNum(clampNonneg ? Math.max(0, px) : px) + 'px';
}

function isPurePercentToken(token: string): boolean {
  return /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)%$/.test(token.trim());
}

function percentValue(token: string): number | null {
  if (!isPurePercentToken(token)) return null;
  var value = Number(token.trim().slice(0, -1));
  return isFinite(value) ? value : null;
}

function canonicalPositionToken(token: string): string | null {
  var lower = token.toLowerCase();
  if (POSITION_KEYWORDS[lower] === true) return lower;
  return canonicalLength(token, true);
}

function isLengthPositionToken(token: string): boolean {
  return POSITION_KEYWORDS[token.toLowerCase()] !== true && canonicalLength(token, true) !== null;
}

function parseAxisLayer(text: string, axis: 'x' | 'y'): string | null {
  var tokens = splitLayerTokens(text);
  if (tokens === null || tokens.length < 1 || tokens.length > 2) return null;
  var startKeywords =
    axis === 'x' ? { left: true, 'x-start': true } : { top: true, 'y-start': true };
  var endKeywords = axis === 'x' ? { right: true, 'x-end': true } : { bottom: true, 'y-end': true };
  var first = canonicalPositionToken(tokens[0]!);
  if (first === null) return null;
  var lowerFirst = first.toLowerCase();
  if (tokens.length === 1) {
    if (VISUAL_BOX_KEYWORDS[lowerFirst] === true || ATTACHMENT_KEYWORDS[lowerFirst] === true) {
      return null;
    }
    if (lowerFirst === 'center') return 'center';
    if (startKeywords[lowerFirst] === true || endKeywords[lowerFirst] === true) return lowerFirst;
    if (POSITION_KEYWORDS[lowerFirst] === true) return null;
    return first;
  }
  if (startKeywords[lowerFirst] !== true && endKeywords[lowerFirst] !== true) return null;
  var offset = canonicalLength(tokens[1]!, true);
  if (offset === null) return null;
  return lowerFirst + ' ' + offset;
}

function parseAxisList(text: string, axis: 'x' | 'y'): string | null {
  var lower = text.toLowerCase();
  if (isWide(lower)) return lower;
  var parts = splitCommaParts(text);
  if (parts === null) return null;
  var out: string[] = [];
  for (var i = 0; i < parts.length; i++) {
    var parsed = parseAxisLayer(parts[i]!, axis);
    if (parsed === null) return null;
    out.push(parsed);
  }
  return out.join(', ');
}

interface PositionPair {
  x: string;
  y: string;
}

function parsePositionTokens(tokens: string[]): PositionPair | null {
  if (tokens.length < 1 || tokens.length > 4) return null;
  var values: string[] = [];
  for (var i = 0; i < tokens.length; i++) {
    var canonical = canonicalPositionToken(tokens[i]!);
    if (canonical === null) return null;
    values.push(canonical.toLowerCase());
  }
  var isH = function (token: string): boolean {
    return HORIZONTAL_KEYWORDS[token] === true;
  };
  var isV = function (token: string): boolean {
    return VERTICAL_KEYWORDS[token] === true;
  };
  var isLen = function (token: string): boolean {
    return POSITION_KEYWORDS[token] !== true;
  };
  var isCenter = function (token: string): boolean {
    return token === 'center';
  };
  if (values.length === 1) {
    var one = values[0]!;
    if (isH(one)) return { x: one, y: 'center' };
    if (isV(one)) return { x: 'center', y: one };
    if (isCenter(one)) return { x: 'center', y: 'center' };
    if (isLen(one)) return { x: one, y: 'center' };
    return null;
  }
  if (values.length === 2) {
    var a = values[0]!;
    var b = values[1]!;
    if (isH(a)) {
      if (isV(b) || isCenter(b) || isLen(b)) return { x: a, y: b };
      return null;
    }
    if (isV(a)) {
      if (isCenter(b) || isH(b)) return { x: b, y: a };
      return null;
    }
    if (isCenter(a)) {
      if (isH(b)) return { x: b, y: 'center' };
      if (isV(b) || isLen(b) || isCenter(b)) return { x: 'center', y: b };
      return null;
    }
    if (isLen(a)) {
      if (isV(b) || isCenter(b) || isLen(b)) return { x: a, y: b };
      return null;
    }
    return null;
  }
  if (values.length === 3) {
    var t0 = values[0]!;
    var t1 = values[1]!;
    var t2 = values[2]!;
    if (isH(t0) && isLen(t1) && (isV(t2) || isCenter(t2))) {
      return { x: t0 + ' ' + t1, y: t2 };
    }
    if (isV(t0) && isLen(t1) && (isH(t2) || isCenter(t2))) {
      return { x: t2, y: t0 + ' ' + t1 };
    }
    if ((isCenter(t0) || isH(t0)) && isV(t1) && isLen(t2)) {
      return { x: t0, y: t1 + ' ' + t2 };
    }
    if (isCenter(t0) && isH(t1) && isLen(t2)) {
      return { x: t1 + ' ' + t2, y: 'center' };
    }
    if (isV(t0) && isH(t1) && isLen(t2)) {
      return { x: t1 + ' ' + t2, y: t0 };
    }
    return null;
  }
  var p0 = values[0]!;
  var p1 = values[1]!;
  var p2 = values[2]!;
  var p3 = values[3]!;
  if (isH(p0) && isLen(p1) && isV(p2) && isLen(p3)) {
    return { x: p0 + ' ' + p1, y: p2 + ' ' + p3 };
  }
  if (isV(p0) && isLen(p1) && isH(p2) && isLen(p3)) {
    return { x: p2 + ' ' + p3, y: p0 + ' ' + p1 };
  }
  return null;
}

function parsePositionLayer(text: string): PositionPair | null {
  var tokens = splitLayerTokens(text);
  if (tokens === null) return null;
  if (tokens.indexOf('/') !== -1) return null;
  return parsePositionTokens(tokens);
}

export function expandBackgroundPositionShorthand(text: string): Array<[string, string]> | null {
  var lower = text.toLowerCase();
  if (isWide(lower)) {
    return [
      ['background-position-x', lower],
      ['background-position-y', lower],
    ];
  }
  var parts = splitCommaParts(text);
  if (parts === null) return null;
  var xs: string[] = [];
  var ys: string[] = [];
  for (var i = 0; i < parts.length; i++) {
    var pair = parsePositionLayer(parts[i]!);
    if (pair === null) return null;
    xs.push(pair.x);
    ys.push(pair.y);
  }
  return [
    ['background-position-x', xs.join(', ')],
    ['background-position-y', ys.join(', ')],
  ];
}

export function backgroundPositionFromValues(get: (longhand: string) => string): string {
  var x = get('background-position-x');
  var y = get('background-position-y');
  if (x === '' || y === '') return '';
  if (isWide(x) || isWide(y)) return x === y ? x : '';
  var xs = splitCommaParts(x);
  var ys = splitCommaParts(y);
  if (xs !== null && ys !== null && xs.length === ys.length) {
    var layers: string[] = [];
    for (var i = 0; i < xs.length; i++) layers.push(xs[i]! + ' ' + ys[i]!);
    return layers.join(', ');
  }
  return x + ' ' + y;
}

function parseRepeatLayer(text: string): string | null {
  var tokens = splitLayerTokens(text);
  if (tokens === null || tokens.length < 1 || tokens.length > 2) return null;
  var values: string[] = [];
  for (var i = 0; i < tokens.length; i++) {
    var lower = tokens[i]!.toLowerCase();
    if (lower === 'repeat-x' || lower === 'repeat-y') {
      if (tokens.length !== 1) return null;
      return lower;
    }
    if (REPEAT_KEYWORDS[lower] !== true) return null;
    values.push(lower);
  }
  if (values.length === 2 && values[0] === values[1]) return values[0]!;
  return values.join(' ');
}

function prepareRepeatList(text: string): string | null {
  var lower = text.toLowerCase();
  if (isWide(lower)) return lower;
  var parts = splitCommaParts(text);
  if (parts === null) return null;
  var out: string[] = [];
  for (var i = 0; i < parts.length; i++) {
    var parsed = parseRepeatLayer(parts[i]!);
    if (parsed === null) return null;
    out.push(parsed);
  }
  return out.join(', ');
}

function prepareAttachmentList(text: string): string | null {
  var lower = text.toLowerCase();
  if (isWide(lower)) return lower;
  var parts = splitCommaParts(text);
  if (parts === null) return null;
  var out: string[] = [];
  for (var i = 0; i < parts.length; i++) {
    var value = parts[i]!.toLowerCase();
    if (ATTACHMENT_KEYWORDS[value] !== true) return null;
    out.push(value);
  }
  return out.join(', ');
}

function prepareOriginList(text: string): string | null {
  var lower = text.toLowerCase();
  if (isWide(lower)) return lower;
  var parts = splitCommaParts(text);
  if (parts === null) return null;
  var out: string[] = [];
  for (var i = 0; i < parts.length; i++) {
    var value = parts[i]!.toLowerCase();
    if (VISUAL_BOX_KEYWORDS[value] !== true) return null;
    out.push(value);
  }
  return out.join(', ');
}

function parseClipLayer(text: string): string | null {
  var tokens = splitLayerTokens(text);
  if (tokens === null || tokens.length < 1 || tokens.length > 2) return null;
  var values: string[] = [];
  for (var i = 0; i < tokens.length; i++) {
    var lower = tokens[i]!.toLowerCase();
    if (VISUAL_BOX_KEYWORDS[lower] !== true && CLIP_ONLY_KEYWORDS[lower] !== true) return null;
    values.push(lower);
  }
  if (values.length === 1) return values[0]!;
  var first = values[0]!;
  var second = values[1]!;
  if (CLIP_ONLY_KEYWORDS[first] !== true || CLIP_ONLY_KEYWORDS[second] !== true) return null;
  if (first === second) return null;
  return 'border-area text';
}

function prepareClipList(text: string): string | null {
  var lower = text.toLowerCase();
  if (isWide(lower)) return lower;
  var parts = splitCommaParts(text);
  if (parts === null) return null;
  var out: string[] = [];
  for (var i = 0; i < parts.length; i++) {
    var parsed = parseClipLayer(parts[i]!);
    if (parsed === null) return null;
    out.push(parsed);
  }
  return out.join(', ');
}

function prepareSizeLayer(text: string): string | null {
  var tokens = splitLayerTokens(text);
  if (tokens === null || tokens.length < 1 || tokens.length > 2) return null;
  if (tokens.length === 1) {
    var singleLower = tokens[0]!.toLowerCase();
    if (singleLower === 'cover' || singleLower === 'contain') return singleLower;
  }
  var values: string[] = [];
  for (var i = 0; i < tokens.length; i++) {
    var token = tokens[i]!;
    if (token.toLowerCase() === 'auto') {
      values.push('auto');
      continue;
    }
    var length = canonicalLength(token, true);
    if (length === null || /^-(?!0(?:px)?$)/.test(length)) {
      if (length === null || /^-/.test(length)) return null;
    }
    var numeric = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))/.exec(length);
    if (MATH_FUNCTION.test(token)) {
      var kind = mathValueKind(token);
      if (kind !== 'length' && kind !== 'percentage' && kind !== 'mixed') return null;
    } else if (numeric !== null && Number(numeric[1]) < 0) {
      return null;
    }
    values.push(length);
  }
  if (values.length === 1) {
    if (values[0] === 'auto') return 'auto';
    return values[0]! + ' auto';
  }
  if (values[0] === 'auto' && values[1] === 'auto') return 'auto';
  return values.join(' ');
}

function prepareSizeList(text: string): string | null {
  var lower = text.toLowerCase();
  if (isWide(lower)) return lower;
  var parts = splitCommaParts(text);
  if (parts === null) return null;
  var out: string[] = [];
  for (var i = 0; i < parts.length; i++) {
    var parsed = prepareSizeLayer(parts[i]!);
    if (parsed === null) return null;
    out.push(parsed);
  }
  return out.join(', ');
}

function boxesToOriginClip(boxes: string[]): { origin: string; clip: string } | null {
  if (boxes.length === 0) return { origin: 'padding-box', clip: 'border-box' };
  if (boxes.length === 1) {
    var only = boxes[0]!;
    if (CLIP_ONLY_KEYWORDS[only] === true) return { origin: 'border-box', clip: only };
    return { origin: only, clip: only };
  }
  if (boxes.length !== 2) return null;
  var first = boxes[0]!;
  var second = boxes[1]!;
  var firstClipOnly = CLIP_ONLY_KEYWORDS[first] === true;
  var secondClipOnly = CLIP_ONLY_KEYWORDS[second] === true;
  if (firstClipOnly && secondClipOnly) {
    if (first === second) return null;
    return { origin: 'border-box', clip: 'border-area text' };
  }
  if (firstClipOnly) {
    if (VISUAL_BOX_KEYWORDS[second] !== true) return null;
    return { origin: second, clip: first };
  }
  if (secondClipOnly) {
    if (VISUAL_BOX_KEYWORDS[first] !== true) return null;
    return { origin: first, clip: second };
  }
  if (VISUAL_BOX_KEYWORDS[first] !== true || VISUAL_BOX_KEYWORDS[second] !== true) return null;
  return { origin: first, clip: second };
}

interface BackgroundLayer {
  image: string;
  x: string;
  y: string;
  size: string;
  repeat: string;
  attachment: string;
  origin: string;
  clip: string;
}

function classifyImageToken(token: string): string | null {
  var lower = token.toLowerCase();
  if (lower === 'none') return 'none';
  if (token.indexOf('(') === -1) return null;
  var open = token.indexOf('(');
  var name = lower.slice(0, open).trim();
  if (IMAGE_FUNCTION_NAMES[name] !== true) return null;
  if (!balancedText(token) || token.charAt(token.length - 1) !== ')') return null;
  return prepareBackgroundImageValue(token);
}

function classifyBoxToken(token: string): string | null {
  var lower = token.toLowerCase();
  if (VISUAL_BOX_KEYWORDS[lower] === true || CLIP_ONLY_KEYWORDS[lower] === true) return lower;
  return null;
}

function parseBackgroundLayer(
  text: string,
  finalLayer: boolean,
): { layer: BackgroundLayer; color: string | null } | null {
  var tokens = splitLayerTokens(text);
  if (tokens === null || tokens.length === 0) return null;
  var slashIndex = tokens.indexOf('/');
  if (slashIndex !== -1 && tokens.indexOf('/', slashIndex + 1) !== -1) return null;
  var beforeSlash = slashIndex === -1 ? tokens : tokens.slice(0, slashIndex);
  var afterSlash = slashIndex === -1 ? [] : tokens.slice(slashIndex + 1);
  if (beforeSlash.length === 0) return null;
  if (slashIndex !== -1 && afterSlash.length === 0) return null;
  var sizeTokens: string[] = [];
  if (slashIndex !== -1) {
    var isSizeToken = function (tok: string): boolean {
      var tokLower = tok.toLowerCase();
      return (
        tokLower === 'cover' ||
        tokLower === 'contain' ||
        tokLower === 'auto' ||
        canonicalLength(tok, true) !== null
      );
    };
    if (!isSizeToken(afterSlash[0]!)) return null;
    sizeTokens.push(afterSlash[0]!);
    var firstSizeLower = afterSlash[0]!.toLowerCase();
    if (firstSizeLower !== 'cover' && firstSizeLower !== 'contain') {
      if (afterSlash.length > 1 && isSizeToken(afterSlash[1]!)) {
        sizeTokens.push(afterSlash[1]!);
      }
    }
    afterSlash = afterSlash.slice(sizeTokens.length);
  }
  var componentTokens = beforeSlash.concat(afterSlash);
  var componentCount = componentTokens.length;
  var image: string | null = null;
  var color: string | null = null;
  var repeatTokens: string[] = [];
  var attachment: string | null = null;
  var boxes: string[] = [];
  var positionIndices: number[] = [];
  for (var i = 0; i < componentCount; i++) {
    var token = componentTokens[i]!;
    var lower = token.toLowerCase();
    if (lower === 'repeat-x' || lower === 'repeat-y') {
      repeatTokens.push(lower);
      continue;
    }
    if (REPEAT_KEYWORDS[lower] === true) {
      repeatTokens.push(lower);
      continue;
    }
    if (ATTACHMENT_KEYWORDS[lower] === true) {
      if (attachment !== null) return null;
      attachment = lower;
      continue;
    }
    var box = classifyBoxToken(token);
    if (box !== null) {
      boxes.push(box);
      if (boxes.length > 2) return null;
      continue;
    }
    if (lower === 'none') {
      if (image !== null) return null;
      image = 'none';
      continue;
    }
    var classifiedImage: string | null = null;
    if (token.indexOf('(') !== -1) {
      var open = token.indexOf('(');
      var fnName = lower.slice(0, open).trim();
      if (IMAGE_FUNCTION_NAMES[fnName] === true) {
        classifiedImage = classifyImageToken(token);
        if (classifiedImage === null) return null;
      }
    }
    if (classifiedImage !== null) {
      if (image !== null) return null;
      image = classifiedImage;
      continue;
    }
    if (POSITION_KEYWORDS[lower] === true || canonicalLength(token, true) !== null) {
      if (canonicalPositionToken(token) === null) return null;
      positionIndices.push(i);
      continue;
    }
    if (checkColorToken(token) !== null) {
      if (color !== null) return null;
      color = checkColorToken(token);
      continue;
    }
    return null;
  }
  if (repeatTokens.length > 2) return null;
  var repeat: string | null = null;
  if (repeatTokens.length === 0) repeat = 'repeat';
  else if (repeatTokens.length === 1) repeat = repeatTokens[0]!;
  else {
    if (
      repeatTokens[0] === 'repeat-x' ||
      repeatTokens[0] === 'repeat-y' ||
      repeatTokens[1] === 'repeat-x' ||
      repeatTokens[1] === 'repeat-y'
    ) {
      return null;
    }
    repeat =
      repeatTokens[0] === repeatTokens[1]
        ? repeatTokens[0]!
        : repeatTokens[0]! + ' ' + repeatTokens[1]!;
  }
  var positionX = '0%';
  var positionY = '0%';
  if (positionIndices.length > 0) {
    var start = positionIndices[0]!;
    var end = start;
    while (end + 1 < beforeSlash.length && positionIndices.indexOf(end + 1) !== -1) end++;
    if (positionIndices.length !== end - start + 1) return null;
    if (slashIndex !== -1 && end !== beforeSlash.length - 1) return null;
    var positionTokens: string[] = [];
    for (var p = start; p <= end; p++) positionTokens.push(beforeSlash[p]!);
    var pair = parsePositionTokens(positionTokens);
    if (pair === null) return null;
    positionX = pair.x;
    positionY = pair.y;
  } else if (slashIndex !== -1) {
    return null;
  }
  var size = 'auto';
  if (slashIndex !== -1) {
    var preparedSize = prepareSizeLayer(sizeTokens.join(' '));
    if (preparedSize === null) return null;
    size = preparedSize;
  }
  var originClip = boxesToOriginClip(boxes);
  if (originClip === null) return null;
  if (color !== null && !finalLayer) return null;
  return {
    layer: {
      image: image === null ? 'none' : image,
      x: positionX,
      y: positionY,
      size: size,
      repeat: repeat,
      attachment: attachment === null ? 'scroll' : attachment,
      origin: originClip.origin,
      clip: originClip.clip,
    },
    color: color,
  };
}

export function isBackgroundShorthand(name: string): boolean {
  return name === 'background' || name === 'background-position';
}

export function backgroundLonghands(name: string): string[] | null {
  if (name === 'background') return BACKGROUND_LONGHANDS.slice();
  if (name === 'background-position') {
    return ['background-position-x', 'background-position-y'];
  }
  return null;
}

export function expandBackgroundShorthand(
  name: string,
  text: string,
): Array<[string, string]> | null {
  var trimmed = text.trim();
  if (trimmed === '') return null;
  if (name === 'background-position') return expandBackgroundPositionShorthand(trimmed);
  if (name !== 'background') return null;
  var lower = trimmed.toLowerCase();
  if (isWide(lower)) {
    return BACKGROUND_LONGHANDS.map(function (longhand) {
      return [longhand, lower] as [string, string];
    });
  }
  var layers = splitCommaParts(trimmed);
  if (layers === null) return null;
  var images: string[] = [];
  var xs: string[] = [];
  var ys: string[] = [];
  var sizes: string[] = [];
  var repeats: string[] = [];
  var attachments: string[] = [];
  var origins: string[] = [];
  var clips: string[] = [];
  var color = 'transparent';
  for (var i = 0; i < layers.length; i++) {
    var parsed = parseBackgroundLayer(layers[i]!, i === layers.length - 1);
    if (parsed === null) return null;
    var layer = parsed.layer;
    images.push(layer.image);
    xs.push(layer.x);
    ys.push(layer.y);
    sizes.push(layer.size);
    repeats.push(layer.repeat);
    attachments.push(layer.attachment);
    origins.push(layer.origin);
    clips.push(layer.clip);
    if (parsed.color !== null) color = parsed.color;
  }
  return [
    ['background-image', images.join(', ')],
    ['background-position-x', xs.join(', ')],
    ['background-position-y', ys.join(', ')],
    ['background-size', sizes.join(', ')],
    ['background-repeat', repeats.join(', ')],
    ['background-attachment', attachments.join(', ')],
    ['background-origin', origins.join(', ')],
    ['background-clip', clips.join(', ')],
    ['background-color', color],
  ];
}

function splitLonghandList(value: string): string[] {
  var parts = splitCommaParts(value);
  return parts === null ? [value] : parts;
}

function positionHasEdgeOffset(value: string): boolean {
  var tokens = splitLayerTokens(value);
  return tokens !== null && tokens.length === 2;
}

function positionAxisIsBareLength(value: string): boolean {
  var tokens = splitLayerTokens(value);
  if (tokens === null || tokens.length !== 1) return false;
  var lower = tokens[0]!.toLowerCase();
  return POSITION_KEYWORDS[lower] !== true;
}

function serializeShorthandPosition(x: string, y: string): string {
  if (positionHasEdgeOffset(x) && positionAxisIsBareLength(y)) {
    return x + ' top ' + y;
  }
  if (positionHasEdgeOffset(y) && positionAxisIsBareLength(x)) {
    return 'left ' + x + ' ' + y;
  }
  return x + ' ' + y;
}

function serializeBackgroundBoxes(origin: string, clip: string): string {
  if (origin === 'padding-box' && clip === 'border-box') return '';
  var clipClipOnly = CLIP_ONLY_KEYWORDS[clip] === true;
  if (clipClipOnly && origin === 'border-box') return clip;
  if (origin === clip) return origin;
  return origin + ' ' + clip;
}

export function backgroundShorthandFromValues(get: (longhand: string) => string): string {
  var imageRaw = get('background-image');
  var xRaw = get('background-position-x');
  var yRaw = get('background-position-y');
  var sizeRaw = get('background-size');
  var repeatRaw = get('background-repeat');
  var attachmentRaw = get('background-attachment');
  var originRaw = get('background-origin');
  var clipRaw = get('background-clip');
  var colorRaw = get('background-color');
  if (
    imageRaw === '' ||
    xRaw === '' ||
    yRaw === '' ||
    sizeRaw === '' ||
    repeatRaw === '' ||
    attachmentRaw === '' ||
    originRaw === '' ||
    clipRaw === '' ||
    colorRaw === ''
  ) {
    return '';
  }
  var all = [imageRaw, xRaw, yRaw, sizeRaw, repeatRaw, attachmentRaw, originRaw, clipRaw, colorRaw];
  if (isWide(imageRaw)) {
    for (var w = 1; w < all.length; w++) {
      if (all[w] !== imageRaw) return '';
    }
    return imageRaw;
  }
  for (var wi = 0; wi < all.length; wi++) {
    if (isWide(all[wi]!)) return '';
  }
  var images = splitLonghandList(imageRaw);
  var xs = splitLonghandList(xRaw);
  var ys = splitLonghandList(yRaw);
  var sizes = splitLonghandList(sizeRaw);
  var repeats = splitLonghandList(repeatRaw);
  var attachments = splitLonghandList(attachmentRaw);
  var origins = splitLonghandList(originRaw);
  var clips = splitLonghandList(clipRaw);
  var layerCount = images.length;
  var otherLists = [xs, ys, sizes, repeats, attachments, origins, clips];
  for (var l = 0; l < otherLists.length; l++) {
    if (otherLists[l]!.length > layerCount) layerCount = otherLists[l]!.length;
  }
  var outLayers: string[] = [];
  for (var index = 0; index < layerCount; index++) {
    var image = images.length === 1 ? images[0]! : images[Math.min(index, images.length - 1)]!;
    var x = xs.length === 1 ? xs[0]! : xs[Math.min(index, xs.length - 1)]!;
    var y = ys.length === 1 ? ys[0]! : ys[Math.min(index, ys.length - 1)]!;
    var size = sizes.length === 1 ? sizes[0]! : sizes[Math.min(index, sizes.length - 1)]!;
    var repeat = repeats.length === 1 ? repeats[0]! : repeats[Math.min(index, repeats.length - 1)]!;
    var attachment =
      attachments.length === 1
        ? attachments[0]!
        : attachments[Math.min(index, attachments.length - 1)]!;
    var origin = origins.length === 1 ? origins[0]! : origins[Math.min(index, origins.length - 1)]!;
    var clip = clips.length === 1 ? clips[0]! : clips[Math.min(index, clips.length - 1)]!;
    var parts: string[] = [];
    if (image !== 'none') parts.push(image);
    var sizeNonInitial = size !== 'auto';
    var positionNonInitial = x !== '0%' || y !== '0%';
    if (positionNonInitial || sizeNonInitial) {
      var positionText = positionNonInitial ? serializeShorthandPosition(x, y) : '0% 0%';
      parts.push(positionText);
    }
    if (sizeNonInitial) parts.push('/ ' + size);
    if (repeat !== 'repeat') parts.push(repeat);
    if (attachment !== 'scroll') parts.push(attachment);
    var boxes = serializeBackgroundBoxes(origin, clip);
    if (boxes !== '') parts.push(boxes);
    if (index === layerCount - 1) {
      if (colorRaw !== 'transparent' && colorRaw !== 'rgba(0, 0, 0, 0)') parts.push(colorRaw);
    }
    if (parts.length === 0) parts.push('none');
    outLayers.push(parts.join(' '));
  }
  return outLayers.join(', ');
}

export function backgroundPositionShorthandFromValues(get: (longhand: string) => string): string {
  return backgroundPositionFromValues(get);
}

export function prepareBackgroundDeclaration(
  name: string,
  text: string,
): string | null | undefined {
  if (name === 'background-image') return prepareBackgroundImageValue(text);
  if (name === 'background-position-x') return parseAxisList(text, 'x');
  if (name === 'background-position-y') return parseAxisList(text, 'y');
  if (name === 'background-size') return prepareSizeList(text);
  if (name === 'background-repeat') return prepareRepeatList(text);
  if (name === 'background-attachment') return prepareAttachmentList(text);
  if (name === 'background-origin') return prepareOriginList(text);
  if (name === 'background-clip') return prepareClipList(text);
  if (name === 'background-position' || name === 'background') {
    return expandBackgroundShorthand(name, text) === null ? null : text.trim();
  }
  if (name === 'box-shadow') return prepareBoxShadow(text);
  return undefined;
}

function computeAxisLayer(
  text: string,
  axis: 'x' | 'y',
  ctx: StyleCtx,
  element: Element | null,
): string | null {
  var lower = text.toLowerCase();
  if (isWide(lower)) return text;
  var tokens = splitLayerTokens(text);
  if (tokens === null || tokens.length < 1 || tokens.length > 2) return null;
  var horizontal = axis === 'x';
  var startKeyword = horizontal ? 'left' : 'top';
  var endKeyword = horizontal ? 'right' : 'bottom';
  var startKeyword2 = horizontal ? 'x-start' : 'y-start';
  var endKeyword2 = horizontal ? 'x-end' : 'y-end';
  var edgeCoordinate = function (edge: string, offset: string | null): string | null {
    if (edge === 'center') return '50%';
    var isStart = edge === startKeyword || edge === startKeyword2;
    var isEnd = edge === endKeyword || edge === endKeyword2;
    if (!isStart && !isEnd) return null;
    if (edge === startKeyword2 || edge === endKeyword2) return edge;
    if (offset === null) return isStart ? '0%' : '100%';
    if (isStart) {
      return computedLength(offset, true, ctx, element, false);
    }
    var pct = percentValue(offset);
    if (pct !== null) return fmtNum(100 - pct) + '%';
    var resolved = computedLength(offset, true, ctx, element, false);
    if (resolved === null) return null;
    if (resolved.charAt(0) === '-') return 'calc(100% + ' + resolved.slice(1) + ')';
    return 'calc(100% - ' + resolved + ')';
  };
  if (tokens.length === 2) {
    return edgeCoordinate(tokens[0]!.toLowerCase(), tokens[1]!);
  }
  var one = tokens[0]!.toLowerCase();
  if (one === 'center') return '50%';
  if (one === startKeyword) return '0%';
  if (one === endKeyword) return '100%';
  if (one === startKeyword2 || one === endKeyword2) return one;
  if (POSITION_KEYWORDS[one] === true) return null;
  return computedLength(tokens[0]!, true, ctx, element, false);
}

function computeAxisList(
  text: string,
  axis: 'x' | 'y',
  ctx: StyleCtx,
  element: Element | null,
): string | null {
  if (isWide(text)) return text;
  var parts = splitCommaParts(text);
  if (parts === null) return null;
  var out: string[] = [];
  var multi = parts.length > 1;
  for (var i = 0; i < parts.length; i++) {
    var computed = computeAxisLayer(parts[i]!, axis, ctx, element);
    if (computed === null) return null;
    if (multi && axis === 'x') {
      if (computed === 'x-start') computed = '0%';
      else if (computed === 'x-end') computed = '100%';
    } else if (multi && axis === 'y') {
      if (computed === 'y-start') computed = '0%';
      else if (computed === 'y-end') computed = '100%';
    }
    out.push(computed);
  }
  return out.join(', ');
}

function computeSizeLayer(text: string, ctx: StyleCtx, element: Element | null): string | null {
  var lower = text.toLowerCase();
  if (isWide(lower) || lower === 'cover' || lower === 'contain') return text;
  var tokens = splitLayerTokens(text);
  if (tokens === null || tokens.length < 1 || tokens.length > 2) return null;
  var values: string[] = [];
  for (var i = 0; i < tokens.length; i++) {
    var token = tokens[i]!;
    if (token.toLowerCase() === 'auto') {
      values.push('auto');
      continue;
    }
    var computed = computedLength(token, true, ctx, element, true);
    if (computed === null) return null;
    values.push(computed);
  }
  if (values.length === 1) {
    if (values[0] === 'auto') return 'auto';
    return values[0]! + ' auto';
  }
  if (values[0] === 'auto' && values[1] === 'auto') return 'auto';
  return values.join(' ');
}

function computeSizeList(text: string, ctx: StyleCtx, element: Element | null): string | null {
  if (isWide(text)) return text;
  var parts = splitCommaParts(text);
  if (parts === null) return null;
  var out: string[] = [];
  for (var i = 0; i < parts.length; i++) {
    var computed = computeSizeLayer(parts[i]!, ctx, element);
    if (computed === null) return null;
    out.push(computed);
  }
  return out.join(', ');
}

function parseShadowLayer(
  text: string,
  mode: 'specified' | 'computed',
  ctx?: StyleCtx,
  element?: Element | null,
): string | null {
  var tokens = splitLayerTokens(text);
  if (tokens === null || tokens.length < 2 || tokens.length > 6) return null;
  var colorText: string | null = null;
  var inset = false;
  var lengths: string[] = [];
  var lengthRunStarted = false;
  var lengthRunEnded = false;
  for (var i = 0; i < tokens.length; i++) {
    var token = tokens[i]!;
    var lower = token.toLowerCase();
    if (lower === 'inset') {
      if (inset) return null;
      inset = true;
      if (lengthRunStarted) lengthRunEnded = true;
      continue;
    }
    var isColor = checkColorToken(token) !== null;
    if (isColor && !(token.indexOf('(') !== -1 && MATH_FUNCTION.test(token))) {
      if (colorText !== null) return null;
      colorText = token;
      if (lengthRunStarted) lengthRunEnded = true;
      continue;
    }
    if (lengthRunEnded) return null;
    var isBlur = lengths.length === 2;
    var length: string | null;
    if (mode === 'specified') {
      length = canonicalLength(token, false);
      if (length === null) return null;
      if (isBlur && !MATH_FUNCTION.test(token) && /^-/.test(length)) return null;
      if (MATH_FUNCTION.test(token)) {
        var kind = mathValueKind(token);
        if (kind !== 'length') return null;
      }
    } else {
      length = computedLength(token, false, ctx!, element || null, isBlur);
      if (length === null) return null;
    }
    lengths.push(length);
    lengthRunStarted = true;
  }
  if (lengths.length < 2 || lengths.length > 4) return null;
  if (mode === 'specified') {
    var colorOut = colorText === null ? '' : checkColorToken(colorText) || colorText;
    var outParts: string[] = [];
    if (colorOut !== '') outParts.push(colorOut);
    outParts = outParts.concat(lengths);
    if (inset) outParts.push('inset');
    return outParts.join(' ');
  }
  var computedColor: string;
  if (colorText === null) {
    computedColor = computedColorOf(element || null, 0);
  } else {
    var colorLower = colorText.toLowerCase();
    if (colorLower === 'currentcolor') computedColor = computedColorOf(element || null, 0);
    else if (colorLower === 'transparent') computedColor = 'rgba(0, 0, 0, 0)';
    else {
      var normalized = normalizeColor(colorText);
      if (normalized === null) return null;
      if (normalized === 'transparent') computedColor = 'rgba(0, 0, 0, 0)';
      else if (normalized === 'currentcolor') computedColor = computedColorOf(element || null, 0);
      else {
        var named = namedColorToRgb(normalized);
        computedColor = named === null ? normalized : named;
      }
    }
  }
  while (lengths.length < 4) lengths.push('0px');
  var computedParts: string[] = [computedColor];
  computedParts = computedParts.concat(lengths);
  if (inset) computedParts.push('inset');
  return computedParts.join(' ');
}

function prepareBoxShadow(text: string): string | null {
  var trimmed = text.trim();
  var lower = trimmed.toLowerCase();
  if (isWide(lower)) return lower;
  if (lower === 'none') return 'none';
  var layers = splitCommaParts(trimmed);
  if (layers === null) return null;
  var out: string[] = [];
  for (var i = 0; i < layers.length; i++) {
    if (layers[i]!.toLowerCase() === 'none') return null;
    var parsed = parseShadowLayer(layers[i]!, 'specified');
    if (parsed === null) return null;
    out.push(parsed);
  }
  return out.join(', ');
}

function computeBoxShadow(text: string, ctx: StyleCtx, element: Element | null): string {
  var trimmed = text.trim();
  var lower = trimmed.toLowerCase();
  if (isWide(lower) || lower === 'none') return text;
  var layers = splitCommaParts(trimmed);
  if (layers === null) return text;
  var out: string[] = [];
  for (var i = 0; i < layers.length; i++) {
    var parsed = parseShadowLayer(layers[i]!, 'computed', ctx, element);
    if (parsed === null) return text;
    out.push(parsed);
  }
  return out.join(', ');
}

export function computeBackgroundValue(
  name: string,
  value: string,
  ctx: StyleCtx,
  element: Element | null,
): string | null {
  if (name === 'box-shadow') return computeBoxShadow(value, ctx, element);
  if (name === 'background-position-x') return computeAxisList(value, 'x', ctx, element);
  if (name === 'background-position-y') return computeAxisList(value, 'y', ctx, element);
  if (name === 'background-size') return computeSizeList(value, ctx, element);
  if (name === 'background-repeat') return prepareRepeatList(value);
  if (name === 'background-attachment') return prepareAttachmentList(value);
  if (name === 'background-origin') return prepareOriginList(value);
  if (name === 'background-clip') return prepareClipList(value);
  return null;
}

function findItem(items: Array<{ name: string; value: unknown }>, name: string): number {
  for (var i = 0; i < items.length; i++) {
    if (items[i]!.name === name) return i;
  }
  return -1;
}

function computedBackgroundColorWithElement(raw: string, element: Element | null): string | null {
  var lower = raw.trim().toLowerCase();
  if (lower === 'currentcolor') return computedColorOf(element, 0);
  if (lower === 'transparent') return 'rgba(0, 0, 0, 0)';
  var normalized = normalizeColor(raw);
  if (normalized === null) return null;
  if (normalized === 'transparent') return 'rgba(0, 0, 0, 0)';
  if (normalized === 'currentcolor') return computedColorOf(element, 0);
  var named = namedColorToRgb(normalized);
  return named === null ? normalized : named;
}

export function finalizeBackgroundValues(
  items: Array<{ name: string; value: unknown }>,
  ctx: StyleCtx,
  element: Element | null,
): void {
  var adjustedCtx: StyleCtx = ctx;
  var linePosition = findItem(items, 'line-height');
  if (linePosition !== -1) {
    var lineRaw = String(items[linePosition]!.value).trim().toLowerCase();
    if (!isWide(lineRaw)) {
      var fontSize = ctx.fontSize ?? 16;
      var lineValue: number | null = null;
      var numericLine = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))$/.exec(lineRaw);
      if (numericLine !== null) lineValue = Number(numericLine[1]) * fontSize;
      else if (isPurePercentToken(lineRaw))
        lineValue = (Number(lineRaw.slice(0, -1)) * fontSize) / 100;
      else lineValue = evaluateLengthText(lineRaw, ctx, element);
      if (lineValue !== null && isFinite(lineValue)) {
        adjustedCtx = {
          fontSize: ctx.fontSize,
          rootFontSize: ctx.rootFontSize,
          lineHeight: lineValue,
          rootLineHeight: ctx.rootLineHeight,
          viewport: ctx.viewport,
        };
      }
    }
  }
  ctx = adjustedCtx;
  var colorPosition = findItem(items, 'background-color');
  if (colorPosition !== -1) {
    var colorRaw = String(items[colorPosition]!.value).trim();
    if (!isWide(colorRaw)) {
      var colorComputed = computedBackgroundColorWithElement(colorRaw, element);
      if (colorComputed !== null) items[colorPosition]!.value = colorComputed;
    }
  }
  var names = [
    'background-image',
    'background-position-x',
    'background-position-y',
    'background-size',
    'background-repeat',
    'background-attachment',
    'background-origin',
    'background-clip',
    'box-shadow',
  ];
  for (var i = 0; i < names.length; i++) {
    var name = names[i]!;
    var position = findItem(items, name);
    if (position === -1) continue;
    var raw = String(items[position]!.value).trim();
    if (isWide(raw)) continue;
    if (name === 'background-image') {
      var imageComputed = computeBackgroundImageValue(raw, ctx, element);
      items[position]!.value = imageComputed;
      continue;
    }
    var computed = computeBackgroundValue(name, raw, ctx, element);
    if (computed !== null) items[position]!.value = computed;
  }
}
