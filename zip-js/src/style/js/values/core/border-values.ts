// Parsing and serialization for the CSS Borders 4 side radii, border-clip and
// box-shadow-* properties.

import { splitValueTokens } from './env';
import { fmtNum, normalizeLength } from './normalize-length';
import { WIDE_KEYWORDS } from './declaration-grammars';
import { checkColorToken } from './declaration-grammars';
import { evaluateLengthText, evaluateMathNumberText } from './zoom-value';
import { computedMathValue } from './math-canonical';
import { computeBackgroundImageValue, prepareBackgroundImageValue } from './gradient-values';
import { absolutizeCssUrls } from './computed-values-urls';
import { namedColorToRgb, normalizeColor } from './normalize-color';
import { computedColorOf } from './computed-values-color';
import type { StyleCtx } from './state';

var RADIUS_SIDE_PROPERTIES: Record<string, boolean> = {
  'border-top-radius': true,
  'border-right-radius': true,
  'border-bottom-radius': true,
  'border-left-radius': true,
  'border-block-start-radius': true,
  'border-block-end-radius': true,
  'border-inline-start-radius': true,
  'border-inline-end-radius': true,
};

var BOX_SHADOW_PROPERTIES: Record<string, boolean> = {
  'box-shadow-blur': true,
  'box-shadow-color': true,
  'box-shadow-offset': true,
  'box-shadow-position': true,
  'box-shadow-spread': true,
};

function splitCommaList(text: string): string[] | null {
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
      parts.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  if (depth !== 0 || quote !== '') return null;
  parts.push(current.trim());
  return parts;
}

function lengthGrammar(
  nonneg: boolean,
  allowPercent: boolean,
): {
  kind: string;
  initial: string;
  allowPercent: boolean;
  allowUnitlessZero: boolean;
  nonneg: boolean;
} {
  return {
    kind: 'length',
    initial: '0px',
    allowPercent: allowPercent,
    allowUnitlessZero: true,
    nonneg: nonneg,
  };
}

function radiusPairValue(tokens: string[]): string {
  if (tokens.length === 2 && tokens[0] !== tokens[1]) return tokens[0]! + ' ' + tokens[1]!;
  return tokens[0]!;
}

function radiusSideValue(horizontal: string[], vertical: string[] | null): string {
  var horizontalText = radiusPairValue(horizontal);
  if (vertical === null) return horizontalText;
  var verticalText = radiusPairValue(vertical);
  if (verticalText === horizontalText) return horizontalText;
  return horizontalText + ' / ' + verticalText;
}

function prepareRadiusSide(text: string): string | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  var slashParts = text.split('/');
  if (slashParts.length > 2) return null;
  var groups: string[][] = [];
  for (var s = 0; s < slashParts.length; s++) {
    var tokens = splitValueTokens(slashParts[s]!.trim());
    if (tokens === null || tokens.length < 1 || tokens.length > 2) return null;
    var values: string[] = [];
    for (var t = 0; t < tokens.length; t++) {
      var normalized = normalizeLength(lengthGrammar(true, true), tokens[t]!, 'specified');
      if (normalized === null) return null;
      values.push(normalized);
    }
    groups.push(values);
  }
  return radiusSideValue(groups[0]!, groups.length > 1 ? groups[1]! : null);
}

function computeRadiusSide(text: string, ctx: StyleCtx): string {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return text;
  var slashParts = text.split('/');
  var groups: string[][] = [];
  for (var s = 0; s < slashParts.length; s++) {
    var tokens = splitValueTokens(slashParts[s]!.trim());
    if (tokens === null) return text;
    var values: string[] = [];
    for (var t = 0; t < tokens.length; t++) {
      var resolved = normalizeLength(lengthGrammar(true, true), tokens[t]!, 'computed', ctx);
      if (resolved === null) return text;
      values.push(resolved);
    }
    groups.push(values);
  }
  return radiusSideValue(groups[0]!, groups.length > 1 ? groups[1]! : null);
}

function prepareBorderClip(text: string): string | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (lower === 'normal') return 'normal';
  if (text.indexOf(',') !== -1) return null;
  var tokens = splitValueTokens(text);
  if (tokens === null || tokens.length === 0) return null;
  var out: string[] = [];
  for (var i = 0; i < tokens.length; i++) {
    var token = tokens[i]!;
    var flex = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))fr$/i.exec(token);
    if (flex !== null) {
      var flexValue = Number(flex[1]);
      if (!isFinite(flexValue) || flexValue < 0) return null;
      out.push(fmtNum(flexValue) + 'fr');
      continue;
    }
    if (/^[+-]?0*\.?0+$/.test(token)) {
      out.push('0');
      continue;
    }
    var normalized = normalizeLength(lengthGrammar(true, true), token, 'specified');
    if (normalized === null) return null;
    out.push(normalized);
  }
  return out.join(' ');
}

function computeBorderClip(text: string, ctx: StyleCtx, element: Element | null): string {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true || lower === 'normal') return text;
  var tokens = splitValueTokens(text);
  if (tokens === null) return text;
  var out: string[] = [];
  for (var i = 0; i < tokens.length; i++) {
    var token = tokens[i]!;
    var flex = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))fr$/i.exec(token);
    if (flex !== null) {
      out.push(fmtNum(Number(flex[1])) + 'fr');
      continue;
    }
    if (token === '0') {
      out.push('0');
      continue;
    }
    var resolved = normalizeLength(lengthGrammar(true, true), token, 'computed', ctx);
    if (resolved === null) return text;
    out.push(resolved);
  }
  return out.join(' ');
}

function prepareShadowLengthList(text: string, nonneg: boolean): string | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  var items = splitCommaList(text);
  if (items === null || items.length === 0) return null;
  var out: string[] = [];
  for (var i = 0; i < items.length; i++) {
    var tokens = splitValueTokens(items[i]!);
    if (tokens === null || tokens.length !== 1) return null;
    var token = tokens[0]!;
    if (/^[+-]?0*\.?0+$/.test(token)) {
      out.push('0');
      continue;
    }
    var normalized = normalizeLength(lengthGrammar(nonneg, false), token, 'specified');
    if (normalized === null) return null;
    out.push(normalized);
  }
  return out.join(', ');
}

