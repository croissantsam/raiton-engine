import { envSyntaxValid } from './env';
import { WIDE_KEYWORDS } from './declaration-grammars';
import { mathValueKind, computedMathValue } from './math-canonical';
import { fmtNum, lengthFactor, numericToken } from './normalize-length';
import { evaluateAngleDegrees } from './zoom-value';
import { computedBackgroundColor } from './computed-values-background';
import { find } from './properties';
import type { StyleItem } from './computed-values-types';
import { predefinedCounterStyleName } from './counter-rules';

export interface CvToken {
  kind: 'string' | 'ident' | 'function' | 'comma' | 'slash' | 'delim';
  raw: string;
  name: string;
  inner: string;
}

var GRADIENT_NAMES: Record<string, boolean> = {
  'linear-gradient': true,
  'repeating-linear-gradient': true,
  'radial-gradient': true,
  'repeating-radial-gradient': true,
  'conic-gradient': true,
  'repeating-conic-gradient': true,
};

var QUOTE_KEYWORDS: Record<string, boolean> = {
  'open-quote': true,
  'close-quote': true,
  'no-open-quote': true,
  'no-close-quote': true,
};

var SYMBOLS_TYPES: Record<string, boolean> = {
  cyclic: true,
  numeric: true,
  alphabetic: true,
  symbolic: true,
  fixed: true,
};

function isWhitespace(ch: string): boolean {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f';
}

function isIdentStart(ch: string): boolean {
  return /[A-Za-z_-]/.test(ch) || ch.charCodeAt(0) >= 0x80 || ch === '\\';
}

function isIdentChar(ch: string): boolean {
  return /[A-Za-z0-9_-]/.test(ch) || ch.charCodeAt(0) >= 0x80;
}

// Consumes one CSS escape starting at the backslash and returns the index
// after it. Hex escapes take up to six digits and one trailing space.
function skipEscape(text: string, index: number): number {
  var next = index + 1;
  if (next >= text.length) return next;
  if (/[0-9a-fA-F]/.test(text.charAt(next))) {
    var count = 0;
    while (next < text.length && count < 6 && /[0-9a-fA-F]/.test(text.charAt(next))) {
      next++;
      count++;
    }
    if (next < text.length && isWhitespace(text.charAt(next))) next++;
    return next;
  }
  return next + 1;
}

// Splits a property value into top-level component tokens. Strings and
// functions stay one token, and an unclosed function closes at end of text.
export function scanTokens(text: string): CvToken[] | null {
  var tokens: CvToken[] = [];
  var index = 0;
  while (index < text.length) {
    var ch = text.charAt(index);
    if (isWhitespace(ch)) {
      index++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      var quote = ch;
      var stringStart = index;
      index++;
      var closedString = false;
      while (index < text.length) {
        var sc = text.charAt(index);
        if (sc === '\\') {
          index = skipEscape(text, index);
          continue;
        }
        if (sc === quote) {
          index++;
          closedString = true;
          break;
        }
        if (sc === '\n' || sc === '\r' || sc === '\f') return null;
        index++;
      }
      if (!closedString) return null;
      tokens.push({
        kind: 'string',
        raw: text.slice(stringStart, index),
        name: '',
        inner: '',
      });
      continue;
    }
    if (ch === ',') {
      tokens.push({ kind: 'comma', raw: ',', name: '', inner: '' });
      index++;
      continue;
    }
    if (ch === '/') {
      tokens.push({ kind: 'slash', raw: '/', name: '', inner: '' });
      index++;
      continue;
    }
    var startsIdent = isIdentStart(ch);
    if (startsIdent && ch === '-' && /[0-9.]/.test(text.charAt(index + 1))) {
      startsIdent = false;
    }
    if (startsIdent) {
      var identStart = index;
      if (ch === '\\') index = skipEscape(text, index);
      else index++;
      while (index < text.length) {
        var ic = text.charAt(index);
        if (ic === '\\') {
          index = skipEscape(text, index);
          continue;
        }
        if (!isIdentChar(ic)) break;
        index++;
      }
      if (index < text.length && text.charAt(index) === '(') {
        var name = text.slice(identStart, index).toLowerCase();
        var innerStart = index + 1;
        index++;
        var depth = 1;
        while (index < text.length && depth > 0) {
          var fc = text.charAt(index);
          if (fc === '"' || fc === "'") {
            var fq = fc;
            index++;
            while (index < text.length) {
              var qc = text.charAt(index);
              if (qc === '\\') {
                index = skipEscape(text, index);
                continue;
              }
              if (qc === fq) {
                index++;
                break;
              }
              index++;
            }
            continue;
          }
          if (fc === '\\') {
            index = skipEscape(text, index);
            continue;
          }
          if (fc === '(') depth++;
          else if (fc === ')') depth--;
          if (depth === 0) {
            index++;
            break;
          }
          index++;
        }
        var innerEnd = depth === 0 ? index - 1 : text.length;
        tokens.push({
          kind: 'function',
          raw: text.slice(identStart, index),
          name: name,
          inner: text.slice(innerStart, innerEnd),
        });
        continue;
      }
      tokens.push({
        kind: 'ident',
        raw: text.slice(identStart, index),
        name: text.slice(identStart, index).toLowerCase(),
        inner: '',
      });
      continue;
    }
    var delimStart = index;
    while (index < text.length) {
      var dc = text.charAt(index);
      if (
        isWhitespace(dc) ||
        dc === ',' ||
        dc === '/' ||
        dc === '"' ||
        dc === "'" ||
        dc === '(' ||
        dc === ')'
      ) {
        break;
      }
      index++;
    }
    if (index === delimStart) return null;
    tokens.push({
      kind: 'delim',
      raw: text.slice(delimStart, index),
      name: text.slice(delimStart, index).toLowerCase(),
      inner: '',
    });
  }
  return tokens;
}

