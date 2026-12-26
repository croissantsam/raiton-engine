// Parsing and computed serialization for the CSS Text Decoration
// `text-shadow` property: `none | [ <color>? && <length>{2,3} ]#`.

import { splitValueTokens } from './env';
import { normalizeLength } from './normalize-length';
import { WIDE_KEYWORDS, checkColorToken } from './declaration-grammars';
import { namedColorToRgb, normalizeColor } from './normalize-color';
import { computedColorOf } from './computed-values-color';
import type { StyleCtx } from './state';

function lengthGrammar(nonneg: boolean): {
  kind: string;
  initial: string;
  allowPercent: boolean;
  allowUnitlessZero: boolean;
  nonneg: boolean;
} {
  return {
    kind: 'length',
    initial: '0px',
    allowPercent: false,
    allowUnitlessZero: true,
    nonneg: nonneg,
  };
}

function splitCommaList(text: string): string[] | null {
  var parts: string[] = [];
  var current = '';
  var depth = 0;
  for (var i = 0; i < text.length; i++) {
    var ch = text.charAt(i);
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
  if (depth !== 0) return null;
  parts.push(current.trim());
  return parts;
}

function parseShadowPart(
  text: string,
  mode: 'specified' | 'computed',
  ctx?: StyleCtx,
  element?: Element | null,
): string | null {
  var tokens = splitValueTokens(text.trim());
  if (tokens.length < 2 || tokens.length > 4) return null;
  var colorText: string | null = null;
  var lengths: string[] = [];
  for (var i = 0; i < tokens.length; i++) {
    var token = tokens[i]!;
    var colorCheck =
      /^[a-z#]/i.test(token) ||
      /^(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix|light-dark|currentcolor)\b/i.test(
        token,
      );
    if (colorCheck && checkColorToken(token) !== null) {
      if (colorText !== null) return null;
      colorText = token;
      continue;
    }
    var isBlur = lengths.length === 2;
    var lengthText: string | null;
    if (mode === 'specified') {
      if (/^[+-]?0*\.?0+$/.test(token)) lengthText = '0px';
      else lengthText = normalizeLength(lengthGrammar(isBlur), token, 'specified');
    } else {
      lengthText = normalizeLength(lengthGrammar(isBlur), token, 'computed', ctx);
    }
    if (lengthText === null) return null;
    lengths.push(lengthText);
  }
  if (lengths.length < 2 || lengths.length > 3) return null;
  if (mode === 'specified') {
    if (colorText === null) return lengths.join(' ');
    var specifiedColor = checkColorToken(colorText) || colorText;
    return specifiedColor + ' ' + lengths.join(' ');
  }
  if (lengths.length === 2) lengths.push('0px');
  var colorOut: string;
  if (colorText === null) {
    colorOut = computedColorOf(element, 0);
  } else {
    var lower = colorText.toLowerCase();
    if (lower === 'currentcolor') colorOut = computedColorOf(element, 0);
    else if (lower === 'transparent') colorOut = 'rgba(0, 0, 0, 0)';
    else {
      var normalized = normalizeColor(colorText);
      if (normalized === null) return null;
      if (normalized === 'transparent') colorOut = 'rgba(0, 0, 0, 0)';
      else if (normalized === 'currentcolor') colorOut = computedColorOf(element, 0);
      else {
        var named = namedColorToRgb(normalized);
        colorOut = named === null ? normalized : named;
      }
    }
  }
  return colorOut + ' ' + lengths.join(' ');
}

export function prepareTextShadow(text: string): string | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (lower === 'none') return 'none';
  var items = splitCommaList(text);
  if (items === null || items.length === 0) return null;
  var out: string[] = [];
  for (var i = 0; i < items.length; i++) {
    if (items[i] === '') return null;
    var parsed = parseShadowPart(items[i]!, 'specified');
    if (parsed === null) return null;
    out.push(parsed);
  }
  return out.join(', ');
}

export function computeTextShadow(text: string, ctx: StyleCtx, element: Element | null): string {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return text;
  if (lower === 'none') return 'none';
  var items = splitCommaList(text);
  if (items === null || items.length === 0) return text;
  var out: string[] = [];
  for (var i = 0; i < items.length; i++) {
    var parsed = parseShadowPart(items[i]!, 'computed', ctx, element);
    if (parsed === null) return text;
    out.push(parsed);
  }
  return out.join(', ');
}
