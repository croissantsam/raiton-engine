// Parsing of the @font-face and @font-palette-values descriptors.

import { balanced } from './declaration-grammars';
import { numericToken, fmtNum } from './normalize-length';
import { normalizeColor } from './normalize-color';
import { prepareFontProperty, prepareFontFamily, decodeCssIdentifier } from './font-props';
import type { StyleItem } from './computed-values-types';

function splitDescriptorList(source: string): string[] {
  var parts: string[] = [];
  var start = 0;
  var index = 0;
  var parens = 0;
  var brackets = 0;
  var braces = 0;
  var quote = '';
  var fresh = true;
  while (index < source.length) {
    var ch = source.charAt(index);
    if (quote !== '') {
      if (ch === '\\') {
        index += 2;
        continue;
      }
      if (ch === quote) quote = '';
      index++;
      continue;
    }
    if (source.slice(index, index + 2) === '/*') {
      var close = source.indexOf('*/', index + 2);
      index = close === -1 ? source.length : close + 2;
      continue;
    }
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f') {
      index++;
      continue;
    }
    // An at-rule inside a descriptor list is skipped up to its `;` or the end
    // of its block; the descriptors after it still parse.
    if (fresh && ch === '@') {
      index++;
      var atParens = 0;
      var atBrackets = 0;
      var atBraces = 0;
      var atQuote = '';
      while (index < source.length) {
        var atChar = source.charAt(index);
        if (atQuote !== '') {
          if (atChar === '\\') {
            index += 2;
            continue;
          }
          if (atChar === atQuote) atQuote = '';
          index++;
          continue;
        }
        if (source.slice(index, index + 2) === '/*') {
          var atClose = source.indexOf('*/', index + 2);
          index = atClose === -1 ? source.length : atClose + 2;
          continue;
        }
        if (atChar === '"' || atChar === "'") {
          atQuote = atChar;
          index++;
          continue;
        }
        if (atChar === '(') atParens++;
        else if (atChar === ')') atParens = Math.max(0, atParens - 1);
        else if (atChar === '[') atBrackets++;
        else if (atChar === ']') atBrackets = Math.max(0, atBrackets - 1);
        else if (atChar === '{') atBraces++;
        else if (atChar === '}') {
          if (atBraces > 0) atBraces--;
          index++;
          if (atBraces === 0 && atParens === 0 && atBrackets === 0) break;
          continue;
        } else if (atChar === ';' && atParens === 0 && atBrackets === 0 && atBraces === 0) {
          index++;
          break;
        }
        index++;
      }
      start = index;
      fresh = true;
      continue;
    }
    fresh = false;
    if (ch === '"' || ch === "'") {
      quote = ch;
      index++;
      continue;
    }
    if (ch === '\\') {
      index += 2;
      continue;
    }
    if (ch === '(') parens++;
    else if (ch === ')') parens = Math.max(0, parens - 1);
    else if (ch === '[') brackets++;
    else if (ch === ']') brackets = Math.max(0, brackets - 1);
    else if (ch === '{') braces++;
    else if (ch === '}') braces = Math.max(0, braces - 1);
    if (ch === ';' && parens === 0 && brackets === 0 && braces === 0) {
      parts.push(source.slice(start, index));
      start = index + 1;
      fresh = true;
    }
    index++;
  }
  parts.push(source.slice(start));
  return parts;
}

function topLevelColon(part: string): number {
  var parens = 0;
  var quote = '';
  for (var i = 0; i < part.length; i++) {
    var ch = part.charAt(i);
    if (quote !== '') {
      if (ch === '\\') i++;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '(') parens++;
    else if (ch === ')') parens = Math.max(0, parens - 1);
    else if (ch === ':' && parens === 0) return i;
  }
  return -1;
}

function stripComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, ' ').trim();
}

function scanTokens(text: string): Array<{ text: string; start: number; end: number }> {
  var tokens: Array<{ text: string; start: number; end: number }> = [];
  var start = -1;
  var depth = 0;
  var quote = '';
  for (var i = 0; i < text.length; i++) {
    var ch = text.charAt(i);
    if (quote !== '') {
      if (ch === '\\') i++;
      else if (ch === quote) quote = '';
      if (start === -1) start = i;
      continue;
    }
    if (ch === '"' || ch === "'") {
      if (start === -1) start = i;
      quote = ch;
      continue;
    }
    if (ch === '(') {
      depth++;
      if (start === -1) start = i;
      continue;
    }
    if (ch === ')') {
      if (depth > 0) depth--;
      continue;
    }
    if (/\s/.test(ch) && depth === 0) {
      if (start !== -1) {
        tokens.push({ text: text.slice(start, i), start: start, end: i });
        start = -1;
      }
      continue;
    }
    if (start === -1) start = i;
  }
  if (start !== -1) tokens.push({ text: text.slice(start), start: start, end: text.length });
  return tokens;
}