function computeShadowLengthList(
  text: string,
  nonneg: boolean,
  ctx: StyleCtx,
  element: Element | null,
): string {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return text;
  var items = splitCommaList(text);
  if (items === null) return text;
  var out: string[] = [];
  for (var i = 0; i < items.length; i++) {
    var tokens = splitValueTokens(items[i]!);
    if (tokens === null || tokens.length !== 1) return text;
    var resolved = normalizeLength(lengthGrammar(nonneg, false), tokens[0]!, 'computed', ctx);
    if (resolved === null) return text;
    out.push(resolved);
  }
  return out.join(', ');
}

function prepareShadowOffset(text: string): string | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  var items = splitCommaList(text);
  if (items === null || items.length === 0) return null;
  var out: string[] = [];
  for (var i = 0; i < items.length; i++) {
    var tokens = splitValueTokens(items[i]!);
    if (tokens === null || tokens.length < 1 || tokens.length > 2) return null;
    var parts: string[] = [];
    for (var t = 0; t < tokens.length; t++) {
      var token = tokens[t]!;
      if (/^[+-]?0*\.?0+$/.test(token)) {
        parts.push('0');
        continue;
      }
      var normalized = normalizeLength(lengthGrammar(false, false), token, 'specified');
      if (normalized === null) return null;
      parts.push(normalized);
    }
    out.push(parts.join(' '));
  }
  return out.join(', ');
}

function computeShadowOffset(text: string, ctx: StyleCtx, element: Element | null): string {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return text;
  var items = splitCommaList(text);
  if (items === null) return text;
  var out: string[] = [];
  for (var i = 0; i < items.length; i++) {
    var tokens = splitValueTokens(items[i]!);
    if (tokens === null || tokens.length < 1 || tokens.length > 2) return text;
    var parts: string[] = [];
    for (var t = 0; t < tokens.length; t++) {
      var resolved = normalizeLength(lengthGrammar(false, false), tokens[t]!, 'computed', ctx);
      if (resolved === null) return text;
      parts.push(resolved);
    }
    if (parts.length === 1) {
      out.push(parts[0]!);
    } else if (parts[0] === parts[1]) {
      out.push(parts[0]!);
    } else if (parts[1] === '0px') {
      out.push(parts[0]! + ' 0');
    } else if (parts[0] === '0px') {
      out.push('0 ' + parts[1]!);
    } else {
      out.push(parts[0]! + ' ' + parts[1]!);
    }
  }
  return out.join(', ');
}

function prepareShadowPosition(text: string): string | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  var items = splitCommaList(lower);
  if (items === null || items.length === 0) return null;
  for (var i = 0; i < items.length; i++) {
    if (items[i] !== 'inset' && items[i] !== 'outset') return null;
  }
  return items.join(', ');
}

function prepareShadowColor(text: string): string | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  var items = splitCommaList(text);
  if (items === null || items.length === 0) return null;
  var out: string[] = [];
  for (var i = 0; i < items.length; i++) {
    if (items[i] === '') return null;
    var token = items[i]!;
    var normalized = checkColorToken(token);
    if (normalized === null) return null;
    if (items.length > 1) {
      var named = namedColorToRgb(normalized);
      if (named !== null) normalized = named;
    }
    out.push(normalized);
  }
  return out.join(', ');
}

function computedColorItem(token: string, element: Element | null): string | null {
  var lower = token.toLowerCase();
  if (lower === 'currentcolor') return computedColorOf(element, 0);
  if (lower === 'transparent') return 'rgba(0, 0, 0, 0)';
  var normalized = normalizeColor(token);
  if (normalized === null) return null;
  if (normalized === 'transparent') return 'rgba(0, 0, 0, 0)';
  if (normalized === 'currentcolor') return computedColorOf(element, 0);
  var named = namedColorToRgb(normalized);
  return named === null ? normalized : named;
}

function computeShadowColor(text: string, element: Element | null): string {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return text;
  var items = splitCommaList(text);
  if (items === null) return text;
  var out: string[] = [];
  for (var i = 0; i < items.length; i++) {
    var value = computedColorItem(items[i]!, element);
    if (value === null) return text;
    out.push(value);
  }
  return out.join(', ');
}

var BORDER_SIDE_NAMES = ['top', 'right', 'bottom', 'left'];
var BORDER_STYLE_VALUES: Record<string, boolean> = {
  none: true,
  hidden: true,
  dotted: true,
  dashed: true,
  solid: true,
  double: true,
  groove: true,
  ridge: true,
  inset: true,
  outset: true,
};
var BORDER_IMAGE_REPEAT_VALUES: Record<string, boolean> = {
  stretch: true,
  repeat: true,
  round: true,
  space: true,
};
var BORDER_IMAGE_GRADIENT_NAMES: Record<string, boolean> = {
  'linear-gradient': true,
  'repeating-linear-gradient': true,
  'radial-gradient': true,
  'repeating-radial-gradient': true,
  'conic-gradient': true,
  'repeating-conic-gradient': true,
  image: true,
  'image-set': true,
  'cross-fade': true,
  element: true,
  paint: true,
};
var BORDER_RADIUS_CORNERS = [
  'border-top-left-radius',
  'border-top-right-radius',
  'border-bottom-right-radius',
  'border-bottom-left-radius',
];
var LOGICAL_RADIUS_CORNERS = [
  'border-start-start-radius',
  'border-start-end-radius',
  'border-end-end-radius',
  'border-end-start-radius',
];
var BORDER_IMAGE_LONGHANDS = [
  'border-image-source',
  'border-image-slice',
  'border-image-width',
  'border-image-outset',
  'border-image-repeat',
];
var BORDER_IMAGE_DEFAULTS: Record<string, string> = {
  'border-image-source': 'none',
  'border-image-slice': '100%',
  'border-image-width': '1',
  'border-image-outset': '0',
  'border-image-repeat': 'stretch',
};

function isWideKeyword(text: string): boolean {
  return WIDE_KEYWORDS[text.toLowerCase()] === true;
}

function splitTopLevelChar(text: string, target: string): string[] | null {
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
    if (depth === 0 && ch === target) {
      parts.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  if (depth !== 0 || quote !== '') return null;
  parts.push(current.trim());
  return parts;
}

function mathParenDepth(token: string): number | null {
  if (
    !/^(?:calc|min|max|clamp|progress|round|mod|rem|abs|sign|pow|sqrt|hypot|log|exp|sin|cos|tan|asin|acos|atan|atan2)\(/i.test(
      token,
    )
  ) {
    return null;
  }
  var depth = 0;
  for (var i = 0; i < token.length; i++) {
    var ch = token.charAt(i);
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth < 0) return null;
    }
  }
  return depth;
}

