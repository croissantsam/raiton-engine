// Parsing, shorthand expansion and computed values of the CSS Fonts
// properties.

import { splitValueTokens } from './env';
import { WIDE_KEYWORDS, balanced } from './declaration-grammars';
import { canonicalMathValue, mathValueKind } from './math-canonical';
import { fmtNum, normalizeLength, numericToken } from './normalize-length';
import type { StyleItem } from './computed-values-types';
import { evaluateAngleDegrees, evaluateMathNumberText } from './zoom-value';
import { parentComputedValue } from './computed-items-lookup';

function findItem(items: StyleItem[], name: string): number {
  for (var i = 0; i < items.length; i++) {
    if (items[i]!.name === name) return i;
  }
  return -1;
}

function wideLower(text: string): string | null {
  var lower = text.toLowerCase();
  return WIDE_KEYWORDS[lower] === true ? lower : null;
}

function hasVar(text: string): boolean {
  return /var\(|env\(|attr\(/i.test(text);
}

function decodeString(token: string): string | null {
  if (token.length < 2) return null;
  var quote = token.charAt(0);
  if (quote !== '"' && quote !== "'") return null;
  if (token.charAt(token.length - 1) !== quote) return null;
  var body = token.slice(1, -1);
  var out = '';
  for (var i = 0; i < body.length; i++) {
    var ch = body.charAt(i);
    if (ch === quote) return null;
    if (ch === '\n' || ch === '\r' || ch === '\f') return null;
    if (ch !== '\\') {
      out += ch;
      continue;
    }
    i++;
    if (i >= body.length) return null;
    var next = body.charAt(i);
    if (next === '\n' || next === '\f') continue;
    if (next === '\r') {
      if (i + 1 < body.length && body.charAt(i + 1) === '\n') i++;
      continue;
    }
    if (/[0-9a-fA-F]/.test(next)) {
      var hex = next;
      while (hex.length < 6 && i + 1 < body.length && /[0-9a-fA-F]/.test(body.charAt(i + 1))) {
        i++;
        hex += body.charAt(i);
      }
      if (i + 1 < body.length && /[ \t\n\r\f]/.test(body.charAt(i + 1))) i++;
      var code = parseInt(hex, 16);
      out += code === 0 || code > 0x10ffff ? '\ufffd' : String.fromCodePoint(code);
      continue;
    }
    out += next;
  }
  return out;
}

function encodeString(value: string): string {
  var out = '"';
  for (var i = 0; i < value.length; i++) {
    var ch = value.charAt(i);
    var code = value.charCodeAt(i);
    if (ch === '"' || ch === '\\') out += '\\' + ch;
    else if (code < 0x20 || code === 0x7f) out += '\\' + code.toString(16) + ' ';
    else out += ch;
  }
  return out + '"';
}

export function decodeCssIdentifier(raw: string): string {
  var out = '';
  for (var i = 0; i < raw.length; i++) {
    var ch = raw.charAt(i);
    if (ch !== '\\') {
      out += ch;
      continue;
    }
    i++;
    if (i >= raw.length) break;
    var next = raw.charAt(i);
    if (/[0-9a-fA-F]/.test(next)) {
      var hex = next;
      while (hex.length < 6 && i + 1 < raw.length && /[0-9a-fA-F]/.test(raw.charAt(i + 1))) {
        i++;
        hex += raw.charAt(i);
      }
      if (i + 1 < raw.length && /[ \t\n\r\f]/.test(raw.charAt(i + 1))) i++;
      var code = parseInt(hex, 16);
      out += code === 0 || code > 0x10ffff ? '\ufffd' : String.fromCodePoint(code);
      continue;
    }
    out += next;
  }
  return out;
}

export function encodeCssIdentifier(value: string): string {
  var out = '';
  for (var i = 0; i < value.length; i++) {
    var ch = value.charAt(i);
    if (/[A-Za-z0-9_-]/.test(ch) && !(i === 0 && /[0-9]/.test(ch))) out += ch;
    else out += '\\' + ch;
  }
  return out;
}

// Splits whitespace-separated top-level tokens while keeping quoted strings.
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
  if (current.trim() !== '' || parts.length > 0) parts.push(current.trim());
  return parts;
}

function isIdent(token: string): boolean {
  return /^(?:--|-?[A-Za-z_])[A-Za-z0-9_-]*$/.test(token);
}

var RESERVED_FAMILY_WORDS: Record<string, boolean> = {
  inherit: true,
  initial: true,
  unset: true,
  revert: true,
  'revert-layer': true,
  'revert-rule': true,
  default: true,
};

var GENERIC_FAMILIES: Record<string, boolean> = {
  serif: true,
  'sans-serif': true,
  cursive: true,
  fantasy: true,
  monospace: true,
  'system-ui': true,
  'ui-serif': true,
  'ui-sans-serif': true,
  'ui-monospace': true,
  'ui-rounded': true,
  math: true,
  emoji: true,
  fangsong: true,
};

function canonicalFamilyName(
  raw: string,
  allowGeneric: boolean,
  allowEmpty: boolean,
): string | null {
  var text = raw.trim();
  if (text === '') return null;
  var first = text.charAt(0);
  if (first === '"' || first === "'") {
    var decoded = decodeString(text);
    if (decoded === null) return null;
    if (decoded === '') return allowEmpty ? '""' : null;
    if (
      allowGeneric &&
      GENERIC_FAMILIES[decoded.toLowerCase()] === true &&
      decoded === decoded.toLowerCase()
    ) {
      return encodeString(decoded);
    }
    var words = decoded.split(/\s+/);
    var plain = true;
    for (var w = 0; w < words.length; w++) {
      if (!isIdent(words[w]!) || RESERVED_FAMILY_WORDS[words[w]!.toLowerCase()] === true) {
        plain = false;
        break;
      }
    }
    if (plain && !(words.length === 1 && GENERIC_FAMILIES[words[0]!.toLowerCase()] === true)) {
      return words.join(' ');
    }
    if (plain && !allowGeneric) return words.join(' ');
    return encodeString(decoded);
  }
  var tokens = scanTokens(text);
  if (tokens.length === 0) return null;
  if (!allowGeneric && tokens.length === 1 && GENERIC_FAMILIES[text.toLowerCase()] === true) {
    return null;
  }
  if (tokens.length === 1 && GENERIC_FAMILIES[text.toLowerCase()] === true) {
    return text.toLowerCase();
  }
  var out: string[] = [];
  for (var t = 0; t < tokens.length; t++) {
    var word = tokens[t]!.text;
    if (!isIdent(word)) return null;
    if (RESERVED_FAMILY_WORDS[word.toLowerCase()] === true) return null;
    if (tokens.length > 1 && GENERIC_FAMILIES[word.toLowerCase()] === true) return null;
    out.push(word);
  }
  return out.join(' ');
}

export function prepareFontFamily(
  text: string,
  allowGeneric: boolean,
  allowEmptyString = false,
): string | null {
  var parts = splitCommas(text);
  if (parts === null || parts.length === 0) return null;
  var out: string[] = [];
  for (var i = 0; i < parts.length; i++) {
    if (parts[i] === '') return null;
    var name = canonicalFamilyName(parts[i]!, allowGeneric, allowEmptyString);
    if (name === null) return null;
    out.push(name);
  }
  return out.join(', ');
}

var FONT_SIZE_KEYWORDS: Record<string, number> = {
  'xx-small': 9,
  'x-small': 10,
  small: 13,
  medium: 16,
  large: 18,
  'x-large': 24,
  'xx-large': 32,
  'xxx-large': 48,
};

function nonnegLengthPercentage(text: string): string | null {
  var lower = text.toLowerCase();
  if (/^(?:calc|min|max|clamp|progress)\(/.test(lower)) {
    if (!balanced(text)) return null;
    var kind = mathValueKind(text);
    if (kind !== 'length' && kind !== 'percentage' && kind !== 'mixed') return null;
    return canonicalMathValue(text);
  }
  return normalizeLength(
    {
      kind: 'length',
      initial: 'medium',
      allowPercent: true,
      allowUnitlessZero: true,
      nonneg: true,
    },
    text,
    'specified',
  );
}

function prepareFontSize(text: string): string | null {
  var lower = text.toLowerCase();
  if (FONT_SIZE_KEYWORDS[lower] !== undefined) return lower;
  if (lower === 'larger' || lower === 'smaller') return lower;
  if (/^(?:calc|min|max|clamp|progress)\(/i.test(text)) {
    if (!balanced(text)) return null;
    var kind = mathValueKind(text);
    if (kind !== 'length' && kind !== 'percentage' && kind !== 'mixed') return null;
    return canonicalMathValue(text);
  }
  var match = numericToken(text);
  if (match === null) return null;
  var value = Number(match[1]);
  if (!isFinite(value) || value < 0) return null;
  var unit = match[2]!.toLowerCase();
  if (unit === '' && value !== 0) return null;
  if (
    unit !== '' &&
    unit !== 'px' &&
    unit !== '%' &&
    !(
      unit in
      {
        em: 1,
        rem: 1,
        ex: 1,
        ch: 1,
        vw: 1,
        vh: 1,
        vmin: 1,
        vmax: 1,
        cm: 1,
        mm: 1,
        in: 1,
        pt: 1,
        pc: 1,
        q: 1,
        lh: 1,
        rlh: 1,
        cqw: 1,
        cqh: 1,
        cqi: 1,
        cqb: 1,
        cqmin: 1,
        cqmax: 1,
        svw: 1,
        svh: 1,
        lvw: 1,
        lvh: 1,
        dvw: 1,
        dvh: 1,
      }
    )
  ) {
    return null;
  }
  return fmtNum(value) + unit;
}

function prepareFontWeight(text: string): string | null {
  var lower = text.toLowerCase();
  if (lower === 'normal' || lower === 'bold' || lower === 'bolder' || lower === 'lighter')
    return lower;
  if (
    /^(?:calc|min|max|clamp|progress|round|mod|rem|abs|sign|pow|sqrt|hypot|log|exp|sin|cos|tan|asin|acos|atan|atan2)\(/i.test(
      text,
    )
  ) {
    if (!balanced(text)) return null;
    if (mathValueKind(text) !== 'number') return null;
    return canonicalMathValue(text);
  }
  if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/i.test(lower)) return null;
  var value = Number(lower);
  if (!isFinite(value) || value < 1 || value > 1000) return null;
  return fmtNum(value);
}

var FONT_WIDTH_KEYWORDS: Record<string, string> = {
  normal: '100%',
  'ultra-condensed': '50%',
  'extra-condensed': '62.5%',
  condensed: '75%',
  'semi-condensed': '87.5%',
  'semi-expanded': '112.5%',
  expanded: '125%',
  'extra-expanded': '150%',
  'ultra-expanded': '200%',
};

function prepareFontWidth(text: string): string | null {
  var lower = text.toLowerCase();
  if (lower === 'normal' || FONT_WIDTH_KEYWORDS[lower] !== undefined) return lower;
  if (/^(?:calc|min|max|clamp|progress|round|mod|rem|abs|sign)\(/i.test(text)) {
    if (!balanced(text)) return null;
    var kind = mathValueKind(text);
    if (kind !== 'percentage' && kind !== 'mixed') return null;
    return canonicalMathValue(text);
  }
  var match = numericToken(text);
  if (match === null) return null;
  if (match[2] !== '%') return null;
  var value = Number(match[1]);
  if (!isFinite(value) || value < 0) return null;
  return fmtNum(value) + '%';
}

function prepareFontStyle(text: string): string | null {
  var lower = text.toLowerCase();
  if (lower === 'normal' || lower === 'italic' || lower === 'oblique') return lower;
  var tokens = scanTokens(text);
  if (tokens.length !== 2 || tokens[0]!.text.toLowerCase() !== 'oblique') return null;
  var angle = tokens[1]!.text;
  var angleLower = angle.toLowerCase();
  if (/^(?:calc|min|max|clamp|progress|round|mod|rem|abs|sign)\(/i.test(angle)) {
    if (!balanced(angle)) return null;
    if (mathValueKind(angle) !== 'angle') return null;
    return 'oblique ' + canonicalMathValue(angle);
  }
  var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)(deg|rad|grad|turn)$/i.exec(angleLower);
  if (match === null) return null;
  var value = Number(match[1]);
  if (!isFinite(value)) return null;
  if (match[2]!.toLowerCase() === 'deg' && value === 0) return 'normal';
  return 'oblique ' + match[1] + match[2]!.toLowerCase();
}

var SIZE_ADJUST_BASES: Record<string, boolean> = {
  'ex-height': true,
  'cap-height': true,
  'ch-width': true,
  'ic-width': true,
  'ic-height': true,
};

function prepareFontSizeAdjust(text: string): string | null {
  var lower = text.toLowerCase();
  if (lower === 'none') return 'none';
  var tokens = scanTokens(text);
  if (tokens.length === 0 || tokens.length > 2) return null;
  var metric: string | null = null;
  var value: string | null = null;
  for (var i = 0; i < tokens.length; i++) {
    var token = tokens[i]!.text;
    var tokenLower = token.toLowerCase();
    if (SIZE_ADJUST_BASES[tokenLower] === true) {
      if (metric !== null || value !== null) return null;
      metric = tokenLower;
      continue;
    }
    if (tokenLower === 'from-font') {
      if (value !== null) return null;
      value = 'from-font';
      continue;
    }
    if (/^(?:calc|min|max|clamp|progress|round|mod|rem|abs|sign)\(/i.test(token)) {
      if (value !== null || !balanced(token) || mathValueKind(token) !== 'number') return null;
      value = canonicalMathValue(token);
      continue;
    }
    if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/i.test(tokenLower)) return null;
    var number = Number(tokenLower);
    if (!isFinite(number) || number < 0) return null;
    if (value !== null) return null;
    value = fmtNum(number);
  }
  if (value === null) return null;
  if (metric === 'ex-height') metric = null;
  return metric === null ? value : metric + ' ' + value;
}

function prepareFeatureSettings(text: string): string | null {
  var lower = text.toLowerCase();
  if (lower === 'normal') return 'normal';
  var parts = splitCommas(text);
  if (parts === null || parts.length === 0) return null;
  var out: string[] = [];
  for (var i = 0; i < parts.length; i++) {
    var part = parts[i]!;
    if (part === '') return null;
    var tokens = scanTokens(part);
    if (tokens.length === 0 || tokens.length > 2) return null;
    var tag = decodeString(tokens[0]!.text);
    if (tag === null || tag.length !== 4) return null;
    var rendered = encodeString(tag);
    if (tokens.length === 1) {
      out.push(rendered);
      continue;
    }
    var v = tokens[1]!.text.toLowerCase();
    if (v === 'on') out.push(rendered);
    else if (v === 'off') out.push(rendered + ' 0');
    else if (/^[+-]?\d+$/.test(v)) {
      var whole = parseInt(v, 10);
      out.push(whole === 1 ? rendered : rendered + ' ' + String(whole));
    } else if (/^(?:calc|min|max|clamp|progress|round|mod|rem|abs|sign)\(/i.test(tokens[1]!.text)) {
      if (!balanced(tokens[1]!.text) || mathValueKind(tokens[1]!.text) !== 'number') return null;
      out.push(rendered + ' ' + canonicalMathValue(tokens[1]!.text));
    } else return null;
  }
  return out.join(', ');
}

function prepareVariationSettings(text: string): string | null {
  var lower = text.toLowerCase();
  if (lower === 'normal') return 'normal';
  var parts = splitCommas(text);
  if (parts === null || parts.length === 0) return null;
  var out: string[] = [];
  for (var i = 0; i < parts.length; i++) {
    var part = parts[i]!;
    if (part === '') return null;
    var tokens = scanTokens(part);
    if (tokens.length !== 2) return null;
    var tag = decodeString(tokens[0]!.text);
    if (tag === null || tag.length !== 4) return null;
    var value = tokens[1]!.text;
    var number: string;
    if (/^(?:calc|min|max|clamp|progress|round|mod|rem|abs|sign)\(/i.test(value)) {
      if (!balanced(value) || mathValueKind(value) !== 'number') return null;
      var mathNumber = canonicalMathValue(value);
      if (mathNumber === null) return null;
      number = mathNumber;
    } else {
      if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value)) return null;
      var parsed = Number(value);
      if (!isFinite(parsed)) return null;
      number = fmtNum(parsed);
    }
    out.push(encodeString(tag) + ' ' + number);
  }
  return out.join(', ');
}

function prepareLanguageOverride(text: string): string | null {
  var lower = text.toLowerCase();
  if (lower === 'normal') return 'normal';
  var tokens = scanTokens(text);
  if (tokens.length !== 1) return null;
  var decoded = decodeString(tokens[0]!.text);
  if (decoded === null) return null;
  if (decoded.length === 0 || decoded.length > 4) return null;
  for (var i = 0; i < decoded.length; i++) {
    var code = decoded.charCodeAt(i);
    if (code < 0x20 || code > 0x7e) return null;
  }
  return encodeString(decoded.replace(/ +$/, ''));
}

var LIGATURE_GROUPS: Record<string, string> = {
  'common-ligatures': 'common',
  'no-common-ligatures': 'common',
  'discretionary-ligatures': 'discretionary',
  'no-discretionary-ligatures': 'discretionary',
  'historical-ligatures': 'historical',
  'no-historical-ligatures': 'historical',
  contextual: 'contextual',
  'no-contextual': 'contextual',
};

var NUMERIC_GROUPS: Record<string, string> = {
  'lining-nums': 'figure',
  'oldstyle-nums': 'figure',
  'proportional-nums': 'spacing',
  'tabular-nums': 'spacing',
  'diagonal-fractions': 'fraction',
  'stacked-fractions': 'fraction',
  ordinal: 'ordinal',
  'slashed-zero': 'slashed-zero',
};

var EAST_ASIAN_GROUPS: Record<string, string> = {
  jis78: 'variant',
  jis83: 'variant',
  jis90: 'variant',
  jis04: 'variant',
  simplified: 'variant',
  traditional: 'variant',
  'full-width': 'width',
  'proportional-width': 'width',
  ruby: 'ruby',
};

var CAPS_WORDS: Record<string, boolean> = {
  'small-caps': true,
  'all-small-caps': true,
  'petite-caps': true,
  'all-petite-caps': true,
  unicase: true,
  'titling-caps': true,
};

var ALTERNATE_FUNCTIONS = [
  'stylistic',
  'styleset',
  'character-variant',
  'swash',
  'ornaments',
  'annotation',
];

function parseFeatureNames(inner: string, multiple: boolean): string | null {
  var parts = splitCommas(inner.trim());
  if (parts === null || parts.length === 0) return null;
  if (!multiple && parts.length !== 1) return null;
  var out: string[] = [];
  for (var i = 0; i < parts.length; i++) {
    var name = parts[i]!;
    if (name === '' || scanTokens(name).length !== 1) return null;
    if (!isIdent(name) || RESERVED_FAMILY_WORDS[name.toLowerCase()] === true) return null;
    out.push(name);
  }
  return out.join(', ');
}

interface VariantParsed {
  ligatures: string[];
  caps: string | null;
  alternates: Record<string, string | null>;
  numeric: string[];
  eastAsian: string[];
  position: string | null;
  none: boolean;
}

function parseFontVariantAll(text: string): VariantParsed | null {
  var lower = text.toLowerCase();
  if (lower === 'normal' || lower === 'none') {
    return {
      ligatures: [],
      caps: null,
      alternates: {},
      numeric: [],
      eastAsian: [],
      position: null,
      none: lower === 'none',
    };
  }
  var tokens = scanTokens(text);
  if (tokens.length === 0) return null;
  var parsed: VariantParsed = {
    ligatures: [],
    caps: null,
    alternates: {},
    numeric: [],
    eastAsian: [],
    position: null,
    none: false,
  };
  var seen: Record<string, boolean> = {};
  for (var t = 0; t < tokens.length; t++) {
    var token = tokens[t]!.text;
    var tokenLower = token.toLowerCase();
    if (tokenLower === 'normal' || tokenLower === 'none') return null;
    if (tokenLower === 'historical-forms') {
      if (seen['alt:historical-forms'] === true) return null;
      seen['alt:historical-forms'] = true;
      parsed.alternates['historical-forms'] = 'historical-forms';
      continue;
    }
    var fnMatch = /^([a-z-]+)\((.*)\)$/i.exec(token);
    if (fnMatch !== null) {
      var fn = fnMatch[1]!.toLowerCase();
      if (ALTERNATE_FUNCTIONS.indexOf(fn) === -1) return null;
      if (seen['alt:' + fn] === true) return null;
      seen['alt:' + fn] = true;
      var multiple = fn === 'styleset' || fn === 'character-variant';
      var names = parseFeatureNames(fnMatch[2]!, multiple);
      if (names === null) return null;
      parsed.alternates[fn] = fn + '(' + names + ')';
      continue;
    }
    if (token.indexOf('(') !== -1 || token.indexOf(')') !== -1) return null;
    if (LIGATURE_GROUPS[tokenLower] !== undefined) {
      var ligGroup = LIGATURE_GROUPS[tokenLower]!;
      if (seen['lig:' + ligGroup] === true) return null;
      seen['lig:' + ligGroup] = true;
      parsed.ligatures.push(tokenLower);
      continue;
    }
    if (CAPS_WORDS[tokenLower] === true) {
      if (parsed.caps !== null) return null;
      parsed.caps = tokenLower;
      continue;
    }
    if (NUMERIC_GROUPS[tokenLower] !== undefined) {
      var numGroup = NUMERIC_GROUPS[tokenLower]!;
      if (seen['num:' + numGroup] === true) return null;
      seen['num:' + numGroup] = true;
      parsed.numeric.push(tokenLower);
      continue;
    }
    if (EAST_ASIAN_GROUPS[tokenLower] !== undefined) {
      var eastGroup = EAST_ASIAN_GROUPS[tokenLower]!;
      if (seen['east:' + eastGroup] === true) return null;
      seen['east:' + eastGroup] = true;
      parsed.eastAsian.push(tokenLower);
      continue;
    }
    if (tokenLower === 'sub' || tokenLower === 'super') {
      if (parsed.position !== null) return null;
      parsed.position = tokenLower;
      continue;
    }
    return null;
  }
  return parsed;
}

function orderedCategories(categories: string[], map: Record<string, string>): string[] | null {
  var order = ['common', 'discretionary', 'historical', 'contextual'];
  var out: string[] = [];
  for (var n = 0; n < order.length; n++) {
    for (var i = 0; i < categories.length; i++) {
      if (map[categories[i]!] === order[n]) out.push(categories[i]!);
    }
  }
  return out;
}

function canonicalVariantLonghand(kind: string, parsed: VariantParsed): string {
  if (kind === 'font-variant-caps') return parsed.caps === null ? 'normal' : parsed.caps;
  if (kind === 'font-variant-position')
    return parsed.position === null ? 'normal' : parsed.position;
  if (kind === 'font-variant-ligatures') {
    if (parsed.none) return 'none';
    return parsed.ligatures.length === 0
      ? 'normal'
      : orderedCategories(parsed.ligatures, LIGATURE_GROUPS)!.join(' ');
  }
  if (kind === 'font-variant-numeric') {
    if (parsed.numeric.length === 0) return 'normal';
    var numericOrder = ['figure', 'spacing', 'fraction', 'ordinal', 'slashed-zero'];
    var out: string[] = [];
    for (var g = 0; g < numericOrder.length; g++) {
      for (var i = 0; i < parsed.numeric.length; i++) {
        if (NUMERIC_GROUPS[parsed.numeric[i]!] === numericOrder[g]) out.push(parsed.numeric[i]!);
      }
    }
    return out.join(' ');
  }
  if (kind === 'font-variant-east-asian') {
    if (parsed.eastAsian.length === 0) return 'normal';
    var eastOrder = ['variant', 'width', 'ruby'];
    var eastOut: string[] = [];
    for (var e = 0; e < eastOrder.length; e++) {
      for (var j = 0; j < parsed.eastAsian.length; j++) {
        if (EAST_ASIAN_GROUPS[parsed.eastAsian[j]!] === eastOrder[e])
          eastOut.push(parsed.eastAsian[j]!);
      }
    }
    return eastOut.join(' ');
  }
  if (kind === 'font-variant-alternates') {
    var altOrder = [
      'stylistic',
      'historical-forms',
      'styleset',
      'character-variant',
      'swash',
      'ornaments',
      'annotation',
    ];
    var altOut: string[] = [];
    for (var a = 0; a < altOrder.length; a++) {
      var entry = parsed.alternates[altOrder[a]!];
      if (entry !== null && entry !== undefined) altOut.push(entry);
    }
    return altOut.length === 0 ? 'normal' : altOut.join(' ');
  }
  return 'normal';
}

function prepareFontVariantLonghand(name: string, text: string): string | null {
  if (name === 'font-variant-caps') {
    var caps = text.trim().toLowerCase();
    return caps === 'normal' || CAPS_WORDS[caps] === true ? caps : null;
  }
  if (name === 'font-variant-emoji') {
    var emoji = text.trim().toLowerCase();
    return emoji === 'normal' || emoji === 'text' || emoji === 'emoji' || emoji === 'unicode'
      ? emoji
      : null;
  }
  if (name === 'font-variant-position') {
    var pos = text.trim().toLowerCase();
    return pos === 'normal' || pos === 'sub' || pos === 'super' ? pos : null;
  }
  var parsed = parseFontVariantAll(text);
  if (parsed === null) return null;
  if (parsed.none && name !== 'font-variant-ligatures') return null;
  if (name === 'font-variant-ligatures') {
    if (parsed.none) return 'none';
    if (
      parsed.ligatures.length === 0 &&
      (parsed.caps !== null ||
        parsed.numeric.length !== 0 ||
        parsed.eastAsian.length !== 0 ||
        parsed.position !== null ||
        Object.keys(parsed.alternates).length !== 0)
    ) {
      return null;
    }
    return parsed.ligatures.length === 0
      ? 'normal'
      : orderedCategories(parsed.ligatures, LIGATURE_GROUPS)!.join(' ');
  }
  if (name === 'font-variant-numeric') {
    if (
      parsed.ligatures.length !== 0 ||
      parsed.caps !== null ||
      parsed.eastAsian.length !== 0 ||
      parsed.position !== null ||
      Object.keys(parsed.alternates).length !== 0
    ) {
      return null;
    }
    return canonicalVariantLonghand(name, parsed);
  }
  if (name === 'font-variant-east-asian') {
    if (
      parsed.ligatures.length !== 0 ||
      parsed.caps !== null ||
      parsed.numeric.length !== 0 ||
      parsed.position !== null ||
      Object.keys(parsed.alternates).length !== 0
    ) {
      return null;
    }
    return canonicalVariantLonghand(name, parsed);
  }
  if (name === 'font-variant-alternates') {
    if (
      parsed.ligatures.length !== 0 ||
      parsed.caps !== null ||
      parsed.numeric.length !== 0 ||
      parsed.eastAsian.length !== 0 ||
      parsed.position !== null
    ) {
      return null;
    }
    return canonicalVariantLonghand(name, parsed);
  }
  return null;
}

var FONT_VARIANT_LONGHANDS = [
  'font-variant-caps',
  'font-variant-ligatures',
  'font-variant-numeric',
  'font-variant-east-asian',
  'font-variant-alternates',
  'font-variant-position',
];

export function expandFontVariantShorthand(text: string): Array<[string, string]> | null {
  var wide = wideLower(text);
  if (wide !== null) {
    return FONT_VARIANT_LONGHANDS.map(function (name) {
      return [name, wide] as [string, string];
    });
  }
  if (hasVar(text)) {
    return FONT_VARIANT_LONGHANDS.map(function (name) {
      return [name, text] as [string, string];
    });
  }
  var parsed = parseFontVariantAll(text);
  if (parsed === null) return null;
  var out: Array<[string, string]> = [];
  for (var i = 0; i < FONT_VARIANT_LONGHANDS.length; i++) {
    out.push([
      FONT_VARIANT_LONGHANDS[i]!,
      canonicalVariantLonghand(FONT_VARIANT_LONGHANDS[i]!, parsed),
    ]);
  }
  return out;
}

function variantFromLonghands(get: (name: string) => string): string | null {
  var caps = get('font-variant-caps');
  var ligatures = get('font-variant-ligatures');
  var numeric = get('font-variant-numeric');
  var eastAsian = get('font-variant-east-asian');
  var alternates = get('font-variant-alternates');
  var position = get('font-variant-position');
  var values = [caps, ligatures, numeric, eastAsian, alternates, position];
  for (var i = 0; i < values.length; i++) {
    if (values[i] === '') return null;
  }
  if (
    caps === 'normal' &&
    ligatures === 'normal' &&
    numeric === 'normal' &&
    eastAsian === 'normal' &&
    alternates === 'normal' &&
    position === 'normal'
  ) {
    return 'normal';
  }
  if (
    ligatures === 'none' &&
    caps === 'normal' &&
    numeric === 'normal' &&
    eastAsian === 'normal' &&
    alternates === 'normal' &&
    position === 'normal'
  ) {
    return 'none';
  }
  var parts: string[] = [];
  if (ligatures !== 'normal' && ligatures !== 'none') parts.push(ligatures);
  if (caps !== 'normal') parts.push(caps);
  if (alternates !== 'normal') parts.push(alternates);
  if (numeric !== 'normal') parts.push(numeric);
  if (eastAsian !== 'normal') parts.push(eastAsian);
  if (position !== 'normal') parts.push(position);
  return parts.join(' ');
}

export function fontVariantShorthandValue(get: (name: string) => string): string {
  var variant = variantFromLonghands(get);
  return variant === null ? '' : variant;
}

var FONT_SYNTHESIS_ORDER = ['weight', 'style', 'oblique-only', 'small-caps', 'position'];

function prepareFontSynthesis(text: string): string | null {
  var lower = text.trim().toLowerCase();
  if (lower === 'none') return 'none';
  var tokens = splitValueTokens(lower);
  if (tokens.length === 0) return null;
  var seen: Record<string, boolean> = {};
  for (var i = 0; i < tokens.length; i++) {
    var token = tokens[i]!;
    if (
      token !== 'weight' &&
      token !== 'style' &&
      token !== 'oblique-only' &&
      token !== 'small-caps' &&
      token !== 'position'
    ) {
      return null;
    }
    if (seen[token] === true) return null;
    if (
      (token === 'style' || token === 'oblique-only') &&
      (seen['style'] === true || seen['oblique-only'] === true)
    ) {
      return null;
    }
    seen[token] = true;
  }
  var out: string[] = [];
  for (var o = 0; o < FONT_SYNTHESIS_ORDER.length; o++) {
    if (seen[FONT_SYNTHESIS_ORDER[o]!] === true) out.push(FONT_SYNTHESIS_ORDER[o]!);
  }
  return out.join(' ');
}

function prepareFontSizeAdjustLonghand(text: string): string | null {
  var lower = text.trim().toLowerCase();
  if (lower === 'auto' || lower === 'none' || lower === 'oblique-only') return lower;
  return null;
}

function prepareFontPalette(text: string): string | null {
  var lower = text.trim().toLowerCase();
  if (lower === 'normal' || lower === 'light' || lower === 'dark') return lower;
  if (/^--[A-Za-z0-9_-]*$/.test(text.trim())) return text.trim();
  if (/^palette-mix\(/i.test(text.trim())) return normalizePaletteMix(text.trim());
  return null;
}

var PALETTE_COLOR_SPACES: Record<string, boolean> = {
  srgb: true,
  'srgb-linear': true,
  'display-p3': true,
  'display-p3-linear': true,
  'a98-rgb': true,
  'prophoto-rgb': true,
  rec2020: true,
  lab: true,
  oklab: true,
  xyz: true,
  'xyz-d50': true,
  'xyz-d65': true,
  hsl: true,
  hwb: true,
  lch: true,
  oklch: true,
};

var POLAR_SPACES: Record<string, boolean> = { hsl: true, hwb: true, lch: true, oklch: true };
var HUE_METHODS: Record<string, boolean> = {
  shorter: true,
  longer: true,
  increasing: true,
  decreasing: true,
};

function parsePaletteComponent(
  token: string,
  evalCtx?: { fontSize: number; rootFontSize: number },
  element?: Element,
): { color: string; percent: string | null } | null {
  var tokens = scanTokens(token);
  if (tokens.length === 0 || tokens.length > 2) return null;
  var color: string | null = null;
  var percent: string | null = null;
  for (var i = 0; i < tokens.length; i++) {
    var part = tokens[i]!.text;
    var partLower = part.toLowerCase();
    if (/^--/.test(part)) {
      if (color !== null) return null;
      if (!/^--[A-Za-z0-9_-]*$/.test(part)) return null;
      color = part;
      continue;
    }
    if (partLower === 'normal' || partLower === 'light' || partLower === 'dark') {
      if (color !== null) return null;
      color = partLower;
      continue;
    }
    if (/^palette-mix\(/i.test(part)) {
      if (color !== null) return null;
      var nested = normalizePaletteMix(part, evalCtx, element);
      if (nested === null) return null;
      color = nested;
      continue;
    }
    if (/^calc\(/.test(partLower) || /^(?:min|max|clamp)\(/.test(partLower)) {
      if (percent !== null) return null;
      if (!balanced(part) || mathValueKind(part) !== 'percentage') return null;
      if (evalCtx !== undefined) {
        var evaluatedPct = evaluateMathNumberText(part, evalCtx, element, true);
        if (evaluatedPct === null || !isFinite(evaluatedPct)) return null;
        percent = fmtNum(Math.min(100, Math.max(0, evaluatedPct * 100))) + '%';
      } else {
        percent = canonicalMathValue(part);
      }
      continue;
    }
    var pct = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))%$/.exec(part);
    if (pct !== null) {
      if (percent !== null) return null;
      var pctValue = Number(pct[1]);
      if (!isFinite(pctValue) || pctValue < 0 || pctValue > 100) return null;
      percent = fmtNum(pctValue) + '%';
      continue;
    }
    // A color function is not a palette identifier in palette-mix().
    return null;
  }
  if (color === null) return null;
  return { color: color, percent: percent };
}

function normalizePaletteMix(
  text: string,
  evalCtx?: { fontSize: number; rootFontSize: number },
  element?: Element,
): string | null {
  var trimmed = text.trim();
  var open = trimmed.indexOf('(');
  if (open === -1 || trimmed.charAt(trimmed.length - 1) !== ')') return null;
  if (trimmed.slice(0, open).toLowerCase() !== 'palette-mix') return null;
  var inner = trimmed.slice(open + 1, -1);
  var parts = splitCommas(inner);
  if (parts === null || parts.length === 0) return null;
  var space = 'oklab';
  var hueMethod: string | null = null;
  var first = parts[0]!.trim();
  if (/^in(?:\s|$)/i.test(first)) {
    var methodTokens = splitValueTokens(first);
    if (methodTokens.length === 0 || methodTokens[0]!.toLowerCase() !== 'in') return null;
    if (methodTokens.length === 2) {
      space = methodTokens[1]!.toLowerCase();
    } else if (methodTokens.length === 4) {
      if (methodTokens[3]!.toLowerCase() !== 'hue') return null;
      space = methodTokens[1]!.toLowerCase();
      hueMethod = methodTokens[2]!.toLowerCase();
      if (HUE_METHODS[hueMethod] !== true) return null;
      if (POLAR_SPACES[space] !== true) return null;
    } else return null;
    if (PALETTE_COLOR_SPACES[space] !== true) return null;
    if (space === 'xyz') space = 'xyz-d65';
    if (hueMethod === 'shorter') hueMethod = null;
    parts.shift();
  } else if (/^in\s/i.test(first)) {
    return null;
  }
  if (parts.length === 0) return null;
  var comps: Array<{ color: string; percent: string | null }> = [];
  for (var i = 0; i < parts.length; i++) {
    if (parts[i] === '') return null;
    var comp = parsePaletteComponent(parts[i]!, evalCtx, element);
    if (comp === null) return null;
    comps.push(comp);
  }
  var anyPercent = false;
  var anyMath = false;
  var specifiedCount = 0;
  var specifiedSum = 0;
  var allSpecified = true;
  for (var c = 0; c < comps.length; c++) {
    var pct = comps[c]!.percent;
    if (pct === null) {
      allSpecified = false;
      continue;
    }
    anyPercent = true;
    specifiedCount++;
    if (pct.indexOf('calc(') !== -1) {
      anyMath = true;
    } else {
      specifiedSum += Number(pct.slice(0, -1));
    }
  }
  if (comps.length === 1) {
    var only = comps[0]!;
    if (only.percent === '100%') only.percent = null;
    if (space === 'oklab' && hueMethod === null) {
      return 'palette-mix(' + only.color + (only.percent === null ? '' : ' ' + only.percent) + ')';
    }
    var prefixOnly = 'in ' + space + (hueMethod === null ? '' : ' ' + hueMethod + ' hue');
    return (
      'palette-mix(' +
      prefixOnly +
      ', ' +
      only.color +
      (only.percent === null ? '' : ' ' + only.percent) +
      ')'
    );
  }
  if (!anyPercent) {
    // Leave the percentages omitted.
  } else if (comps.length === 2 && specifiedCount === 1 && !anyMath) {
    if (specifiedSum === 50) {
      comps[0]!.percent = null;
      comps[1]!.percent = null;
    } else if (comps[0]!.percent === null) {
      comps[0]!.percent = fmtNum(100 - specifiedSum) + '%';
    } else {
      comps[1]!.percent = fmtNum(100 - specifiedSum) + '%';
    }
  } else if (!allSpecified && !anyMath) {
    var omitted = comps.length - specifiedCount;
    if (omitted > 0) {
      var remaining = 100 - specifiedSum;
      if (remaining >= 0) {
        var share = fmtNum(remaining / omitted) + '%';
        for (var o = 0; o < comps.length; o++) {
          if (comps[o]!.percent === null) comps[o]!.percent = share;
        }
      }
    }
  }
  if (comps.length === 2) {
    if (comps[0]!.percent === '50%' && comps[1]!.percent === '50%') {
      comps[0]!.percent = null;
      comps[1]!.percent = null;
    }
  }
  var rendered: string[] = [];
  for (var r = 0; r < comps.length; r++) {
    rendered.push(comps[r]!.color + (comps[r]!.percent === null ? '' : ' ' + comps[r]!.percent));
  }
  var prefix = '';
  if (space !== 'oklab' || hueMethod !== null) {
    prefix = 'in ' + space + (hueMethod === null ? '' : ' ' + hueMethod + ' hue') + ', ';
  }
  return 'palette-mix(' + prefix + rendered.join(', ') + ')';
}

export function prepareFontProperty(name: string, text: string): string | null | undefined {
  if (name.indexOf('font-') !== 0) return undefined;
  var wide = wideLower(text);
  if (wide !== null) return wide;
  if (hasVar(text)) return text;
  if (name === 'font-family') return prepareFontFamily(text, true);
  if (name === 'font-size') return prepareFontSize(text);
  if (name === 'font-weight') return prepareFontWeight(text);
  if (name === 'font-width') return prepareFontWidth(text);
  if (name === 'font-style') return prepareFontStyle(text);
  if (name === 'font-size-adjust') return prepareFontSizeAdjust(text);
  if (name === 'font-feature-settings') return prepareFeatureSettings(text);
  if (name === 'font-variation-settings') return prepareVariationSettings(text);
  if (name === 'font-language-override') return prepareLanguageOverride(text);
  if (name === 'font-kerning') {
    var kerning = text.trim().toLowerCase();
    return kerning === 'auto' || kerning === 'normal' || kerning === 'none' ? kerning : null;
  }
  if (name === 'font-optical-sizing') {
    var optical = text.trim().toLowerCase();
    return optical === 'auto' || optical === 'none' ? optical : null;
  }
  if (name === 'font-synthesis') return prepareFontSynthesis(text);
  if (
    name === 'font-synthesis-position' ||
    name === 'font-synthesis-small-caps' ||
    name === 'font-synthesis-style' ||
    name === 'font-synthesis-weight'
  ) {
    var synthesis = prepareFontSizeAdjustLonghand(text);
    if (name === 'font-synthesis-style' && synthesis === 'auto') return 'auto';
    return synthesis;
  }
  if (
    name === 'font-variant-emoji' ||
    name === 'font-variant-caps' ||
    name === 'font-variant-position'
  ) {
    return prepareFontVariantLonghand(name, text);
  }
  if (
    name === 'font-variant-ligatures' ||
    name === 'font-variant-numeric' ||
    name === 'font-variant-east-asian' ||
    name === 'font-variant-alternates'
  ) {
    return prepareFontVariantLonghand(name, text);
  }
  if (name === 'font-palette') return prepareFontPalette(text);
  return undefined;
}

var FONT_SHORTHAND_RESET: Array<[string, string]> = [
  ['font-variant-ligatures', 'normal'],
  ['font-variant-numeric', 'normal'],
  ['font-variant-east-asian', 'normal'],
  ['font-variant-alternates', 'normal'],
  ['font-variant-position', 'normal'],
];

var SYSTEM_FONT_EXPANSION: Array<[string, string]> = [
  ['font-style', 'normal'],
  ['font-variant-caps', 'normal'],
  ['font-weight', 'normal'],
  ['font-width', 'normal'],
  ['font-size', '16px'],
  ['line-height', 'normal'],
  ['font-family', 'serif'],
];

function prepareLineHeightShorthand(text: string): string | null {
  var lower = text.toLowerCase();
  if (lower === 'normal') return 'normal';
  if (/^(?:calc|min|max|clamp|progress)\(/i.test(text)) {
    if (!balanced(text)) return null;
    var kind = mathValueKind(text);
    if (kind !== 'number' && kind !== 'length' && kind !== 'percentage' && kind !== 'mixed')
      return null;
    return canonicalMathValue(text);
  }
  if (/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/i.test(lower)) {
    var num = Number(lower);
    if (!isFinite(num) || num < 0) return null;
    return fmtNum(num);
  }
  var match = numericToken(text);
  if (match === null) return null;
  var value = Number(match[1]);
  if (!isFinite(value) || value < 0) return null;
  var unit = match[2]!.toLowerCase();
  if (
    !/^(?:px|em|rem|ex|ch|vw|vh|vmin|vmax|cm|mm|in|pt|pc|%|lh|rlh|cqw|cqh|cqi|cqb|cqmin|cqmax)$/.test(
      unit,
    )
  ) {
    return null;
  }
  return fmtNum(value) + unit;
}

export function expandFontShorthand(text: string): Array<[string, string]> | null {
  var wide = wideLower(text);
  var out: Array<[string, string]> = [];
  if (wide !== null) {
    for (var w = 0; w < SYSTEM_FONT_EXPANSION.length; w++)
      out.push([SYSTEM_FONT_EXPANSION[w]![0], wide]);
    for (var rw = 0; rw < FONT_SHORTHAND_RESET.length; rw++)
      out.push([FONT_SHORTHAND_RESET[rw]![0], wide]);
    return out;
  }
  var lowerText = text.trim().toLowerCase();
  if (
    lowerText === 'caption' ||
    lowerText === 'icon' ||
    lowerText === 'menu' ||
    lowerText === 'message-box' ||
    lowerText === 'small-caption' ||
    lowerText === 'status-bar'
  ) {
    for (var s = 0; s < SYSTEM_FONT_EXPANSION.length; s++) {
      out.push([SYSTEM_FONT_EXPANSION[s]![0], SYSTEM_FONT_EXPANSION[s]![1]]);
    }
    for (var sr = 0; sr < FONT_SHORTHAND_RESET.length; sr++) {
      out.push([FONT_SHORTHAND_RESET[sr]![0], FONT_SHORTHAND_RESET[sr]![1]]);
    }
    return out;
  }
  if (hasVar(text)) return null;
  var tokens = scanTokens(text);
  if (tokens.length === 0) return null;
  var style: string | null = null;
  var variant: string | null = null;
  var weight: string | null = null;
  var stretch: string | null = null;
  var normalSlots = 0;
  var index = 0;
  while (index < tokens.length) {
    var token = tokens[index]!.text;
    var lower = token.toLowerCase();
    if (lower === 'normal') {
      normalSlots++;
      index++;
      continue;
    }
    var matched = false;
    if (style === null && (lower === 'italic' || lower === 'oblique')) {
      style = lower;
      index++;
      if (lower === 'oblique' && index < tokens.length) {
        var nextAngle = tokens[index]!.text;
        var angleUnit = numericToken(nextAngle);
        var isAngle =
          (angleUnit !== null && /^(?:deg|grad|rad|turn)$/i.test(angleUnit[2]!)) ||
          (/^\s*(?:calc|min|max|clamp|progress|round|mod|rem|abs|sign)\(/i.test(nextAngle) &&
            mathValueKind(nextAngle) === 'angle');
        if (isAngle) {
          var preparedStyle = prepareFontStyle('oblique ' + nextAngle);
          if (preparedStyle === null) return null;
          style = preparedStyle.slice(8);
          index++;
        }
      }
      matched = true;
    } else if (variant === null && lower === 'small-caps') {
      variant = lower;
      index++;
      matched = true;
    } else if (weight === null && /^(?:bold|bolder|lighter)$/.test(lower)) {
      weight = lower;
      index++;
      matched = true;
    } else if (weight === null && /^[+]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(lower)) {
      var numericWeight = Number(lower);
      if (numericWeight >= 1 && numericWeight <= 1000) {
        weight = fmtNum(numericWeight);
        index++;
        matched = true;
      }
    } else if (stretch === null && FONT_WIDTH_KEYWORDS[lower] !== undefined && lower !== 'normal') {
      stretch = lower;
      index++;
      matched = true;
    }
    if (matched) continue;
    if (lower === 'normal') continue;
    break;
  }
  var explicitPrefix =
    (style !== null ? 1 : 0) +
    (variant !== null ? 1 : 0) +
    (weight !== null ? 1 : 0) +
    (stretch !== null ? 1 : 0);
  if (explicitPrefix + normalSlots > 4) return null;
  if (style === null && normalSlots > 0) normalSlots--;
  if (variant === null && normalSlots > 0) normalSlots--;
  if (weight === null && normalSlots > 0) normalSlots--;
  if (stretch === null && normalSlots > 0) normalSlots--;
  if (index >= tokens.length) return null;
  var sizeToken = tokens[index]!.text;
  var sizePart = sizeToken;
  var linePart: string | null = null;
  var slashIndex = sizeToken.indexOf('/');
  if (slashIndex !== -1) {
    sizePart = sizeToken.slice(0, slashIndex);
    linePart = sizeToken.slice(slashIndex + 1);
    if (sizePart === '' || linePart === '') return null;
    index++;
  } else {
    index++;
    if (index < tokens.length && tokens[index]!.text === '/') {
      index++;
      if (index >= tokens.length) return null;
      linePart = tokens[index]!.text;
      index++;
    }
  }
  var fontSize = prepareFontSize(sizePart);
  if (fontSize === null) return null;
  var lineHeight = 'normal';
  if (linePart !== null) {
    var parsedLine = prepareLineHeightShorthand(linePart);
    if (parsedLine === null) return null;
    lineHeight = parsedLine;
  }
  if (index >= tokens.length) return null;
  var familyStart = tokens[index]!.start;
  var family = prepareFontFamily(text.slice(familyStart), true);
  if (family === null) return null;
  out.push(['font-style', style === null ? 'normal' : style]);
  if (variant === 'small-caps') {
    out.push(['font-variant-caps', 'small-caps']);
  } else {
    out.push(['font-variant-caps', 'normal']);
  }
  out.push(['font-weight', weight === null ? 'normal' : weight]);
  out.push(['font-width', stretch === null ? 'normal' : stretch]);
  out.push(['font-size', fontSize]);
  out.push(['line-height', lineHeight]);
  out.push(['font-family', family]);
  for (var fr = 0; fr < FONT_SHORTHAND_RESET.length; fr++) {
    out.push([FONT_SHORTHAND_RESET[fr]![0], FONT_SHORTHAND_RESET[fr]![1]]);
  }
  return out;
}

function widthKeywordFromPercent(value: string): string {
  for (var keyword in FONT_WIDTH_KEYWORDS) {
    if (FONT_WIDTH_KEYWORDS[keyword] === value) return keyword;
  }
  return '';
}

export function fontShorthandValue(get: (name: string) => string): string {
  var style = get('font-style') || 'normal';
  var weight = get('font-weight') || 'normal';
  var stretch = get('font-width') || 'normal';
  var size = get('font-size');
  var lineHeight = get('line-height') || 'normal';
  var family = get('font-family');
  if (size === '' || family === '') return '';
  var styleLower = style.toLowerCase();
  var weightLower = weight.toLowerCase();
  var stretchLower = stretch.toLowerCase();
  var sizeLower = size.toLowerCase();
  var lineLower = lineHeight.toLowerCase();
  if (
    /^(?:inherit|initial|unset|revert|revert-layer)$/.test(styleLower) ||
    /^(?:inherit|initial|unset|revert|revert-layer)$/.test(weightLower) ||
    /^(?:inherit|initial|unset|revert|revert-layer)$/.test(stretchLower) ||
    /^(?:inherit|initial|unset|revert|revert-layer)$/.test(sizeLower) ||
    /^(?:inherit|initial|unset|revert|revert-layer)$/.test(lineLower)
  ) {
    return '';
  }
  var variant: string | null = null;
  var caps = get('font-variant-caps');
  var ligatures = get('font-variant-ligatures');
  var numeric = get('font-variant-numeric');
  var eastAsian = get('font-variant-east-asian');
  var alternates = get('font-variant-alternates');
  var position = get('font-variant-position');
  if (
    caps === '' &&
    ligatures === '' &&
    numeric === '' &&
    eastAsian === '' &&
    alternates === '' &&
    position === ''
  ) {
    variant = 'normal';
  } else if (
    (caps === 'normal' || caps === 'small-caps') &&
    (ligatures === 'normal' || ligatures === '') &&
    (numeric === 'normal' || numeric === '') &&
    (eastAsian === 'normal' || eastAsian === '') &&
    (alternates === 'normal' || alternates === '') &&
    (position === 'normal' || position === '')
  ) {
    variant = caps === 'small-caps' ? 'small-caps' : 'normal';
  } else {
    return '';
  }
  var parts: string[] = [];
  if (styleLower !== 'normal') parts.push(style);
  if (variant === 'small-caps') parts.push('small-caps');
  if (weightLower !== 'normal' && weightLower !== '400') parts.push(weight);
  if (stretchLower !== 'normal' && stretchLower !== '100%') {
    var mappedWidth =
      stretchLower.charAt(stretchLower.length - 1) === '%' ? widthKeywordFromPercent(stretch) : '';
    if (mappedWidth !== 'normal') parts.push(mappedWidth !== '' ? mappedWidth : stretch);
  }
  if (lineLower === 'normal') {
    parts.push(size);
  } else {
    parts.push(size + ' / ' + lineHeight);
  }
  parts.push(family);
  return parts.join(' ');
}

function computedWeightItem(raw: string, element: Element): string {
  var lower = raw.trim().toLowerCase();
  if (lower === 'normal') return '400';
  if (lower === 'bold') return '700';
  if (lower === 'bolder' || lower === 'lighter') {
    var parentRaw = parentComputedValue(element, 'font-weight') || '400';
    var parent = Number(parentRaw);
    if (!isFinite(parent)) parent = 400;
    if (lower === 'bolder') {
      if (parent < 350) return '400';
      if (parent < 550) return '700';
      if (parent <= 900) return '900';
      return fmtNum(parent);
    }
    if (parent <= 100) return fmtNum(parent);
    if (parent < 550) return '100';
    if (parent < 750) return '400';
    return '700';
  }
  return raw;
}

function computedFeatureSettings(
  raw: string,
  flexCtx: { fontSize: number; rootFontSize: number },
  element: Element,
): string {
  var lower = raw.trim().toLowerCase();
  if (lower === 'normal') return 'normal';
  var parts = splitCommas(raw);
  if (parts === null) return raw;
  var values: Record<string, { tag: string; value: string }> = {};
  var order: string[] = [];
  for (var i = 0; i < parts.length; i++) {
    var tokens = scanTokens(parts[i]!);
    if (tokens.length === 0) return raw;
    var tagToken = tokens[0]!.text;
    var decoded = decodeString(tagToken);
    if (decoded === null) return raw;
    var value = 1;
    if (tokens.length > 1) {
      var token = tokens[1]!.text.toLowerCase();
      if (token === 'on') value = 1;
      else if (token === 'off') value = 0;
      else if (/^[+-]?\d+$/.test(token)) value = parseInt(token, 10);
      else {
        var evaluated = evaluateMathNumberText(tokens[1]!.text, flexCtx, element, false);
        if (evaluated === null) return raw;
        value = Math.trunc(evaluated);
      }
    }
    var key = decoded;
    if (values[key] === undefined) order.push(key);
    values[key] = { tag: decoded, value: String(value) };
  }
  order.sort(function (a, b) {
    var la = a.toLowerCase();
    var lb = b.toLowerCase();
    return la < lb ? -1 : la > lb ? 1 : 0;
  });
  var out: string[] = [];
  for (var o = 0; o < order.length; o++) {
    var entry = values[order[o]!]!;
    out.push(encodeString(entry.tag) + (entry.value === '1' ? '' : ' ' + entry.value));
  }
  return out.join(', ');
}

function computedVariationSettings(
  raw: string,
  flexCtx: { fontSize: number; rootFontSize: number },
  element: Element,
): string {
  var lower = raw.trim().toLowerCase();
  if (lower === 'normal') return 'normal';
  var parts = splitCommas(raw);
  if (parts === null) return raw;
  var values: Record<string, { tag: string; value: string }> = {};
  var order: string[] = [];
  for (var i = 0; i < parts.length; i++) {
    var tokens = scanTokens(parts[i]!);
    if (tokens.length !== 2) return raw;
    var tag = decodeString(tokens[0]!.text);
    if (tag === null) return raw;
    var valueText = tokens[1]!.text;
    var evaluated: number | null;
    if (/^(?:calc|min|max|clamp|progress|round|mod|rem|abs|sign)\(/i.test(valueText)) {
      evaluated = evaluateMathNumberText(valueText, flexCtx, element, false);
    } else {
      evaluated = Number(valueText);
    }
    if (evaluated === null || !isFinite(evaluated)) return raw;
    if (values[tag] === undefined) order.push(tag);
    values[tag] = { tag: tag, value: fmtNum(evaluated) };
  }
  order.sort(function (a, b) {
    var la = a.toLowerCase();
    var lb = b.toLowerCase();
    return la < lb ? -1 : la > lb ? 1 : 0;
  });
  var out: string[] = [];
  for (var o = 0; o < order.length; o++) {
    var entry = values[order[o]!]!;
    out.push(encodeString(entry.tag) + ' ' + entry.value);
  }
  return out.join(', ');
}

export function finalizeFontProperties(
  items: StyleItem[],
  flexCtx: { fontSize: number; rootFontSize: number; lineHeight?: number; rootLineHeight?: number },
  element: Element,
): void {
  var weightPos = findItem(items, 'font-weight');
  if (weightPos !== -1) {
    var weightRaw = String(items[weightPos]!.value).trim();
    if (weightRaw.toLowerCase() !== 'inherit') {
      var normalizedWeight = computedWeightItem(weightRaw, element);
      var weightNumber: number | null = null;
      var wLower = normalizedWeight.toLowerCase();
      if (wLower === 'normal') weightNumber = 400;
      else if (wLower === 'bold') weightNumber = 700;
      else if (
        /^(?:calc|min|max|clamp|progress|round|mod|rem|abs|sign)\(/i.test(normalizedWeight)
      ) {
        weightNumber = evaluateMathNumberText(normalizedWeight, flexCtx, element, false);
      } else {
        weightNumber = Number(normalizedWeight);
      }
      if (weightNumber !== null && isFinite(weightNumber)) {
        weightNumber = Math.min(1000, Math.max(1, weightNumber));
        items[weightPos]!.value = fmtNum(weightNumber);
      } else {
        items[weightPos]!.value = normalizedWeight;
      }
    }
  }
  var widthPos = findItem(items, 'font-width');
  if (widthPos !== -1) {
    var widthRaw = String(items[widthPos]!.value).trim();
    var widthLower = widthRaw.toLowerCase();
    if (FONT_WIDTH_KEYWORDS[widthLower] !== undefined) {
      items[widthPos]!.value = FONT_WIDTH_KEYWORDS[widthLower]!;
    } else if (/^(?:calc|min|max|clamp|progress)\(/i.test(widthRaw)) {
      var widthPercent = evaluateMathNumberText(widthRaw, flexCtx, element, true);
      if (widthPercent !== null && isFinite(widthPercent)) {
        items[widthPos]!.value = fmtNum(Math.max(0, widthPercent * 100)) + '%';
      }
    } else if (widthLower.charAt(widthLower.length - 1) === '%') {
      var widthNumber = Number(widthLower.slice(0, -1));
      if (isFinite(widthNumber)) items[widthPos]!.value = fmtNum(Math.max(0, widthNumber)) + '%';
    }
  }
  var stylePos = findItem(items, 'font-style');
  if (stylePos !== -1) {
    var styleRaw = String(items[stylePos]!.value).trim();
    var styleLower = styleRaw.toLowerCase();
    if (styleLower.indexOf('oblique ') === 0) {
      var angleText = styleRaw.slice(8).trim();
      var degrees = evaluateAngleDegrees(angleText, flexCtx, element);
      if (degrees !== null && isFinite(degrees)) {
        degrees = Math.min(90, Math.max(-90, degrees));
        items[stylePos]!.value = degrees === 0 ? 'normal' : 'oblique ' + fmtNum(degrees) + 'deg';
      }
    }
  }
  var adjustPos = findItem(items, 'font-size-adjust');
  if (adjustPos !== -1) {
    var adjustRaw = String(items[adjustPos]!.value).trim();
    var adjustLower = adjustRaw.toLowerCase();
    if (adjustLower !== 'none' && adjustLower !== 'inherit') {
      var adjustTokens = scanTokens(adjustRaw);
      var adjustMetric: string | null = null;
      var adjustValue: string | null = null;
      for (var ai = 0; ai < adjustTokens.length; ai++) {
        var at = adjustTokens[ai]!.text;
        var atLower = at.toLowerCase();
        if (SIZE_ADJUST_BASES[atLower] === true) adjustMetric = atLower;
        else if (atLower === 'from-font') adjustValue = 'from-font';
        else adjustValue = at;
      }
      if (adjustMetric === 'ex-height') adjustMetric = null;
      if (adjustValue !== null) {
        var numericAdjust: string;
        if (adjustValue === 'from-font') {
          numericAdjust = adjustMetric === null || adjustMetric === 'cap-height' ? '0.5' : '1';
        } else if (/^(?:calc|min|max|clamp|progress|round|mod|rem|abs|sign)\(/i.test(adjustValue)) {
          var evaluatedAdjust = evaluateMathNumberText(adjustValue, flexCtx, element, false);
          if (evaluatedAdjust === null || !isFinite(evaluatedAdjust)) return;
          evaluatedAdjust = Math.max(0, evaluatedAdjust);
          numericAdjust = fmtNum(evaluatedAdjust);
        } else {
          var parsedAdjust = Number(adjustValue);
          if (!isFinite(parsedAdjust)) return;
          numericAdjust = fmtNum(Math.max(0, parsedAdjust));
        }
        items[adjustPos]!.value =
          adjustMetric === null ? numericAdjust : adjustMetric + ' ' + numericAdjust;
      }
    }
  }
  var featurePos = findItem(items, 'font-feature-settings');
  if (featurePos !== -1) {
    var featureRaw = String(items[featurePos]!.value).trim();
    if (featureRaw.toLowerCase() !== 'inherit') {
      items[featurePos]!.value = computedFeatureSettings(featureRaw, flexCtx, element);
    }
  }
  var palettePos = findItem(items, 'font-palette');
  if (palettePos !== -1) {
    var paletteRaw = String(items[palettePos]!.value).trim();
    if (/^palette-mix\(/i.test(paletteRaw)) {
      var computedPalette = normalizePaletteMix(paletteRaw, flexCtx, element);
      if (computedPalette !== null) items[palettePos]!.value = computedPalette;
    }
  }
  var variationPos = findItem(items, 'font-variation-settings');
  if (variationPos !== -1) {
    var variationRaw = String(items[variationPos]!.value).trim();
    if (variationRaw.toLowerCase() !== 'inherit') {
      items[variationPos]!.value = computedVariationSettings(variationRaw, flexCtx, element);
    }
  }
}

export { numericToken };