function decodeQuoted(token: string): string | null {
  if (token.length < 2) return null;
  var quote = token.charAt(0);
  if (quote !== '"' && quote !== "'") return null;
  if (token.charAt(token.length - 1) !== quote) return null;
  var body = token.slice(1, -1);
  var out = '';
  for (var i = 0; i < body.length; i++) {
    var ch = body.charAt(i);
    if (ch === '\\') {
      i++;
      if (i >= body.length) return null;
      var next = body.charAt(i);
      if (/[0-9a-fA-F]/.test(next)) {
        var hex = next;
        while (hex.length < 6 && i + 1 < body.length && /[0-9a-fA-F]/.test(body.charAt(i + 1))) {
          i++;
          hex += body.charAt(i);
        }
        if (i + 1 < body.length && /[ \t\n\r\f]/.test(body.charAt(i + 1))) i++;
        var code = parseInt(hex, 16);
        out += code === 0 || code > 0x10ffff ? '\ufffd' : String.fromCodePoint(code);
      } else out += next;
      continue;
    }
    if (ch === quote) return null;
    out += ch;
  }
  return out;
}

function isIdent(token: string): boolean {
  return /^(?:--|-?[A-Za-z_])[A-Za-z0-9_-]*$/.test(token);
}

function matchingParen(text: string, open: number): number {
  var depth = 0;
  var quote = '';
  for (var i = open; i < text.length; i++) {
    var ch = text.charAt(i);
    if (quote !== '') {
      if (ch === '\\') i++;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function splitCommas(text: string): string[] | null {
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
        continue;
      }
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    if (ch === ',' && depth === 0) {
      parts.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  if (depth !== 0 || quote !== '') return null;
  if (current.trim() !== '' || parts.length > 0) parts.push(current.trim());
  return parts;
}

var RESERVED_LOCAL: Record<string, boolean> = {
  initial: true,
  inherit: true,
  unset: true,
  revert: true,
  'revert-layer': true,
  default: true,
};

function parseLocalComponent(text: string): string | null {
  var open = text.indexOf('(');
  if (open === -1 || text.slice(0, open).toLowerCase() !== 'local') return null;
  var close = matchingParen(text, open);
  if (close === -1 || close !== text.length - 1) return null;
  var inner = text.slice(open + 1, close).trim();
  if (inner === '') return null;
  if (inner.charAt(0) === '"' || inner.charAt(0) === "'") {
    var decoded = decodeQuoted(inner);
    if (decoded === null) return null;
    return text.slice(0, close + 1);
  }
  var tokens = inner.split(/\s+/);
  if (tokens.length === 0) return null;
  for (var i = 0; i < tokens.length; i++) {
    if (!isIdent(tokens[i]!)) return null;
  }
  if (tokens.length === 1 && RESERVED_LOCAL[tokens[0]!.toLowerCase()] === true) return null;
  return 'local(' + tokens.join(' ') + ')';
}

var FORMAT_KEYWORDS: Record<string, boolean> = {
  collection: true,
  'embedded-opentype': true,
  opentype: true,
  svg: true,
  truetype: true,
  woff: true,
  woff2: true,
};

var TECH_KEYWORDS: Record<string, boolean> = {
  'features-opentype': true,
  'features-aat': true,
  'features-graphite': true,
  'color-colrv0': true,
  'color-colrv1': true,
  'color-sbix': true,
  'color-cbdt': true,
  'color-svg': true,
  variations: true,
  palettes: true,
  'variations-avarv2': true,
  incremental: true,
};

function parseFormatFunction(text: string): string | null {
  var open = text.indexOf('(');
  if (open === -1 || text.slice(0, open).toLowerCase() !== 'format') return null;
  var close = matchingParen(text, open);
  if (close !== text.length - 1) return null;
  var inner = text.slice(open + 1, close).trim();
  if (inner === '') return null;
  if (inner.charAt(0) === '"' || inner.charAt(0) === "'") {
    var decoded = decodeQuoted(inner);
    if (decoded === null) return null;
    return 'format(' + inner + ')';
  }
  var lower = inner.toLowerCase();
  if (FORMAT_KEYWORDS[lower] !== true) return null;
  return 'format(' + lower + ')';
}

function parseTechFunction(text: string): string | null {
  var open = text.indexOf('(');
  if (open === -1 || text.slice(0, open).toLowerCase() !== 'tech') return null;
  var close = matchingParen(text, open);
  if (close !== text.length - 1) return null;
  var inner = text.slice(open + 1, close).trim();
  if (inner === '') return null;
  var parts = splitCommas(inner);
  if (parts === null || parts.length === 0) return null;
  var out: string[] = [];
  for (var i = 0; i < parts.length; i++) {
    var keyword = parts[i]!.toLowerCase();
    if (!/^[a-z0-9-]+$/.test(keyword) || TECH_KEYWORDS[keyword] !== true) return null;
    out.push(keyword);
  }
  return 'tech(' + out.join(', ') + ')';
}

function parseUrlComponent(part: string): string | null {
  var trimmed = part.trim();
  if (trimmed.slice(0, 4).toLowerCase() !== 'url(') return null;
  var close = matchingParen(trimmed, 3);
  if (close === -1) return null;
  var inner = trimmed.slice(4, close).trim();
  if (inner === '') return null;
  if (inner.charAt(0) === '"' || inner.charAt(0) === "'") {
    if (decodeQuoted(inner) === null) return null;
  } else {
    if (/[\s"'(]/.test(inner)) return null;
    for (var i = 0; i < inner.length; i++) {
      if (inner.charCodeAt(i) < 0x20) return null;
    }
  }
  var urlPart = trimmed.slice(0, close + 1);
  var rest = trimmed.slice(close + 1).trim();
  var formatPart: string | null = null;
  var techPart: string | null = null;
  while (rest !== '') {
    var tokens = scanTokens(rest);
    if (tokens.length === 0) return null;
    var fn = tokens[0]!.text;
    if (/^format\(/i.test(fn)) {
      if (formatPart !== null || techPart !== null) return null;
      formatPart = parseFormatFunction(fn);
      if (formatPart === null) return null;
    } else if (/^tech\(/i.test(fn)) {
      if (techPart !== null) return null;
      techPart = parseTechFunction(fn);
      if (techPart === null) return null;
    } else return null;
    rest = rest.slice(tokens[0]!.end).trim();
  }
  var out = urlPart;
  if (formatPart !== null) out += ' ' + formatPart;
  if (techPart !== null) out += ' ' + techPart;
  return out;
}

function parseSrcComponent(part: string): string | null {
  var trimmed = part.trim();
  if (trimmed === '') return null;
  var lower = trimmed.toLowerCase();
  if (lower.indexOf('local(') === 0) return parseLocalComponent(trimmed);
  if (lower.indexOf('url(') === 0) return parseUrlComponent(trimmed);
  return null;
}

function parseSrcDescriptor(text: string): string | null {
  var parts = splitCommas(text);
  if (parts === null) return null;
  var valid: string[] = [];
  for (var i = 0; i < parts.length; i++) {
    if (parts[i] === '') continue;
    var parsed = parseSrcComponent(parts[i]!);
    if (parsed !== null) valid.push(parsed);
  }
  if (valid.length === 0) return null;
  return valid.join(', ');
}

function parseNonnegPercent(text: string): string | null {
  var match = numericToken(text.trim());
  if (match === null || match[2] !== '%') return null;
  var value = Number(match[1]);
  if (!isFinite(value) || value < 0) return null;
  return fmtNum(value) + '%';
}

var FACE_WIDTH_KEYWORDS: Record<string, boolean> = {
  normal: true,
  'ultra-condensed': true,
  'extra-condensed': true,
  condensed: true,
  'semi-condensed': true,
  'semi-expanded': true,
  expanded: true,
  'extra-expanded': true,
  'ultra-expanded': true,
};

function parseFaceWidthDescriptor(text: string): string | null {
  var trimmed = text.trim();
  var lower = trimmed.toLowerCase();
  if (lower === 'auto') return 'auto';
  if (FACE_WIDTH_KEYWORDS[lower] === true) return lower;
  var tokens = scanTokens(trimmed);
  if (tokens.length === 1) return parseNonnegPercent(tokens[0]!.text);
  if (tokens.length === 2) {
    var low = parseNonnegPercent(tokens[0]!.text);
    var high = parseNonnegPercent(tokens[1]!.text);
    if (low === null || high === null) return null;
    return low + ' ' + high;
  }
  return null;
}

function parseFaceDescriptor(name: string, text: string): { name: string; value: string } | null {
  if (name === 'src') {
    var src = parseSrcDescriptor(text);
    return src === null ? null : { name: name, value: src };
  }
  if (name === 'font-stretch' || name === 'font-width') {
    var width = parseFaceWidthDescriptor(text);
    return width === null ? null : { name: 'font-width', value: width };
  }
  if (name === 'font-feature-settings') {
    var feature = prepareFontProperty('font-feature-settings', text);
    return typeof feature === 'string' ? { name: name, value: feature } : null;
  }
  if (name === 'size-adjust') {
    var size = parseNonnegPercent(text);
    return size === null ? null : { name: name, value: size };
  }
  if (name === 'ascent-override' || name === 'descent-override' || name === 'line-gap-override') {
    var trimmed = text.trim();
    if (trimmed.toLowerCase() === 'normal') return { name: name, value: 'normal' };
    var metric = parseNonnegPercent(trimmed);
    return metric === null ? null : { name: name, value: metric };
  }
  if (name === 'font-family') {
    var family = prepareFontFamily(text, false);
    return family === null ? null : { name: name, value: family };
  }
  return null;
}

export function parseFontFaceBody(body: string): StyleItem[] {
  var items: StyleItem[] = [];
  var parts = splitDescriptorList(body);
  for (var i = 0; i < parts.length; i++) {
    var part = stripComments(parts[i]!);
    if (part === '') continue;
    var colon = topLevelColon(part);
    if (colon < 1) continue;
    var name = stripComments(part.slice(0, colon)).toLowerCase();
    if (!isIdent(name)) continue;
    var value = stripComments(part.slice(colon + 1));
    if (value === '') continue;
    var parsed = parseFaceDescriptor(name, value);
    if (parsed === null) continue;
    var replaced = false;
    for (var j = 0; j < items.length; j++) {
      if (items[j]!.name === parsed.name) {
        items[j]!.value = parsed.value;
        replaced = true;
        break;
      }
    }
    if (!replaced) items.push({ name: parsed.name, value: parsed.value, important: false });
  }
  return items;
}

function parsePaletteColor(raw: string): string | null {
  var trimmed = raw.trim();
  if (trimmed === '') return null;
  var lower = trimmed.toLowerCase();
  if (lower.indexOf('currentcolor') !== -1 || lower.indexOf('canvas') !== -1) return null;
  if (lower.indexOf('light-dark(') !== -1) return null;
  if (lower.indexOf('color-mix(') === 0) {
    if (!balanced(trimmed)) return null;
    return trimmed;
  }
  var normalized = normalizeColor(trimmed);
  if (normalized === null) return null;
  if (normalized.toLowerCase() === 'currentcolor') return null;
  return normalized;
}

function parseOverrideColors(text: string): string | null {
  var parts = splitCommas(text);
  if (parts === null || parts.length === 0) return null;
  var out: string[] = [];
  for (var i = 0; i < parts.length; i++) {
    var part = parts[i]!;
    if (part === '') return null;
    var tokens = scanTokens(part);
    if (tokens.length !== 2) return null;
    if (!/^\d+$/.test(tokens[0]!.text)) return null;
    var index = parseInt(tokens[0]!.text, 10);
    var color = parsePaletteColor(tokens[1]!.text);
    if (color === null) return null;
    out.push(String(index) + ' ' + color);
  }
  return out.join(', ');
}

function parsePaletteDescriptor(name: string, text: string): string | null {
  if (name === 'font-family') return prepareFontFamily(text, false, true);
  if (name === 'base-palette') {
    if (!/^\d+$/.test(text.trim())) return null;
    return String(parseInt(text.trim(), 10));
  }
  if (name === 'override-colors') return parseOverrideColors(text);
  return null;
}

export function parseFontPaletteBody(body: string): StyleItem[] {
  var items: StyleItem[] = [];
  var parts = splitDescriptorList(body);
  for (var i = 0; i < parts.length; i++) {
    var part = stripComments(parts[i]!);
    if (part === '') continue;
    var colon = topLevelColon(part);
    if (colon < 1) continue;
    var name = stripComments(part.slice(0, colon)).toLowerCase();
    if (name !== 'font-family' && name !== 'base-palette' && name !== 'override-colors') continue;
    var value = stripComments(part.slice(colon + 1));
    if (value === '') continue;
    var parsed = parsePaletteDescriptor(name, value);
    if (parsed === null) continue;
    var replaced = false;
    for (var j = 0; j < items.length; j++) {
      if (items[j]!.name === name) {
        items[j]!.value = parsed;
        replaced = true;
        break;
      }
    }
    if (!replaced) items.push({ name: name, value: parsed, important: false });
  }
  return items;
}

export function fontPaletteRuleName(prelude: string): string | null {
  var rest = prelude.replace(/^@font-palette-values\b/i, '').trim();
  if (rest === '') return null;
  var tokens = scanTokens(rest);
  if (tokens.length !== 1) return null;
  var token = tokens[0]!.text;
  if (token.slice(0, 2) !== '--') return null;
  if (/[\s]/.test(token)) return null;
  for (var i = 0; i < token.length; i++) {
    var ch = token.charAt(i);
    if (ch === '\\') {
      i++;
      continue;
    }
    if (!/[A-Za-z0-9_-]/.test(ch)) return null;
  }
  var decoded = decodeCssIdentifier(token);
  if (decoded.slice(0, 2) !== '--') return null;
  return decoded;
}