function closeMathParens(token: string): string {
  var depth = mathParenDepth(token);
  if (depth === null || depth === 0) return token;
  return token + ')'.repeat(depth);
}

function isMathToken(token: string): boolean {
  return mathParenDepth(token) !== null;
}

function closeTrailingParens(text: string): string {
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
      if (depth < 0) return text;
    }
  }
  if (quote !== '' || depth <= 0) return text;
  return text + ')'.repeat(depth);
}

function parseNonNegativeNumber(token: string): string | null {
  if (!/^\+?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/i.test(token)) return null;
  var value = Number(token);
  if (!isFinite(value) || value < 0) return null;
  return fmtNum(value);
}

function parseNonNegativePercentage(token: string): string | null {
  if (!/^\+?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?%$/i.test(token)) return null;
  var value = Number(token.slice(0, -1));
  if (!isFinite(value) || value < 0) return null;
  return fmtNum(value) + '%';
}

function borderColorToken(token: string): string | null {
  var normalized = checkColorToken(token);
  if (normalized === null) return null;
  if (/^color-mix\(/i.test(token)) {
    var inner = token.slice(token.indexOf('(') + 1);
    if (inner.charAt(inner.length - 1) === ')') inner = inner.slice(0, -1);
    var parts = splitTopLevelChar(inner, ',');
    if (parts === null || parts.length !== 3) return null;
    if (!/\bin\s+[a-z0-9-]+/i.test(parts[0]!)) return null;
    if (parts[1] === '' || parts[2] === '') return null;
  }
  return normalized;
}

function prepareBorderWidthToken(token: string): string | null {
  var lower = token.toLowerCase();
  if (lower === 'thin' || lower === 'medium' || lower === 'thick') return lower;
  return normalizeLength(lengthGrammar(true, false), token, 'specified');
}

function prepareBorderStyleToken(token: string): string | null {
  var lower = token.toLowerCase();
  return BORDER_STYLE_VALUES[lower] === true ? lower : null;
}

function prepareBorderColorToken(token: string): string | null {
  if (isWideKeyword(token)) return token.toLowerCase();
  return borderColorToken(token);
}

function expandBox4(values: string[]): string[] {
  var top = values[0]!;
  var right = values.length > 1 ? values[1]! : top;
  var bottom = values.length > 2 ? values[2]! : top;
  var left = values.length > 3 ? values[3]! : right;
  return [top, right, bottom, left];
}

function collapseBox4(values: string[]): string {
  var top = values[0]!;
  var right = values[1]!;
  var bottom = values[2]!;
  var left = values[3]!;
  if (top === right && right === bottom && bottom === left) return top;
  if (top === bottom && right === left) return top + ' ' + right;
  if (right === left) return top + ' ' + right + ' ' + bottom;
  return top + ' ' + right + ' ' + bottom + ' ' + left;
}

function expandBorderBoxShorthand(
  name: string,
  trimmed: string,
  kind: 'width' | 'style' | 'color',
): Array<[string, string]> | null {
  var lower = trimmed.toLowerCase();
  if (isWideKeyword(lower)) {
    return BORDER_SIDE_NAMES.map(function (side) {
      return ['border-' + side + '-' + kind, lower] as [string, string];
    });
  }
  var tokens = splitValueTokens(trimmed);
  if (tokens === null || tokens.length < 1 || tokens.length > 4) return null;
  var parsed: string[] = [];
  for (var i = 0; i < tokens.length; i++) {
    var token = tokens[i]!;
    var value =
      kind === 'width'
        ? prepareBorderWidthToken(token)
        : kind === 'style'
          ? prepareBorderStyleToken(token)
          : prepareBorderColorToken(token);
    if (value === null) return null;
    parsed.push(value);
  }
  var box = expandBox4(parsed);
  return BORDER_SIDE_NAMES.map(function (side, index) {
    return ['border-' + side + '-' + kind, box[index]!] as [string, string];
  });
}

function borderBoxShorthandValue(
  name: string,
  get: (longhand: string) => string,
  kind: 'width' | 'style' | 'color',
): string {
  var values: string[] = [];
  for (var i = 0; i < BORDER_SIDE_NAMES.length; i++) {
    var value = get('border-' + BORDER_SIDE_NAMES[i]! + '-' + kind);
    if (value === '') return '';
    values.push(value);
  }
  if (isWideKeyword(values[0]!)) {
    return values.every(function (item) {
      return item === values[0];
    })
      ? values[0]!
      : '';
  }
  for (var j = 0; j < values.length; j++) {
    if (isWideKeyword(values[j]!)) return '';
  }
  if (name === 'border-width') return collapseBox4(values);
  return collapseBox4(values);
}

function parseBorderSideParts(trimmed: string): [string, string, string] | null {
  if (isWideKeyword(trimmed))
    return [trimmed.toLowerCase(), trimmed.toLowerCase(), trimmed.toLowerCase()];
  var tokens = splitValueTokens(trimmed);
  if (tokens === null || tokens.length < 1 || tokens.length > 3) return null;
  var width = 'medium';
  var style = 'none';
  var color = 'currentcolor';
  var seenWidth = false;
  var seenStyle = false;
  var seenColor = false;
  for (var i = 0; i < tokens.length; i++) {
    var token = tokens[i]!;
    if (isWideKeyword(token)) return null;
    if (!seenWidth) {
      var widthValue = prepareBorderWidthToken(token);
      if (widthValue !== null) {
        width = widthValue;
        seenWidth = true;
        continue;
      }
    }
    if (!seenStyle) {
      var styleValue = prepareBorderStyleToken(token);
      if (styleValue !== null) {
        style = styleValue;
        seenStyle = true;
        continue;
      }
    }
    if (!seenColor) {
      var colorValue = borderColorToken(token);
      if (colorValue !== null) {
        color = colorValue;
        seenColor = true;
        continue;
      }
    }
    return null;
  }
  return [width, style, color];
}

function compactBorderSideValue(
  width: string,
  style: string,
  color: string,
  get: (n: string) => string,
): string {
  void get;
  if (isWideKeyword(width) || isWideKeyword(style) || isWideKeyword(color)) {
    return width === style && style === color ? width : '';
  }
  var parts: string[] = [];
  if (width !== 'medium') parts.push(width);
  if (style !== 'none') parts.push(style);
  if (color !== 'currentcolor') parts.push(color);
  if (parts.length === 0) return 'none';
  return parts.join(' ');
}

function borderShorthandValue(name: string, get: (longhand: string) => string): string {
  if (name === 'border') {
    var first: [string, string, string] | null = null;
    for (var sideIndex = 0; sideIndex < BORDER_SIDE_NAMES.length; sideIndex++) {
      var side = BORDER_SIDE_NAMES[sideIndex]!;
      var width = get('border-' + side + '-width');
      var style = get('border-' + side + '-style');
      var color = get('border-' + side + '-color');
      if (width === '' || style === '' || color === '') return '';
      if (first === null) first = [width, style, color];
      else if (first[0] !== width || first[1] !== style || first[2] !== color) return '';
    }
    if (first === null) return '';
    return compactBorderSideValue(first[0], first[1], first[2], get);
  }
  var sideName = name.slice('border-'.length);
  var sideWidth = get('border-' + sideName + '-width');
  var sideStyle = get('border-' + sideName + '-style');
  var sideColor = get('border-' + sideName + '-color');
  if (sideWidth === '' || sideStyle === '' || sideColor === '') return '';
  return compactBorderSideValue(sideWidth, sideStyle, sideColor, get);
}

function prepareCornerRadius(text: string): string | null {
  var lower = text.toLowerCase();
  if (isWideKeyword(lower)) return lower;
  var tokens = splitValueTokens(text);
  if (tokens === null || tokens.length < 1 || tokens.length > 2) return null;
  var values: string[] = [];
  for (var i = 0; i < tokens.length; i++) {
    var value = normalizeLength(lengthGrammar(true, true), tokens[i]!, 'specified');
    if (value === null) return null;
    values.push(value);
  }
  return radiusPairValue(values);
}

function computeRadiusToken(token: string, ctx: StyleCtx, element: Element | null): string | null {
  var percentage = parseNonNegativePercentage(token);
  if (percentage !== null) return percentage;
  var resolved = evaluateLengthText(closeMathParens(token), ctx, element);
  if (resolved !== null && isFinite(resolved)) {
    return fmtNum(Math.max(0, resolved)) + 'px';
  }
  return normalizeLength(lengthGrammar(true, true), token, 'computed', ctx);
}

function computeCornerRadius(text: string, ctx: StyleCtx, element: Element | null): string | null {
  var lower = text.toLowerCase();
  if (isWideKeyword(lower)) return text;
  var tokens = splitValueTokens(text);
  if (tokens === null || tokens.length < 1 || tokens.length > 2) return null;
  var values: string[] = [];
  for (var i = 0; i < tokens.length; i++) {
    var value = computeRadiusToken(tokens[i]!, ctx, element);
    if (value === null) return null;
    values.push(value);
  }
  return radiusPairValue(values);
}

function expandBorderRadius(trimmed: string): Array<[string, string]> | null {
  var lower = trimmed.toLowerCase();
  if (isWideKeyword(lower)) {
    return BORDER_RADIUS_CORNERS.map(function (corner) {
      return [corner, lower] as [string, string];
    });
  }
  var slashParts = splitTopLevelChar(trimmed, '/');
  if (slashParts === null || slashParts.length < 1 || slashParts.length > 2) return null;
  var horizontal: string[] = [];
  var vertical: string[] = [];
  for (var group = 0; group < slashParts.length; group++) {
    var tokens = splitValueTokens(slashParts[group]!);
    if (tokens === null || tokens.length < 1 || tokens.length > 4) return null;
    var values: string[] = [];
    for (var i = 0; i < tokens.length; i++) {
      if (isWideKeyword(tokens[i]!)) return null;
      var value = normalizeLength(lengthGrammar(true, true), tokens[i]!, 'specified');
      if (value === null) return null;
      values.push(value);
    }
    var box = expandBox4(values);
    if (group === 0) horizontal = box;
    else vertical = box;
  }
  if (vertical.length === 0) vertical = horizontal;
  var expanded: Array<[string, string]> = [];
  for (var cornerIndex = 0; cornerIndex < BORDER_RADIUS_CORNERS.length; cornerIndex++) {
    expanded.push([
      BORDER_RADIUS_CORNERS[cornerIndex]!,
      radiusPairValue([horizontal[cornerIndex]!, vertical[cornerIndex]!]),
    ]);
  }
  return expanded;
}

function borderRadiusShorthandValue(get: (longhand: string) => string): string {
  var horizontal: string[] = [];
  var vertical: string[] = [];
  var first = '';
  for (var i = 0; i < BORDER_RADIUS_CORNERS.length; i++) {
    var value = get(BORDER_RADIUS_CORNERS[i]!);
    if (value === '') return '';
    if (i === 0) first = value;
    if (isWideKeyword(value)) {
      return value === first ? value : '';
    }
    var tokens = splitValueTokens(value);
    if (tokens === null || tokens.length < 1 || tokens.length > 2) return '';
    horizontal.push(tokens[0]!);
    vertical.push(tokens.length > 1 ? tokens[1]! : tokens[0]!);
  }
  if (isWideKeyword(first)) {
    for (var w = 1; w < BORDER_RADIUS_CORNERS.length; w++) {
      if (get(BORDER_RADIUS_CORNERS[w]!) !== first) return '';
    }
    return first;
  }
  var hasSlash = false;
  for (var j = 0; j < 4; j++) {
    if (horizontal[j] !== vertical[j]) hasSlash = true;
  }
  if (!hasSlash) return collapseBox4(horizontal);
  return collapseBox4(horizontal) + ' / ' + collapseBox4(vertical);
}

function prepareBorderImageSourceToken(tokenRaw: string): string | null {
  var token = tokenRaw.trim();
  if (token === '') return null;
  var lower = token.toLowerCase();
  if (lower === 'none') return 'none';
  var open = token.indexOf('(');
  if (open < 1 || token.charAt(token.length - 1) !== ')') return null;
  var depth = 0;
  for (var i = open; i < token.length; i++) {
    var ch = token.charAt(i);
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth < 0) return null;
    }
  }
  if (depth !== 0) return null;
  var fnName = lower.slice(0, open).trim();
  if (fnName === 'url') {
    var inner = token.slice(open + 1, -1).trim();
    if (inner === '') return null;
    return 'url(' + inner + ')';
  }
  if (BORDER_IMAGE_GRADIENT_NAMES[fnName] !== true) return null;
  return prepareBackgroundImageValue(token);
}

