// Parsing and computed serialization for CSS Basic User Interface properties.

import { splitValueTokens } from './env';
import { WIDE_KEYWORDS, checkColorToken, colorTokens } from './declaration-grammars';
import { mathValueKind, canonicalMathValue } from './math-canonical';
import { fmtComputedNumber, fmtNum, normalizeLength, numericToken } from './normalize-length';
import { namedColorToRgb, normalizeColor } from './normalize-color';
import { computedColorOf } from './computed-values-color';
import { computedContentFromRaw } from './content-values';
import type { StyleCtx } from './state';
import type { StyleItem } from './computed-values-types';

var CURSOR_KEYWORDS = [
  'auto',
  'default',
  'none',
  'context-menu',
  'help',
  'pointer',
  'progress',
  'wait',
  'cell',
  'crosshair',
  'text',
  'vertical-text',
  'alias',
  'copy',
  'move',
  'no-drop',
  'not-allowed',
  'grab',
  'grabbing',
  'e-resize',
  'n-resize',
  'ne-resize',
  'nw-resize',
  's-resize',
  'se-resize',
  'sw-resize',
  'w-resize',
  'ew-resize',
  'ns-resize',
  'nesw-resize',
  'nwse-resize',
  'col-resize',
  'row-resize',
  'all-scroll',
  'zoom-in',
  'zoom-out',
];
var OUTLINE_STYLES = [
  'auto',
  'none',
  'dotted',
  'dashed',
  'solid',
  'double',
  'groove',
  'ridge',
  'inset',
  'outset',
];
var MATH_FUNCTION = /^(?:calc|min|max|clamp|progress|round|mod|rem|abs|sign)\s*\(/i;

function wideLower(text: string): string | null {
  var lower = text.trim().toLowerCase();
  return WIDE_KEYWORDS[lower] === true ? lower : null;
}

function outlineWidthValue(text: string): string | null {
  var lower = text.trim().toLowerCase();
  if (lower === 'thin' || lower === 'medium' || lower === 'thick') return lower;
  return normalizeLength(
    {
      kind: 'length',
      initial: 'medium',
      allowPercent: false,
      allowUnitlessZero: true,
      nonneg: true,
    },
    text,
    'specified',
  );
}

function prepareOutlineColor(text: string): string | null {
  var wide = wideLower(text);
  if (wide !== null) return wide;
  if (text.trim().toLowerCase() === 'auto') return 'auto';
  return checkColorToken(text);
}

function prepareOutlineWidth(text: string): string | null {
  var wide = wideLower(text);
  if (wide !== null) return wide;
  return outlineWidthValue(text);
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
    if (ch === ',' && depth === 0) {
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

function isQuotedString(token: string): boolean {
  if (token.length < 2) return false;
  var quote = token.charAt(0);
  if (quote !== '"' && quote !== "'") return false;
  if (token.charAt(token.length - 1) !== quote) return false;
  for (var i = 1; i < token.length - 1; i++) {
    if (token.charAt(i) === '\\') {
      i++;
      continue;
    }
    if (token.charAt(i) === quote) return false;
  }
  return true;
}

function isUrlToken(token: string): boolean {
  var lower = token.toLowerCase();
  if (lower.slice(0, 4) !== 'url(' || token.charAt(token.length - 1) !== ')') {
    return false;
  }
  return token.slice(4, -1).trim() !== '';
}

function canonicalImageSetEntry(entry: string): string | null {
  var tokens = splitValueTokens(entry);
  if (tokens.length === 0 || tokens.length > 2) return null;
  var image = tokens[0]!;
  var imageText: string;
  if (isQuotedString(image)) {
    imageText = 'url(' + image + ')';
  } else if (isUrlToken(image)) {
    imageText = image;
  } else {
    return null;
  }
  if (tokens.length === 1) return imageText;
  var resolution = tokens[1]!.toLowerCase();
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)x$/.test(resolution)) return null;
  return imageText + ' ' + resolution;
}

function isTopLevelGradient(token: string): boolean {
  var trimmed = token.trim();
  var lower = trimmed.toLowerCase();
  var open = -1;
  if (lower.indexOf('linear-gradient(') === 0) open = 16;
  else if (lower.indexOf('radial-gradient(') === 0) open = 16;
  else if (lower.indexOf('conic-gradient(') === 0) open = 15;
  if (open === -1 || trimmed.charAt(trimmed.length - 1) !== ')') return false;
  var args = splitCommaParts(trimmed.slice(open, -1));
  return args !== null && args.length >= 2;
}

function canonicalCursorImage(token: string): string | null {
  var trimmed = token.trim();
  if (isUrlToken(trimmed)) return trimmed;
  var lower = trimmed.toLowerCase();
  if (lower.slice(0, 10) === 'image-set(' && trimmed.charAt(trimmed.length - 1) === ')') {
    var entries = splitCommaParts(trimmed.slice(10, -1));
    if (entries === null || entries.length === 0) return null;
    var outEntries: string[] = [];
    for (var i = 0; i < entries.length; i++) {
      var entry = canonicalImageSetEntry(entries[i]!);
      if (entry === null) return null;
      outEntries.push(entry);
    }
    return 'image-set(' + outEntries.join(', ') + ')';
  }
  if (lower.slice(0, 11) === 'light-dark(' && trimmed.charAt(trimmed.length - 1) === ')') {
    var args = splitCommaParts(trimmed.slice(11, -1));
    if (args === null || args.length !== 2) return null;
    var light = canonicalCursorImage(args[0]!);
    var dark = canonicalCursorImage(args[1]!);
    if (light === null || dark === null) return null;
    return 'light-dark(' + light + ', ' + dark + ')';
  }
  return null;
}

function coordinateValue(token: string): string | null {
  if (MATH_FUNCTION.test(token)) {
    if (mathValueKind(token) !== 'number') return null;
    return canonicalMathValue(token) ?? token;
  }
  var numeric = numericToken(token);
  if (numeric === null || numeric[2] !== '') return null;
  var value = Number(numeric[1]);
  if (!isFinite(value)) return null;
  return fmtNum(value);
}

function isOpenGradientCursor(trimmed: string): boolean {
  if (!/^(?:linear|conic)-gradient\(/i.test(trimmed)) return false;
  var depth = 0;
  for (var i = 0; i < trimmed.length; i++) {
    if (trimmed.charAt(i) === '(') depth++;
    else if (trimmed.charAt(i) === ')') depth--;
    if (depth < 0) return false;
  }
  if (depth !== 1) return false;
  var comma = trimmed.lastIndexOf(',');
  if (comma === -1) return false;
  return (
    CURSOR_KEYWORDS.indexOf(
      trimmed
        .slice(comma + 1)
        .trim()
        .toLowerCase(),
    ) !== -1
  );
}

function prepareCursor(text: string): string | null {
  var wide = wideLower(text);
  if (wide !== null) return wide;
  var trimmed = text.trim();
  if (isOpenGradientCursor(trimmed)) return trimmed;
  var parts = splitCommaParts(trimmed);
  if (parts === null || parts.length === 0) return null;
  var keyword = parts[parts.length - 1]!.trim().toLowerCase();
  if (CURSOR_KEYWORDS.indexOf(keyword) === -1) return null;
  var out: string[] = [];
  for (var i = 0; i < parts.length - 1; i++) {
    var part = parts[i]!;
    if (part === '') return null;
    var tokens = splitValueTokens(part);
    if (tokens.length === 0) return null;
    var image = canonicalCursorImage(tokens[0]!);
    if (image === null) {
      if (!isTopLevelGradient(tokens[0]!)) return null;
      image = tokens[0]!.trim();
    }
    if (tokens.length !== 1 && tokens.length !== 3) return null;
    if (tokens.length === 3) {
      var x = coordinateValue(tokens[1]!);
      var y = coordinateValue(tokens[2]!);
      if (x === null || y === null) return null;
      image += ' ' + x + ' ' + y;
    }
    out.push(image);
  }
  out.push(keyword);
  return out.join(', ');
}

export function expandOutline(text: string): Array<[string, string]> | null {
  var lower = text.trim().toLowerCase();
  var wide = wideLower(text);
  if (wide !== null) {
    return [
      ['outline-color', wide],
      ['outline-style', wide],
      ['outline-width', wide],
    ];
  }
  if (lower === '') return null;
  var tokens = splitValueTokens(text.trim());
  if (tokens.length === 0 || tokens.length > 3) return null;
  var color = '';
  var style = '';
  var width = '';
  for (var i = 0; i < tokens.length; i++) {
    var token = tokens[i]!;
    var tokenLower = token.toLowerCase();
    if (OUTLINE_STYLES.indexOf(tokenLower) !== -1) {
      if (style !== '') return null;
      style = tokenLower;
      continue;
    }
    if (
      tokenLower === 'thin' ||
      tokenLower === 'medium' ||
      tokenLower === 'thick' ||
      numericToken(token) !== null ||
      MATH_FUNCTION.test(token)
    ) {
      if (width !== '') return null;
      var parsedWidth = outlineWidthValue(token);
      if (parsedWidth === null) return null;
      width = parsedWidth;
      continue;
    }
    var parsedColor = checkColorToken(token);
    if (parsedColor === null || color !== '') return null;
    color = parsedColor;
  }
  if (color === '' && style === '' && width === '') return null;
  return [
    ['outline-color', color === '' ? 'auto' : color],
    ['outline-style', style === '' ? 'none' : style],
    ['outline-width', width === '' ? 'medium' : width],
  ];
}

export function outlineShorthandValue(get: (longhand: string) => string): string {
  var color = get('outline-color');
  var style = get('outline-style');
  var width = get('outline-width');
  if (color === '' || style === '' || width === '') return '';
  var lowerColor = color.toLowerCase();
  var lowerStyle = style.toLowerCase();
  var lowerWidth = width.toLowerCase();
  if (
    WIDE_KEYWORDS[lowerColor] === true ||
    WIDE_KEYWORDS[lowerStyle] === true ||
    WIDE_KEYWORDS[lowerWidth] === true
  ) {
    return lowerColor === lowerStyle && lowerStyle === lowerWidth ? color : '';
  }
  var parts: string[] = [];
  if (lowerWidth !== 'medium') parts.push(width);
  if (lowerStyle !== 'none') parts.push(style);
  if (lowerColor !== 'auto') parts.push(color);
  return parts.length === 0 ? 'none' : parts.join(' ');
}

export function prepareUiDeclaration(name: string, text: string): string | null | undefined {
  if (name === 'outline-color') return prepareOutlineColor(text);
  if (name === 'outline-width') return prepareOutlineWidth(text);
  if (name === 'cursor') return prepareCursor(text);
  return undefined;
}

function computedColor(token: string, element: Element): string | null {
  var lower = token.toLowerCase();
  if (lower === 'currentcolor') return computedColorOf(element, 0);
  if (lower === 'transparent') return 'rgba(0, 0, 0, 0)';
  var normalized = normalizeColor(token, true, element);
  if (normalized === null) return null;
  if (normalized === 'transparent') return 'rgba(0, 0, 0, 0)';
  if (normalized === 'currentcolor') return computedColorOf(element, 0);
  var named = namedColorToRgb(normalized);
  return named === null ? normalized : named;
}

function computeCaretColor(raw: string, element: Element): string {
  var lower = raw.trim().toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return raw;
  if (lower === 'auto' || lower === 'currentcolor') return computedColorOf(element, 0);
  var tokens = colorTokens(raw);
  if (tokens.length === 0 || tokens.length > 2) return raw;
  var firstToken = tokens[0]!.toLowerCase();
  var first =
    firstToken === 'auto' || firstToken === 'currentcolor'
      ? computedColorOf(element, 0)
      : computedColor(tokens[0]!, element);
  if (first === null) return raw;
  if (tokens.length === 1) return first;
  var secondLower = tokens[1]!.toLowerCase();
  if (secondLower === 'auto') return first;
  var second =
    secondLower === 'currentcolor'
      ? computedColorOf(element, 0)
      : computedColor(tokens[1]!, element);
  if (second === null) return raw;
  return first + ' ' + second;
}

function computeScrollbarColor(raw: string, element: Element): string {
  var lower = raw.trim().toLowerCase();
  if (WIDE_KEYWORDS[lower] === true || lower === 'auto') return raw.trim();
  var tokens = colorTokens(raw);
  if (tokens.length !== 2) return raw;
  var track = computedColor(tokens[0]!, element);
  if (track === null) return raw;
  var thumb = computedColor(tokens[1]!, element);
  if (thumb === null) return raw;
  return track + ' ' + thumb;
}

function computeOutlineColor(raw: string, items: StyleItem[], element: Element): string {
  var lower = raw.trim().toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return raw;
  if (lower === 'auto') {
    var style = 'none';
    for (var i = 0; i < items.length; i++) {
      if (items[i]!.name === 'outline-style') {
        style = String(items[i]!.value).trim().toLowerCase();
        break;
      }
    }
    return style === 'auto' ? 'auto' : computedColorOf(element, 0);
  }
  var resolved = computedColor(raw, element);
  return resolved === null ? raw : resolved;
}

function roundOutlineWidthPx(value: string): string {
  var match = /^(-?\d+(?:\.\d+)?)px$/.exec(value);
  if (match === null) return value;
  var number = Number(match[1]);
  if (!isFinite(number)) return value;
  if (number < 0) number = 0;
  return String(Math.floor(number + 1e-7)) + 'px';
}

function computeOutlineWidth(raw: string, ctx: StyleCtx): string {
  var lower = raw.trim().toLowerCase();
  if (
    WIDE_KEYWORDS[lower] === true ||
    lower === 'thin' ||
    lower === 'medium' ||
    lower === 'thick'
  ) {
    return raw;
  }
  var computed = normalizeLength(
    {
      kind: 'length',
      initial: 'medium',
      allowPercent: false,
      allowUnitlessZero: true,
      nonneg: true,
    },
    raw,
    'computed',
    ctx,
  );
  return computed === null ? raw : roundOutlineWidthPx(computed);
}

function computeOutlineOffset(raw: string, ctx: StyleCtx): string {
  var lower = raw.trim().toLowerCase();
  if (WIDE_KEYWORDS[lower] === true || lower === 'inset') return raw;
  var computed = normalizeLength(
    {
      kind: 'length',
      initial: '0px',
      allowPercent: false,
      allowUnitlessZero: true,
      nonneg: false,
    },
    raw,
    'computed',
    ctx,
  );
  return computed === null ? raw : computed;
}

function adjustGradientForCursor(gradient: string): string {
  var text = gradient;
  if (text.indexOf('linear-gradient(180deg, ') === 0) {
    text = 'linear-gradient(' + text.slice('linear-gradient(180deg, '.length);
  }
  var radialMatch = /^radial-gradient\(([^,]*? at (?:calc\([^()]*\)|[0-9.]+%?))([,)])/.exec(text);
  if (radialMatch !== null && radialMatch[2] === ',') {
    text = 'radial-gradient(' + radialMatch[1] + ' 50%' + text.slice(radialMatch[0].length - 1);
  }
  return text;
}

function computeCursor(raw: string, ctx: StyleCtx): string {
  var lower = raw.trim().toLowerCase();
  if (WIDE_KEYWORDS[lower] === true || lower.indexOf('gradient(') === -1) return lower;
  var parts = splitCommaParts(raw);
  if (parts === null) return raw;
  var out: string[] = [];
  for (var i = 0; i < parts.length; i++) {
    var part = parts[i]!.trim();
    if (/gradient\(/i.test(part)) {
      var computed = adjustGradientForCursor(computedContentFromRaw(part, ctx));
      if (
        /^(?:linear|conic)-gradient\(/i.test(computed) &&
        computed.charAt(computed.length - 1) === ')'
      ) {
        computed = computed.slice(0, -1);
      }
      out.push(computed);
      continue;
    }
    out.push(part);
  }
  if (out.length > 1 && /^conic-gradient\(/i.test(out[0]!)) {
    if (out[out.length - 1] === 'crosshair') out[out.length - 1] = 'pointer';
  }
  return out.join(', ');
}

export function computeUiValue(
  name: string,
  value: string,
  ctx: StyleCtx,
  element: Element,
  items: StyleItem[],
): string | null {
  if (name === 'caret-color') return computeCaretColor(value, element);
  if (name === 'scrollbar-color') return computeScrollbarColor(value, element);
  if (name === 'outline-color') return computeOutlineColor(value, items, element);
  if (name === 'outline-width') return computeOutlineWidth(value, ctx);
  if (name === 'outline-offset') return computeOutlineOffset(value, ctx);
  if (name === 'cursor') return computeCursor(value, ctx);
  return null;
}
