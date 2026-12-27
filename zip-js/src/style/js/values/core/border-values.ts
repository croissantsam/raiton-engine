// Parsing and serialization for the CSS Borders 4 side radii, border-clip and
// box-shadow-* properties.

import { splitValueTokens } from './env';
import { fmtNum, normalizeLength } from './normalize-length';
import { WIDE_KEYWORDS } from './declaration-grammars';
import { checkColorToken } from './declaration-grammars';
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

export function prepareBorderValue(name: string, text: string): string | null | undefined {
  if (RADIUS_SIDE_PROPERTIES[name] === true) return prepareRadiusSide(text);
  if (name === 'border-clip') return prepareBorderClip(text);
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