function prepareBorderImageSource(text: string): string | null {
  var lower = text.toLowerCase();
  if (isWideKeyword(lower)) return lower;
  var commaParts = splitTopLevelChar(text, ',');
  if (commaParts === null || commaParts.length !== 1) return null;
  var tokens = splitValueTokens(text);
  if (tokens === null || tokens.length !== 1) return null;
  return prepareBorderImageSourceToken(tokens[0]!);
}

function prepareBorderImageSliceToken(token: string): string | null {
  if (isMathToken(token)) return token;
  var percentage = parseNonNegativePercentage(token);
  if (percentage !== null) return percentage;
  return parseNonNegativeNumber(token);
}

function parseBorderImageSliceValues(tokens: string[]): { values: string[]; fill: boolean } | null {
  var fill = false;
  var fillIndex = -1;
  var values: string[] = [];
  for (var i = 0; i < tokens.length; i++) {
    var token = tokens[i]!;
    if (token.toLowerCase() === 'fill') {
      if (fill) return null;
      fill = true;
      fillIndex = i;
      continue;
    }
    var parsed = prepareBorderImageSliceToken(token);
    if (parsed === null) return null;
    values.push(parsed);
  }
  if (values.length < 1 || values.length > 4) return null;
  if (fill && fillIndex !== 0 && fillIndex !== tokens.length - 1) return null;
  return { values: values, fill: fill };
}

