// Parsing and computed serialization for CSS Text Decoration properties.

import { splitValueTokens } from './env';
import { normalizeLength, fmtNum, numericToken } from './normalize-length';
import { WIDE_KEYWORDS, checkColorToken } from './declaration-grammars';
import { canonicalMathValue, computedMathValue, mathValueKind } from './math-canonical';
import { namedColorToRgb, normalizeColor } from './normalize-color';
import { computedColorOf } from './computed-values-color';
import { inheritedFontFamilyOf } from './mathml';
import { find } from './properties';
import type { StyleCtx } from './state';
import type { StyleItem } from './computed-values-types';

var TEXT_DECORATION_LINE_ORDER = ['underline', 'overline', 'line-through', 'blink'];
var TEXT_DECORATION_LINE_SET: Record<string, number> = {
  underline: 0,
  overline: 1,
  'line-through': 2,
  blink: 3,
};
var TEXT_DECORATION_STYLE_SET: Record<string, boolean> = {
  solid: true,
  double: true,
  dotted: true,
  dashed: true,
  wavy: true,
};
var EMPHASIS_SHAPE_SET: Record<string, boolean> = {
  dot: true,
  circle: true,
  'double-circle': true,
  triangle: true,
  sesame: true,
};
var MATH_TOKEN = /^(?:calc|min|max|clamp|progress)\(/i;

function wideLower(text: string): string | null {
  var lower = text.toLowerCase();
  return WIDE_KEYWORDS[lower] === true ? lower : null;
}

function canonicalLineValue(text: string): string | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (lower === 'none') return 'none';
  if (lower === 'spelling-error' || lower === 'grammar-error') return lower;
  var tokens = splitValueTokens(text);
  if (tokens.length === 0) return null;
  var seen: Record<string, boolean> = {};
  for (var i = 0; i < tokens.length; i++) {
    var token = tokens[i]!.toLowerCase();
    if (TEXT_DECORATION_LINE_SET[token] === undefined) return null;
    if (seen[token] === true) return null;
    seen[token] = true;
  }
  var out: string[] = [];
  for (var orderIndex = 0; orderIndex < TEXT_DECORATION_LINE_ORDER.length; orderIndex++) {
    var lineName = TEXT_DECORATION_LINE_ORDER[orderIndex]!;
    if (seen[lineName] === true) out.push(lineName);
  }
  return out.join(' ');
}

export function prepareTextDecorationLine(text: string): string | null {
  return canonicalLineValue(text);
}

function prepareDecorationThickness(text: string): string | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (lower === 'auto' || lower === 'from-font') return lower;
  if (MATH_TOKEN.test(text)) {
    if (mathValueKind(text) === null) return null;
    return canonicalMathValue(text);
  }
  return normalizeLength(
    {
      kind: 'length',
      initial: 'auto',
      allowPercent: true,
      allowUnitlessZero: true,
      nonneg: true,
    },
    text,
    'specified',
  );
}

function prepareInsetComponent(text: string): string | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (MATH_TOKEN.test(text)) {
    if (mathValueKind(text) === null) return null;
    var canonical = canonicalMathValue(text);
    return canonical === null ? null : canonical;
  }
  return normalizeLength(
    {
      kind: 'length',
      initial: '0px',
      allowPercent: true,
      allowUnitlessZero: true,
      nonneg: false,
    },
    text,
    'specified',
  );
}

function prepareDecorationInset(text: string): string | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (lower === 'auto') return 'auto';
  var tokens = splitValueTokens(text);
  if (tokens.length === 0 || tokens.length > 2) return null;
  var values: string[] = [];
  for (var i = 0; i < tokens.length; i++) {
    if (tokens[i]!.toLowerCase() === 'auto') return null;
    var value = prepareInsetComponent(tokens[i]!);
    if (value === null) return null;
    values.push(value);
  }
  if (values.length === 2 && values[0] === values[1]) return values[0]!;
  return values.join(' ');
}