// Splits the top-level comma arguments of a function body.
export function splitArgs(inner: string): string[] | null {
  var args: string[] = [];
  var start = 0;
  var index = 0;
  var depth = 0;
  while (index < inner.length) {
    var ch = inner.charAt(index);
    if (ch === '"' || ch === "'") {
      var q = ch;
      index++;
      while (index < inner.length) {
        var qc = inner.charAt(index);
        if (qc === '\\') {
          index = skipEscape(inner, index);
          continue;
        }
        if (qc === q) break;
        index++;
      }
      index++;
      continue;
    }
    if (ch === '\\') {
      index = skipEscape(inner, index);
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (ch === ',' && depth === 0) {
      var part = inner.slice(start, index).trim();
      if (part === '') return null;
      args.push(part);
      start = index + 1;
    }
    index++;
  }
  var last = inner.slice(start).trim();
  if (last === '') return null;
  args.push(last);
  return args;
}

function joinArgs(args: string[]): string {
  return args.join(', ');
}

export function serializeSymbols(inner: string): string | null {
  var tokens = scanTokens(inner);
  if (tokens === null || tokens.length === 0) return null;
  var type = 'symbolic';
  var start = 0;
  if (tokens[0]!.kind === 'ident') {
    var keyword = tokens[0]!.name;
    if (SYMBOLS_TYPES[keyword] !== true) return null;
    type = keyword;
    start = 1;
  }
  var symbols: string[] = [];
  for (var index = start; index < tokens.length; index++) {
    var token = tokens[index]!;
    if (token.kind !== 'string') return null;
    symbols.push(token.raw);
  }
  if (symbols.length === 0) return null;
  if ((type === 'numeric' || type === 'alphabetic') && symbols.length < 2) return null;
  if (type === 'symbolic') return 'symbols(' + symbols.join(' ') + ')';
  return 'symbols(' + type + ' ' + symbols.join(' ') + ')';
}

function parseCounterStyle(raw: string): string | null | undefined {
  var tokens = scanTokens(raw);
  if (tokens === null || tokens.length !== 1) return null;
  var token = tokens[0]!;
  if (token.kind === 'ident') {
    var lower = token.raw.toLowerCase();
    if (WIDE_KEYWORDS[lower] === true) return null;
    if (lower === 'none' || lower === 'default') return null;
    if (lower === 'decimal') return undefined;
    var predefined = predefinedCounterStyleName(lower);
    if (predefined !== null) return predefined;
    return token.raw;
  }
  if (token.kind === 'function' && token.name === 'symbols') {
    return serializeSymbols(token.inner);
  }
  return null;
}

function parseCounter(inner: string): string | null {
  var args = splitArgs(inner);
  if (args === null || args.length < 1 || args.length > 2) return null;
  var nameTokens = scanTokens(args[0]!);
  if (nameTokens === null || nameTokens.length !== 1) return null;
  var nameToken = nameTokens[0]!;
  if (nameToken.kind !== 'ident') return null;
  if (WIDE_KEYWORDS[nameToken.name] === true) return null;
  if (args.length === 1) return 'counter(' + nameToken.raw + ')';
  var style = parseCounterStyle(args[1]!);
  if (style === null) return null;
  if (style === undefined) return 'counter(' + nameToken.raw + ')';
  return 'counter(' + nameToken.raw + ', ' + style + ')';
}

function parseCounters(inner: string): string | null {
  var args = splitArgs(inner);
  if (args === null || args.length < 2 || args.length > 3) return null;
  var nameTokens = scanTokens(args[0]!);
  if (nameTokens === null || nameTokens.length !== 1) return null;
  var nameToken = nameTokens[0]!;
  if (nameToken.kind !== 'ident' || WIDE_KEYWORDS[nameToken.name] === true) return null;
  var sepTokens = scanTokens(args[1]!);
  if (sepTokens === null || sepTokens.length !== 1) return null;
  var sepToken = sepTokens[0]!;
  if (sepToken.kind !== 'string') return null;
  if (args.length === 2) return 'counters(' + nameToken.raw + ', ' + sepToken.raw + ')';
  var style = parseCounterStyle(args[2]!);
  if (style === null) return null;
  if (style === undefined) return 'counters(' + nameToken.raw + ', ' + sepToken.raw + ')';
  return 'counters(' + nameToken.raw + ', ' + sepToken.raw + ', ' + style + ')';
}

// Accepts an `attr()` item when it carries an argument. An empty `attr()` is
// invalid in a content list.
function parseAttr(inner: string): string | null {
  var trimmed = inner.trim();
  if (trimmed === '') return null;
  var match = /^[A-Za-z_-][A-Za-z0-9_-]*/.exec(trimmed);
  if (match === null) return null;
  return 'attr(' + trimmed + ')';
}

function isGradientToken(token: CvToken): boolean {
  return token.kind === 'function' && GRADIENT_NAMES[token.name] === true;
}

function parseContentItems(tokens: CvToken[], alt: boolean): string[] | null {
  var items: string[] = [];
  for (var index = 0; index < tokens.length; index++) {
    var token = tokens[index]!;
    if (token.kind === 'string') {
      items.push(token.raw);
      continue;
    }
    if (token.kind === 'ident') {
      if (alt || QUOTE_KEYWORDS[token.name] !== true) return null;
      items.push(token.name);
      continue;
    }
    if (token.kind !== 'function') return null;
    if (token.name === 'counter') {
      var counter = parseCounter(token.inner);
      if (counter === null) return null;
      items.push(counter);
      continue;
    }
    if (token.name === 'counters') {
      var counters = parseCounters(token.inner);
      if (counters === null) return null;
      items.push(counters);
      continue;
    }
    if (token.name === 'attr') {
      var attr = parseAttr(token.inner);
      if (attr === null) return null;
      items.push(attr);
      continue;
    }
    if (alt) return null;
    if (token.name === 'url') {
      var urlInner = token.inner.trim();
      if (urlInner === '') return null;
      items.push('url(' + urlInner + ')');
      continue;
    }
    if (isGradientToken(token)) {
      var gradientInner = token.inner.trim();
      if (gradientInner === '') return null;
      items.push(token.name + '(' + gradientInner + ')');
      continue;
    }
    return null;
  }
  return items.length === 0 ? null : items;
}

// Parses one token list into canonical items, with an optional `/ alt` tail.
function serializeContentValue(text: string): string | null {
  var tokens = scanTokens(text);
  if (tokens === null || tokens.length === 0) return null;
  var slashIndex = -1;
  for (var index = 0; index < tokens.length; index++) {
    if (tokens[index]!.kind === 'slash') {
      if (slashIndex !== -1) return null;
      slashIndex = index;
    }
  }
  var mainTokens = slashIndex === -1 ? tokens : tokens.slice(0, slashIndex);
  var altTokens = slashIndex === -1 ? null : tokens.slice(slashIndex + 1);
  var main = parseContentItems(mainTokens, false);
  if (main === null) return null;
  if (altTokens === null) return main.join(' ');
  var alt = parseContentItems(altTokens, true);
  if (alt === null) return null;
  return main.join(' ') + ' / ' + alt.join(' ');
}

export function checkContent(text: string): string | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (/var\(/i.test(text)) return text;
  if (/env\(/i.test(text)) {
    if (!envSyntaxValid(text)) return null;
    return text;
  }
  if (lower === 'normal' || lower === 'none') return lower;
  return serializeContentValue(text);
}

export function checkQuotes(text: string): string | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (/var\(/i.test(text)) return text;
  if (/env\(/i.test(text)) {
    if (!envSyntaxValid(text)) return null;
    return text;
  }
  if (lower === 'none' || lower === 'auto' || lower === 'match-parent') return lower;
  var tokens = scanTokens(text);
  if (tokens === null || tokens.length === 0 || tokens.length % 2 !== 0) return null;
  var strings: string[] = [];
  for (var index = 0; index < tokens.length; index++) {
    if (tokens[index]!.kind !== 'string') return null;
    strings.push(tokens[index]!.raw);
  }
  return strings.join(' ');
}

export function checkBookmarkLevel(text: string): string | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (/var\(/i.test(text)) return text;
  if (/env\(/i.test(text)) {
    if (!envSyntaxValid(text)) return null;
    return text;
  }
  if (lower === 'none') return 'none';
  if (!/^\d+$/.test(lower)) return null;
  var value = parseInt(lower, 10);
  if (!isFinite(value) || value < 1) return null;
  return String(value);
}

export function checkBookmarkState(text: string): string | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (/var\(/i.test(text)) return text;
  if (/env\(/i.test(text)) {
    if (!envSyntaxValid(text)) return null;
    return text;
  }
  if (lower === 'open' || lower === 'closed') return lower;
  return null;
}

// ---------------------------------------------------------------------------
// Computed value serialization of gradient functions in `content`.

interface GradientCtx {
  fontSize?: number;
  rootFontSize?: number;
  lineHeight?: number;
  rootLineHeight?: number;
  viewport?: { width: number; height: number };
}

function formatAngleNumber(value: number): string {
  if (!isFinite(value)) return '0';
  var rounded = Number(value.toPrecision(6));
  if (Object.is(rounded, -0)) rounded = 0;
  return String(rounded);
}

function normalizeAngle(raw: string, ctx: GradientCtx): string {
  var text = raw.trim();
  var numeric = numericToken(text);
  var degrees: number | null = null;
  if (numeric !== null) {
    var value = Number(numeric[1]);
    var unit = numeric[2]!.toLowerCase();
    if (unit === 'deg') degrees = value;
    else if (unit === 'rad') degrees = (value * 180) / Math.PI;
    else if (unit === 'grad') degrees = value * 0.9;
    else if (unit === 'turn') degrees = value * 360;
    else if (unit === '' && value === 0) degrees = 0;
  } else {
    if (mathValueKind(text) !== 'angle') return text;
    degrees = evaluateAngleDegrees(text, ctx);
  }
  if (degrees === null) return text;
  return formatAngleNumber(degrees) + 'deg';
}

function normalizeLengthPercent(raw: string, ctx: GradientCtx): string {
  var text = raw.trim();
  var numeric = numericToken(text);
  if (numeric !== null) {
    var value = Number(numeric[1]);
    var unit = numeric[2]!.toLowerCase();
    if (unit === '%') return fmtNum(value) + '%';
    if (unit === '') return value === 0 ? '0px' : fmtNum(value);
    var factor = lengthFactor(unit, ctx);
    if (factor !== null) return fmtNum(value * factor) + 'px';
    return fmtNum(value) + unit;
  }
  if (text.indexOf('(') !== -1) {
    var computed = computedMathValue(text, ctx);
    if (computed !== null) return computed;
    return text;
  }
  return text.toLowerCase();
}

function normalizeRadialSize(raw: string, ctx: GradientCtx): string {
  var normalized = normalizeLengthPercent(raw, ctx);
  var numeric = numericToken(normalized);
  if (numeric !== null && Number(numeric[1]) < 0) {
    var unit = numeric[2]!.toLowerCase();
    return '0' + (unit === '' ? 'px' : unit);
  }
  return normalized;
}

function normalizeConicPosition(raw: string, ctx: GradientCtx): string {
  var text = raw.trim();
  var numeric = numericToken(text);
  if (numeric !== null) {
    var unit = numeric[2]!.toLowerCase();
    if (unit === '%') return fmtNum(Number(numeric[1])) + '%';
    if (unit === 'deg' || unit === 'rad' || unit === 'grad' || unit === 'turn') {
      return normalizeAngle(text, ctx);
    }
    return text;
  }
  if (text.indexOf('(') !== -1) {
    if (mathValueKind(text) === 'angle') return normalizeAngle(text, ctx);
    var computed = computedMathValue(text, ctx);
    if (computed !== null) return computed;
  }
  return text.toLowerCase();
}

function normalizeColor(raw: string): string | null {
  return computedBackgroundColor(raw);
}

function normalizeStops(args: string[], conic: boolean, ctx: GradientCtx): string[] | null {
  var stops: string[] = [];
  for (var index = 0; index < args.length; index++) {
    var tokens = scanTokens(args[index]!);
    if (tokens === null || tokens.length === 0) return null;
    var colorPart: string | null = null;
    var positionParts: string[] = [];
    for (var t = 0; t < tokens.length; t++) {
      var token = tokens[t]!;
      if (token.kind === 'comma' || token.kind === 'slash' || token.kind === 'string') return null;
      var color = normalizeColor(token.raw);
      if (color !== null && (token.kind !== 'function' || !GRADIENT_NAMES[token.name])) {
        if (colorPart !== null) return null;
        colorPart = color;
        continue;
      }
      if (token.kind === 'ident') {
        positionParts.push(
          conic ? normalizeConicPosition(token.raw, ctx) : normalizeLengthPercent(token.raw, ctx),
        );
        continue;
      }
      if (token.kind === 'function' || token.kind === 'delim') {
        positionParts.push(
          conic ? normalizeConicPosition(token.raw, ctx) : normalizeLengthPercent(token.raw, ctx),
        );
        continue;
      }
      return null;
    }
    if (colorPart === null && positionParts.length === 0) return null;
    if (colorPart !== null) {
      if (positionParts.length > 2) return null;
      if (positionParts.length === 2) {
        stops.push(colorPart + ' ' + positionParts[0]);
        stops.push(colorPart + ' ' + positionParts[1]);
      } else if (positionParts.length === 1) {
        stops.push(colorPart + ' ' + positionParts[0]);
      } else {
        stops.push(colorPart);
      }
    } else {
      if (positionParts.length > 2) return null;
      stops.push(positionParts.join(' '));
    }
  }
  return stops;
}

function isColorToken(token: CvToken): boolean {
  if (token.kind === 'string' || token.kind === 'comma' || token.kind === 'slash') return false;
  var color = normalizeColor(token.raw);
  if (color === null) return false;
  if (token.kind === 'function') {
    return (
      token.name === 'rgb' ||
      token.name === 'rgba' ||
      token.name === 'hsl' ||
      token.name === 'hsla' ||
      token.name === 'hwb' ||
      token.name === 'lab' ||
      token.name === 'lch' ||
      token.name === 'oklab' ||
      token.name === 'oklch' ||
      token.name === 'color' ||
      token.name === 'color-mix' ||
      token.name === 'light-dark'
    );
  }
  return true;
}

function normalizeLinearDirection(tokens: CvToken[]): string | null {
  var horizontal = '';
  var vertical = '';
  for (var index = 0; index < tokens.length; index++) {
    var token = tokens[index]!;
    if (token.kind !== 'ident') return null;
    if (token.name === 'left' || token.name === 'right') {
      if (horizontal !== '') return null;
      horizontal = token.name;
    } else if (token.name === 'top' || token.name === 'bottom') {
      if (vertical !== '') return null;
      vertical = token.name;
    } else {
      return null;
    }
  }
  if (horizontal === '' && vertical === '') return null;
  if (horizontal !== '' && vertical !== '') return 'to ' + horizontal + ' ' + vertical;
  return 'to ' + (horizontal !== '' ? horizontal : vertical);
}

function normalizePosition(tokens: CvToken[], ctx: GradientCtx): string {
  var parts: string[] = [];
  for (var index = 0; index < tokens.length; index++) {
    var token = tokens[index]!;
    if (token.kind === 'ident') parts.push(token.name);
    else if (token.kind === 'function' || token.kind === 'delim') {
      parts.push(normalizeLengthPercent(token.raw, ctx));
    } else {
      parts.push(token.raw);
    }
  }
  return parts.join(' ');
}

function isDefaultPosition(value: string): boolean {
  var parts = value.split(' ');
  if (parts.length === 1) return parts[0] === 'center' || parts[0] === '50%';
  if (parts.length === 2) {
    var first = parts[0] === 'center' || parts[0] === '50%';
    var second = parts[1] === 'center' || parts[1] === '50%';
    return first && second;
  }
  return false;
}

function normalizeLinearHead(tokens: CvToken[], ctx: GradientCtx): string | null | undefined {
  if (tokens.length === 0) return undefined;
  if (tokens[0]!.kind === 'ident' && tokens[0]!.name === 'to') {
    var sides = normalizeLinearDirection(tokens.slice(1));
    return sides === null ? null : sides;
  }
  if (tokens.length === 1) {
    var single = tokens[0]!;
    if (single.kind === 'delim') {
      var numeric = numericToken(single.raw);
      if (numeric !== null && /^(?:deg|rad|grad|turn)$/i.test(numeric[2]!)) {
        return normalizeAngle(single.raw, ctx);
      }
      return undefined;
    }
    if (single.kind === 'function' && mathValueKind(single.raw) === 'angle') {
      return normalizeAngle(single.raw, ctx);
    }
  }
  return undefined;
}

function normalizeRadialHead(tokens: CvToken[], ctx: GradientCtx): string | null | undefined {
  var hasHead = false;
  for (var index = 0; index < tokens.length; index++) {
    var token = tokens[index]!;
    if (token.kind !== 'ident') continue;
    var name = token.name;
    if (
      name === 'at' ||
      name === 'circle' ||
      name === 'ellipse' ||
      name === 'closest-side' ||
      name === 'closest-corner' ||
      name === 'farthest-side' ||
      name === 'farthest-corner'
    ) {
      hasHead = true;
      break;
    }
  }
  if (!hasHead) {
    if (tokens.length > 0 && isColorToken(tokens[0]!)) return undefined;
    var allSizes = tokens.length > 0 && tokens.length <= 2;
    for (var s = 0; s < tokens.length && allSizes; s++) {
      var sizeToken = tokens[s]!;
      if (sizeToken.kind === 'function') continue;
      if (sizeToken.kind === 'delim' && numericToken(sizeToken.raw) !== null) continue;
      allSizes = false;
    }
    if (!allSizes) return undefined;
    hasHead = true;
  }
  var atIndex = -1;
  for (var a = 0; a < tokens.length; a++) {
    if (tokens[a]!.kind === 'ident' && tokens[a]!.name === 'at') {
      atIndex = a;
      break;
    }
  }
  var before = atIndex === -1 ? tokens : tokens.slice(0, atIndex);
  var after = atIndex === -1 ? [] : tokens.slice(atIndex + 1);
  var shape = '';
  var extent = '';
  var sizes: string[] = [];
  for (var b = 0; b < before.length; b++) {
    var part = before[b]!;
    if (part.kind === 'ident') {
      if (part.name === 'circle' || part.name === 'ellipse') shape = part.name;
      else if (
        part.name === 'closest-side' ||
        part.name === 'closest-corner' ||
        part.name === 'farthest-side' ||
        part.name === 'farthest-corner'
      ) {
        extent = part.name;
      } else {
        return null;
      }
    } else if (part.kind === 'function' || part.kind === 'delim') {
      sizes.push(normalizeRadialSize(part.raw, ctx));
    } else {
      return null;
    }
  }
  var headParts: string[] = [];
  if (shape === 'circle' && sizes.length === 0) headParts.push('circle');
  if (extent !== '' && extent !== 'farthest-corner') headParts.push(extent);
  if (sizes.length > 0) headParts.push(sizes.join(' '));
  if (after.length > 0) {
    var position = normalizePosition(after, ctx);
    if (!isDefaultPosition(position)) headParts.push('at ' + position);
  }
  return headParts.join(' ');
}

function normalizeConicHead(tokens: CvToken[], ctx: GradientCtx): string | null | undefined {
  var hasHead = false;
  for (var index = 0; index < tokens.length; index++) {
    var token = tokens[index]!;
    if (token.kind === 'ident' && (token.name === 'from' || token.name === 'at')) {
      hasHead = true;
      break;
    }
  }
  if (!hasHead) return undefined;
  var parts: string[] = [];
  var i = 0;
  while (i < tokens.length) {
    var token = tokens[i]!;
    if (token.kind === 'ident' && token.name === 'from') {
      if (i + 1 >= tokens.length) return null;
      var next = tokens[i + 1]!;
      if (next.kind === 'comma' || next.kind === 'slash' || next.kind === 'string') return null;
      var angle = normalizeAngle(next.raw, ctx);
      if (angle !== '0deg') parts.push('from ' + angle);
      i += 2;
      continue;
    }
    if (token.kind === 'ident' && token.name === 'at') {
      var after = tokens.slice(i + 1);
      if (after.length === 0) return null;
      var position = normalizePosition(after, ctx);
      if (!isDefaultPosition(position)) parts.push('at ' + position);
      break;
    }
    return null;
  }
  return parts.join(' ');
}

function computeGradient(token: CvToken, ctx: GradientCtx): string | null {
  var args = splitArgs(token.inner);
  if (args === null || args.length === 0) return null;
  var name = token.name;
  var conic = name.indexOf('conic-gradient') !== -1;
  var radial = name.indexOf('radial-gradient') !== -1;
  var linear = name.indexOf('linear-gradient') !== -1;
  var outArgs: string[] = [];
  var stopStart = 0;
  if (linear || radial || conic) {
    var headTokens = scanTokens(args[0]!);
    if (headTokens === null) return null;
    var head: string | null | undefined = undefined;
    if (linear) head = normalizeLinearHead(headTokens, ctx);
    else if (radial) head = normalizeRadialHead(headTokens, ctx);
    else head = normalizeConicHead(headTokens, ctx);
    if (head === null) return null;
    if (head !== undefined) {
      if (head !== '') outArgs.push(head);
      stopStart = 1;
    }
  }
  if (stopStart >= args.length) return null;
  var stops = normalizeStops(args.slice(stopStart), conic, ctx);
  if (stops === null) return null;
  outArgs = outArgs.concat(stops);
  return name + '(' + joinArgs(outArgs) + ')';
}

function finalizeContentValue(value: string, ctx: GradientCtx): string {
  if (!/gradient\(/i.test(value)) return value;
  var tokens = scanTokens(value);
  if (tokens === null) return value;
  var parts: string[] = [];
  for (var index = 0; index < tokens.length; index++) {
    var token = tokens[index]!;
    if (isGradientToken(token)) {
      var computed = computeGradient(token, ctx);
      parts.push(computed === null ? token.raw : computed);
      continue;
    }
    parts.push(token.raw);
  }
  return parts.join(' ');
}

export function finalizeContentValues(items: StyleItem[], ctx: GradientCtx): void {
  var position = find(items, 'content');
  if (position === -1) return;
  items[position]!.value = finalizeContentValue(String(items[position]!.value), ctx);
}

export function computedContentFromRaw(raw: string, ctx: GradientCtx): string {
  return finalizeContentValue(raw, ctx);
}