function prepareBorderImageSlice(text: string): string | null {
  var lower = text.toLowerCase();
  if (isWideKeyword(lower)) return lower;
  var tokens = splitValueTokens(closeTrailingParens(text));
  if (tokens === null) return null;
  var parsed = parseBorderImageSliceValues(tokens);
  if (parsed === null) return null;
  return parsed.values.join(' ') + (parsed.fill ? ' fill' : '');
}

function prepareBorderImageWidthToken(token: string): string | null {
  var lower = token.toLowerCase();
  if (lower === 'auto') return 'auto';
  if (isMathToken(token)) return token;
  var percentage = parseNonNegativePercentage(token);
  if (percentage !== null) return percentage;
  var number = parseNonNegativeNumber(token);
  if (number !== null) return number;
  return normalizeLength(lengthGrammar(true, false), token, 'specified');
}

function parseBorderImageWidthTokens(text: string): string[] | null {
  var tokens = splitValueTokens(closeTrailingParens(text));
  if (tokens === null || tokens.length < 1 || tokens.length > 4) return null;
  var out: string[] = [];
  for (var i = 0; i < tokens.length; i++) {
    var parsed = prepareBorderImageWidthToken(tokens[i]!);
    if (parsed === null) return null;
    out.push(parsed);
  }
  return out;
}

function prepareBorderImageWidth(text: string): string | null {
  var lower = text.toLowerCase();
  if (isWideKeyword(lower)) return lower;
  var parsed = parseBorderImageWidthTokens(text);
  return parsed === null ? null : parsed.join(' ');
}

function prepareBorderImageOutsetToken(token: string): string | null {
  if (isMathToken(token)) return token;
  var number = parseNonNegativeNumber(token);
  if (number !== null) return number;
  return normalizeLength(lengthGrammar(true, false), token, 'specified');
}

function parseBorderImageOutsetTokens(text: string): string[] | null {
  var tokens = splitValueTokens(closeTrailingParens(text));
  if (tokens === null || tokens.length < 1 || tokens.length > 4) return null;
  var out: string[] = [];
  for (var i = 0; i < tokens.length; i++) {
    var parsed = prepareBorderImageOutsetToken(tokens[i]!);
    if (parsed === null) return null;
    out.push(parsed);
  }
  return out;
}

function prepareBorderImageOutset(text: string): string | null {
  var lower = text.toLowerCase();
  if (isWideKeyword(lower)) return lower;
  var parsed = parseBorderImageOutsetTokens(text);
  return parsed === null ? null : parsed.join(' ');
}

function parseBorderImageRepeatTokens(tokens: string[]): string[] | null {
  if (tokens.length < 1 || tokens.length > 2) return null;
  var values: string[] = [];
  for (var i = 0; i < tokens.length; i++) {
    var lower = tokens[i]!.toLowerCase();
    if (BORDER_IMAGE_REPEAT_VALUES[lower] !== true) return null;
    values.push(lower);
  }
  if (values.length === 2 && values[0] === values[1]) values.pop();
  return values;
}

function prepareBorderImageRepeat(text: string): string | null {
  var lower = text.toLowerCase();
  if (isWideKeyword(lower)) return lower;
  var tokens = splitValueTokens(text);
  if (tokens === null) return null;
  var parsed = parseBorderImageRepeatTokens(tokens);
  return parsed === null ? null : parsed.join(' ');
}