function prepareSkipSpaces(text: string): string | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (lower === 'none' || lower === 'all') return lower;
  var tokens = splitValueTokens(text);
  if (tokens.length === 0 || tokens.length > 2) return null;
  var seenStart = false;
  var seenEnd = false;
  for (var i = 0; i < tokens.length; i++) {
    var token = tokens[i]!.toLowerCase();
    if (token === 'start') {
      if (seenStart) return null;
      seenStart = true;
    } else if (token === 'end') {
      if (seenEnd) return null;
      seenEnd = true;
    } else {
      return null;
    }
  }
  if (seenStart && seenEnd) return 'start end';
  return seenStart ? 'start' : 'end';
}

function prepareEmphasisString(token: string): string | null {
  if (token.length < 2) return null;
  var quote = token.charAt(0);
  if ((quote !== '"' && quote !== "'") || token.charAt(token.length - 1) !== quote) return null;
  var body = token.slice(1, -1);
  var out = '';
  for (var i = 0; i < body.length; i++) {
    var ch = body.charAt(i);
    if (ch === '\\' && i + 1 < body.length) {
      i++;
      out += body.charAt(i);
    } else {
      out += ch;
    }
  }
  return '"' + out.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
}

export function prepareTextEmphasisStyle(text: string): string | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (lower === 'none') return 'none';
  var trimmed = text.trim();
  if (trimmed.charAt(0) === '"' || trimmed.charAt(0) === "'") {
    return prepareEmphasisString(trimmed);
  }
  var tokens = splitValueTokens(trimmed);
  if (tokens.length === 0 || tokens.length > 2) return null;
  var fill = '';
  var shape = '';
  for (var i = 0; i < tokens.length; i++) {
    var token = tokens[i]!.toLowerCase();
    if (token === 'open' || token === 'filled') {
      if (fill !== '') return null;
      fill = token;
    } else if (EMPHASIS_SHAPE_SET[token] === true) {
      if (shape !== '') return null;
      shape = token;
    } else {
      return null;
    }
  }
  if (fill === 'open') return shape === '' ? 'open' : 'open ' + shape;
  if (fill === 'filled') return shape === '' ? 'filled' : shape;
  if (shape !== '') return shape;
  return null;
}

function prepareEmphasisPosition(text: string): string | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (lower === 'auto') return 'auto';
  var tokens = splitValueTokens(text);
  if (tokens.length === 0 || tokens.length > 2) return null;
  var vertical = '';
  var horizontal = '';
  for (var i = 0; i < tokens.length; i++) {
    var token = tokens[i]!.toLowerCase();
    if (token === 'over' || token === 'under') {
      if (vertical !== '') return null;
      vertical = token;
    } else if (token === 'left' || token === 'right') {
      if (horizontal !== '') return null;
      horizontal = token;
    } else {
      return null;
    }
  }
  if (vertical === '') return null;
  if (horizontal === '' || horizontal === 'right') return vertical;
  return vertical + ' ' + horizontal;
}

function prepareUnderlinePosition(text: string): string | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (lower === 'auto') return 'auto';
  var tokens = splitValueTokens(text);
  if (tokens.length === 0 || tokens.length > 2) return null;
  var vertical = '';
  var horizontal = '';
  for (var i = 0; i < tokens.length; i++) {
    var token = tokens[i]!.toLowerCase();
    if (token === 'under' || token === 'from-font') {
      if (vertical !== '') return null;
      vertical = token;
    } else if (token === 'left' || token === 'right') {
      if (horizontal !== '') return null;
      horizontal = token;
    } else {
      return null;
    }
  }
  if (vertical !== '' && horizontal !== '') return vertical + ' ' + horizontal;
  return vertical !== '' ? vertical : horizontal;
}

function prepareDecorationColor(text: string): string | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  return checkColorToken(text);
}