function expandBorderImageShorthand(trimmed: string): Array<[string, string]> | null {
  var lower = trimmed.toLowerCase();
  if (isWideKeyword(lower)) {
    return BORDER_IMAGE_LONGHANDS.map(function (name) {
      return [name, lower] as [string, string];
    });
  }
  var slashParts = splitTopLevelChar(trimmed, '/');
  if (slashParts === null || slashParts.length < 1 || slashParts.length > 3) return null;
  var part0Tokens = splitValueTokens(slashParts[0]!);
  if (part0Tokens === null || part0Tokens.length === 0) return null;
  var source = 'none';
  var sourceSeen = false;
  var sliceValues: string[] = [];
  var slicePositions: number[] = [];
  var fill = false;
  var fillPosition = -1;
  var repeatTokens: string[] = [];
  for (var i = 0; i < part0Tokens.length; i++) {
    var token = part0Tokens[i]!;
    var tokenLower = token.toLowerCase();
    if (tokenLower === 'fill') {
      if (fill) return null;
      fill = true;
      fillPosition = i;
      continue;
    }
    if (BORDER_IMAGE_REPEAT_VALUES[tokenLower] === true) {
      repeatTokens.push(tokenLower);
      if (repeatTokens.length > 2) return null;
      continue;
    }
    var sliceValue = prepareBorderImageSliceToken(token);
    if (sliceValue !== null) {
      sliceValues.push(sliceValue);
      slicePositions.push(i);
      if (sliceValues.length > 4) return null;
      continue;
    }
    var sourceValue = prepareBorderImageSourceToken(token);
    if (sourceValue !== null && !sourceSeen) {
      source = sourceValue;
      sourceSeen = true;
      continue;
    }
    return null;
  }
  if (fill) {
    if (sliceValues.length === 0) return null;
    var beforeFill = false;
    var afterFill = false;
    for (var sp = 0; sp < slicePositions.length; sp++) {
      if (slicePositions[sp]! < fillPosition) beforeFill = true;
      if (slicePositions[sp]! > fillPosition) afterFill = true;
    }
    if (beforeFill && afterFill) return null;
  }
  var widthValues: string[] | null = null;
  if (slashParts.length >= 2) {
    var widthTokens = splitValueTokens(slashParts[1]!);
    if (widthTokens === null) return null;
    if (widthTokens.length > 0) {
      widthValues = parseBorderImageWidthTokens(widthTokens.join(' '));
      if (widthValues === null) return null;
    }
  }
  var outsetValues: string[] | null = null;
  if (slashParts.length === 3) {
    var part2Tokens = splitValueTokens(slashParts[2]!);
    if (part2Tokens === null) return null;
    var collectedOutset: string[] = [];
    for (var p = 0; p < part2Tokens.length; p++) {
      var pToken = part2Tokens[p]!;
      var pLower = pToken.toLowerCase();
      if (BORDER_IMAGE_REPEAT_VALUES[pLower] === true) {
        repeatTokens.push(pLower);
        if (repeatTokens.length > 2) return null;
        continue;
      }
      var outsetToken = prepareBorderImageOutsetToken(pToken);
      if (outsetToken === null) return null;
      collectedOutset.push(outsetToken);
      if (collectedOutset.length > 4) return null;
    }
    if (collectedOutset.length > 0) outsetValues = collectedOutset;
  }
  var canonicalRepeat = 'stretch';
  if (repeatTokens.length === 1) canonicalRepeat = repeatTokens[0]!;
  else if (repeatTokens.length === 2) {
    canonicalRepeat =
      repeatTokens[0] === repeatTokens[1]
        ? repeatTokens[0]!
        : repeatTokens[0]! + ' ' + repeatTokens[1]!;
  }
  var sliceCanonical =
    sliceValues.length === 0 ? '100%' : sliceValues.join(' ') + (fill ? ' fill' : '');
  var widthCanonical = widthValues === null ? '1' : widthValues.join(' ');
  var outsetCanonical = outsetValues === null ? '0' : outsetValues.join(' ');
  return [
    ['border-image-source', source],
    ['border-image-slice', sliceCanonical],
    ['border-image-width', widthCanonical],
    ['border-image-outset', outsetCanonical],
    ['border-image-repeat', canonicalRepeat],
  ];
}

function collapseBorderImageBoxText(value: string, allowFill: boolean): string {
  var tokens = splitValueTokens(value);
  if (tokens === null || tokens.length === 0) return value;
  var fill = false;
  if (allowFill && tokens.length > 1 && tokens[tokens.length - 1]!.toLowerCase() === 'fill') {
    fill = true;
    tokens = tokens.slice(0, -1);
  }
  if (tokens.length < 1 || tokens.length > 4) return value;
  if (tokens.length === 1) return value;
  var box = expandBox4(tokens);
  var collapsed = collapseBox4(box);
  return fill ? collapsed + ' fill' : collapsed;
}

function borderImageShorthandValue(get: (longhand: string) => string): string {
  var source = get('border-image-source');
  var slice = collapseBorderImageBoxText(get('border-image-slice'), true);
  var width = collapseBorderImageBoxText(get('border-image-width'), false);
  var outset = collapseBorderImageBoxText(get('border-image-outset'), false);
  var repeat = get('border-image-repeat');
  if (source === '' || slice === '' || width === '' || outset === '' || repeat === '') return '';
  if (isWideKeyword(source)) {
    return slice === source && width === source && outset === source && repeat === source
      ? source
      : '';
  }
  var parts: string[] = [];
  if (source !== 'none') parts.push(source);
  if (slice !== '100%') parts.push(slice);
  var widthDefault = width === '1';
  var outsetDefault = outset === '0';
  if (!widthDefault || !outsetDefault) {
    if (!outsetDefault && widthDefault) parts.push('/ / ' + outset);
    else if (!widthDefault && !outsetDefault) parts.push('/ ' + width + ' / ' + outset);
    else parts.push('/ ' + width);
  }
  if (repeat !== 'stretch') parts.push(repeat);
  if (parts.length === 0) return 'none';
  return parts.join(' ');
}

function isBorderImageLonghand(name: string): boolean {
  return BORDER_IMAGE_LONGHANDS.indexOf(name) !== -1;
}

export function isBorderShorthand(name: string): boolean {
  if (
    name === 'border' ||
    name === 'border-width' ||
    name === 'border-style' ||
    name === 'border-color' ||
    name === 'border-radius' ||
    name === 'border-image'
  ) {
    return true;
  }
  if (name.indexOf('border-') === 0) {
    var side = name.slice('border-'.length);
    return BORDER_SIDE_NAMES.indexOf(side) !== -1;
  }
  return false;
}

export function borderLonghands(name: string): string[] | null {
  if (name === 'border-radius') return BORDER_RADIUS_CORNERS.slice();
  if (name === 'border-image') return BORDER_IMAGE_LONGHANDS.slice();
  if (name === 'border-width' || name === 'border-style' || name === 'border-color') {
    var kind = name.slice('border-'.length);
    return BORDER_SIDE_NAMES.map(function (side) {
      return 'border-' + side + '-' + kind;
    });
  }
  if (name === 'border') {
    var all: string[] = [];
    for (var i = 0; i < BORDER_SIDE_NAMES.length; i++) {
      var sideName = BORDER_SIDE_NAMES[i]!;
      all.push('border-' + sideName + '-width');
      all.push('border-' + sideName + '-style');
      all.push('border-' + sideName + '-color');
    }
    for (var j = 0; j < BORDER_IMAGE_LONGHANDS.length; j++) {
      all.push(BORDER_IMAGE_LONGHANDS[j]!);
    }
    return all;
  }
  if (name.indexOf('border-') === 0) {
    var sidePart = name.slice('border-'.length);
    if (BORDER_SIDE_NAMES.indexOf(sidePart) !== -1) {
      return [
        'border-' + sidePart + '-width',
        'border-' + sidePart + '-style',
        'border-' + sidePart + '-color',
      ];
    }
  }
  return null;
}