export function prepareTextDecorationDeclaration(
  name: string,
  text: string,
): string | null | undefined {
  if (name === 'text-decoration-line') return prepareTextDecorationLine(text);
  if (name === 'text-decoration-thickness') return prepareDecorationThickness(text);
  if (name === 'text-decoration-inset') return prepareDecorationInset(text);
  if (name === 'text-decoration-skip-spaces') return prepareSkipSpaces(text);
  if (name === 'text-decoration-style') {
    var styleLower = text.toLowerCase();
    if (WIDE_KEYWORDS[styleLower] === true) return styleLower;
    return TEXT_DECORATION_STYLE_SET[styleLower] === true ? styleLower : null;
  }
  if (name === 'text-decoration-color') return prepareDecorationColor(text);
  if (name === 'text-emphasis-style') return prepareTextEmphasisStyle(text);
  if (name === 'text-emphasis-color') return prepareDecorationColor(text);
  if (name === 'text-emphasis-position') return prepareEmphasisPosition(text);
  if (name === 'text-underline-position') return prepareUnderlinePosition(text);
  return undefined;
}

export function expandTextDecoration(text: string): Array<[string, string]> | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) {
    return [
      ['text-decoration-line', lower],
      ['text-decoration-thickness', lower],
      ['text-decoration-style', lower],
      ['text-decoration-color', lower],
    ];
  }
  var tokens = splitValueTokens(text);
  if (tokens.length === 0 || tokens.length > 6) return null;
  var line = 'none';
  var thickness = 'auto';
  var style = 'solid';
  var color = 'currentcolor';
  var seenThickness = false;
  var seenStyle = false;
  var seenColor = false;
  var lineTokens: string[] = [];
  var lineStarted = false;
  var lineEnded = false;
  for (var i = 0; i < tokens.length; i++) {
    var token = tokens[i]!;
    var tokenLower = token.toLowerCase();
    if (WIDE_KEYWORDS[tokenLower] === true) return null;
    if (
      tokenLower === 'underline' ||
      tokenLower === 'overline' ||
      tokenLower === 'line-through' ||
      tokenLower === 'blink' ||
      tokenLower === 'spelling-error' ||
      tokenLower === 'grammar-error' ||
      tokenLower === 'none'
    ) {
      if (lineEnded) return null;
      lineStarted = true;
      lineTokens.push(token);
      continue;
    }
    if (lineStarted) lineEnded = true;
    if (TEXT_DECORATION_STYLE_SET[tokenLower] === true) {
      if (seenStyle) return null;
      style = tokenLower;
      seenStyle = true;
      continue;
    }
    var thicknessCandidate: string | null = null;
    if (tokenLower === 'auto' || tokenLower === 'from-font') {
      thicknessCandidate = tokenLower;
    } else if (MATH_TOKEN.test(token) || numericToken(token) !== null) {
      thicknessCandidate = prepareDecorationThickness(token);
    }
    if (thicknessCandidate !== null) {
      if (seenThickness) return null;
      thickness = thicknessCandidate;
      seenThickness = true;
      continue;
    }
    var colorCandidate = checkColorToken(token);
    if (colorCandidate !== null) {
      if (seenColor) return null;
      color = colorCandidate;
      seenColor = true;
      continue;
    }
    return null;
  }
  if (lineTokens.length > 0) {
    var parsedLine = prepareTextDecorationLine(lineTokens.join(' '));
    if (parsedLine === null) return null;
    line = parsedLine;
  }
  return [
    ['text-decoration-line', line],
    ['text-decoration-thickness', thickness],
    ['text-decoration-style', style],
    ['text-decoration-color', color],
  ];
}