export function expandBorderShorthand(name: string, text: string): Array<[string, string]> | null {
  var trimmed = text.trim();
  if (trimmed === '') return null;
  if (
    name === 'border' ||
    (name.indexOf('border-') === 0 &&
      BORDER_SIDE_NAMES.indexOf(name.slice('border-'.length)) !== -1)
  ) {
    return expandBorderShorthandInternal(name, trimmed);
  }
  if (name === 'border-width' || name === 'border-style' || name === 'border-color') {
    return expandBorderBoxShorthand(
      name,
      trimmed,
      name.slice('border-'.length) as 'width' | 'style' | 'color',
    );
  }
  if (name === 'border-radius') return expandBorderRadius(trimmed);
  if (name === 'border-image') return expandBorderImageShorthand(trimmed);
  return null;
}

function expandBorderShorthandInternal(
  name: string,
  trimmed: string,
): Array<[string, string]> | null {
  var parts = parseBorderSideParts(trimmed);
  if (parts === null) return null;
  if (name === 'border') {
    var expanded: Array<[string, string]> = [];
    for (var sideIndex = 0; sideIndex < BORDER_SIDE_NAMES.length; sideIndex++) {
      var side = BORDER_SIDE_NAMES[sideIndex]!;
      expanded.push(['border-' + side + '-width', parts[0]]);
      expanded.push(['border-' + side + '-style', parts[1]]);
      expanded.push(['border-' + side + '-color', parts[2]]);
    }
    for (var imageIndex = 0; imageIndex < BORDER_IMAGE_LONGHANDS.length; imageIndex++) {
      var imageName = BORDER_IMAGE_LONGHANDS[imageIndex]!;
      expanded.push([imageName, BORDER_IMAGE_DEFAULTS[imageName]!]);
    }
    return expanded;
  }
  var shorthandSide = name.slice('border-'.length);
  return [
    ['border-' + shorthandSide + '-width', parts[0]],
    ['border-' + shorthandSide + '-style', parts[1]],
    ['border-' + shorthandSide + '-color', parts[2]],
  ];
}

export function borderShorthandValueFor(
  name: string,
  get: (longhand: string) => string,
): string | null {
  if (
    name === 'border' ||
    (name.indexOf('border-') === 0 &&
      BORDER_SIDE_NAMES.indexOf(name.slice('border-'.length)) !== -1)
  ) {
    return borderShorthandValue(name, get);
  }
  if (name === 'border-width' || name === 'border-style' || name === 'border-color') {
    return borderBoxShorthandValue(
      name,
      get,
      name.slice('border-'.length) as 'width' | 'style' | 'color',
    );
  }
  if (name === 'border-radius') return borderRadiusShorthandValue(get);
  if (name === 'border-image') return borderImageShorthandValue(get);
  return null;
}

function itemIndex(items: Array<{ name: string; value: unknown }>, name: string): number {
  for (var i = 0; i < items.length; i++) {
    if (items[i]!.name === name) return i;
  }
  return -1;
}

function computeBorderImageComponent(
  raw: string,
  kind: 'slice' | 'width' | 'outset',
  ctx: StyleCtx,
  element: Element | null,
): string {
  var lower = raw.toLowerCase();
  if (isWideKeyword(lower)) return raw;
  if (kind === 'width' && lower === 'auto') return 'auto';
  if (isMathToken(raw)) {
    var closed = closeMathParens(raw);
    if (kind === 'slice') {
      if (closed.indexOf('%') !== -1) {
        var percentMath = evaluateMathNumberText(closed, ctx, element, true);
        if (percentMath !== null && isFinite(percentMath)) {
          return fmtNum(Math.max(0, percentMath * 100)) + '%';
        }
        var percentFallback = computedMathValue(closed, ctx);
        return percentFallback === null ? raw : percentFallback;
      }
      var sliceNumber = evaluateMathNumberText(closed, ctx, element, false);
      if (sliceNumber !== null && isFinite(sliceNumber)) {
        return fmtNum(Math.max(0, sliceNumber));
      }
      var sliceFallback = computedMathValue(closed, ctx);
      return sliceFallback === null ? raw : sliceFallback;
    }
    if (kind === 'width' && closed.indexOf('%') !== -1) {
      var widthPercentFallback = computedMathValue(closed, ctx);
      return widthPercentFallback === null ? raw : widthPercentFallback;
    }
    var mathNumber = evaluateMathNumberText(closed, ctx, element, false);
    if (mathNumber !== null && isFinite(mathNumber)) {
      return fmtNum(Math.max(0, mathNumber));
    }
    var mathLength = evaluateLengthText(closed, ctx, element);
    if (mathLength !== null && isFinite(mathLength)) {
      return fmtNum(Math.max(0, mathLength)) + 'px';
    }
    var mathFallback = computedMathValue(closed, ctx);
    return mathFallback === null ? raw : mathFallback;
  }
  if (kind === 'slice') {
    var slicePercent = parseNonNegativePercentage(raw);
    if (slicePercent !== null) return slicePercent;
    var sliceNum = parseNonNegativeNumber(raw);
    if (sliceNum !== null) return sliceNum;
    return raw;
  }
  if (kind === 'width') {
    var widthPercent = parseNonNegativePercentage(raw);
    if (widthPercent !== null) return widthPercent;
    var widthNum = parseNonNegativeNumber(raw);
    if (widthNum !== null) return widthNum;
    var widthLength = evaluateLengthText(raw, ctx, element);
    if (widthLength !== null && isFinite(widthLength)) {
      return fmtNum(Math.max(0, widthLength)) + 'px';
    }
    var widthFallbackLength = normalizeLength(lengthGrammar(true, true), raw, 'computed', ctx);
    return widthFallbackLength === null ? raw : widthFallbackLength;
  }
  var outsetNum = parseNonNegativeNumber(raw);
  if (outsetNum !== null) return outsetNum;
  var outsetLength = evaluateLengthText(raw, ctx, element);
  if (outsetLength !== null && isFinite(outsetLength)) {
    return fmtNum(Math.max(0, outsetLength)) + 'px';
  }
  var outsetFallbackLength = normalizeLength(lengthGrammar(true, false), raw, 'computed', ctx);
  return outsetFallbackLength === null ? raw : outsetFallbackLength;
}