export function expandTextEmphasis(text: string): Array<[string, string]> | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) {
    return [
      ['text-emphasis-style', lower],
      ['text-emphasis-color', lower],
    ];
  }
  var tokens = splitValueTokens(text);
  if (tokens.length === 0 || tokens.length > 3) return null;
  var styleTokens: string[] = [];
  var color = '';
  for (var i = 0; i < tokens.length; i++) {
    var token = tokens[i]!;
    var tokenLower = token.toLowerCase();
    if (WIDE_KEYWORDS[tokenLower] === true) return null;
    if (color === '') {
      var parsedColor = checkColorToken(token);
      if (parsedColor !== null) {
        color = parsedColor;
        continue;
      }
    }
    styleTokens.push(token);
  }
  if (styleTokens.length === 0 && color === '') return null;
  var style = 'none';
  if (styleTokens.length > 0) {
    var parsedStyle = prepareTextEmphasisStyle(styleTokens.join(' '));
    if (parsedStyle === null) return null;
    style = parsedStyle;
  }
  if (styleTokens.length === 0 && color === '') return null;
  return [
    ['text-emphasis-style', style],
    ['text-emphasis-color', color === '' ? 'currentcolor' : color],
  ];
}

function currentColorValue(element: Element | null): string {
  return computedColorOf(element, 0);
}

function computedColorValue(text: string, element: Element | null): string | null {
  var lower = text.toLowerCase();
  if (lower === 'currentcolor') return currentColorValue(element);
  if (lower === 'transparent') return 'rgba(0, 0, 0, 0)';
  var normalized = normalizeColor(text);
  if (normalized === null) return null;
  if (normalized === 'transparent') return 'rgba(0, 0, 0, 0)';
  if (normalized === 'currentcolor') return currentColorValue(element);
  var named = namedColorToRgb(normalized);
  return named === null ? normalized : named;
}

function replaceChUnits(text: string, chPx: number): string {
  return text.replace(/([+-]?(?:\d+(?:\.\d+)?|\.\d+))ch\b/gi, function (_match, numberText) {
    return fmtNum(Number(numberText) * chPx) + 'px';
  });
}

function computeInsetComponent(
  text: string,
  ctx: StyleCtx,
  chPx: number,
  element: Element | null,
): string | null {
  var raw = text.trim();
  if (MATH_TOKEN.test(raw)) {
    var transformed = replaceChUnits(raw, chPx);
    var computed = computedMathValue(transformed, ctx);
    return computed;
  }
  var replaced = replaceChUnits(raw, chPx);
  return normalizeLength(
    {
      kind: 'length',
      initial: '0px',
      allowPercent: true,
      allowUnitlessZero: true,
      nonneg: false,
    },
    replaced,
    'computed',
    ctx,
  );
}