function computeBorderImageSource(raw: string, ctx: StyleCtx, element: Element | null): string {
  var lower = raw.trim().toLowerCase();
  if (isWideKeyword(lower) || lower === 'none') return raw;
  if (/^url\(/i.test(raw)) return absolutizeCssUrls(raw, element);
  var computed = computeBackgroundImageValue(raw, ctx, element);
  if (computed !== null) return absolutizeCssUrls(computed, element);
  return absolutizeCssUrls(raw, element);
}

export function finalizeBorderValues(
  items: Array<{ name: string; value: unknown }>,
  ctx: StyleCtx,
  element: Element | null,
): void {
  for (var sideIndex = 0; sideIndex < BORDER_SIDE_NAMES.length; sideIndex++) {
    var side = BORDER_SIDE_NAMES[sideIndex]!;
    var colorPosition = itemIndex(items, 'border-' + side + '-color');
    if (colorPosition !== -1) {
      var colorRaw = String(items[colorPosition]!.value).trim();
      if (!isWideKeyword(colorRaw)) {
        var computedColor = computedColorItem(colorRaw, element);
        if (computedColor !== null) items[colorPosition]!.value = computedColor;
      }
    }
  }
  var allCorners = BORDER_RADIUS_CORNERS.concat(LOGICAL_RADIUS_CORNERS);
  for (var cornerIndex = 0; cornerIndex < allCorners.length; cornerIndex++) {
    var cornerName = allCorners[cornerIndex]!;
    var cornerPosition = itemIndex(items, cornerName);
    if (cornerPosition === -1) continue;
    var cornerRaw = String(items[cornerPosition]!.value).trim();
    if (isWideKeyword(cornerRaw)) continue;
    var cornerComputed = computeCornerRadius(cornerRaw, ctx, element);
    if (cornerComputed !== null) items[cornerPosition]!.value = cornerComputed;
  }
  var sourcePosition = itemIndex(items, 'border-image-source');
  if (sourcePosition !== -1) {
    var sourceRaw = String(items[sourcePosition]!.value).trim();
    if (!isWideKeyword(sourceRaw)) {
      items[sourcePosition]!.value = computeBorderImageSource(sourceRaw, ctx, element);
    }
  }
  var slicePosition = itemIndex(items, 'border-image-slice');
  if (slicePosition !== -1) {
    var sliceRaw = String(items[slicePosition]!.value).trim();
    if (!isWideKeyword(sliceRaw)) {
      var sliceTokens = splitValueTokens(sliceRaw);
      if (sliceTokens !== null) {
        var sliceOut: string[] = [];
        for (var si = 0; si < sliceTokens.length; si++) {
          var sliceToken = sliceTokens[si]!;
          if (sliceToken.toLowerCase() === 'fill') {
            sliceOut.push('fill');
            continue;
          }
          sliceOut.push(computeBorderImageComponent(sliceToken, 'slice', ctx, element));
        }
        items[slicePosition]!.value = sliceOut.join(' ');
      }
    }
  }
  var widthPosition = itemIndex(items, 'border-image-width');
  if (widthPosition !== -1) {
    var widthRaw = String(items[widthPosition]!.value).trim();
    if (!isWideKeyword(widthRaw)) {
      var widthTokens = splitValueTokens(widthRaw);
      if (widthTokens !== null) {
        var widthOut: string[] = [];
        for (var wi = 0; wi < widthTokens.length; wi++) {
          widthOut.push(computeBorderImageComponent(widthTokens[wi]!, 'width', ctx, element));
        }
        items[widthPosition]!.value = widthOut.join(' ');
      }
    }
  }
  var outsetPosition = itemIndex(items, 'border-image-outset');
  if (outsetPosition !== -1) {
    var outsetRaw = String(items[outsetPosition]!.value).trim();
    if (!isWideKeyword(outsetRaw)) {
      var outsetTokens = splitValueTokens(outsetRaw);
      if (outsetTokens !== null) {
        var outsetOut: string[] = [];
        for (var oi = 0; oi < outsetTokens.length; oi++) {
          outsetOut.push(computeBorderImageComponent(outsetTokens[oi]!, 'outset', ctx, element));
        }
        items[outsetPosition]!.value = outsetOut.join(' ');
      }
    }
  }
}

export function prepareBorderValue(name: string, text: string): string | null | undefined {
  if (RADIUS_SIDE_PROPERTIES[name] === true) return prepareRadiusSide(text);
  if (name === 'border-clip') return prepareBorderClip(text);
  if (BORDER_RADIUS_CORNERS.indexOf(name) !== -1 || LOGICAL_RADIUS_CORNERS.indexOf(name) !== -1)
    return prepareCornerRadius(text);
  if (name === 'border-image-source') return prepareBorderImageSource(text);
  if (name === 'border-image-slice') return prepareBorderImageSlice(text);
  if (name === 'border-image-width') return prepareBorderImageWidth(text);
  if (name === 'border-image-outset') return prepareBorderImageOutset(text);
  if (name === 'border-image-repeat') return prepareBorderImageRepeat(text);
  if (isBorderShorthand(name)) {
    var expanded = expandBorderShorthand(name, text);
    return expanded === null ? null : text;
  }
  if (BOX_SHADOW_PROPERTIES[name] !== true) return undefined;
  if (name === 'box-shadow-blur') return prepareShadowLengthList(text, true);
  if (name === 'box-shadow-spread') return prepareShadowLengthList(text, false);
  if (name === 'box-shadow-offset') return prepareShadowOffset(text);
  if (name === 'box-shadow-position') return prepareShadowPosition(text);
  return prepareShadowColor(text);
}

export function computeBorderValue(
  name: string,
  value: string,
  ctx: StyleCtx,
  element: Element | null,
): string | null {
  if (RADIUS_SIDE_PROPERTIES[name] === true) return computeRadiusSide(value, ctx);
  if (name === 'column-rule-color') return computedColorItem(value, element);
  if (name === 'border-clip') return computeBorderClip(value, ctx, element);
  if (BOX_SHADOW_PROPERTIES[name] !== true) return null;
  if (name === 'box-shadow-blur') return computeShadowLengthList(value, true, ctx, element);
  if (name === 'box-shadow-spread') return computeShadowLengthList(value, false, ctx, element);
  if (name === 'box-shadow-offset') return computeShadowOffset(value, ctx, element);
  if (name === 'box-shadow-position') return value;
  return computeShadowColor(value, element);
}