function computeDecorationInset(value: string, ctx: StyleCtx, element: Element | null): string {
  var lower = value.trim().toLowerCase();
  if (lower === 'auto' || lower === 'inherit' || lower === 'initial' || lower === 'unset') {
    return value;
  }
  var tokens = splitValueTokens(value);
  var family = inheritedFontFamilyOf(element as Element);
  var isAhem = /(^|[\s,"'])ahem(?=[,\s"']|$)/i.test(family);
  var chPx = (ctx.fontSize || 16) * (isAhem ? 1 : 0.5);
  var out: string[] = [];
  for (var i = 0; i < tokens.length; i++) {
    var computed = computeInsetComponent(tokens[i]!, ctx, chPx, element);
    if (computed === null) return value;
    out.push(computed);
  }
  if (out.length === 2 && out[0] === out[1]) return out[0]!;
  return out.join(' ');
}

export function textDecorationShorthandValue(
  get: (longhand: string) => string,
  computed?: boolean,
  currentColor?: string,
): string {
  var line = get('text-decoration-line');
  var thickness = get('text-decoration-thickness');
  var style = get('text-decoration-style');
  var color = get('text-decoration-color');
  if (line === '' || thickness === '' || style === '' || color === '') return '';
  var lineLower = line.toLowerCase();
  var thicknessLower = thickness.toLowerCase();
  var styleLower = style.toLowerCase();
  var colorLower = color.toLowerCase();
  if (
    WIDE_KEYWORDS[lineLower] === true &&
    lineLower === thicknessLower &&
    lineLower === styleLower &&
    lineLower === colorLower
  ) {
    return line;
  }
  if (
    WIDE_KEYWORDS[lineLower] === true ||
    WIDE_KEYWORDS[thicknessLower] === true ||
    WIDE_KEYWORDS[styleLower] === true ||
    WIDE_KEYWORDS[colorLower] === true
  ) {
    return '';
  }
  var parts: string[] = [];
  if (lineLower !== 'none') parts.push(line);
  if (thicknessLower !== 'auto') parts.push(thickness);
  if (styleLower !== 'solid') parts.push(style);
  if (computed === true) {
    var ownColor = (currentColor || '').toLowerCase();
    if (colorLower !== 'currentcolor' && colorLower !== ownColor) parts.push(color);
  } else if (colorLower !== 'currentcolor') {
    parts.push(color);
  }
  return parts.length === 0 ? 'none' : parts.join(' ');
}

export function textEmphasisShorthandValue(
  get: (longhand: string) => string,
  computed?: boolean,
): string {
  var style = get('text-emphasis-style');
  var color = get('text-emphasis-color');
  if (style === '' || color === '') return '';
  var styleLower = style.toLowerCase();
  var colorLower = color.toLowerCase();
  if (
    WIDE_KEYWORDS[styleLower] === true &&
    WIDE_KEYWORDS[colorLower] === true &&
    styleLower === colorLower
  ) {
    return style;
  }
  if (computed === true) return style + ' ' + color;
  var parts: string[] = [];
  if (styleLower !== 'none') parts.push(style);
  if (colorLower !== 'currentcolor') parts.push(color);
  return parts.length === 0 ? 'none' : parts.join(' ');
}

export function computeTextDecorationValue(
  name: string,
  value: string,
  ctx: StyleCtx,
  element: Element | null,
  items: StyleItem[],
): string | null {
  var raw = value.trim();
  var lower = raw.toLowerCase();
  if (
    lower === 'inherit' ||
    lower === 'initial' ||
    lower === 'unset' ||
    lower === 'revert' ||
    lower === 'revert-layer'
  ) {
    return null;
  }
  if (name === 'text-decoration-inset') return computeDecorationInset(raw, ctx, element);
  if (name === 'text-decoration-line') return canonicalLineValue(raw);
  if (name === 'text-decoration-style')
    return TEXT_DECORATION_STYLE_SET[lower] === true ? lower : null;
  if (name === 'text-decoration-color') {
    if (lower === 'currentcolor') return null;
    return computedColorValue(raw, element);
  }
  if (name === 'text-emphasis-color') {
    return computedColorValue(raw, element);
  }
  if (name === 'text-decoration-thickness') {
    if (lower === 'auto' || lower === 'from-font') return lower;
    if (MATH_TOKEN.test(raw)) return computedMathValue(raw, ctx);
    return normalizeLength(
      {
        kind: 'length',
        initial: 'auto',
        allowPercent: true,
        allowUnitlessZero: true,
        nonneg: true,
      },
      raw,
      'computed',
      ctx,
    );
  }
  if (name === 'text-decoration-skip-spaces') return prepareSkipSpaces(raw);
  if (name === 'text-emphasis-position') return prepareEmphasisPosition(raw);
  if (name === 'text-underline-position') return prepareUnderlinePosition(raw);
  if (name === 'text-emphasis-style') {
    if (lower === 'none') return 'none';
    if (raw.charAt(0) === '"' || raw.charAt(0) === "'") return prepareEmphasisString(raw);
    var modeIndex = find(items, 'writing-mode');
    var writingMode =
      modeIndex === -1 ? 'horizontal-tb' : String(items[modeIndex]!.value).trim().toLowerCase();
    var vertical =
      writingMode === 'vertical-rl' ||
      writingMode === 'vertical-lr' ||
      writingMode === 'sideways-rl' ||
      writingMode === 'sideways-lr';
    var defaultShape = vertical ? 'sesame' : 'circle';
    if (lower === 'filled') return defaultShape;
    if (lower === 'open') return 'open ' + defaultShape;
    if (lower.indexOf('open ') === 0) return lower;
    return lower;
  }
  return null;
}
