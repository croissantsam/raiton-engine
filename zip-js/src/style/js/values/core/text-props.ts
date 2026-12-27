// Parsing, expansion and computed values of the CSS Text properties that are
// not lengths: wrapping, hyphenation, spacing, transform, autospace and the
// `text-wrap` and `white-space` shorthands.

import { splitValueTokens } from './env';
import { WIDE_KEYWORDS, balanced } from './declaration-grammars';
import { canonicalMathValue, mathValueKind } from './math-canonical';
import { fmtNum, normalizeLength } from './normalize-length';
import type { StyleItem } from './computed-values-types';
import { evaluateMathNumberText } from './zoom-value';

function findTextItem(items: StyleItem[], name: string): number {
  for (var i = 0; i < items.length; i++) {
    if (items[i]!.name === name) return i;
  }
  return -1;
}

function wideLower(text: string): string | null {
  var lower = text.toLowerCase();
  return WIDE_KEYWORDS[lower] === true ? lower : null;
}

function tokensOf(text: string): string[] {
  return splitValueTokens(text);
}

function hasVar(text: string): boolean {
  return /var\(|env\(|attr\(/i.test(text);
}

function rawPassThrough(text: string): string | null {
  return hasVar(text) ? text.trim() : null;
}

var HANGING_KEYWORDS = ['first', 'force-end', 'allow-end', 'last'];

function parseHangingPunctuation(text: string): string | null {
  var wide = wideLower(text);
  if (wide !== null) return wide;
  var pass = rawPassThrough(text);
  if (pass !== null) return pass;
  var tokens = tokensOf(text);
  if (tokens.length === 0) return null;
  if (tokens.length === 1 && tokens[0]!.toLowerCase() === 'none') return 'none';
  var seen: Record<string, boolean> = {};
  var out: string[] = [];
  for (var i = 0; i < tokens.length; i++) {
    var token = tokens[i]!.toLowerCase();
    if (HANGING_KEYWORDS.indexOf(token) === -1) return null;
    if (seen[token] === true) return null;
    seen[token] = true;
    out.push(token);
  }
  if (seen['force-end'] === true && seen['allow-end'] === true) return null;
  return out.join(' ');
}

// Decodes one CSS string token, with its quotes, into its text. Returns null
// for a token that is not one complete string.
function decodeCssStringToken(token: string): string | null {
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

function encodeCssString(value: string): string {
  var out = '"';
  for (var i = 0; i < value.length; i++) {
    var ch = value.charAt(i);
    if (ch === '"' || ch === '\\') out += '\\' + ch;
    else out += ch;
  }
  return out + '"';
}

function parseHyphenateCharacter(text: string): string | null {
  var wide = wideLower(text);
  if (wide !== null) return wide;
  var pass = rawPassThrough(text);
  if (pass !== null) return pass;
  var trimmed = text.trim();
  if (trimmed.toLowerCase() === 'auto') return 'auto';
  var decoded = decodeCssStringToken(trimmed);
  if (decoded === null) return null;
  return encodeCssString(decoded);
}

// Evaluates a constant math integer expression, truncating toward zero.
function mathInteger(token: string): number | null {
  var value = evaluateMathNumberText(token, { fontSize: 16 }, null, false);
  if (value === null || !isFinite(value)) return null;
  return Math.trunc(value);
}

function integerOrAuto(token: string, allowAuto: boolean, minZero: boolean): string | null {
  var lower = token.toLowerCase();
  if (allowAuto && lower === 'auto') return 'auto';
  if (/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(lower)) {
    if (!/^[+-]?\d+$/.test(lower)) return null;
    var value = parseInt(lower, 10);
    if (minZero && value < 0) return null;
    return String(value);
  }
  if (/^[a-z-]+\(/i.test(lower) && mathValueKind(token) === 'number') {
    var folded = mathInteger(token);
    if (folded === null) return null;
    if (minZero && folded < 0) return null;
    return String(folded);
  }
  return null;
}

function parseHyphenateLimitChars(text: string): string | null {
  var wide = wideLower(text);
  if (wide !== null) return wide;
  var pass = rawPassThrough(text);
  if (pass !== null) return pass;
  var tokens = tokensOf(text);
  if (tokens.length === 0 || tokens.length > 3) return null;
  var parts: string[] = [];
  for (var i = 0; i < tokens.length; i++) {
    var parsed = integerOrAuto(tokens[i]!, true, true);
    if (parsed === null) return null;
    parts.push(parsed);
  }
  while (parts.length > 1 && parts[parts.length - 1] === parts[parts.length - 2]) parts.pop();
  return parts.join(' ');
}

function parseHyphenateLimitLines(text: string): string | null {
  var wide = wideLower(text);
  if (wide !== null) return wide;
  var pass = rawPassThrough(text);
  if (pass !== null) return pass;
  var trimmed = text.trim();
  if (trimmed.toLowerCase() === 'no-limit') return 'no-limit';
  var tokens = tokensOf(text);
  if (tokens.length !== 1) return null;
  return integerOrAuto(trimmed, false, true);
}

var TEXT_ALIGN_KEYWORDS = [
  'start',
  'end',
  'left',
  'right',
  'center',
  'justify',
  'match-parent',
  'justify-all',
];

function parseTextAlign(text: string): string | null {
  var wide = wideLower(text);
  if (wide !== null) return wide;
  var pass = rawPassThrough(text);
  if (pass !== null) return pass;
  var lower = text.trim().toLowerCase();
  return TEXT_ALIGN_KEYWORDS.indexOf(lower) === -1 ? null : lower;
}

var TEXT_ALIGN_LAST_KEYWORDS = [
  'auto',
  'start',
  'end',
  'left',
  'right',
  'center',
  'justify',
  'match-parent',
];

function parseTextAlignLast(text: string): string | null {
  var wide = wideLower(text);
  if (wide !== null) return wide;
  var pass = rawPassThrough(text);
  if (pass !== null) return pass;
  var lower = text.trim().toLowerCase();
  return TEXT_ALIGN_LAST_KEYWORDS.indexOf(lower) === -1 ? null : lower;
}

function parseKeyword(text: string, allowed: string[]): string | null {
  var wide = wideLower(text);
  if (wide !== null) return wide;
  var pass = rawPassThrough(text);
  if (pass !== null) return pass;
  var lower = text.trim().toLowerCase();
  return allowed.indexOf(lower) === -1 ? null : lower;
}

var AUTOSPACE_COMPONENTS = ['ideograph-alpha', 'ideograph-numeric', 'punctuation'];

function parseTextAutospace(text: string): string | null {
  var wide = wideLower(text);
  if (wide !== null) return wide;
  var pass = rawPassThrough(text);
  if (pass !== null) return pass;
  var tokens = tokensOf(text);
  if (tokens.length === 0) return null;
  if (tokens.length === 1) {
    var single = tokens[0]!.toLowerCase();
    if (
      single === 'normal' ||
      single === 'no-autospace' ||
      single === 'auto' ||
      AUTOSPACE_COMPONENTS.indexOf(single) !== -1
    ) {
      return single;
    }
    return null;
  }
  var seen: Record<string, boolean> = {};
  var mode: string | null = null;
  var present: string[] = [];
  for (var i = 0; i < tokens.length; i++) {
    var token = tokens[i]!.toLowerCase();
    if (token === 'normal' || token === 'no-autospace' || token === 'auto') return null;
    if (token === 'insert' || token === 'replace') {
      if (mode !== null) return null;
      mode = token;
      continue;
    }
    if (AUTOSPACE_COMPONENTS.indexOf(token) === -1) return null;
    if (seen[token] === true) return null;
    seen[token] = true;
    present.push(token);
  }
  if (present.length === 0) return null;
  var ordered: string[] = [];
  for (var c = 0; c < AUTOSPACE_COMPONENTS.length; c++) {
    if (seen[AUTOSPACE_COMPONENTS[c]!] === true) ordered.push(AUTOSPACE_COMPONENTS[c]!);
  }
  if (mode !== null) ordered.push(mode);
  return ordered.join(' ');
}

function parseTextAutospaceSize(text: string): string | null {
  var wide = wideLower(text);
  if (wide !== null) return wide;
  var pass = rawPassThrough(text);
  if (pass !== null) return pass;
  var trimmed = text.trim();
  if (/^[a-z-]+\(/i.test(trimmed)) {
    if (!balanced(trimmed) || mathValueKind(trimmed) !== 'number') return null;
    return canonicalMathValue(trimmed);
  }
  var match = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.exec(trimmed);
  if (match === null) return null;
  var value = Number(trimmed);
  if (!isFinite(value)) return null;
  return fmtNum(value);
}

var TEXT_FIT_STYLES = ['consistent', 'per-line', 'per-line-all'];

function parseTextFit(text: string): string | null {
  var wide = wideLower(text);
  if (wide !== null) return wide;
  var pass = rawPassThrough(text);
  if (pass !== null) return pass;
  var tokens = tokensOf(text);
  if (tokens.length === 0) return null;
  if (tokens.length === 1 && tokens[0]!.toLowerCase() === 'none') return 'none';
  var first = tokens[0]!.toLowerCase();
  if (first !== 'grow' && first !== 'shrink') return null;
  var style: string | null = null;
  var percent: string | null = null;
  for (var i = 1; i < tokens.length; i++) {
    var token = tokens[i]!;
    var lower = token.toLowerCase();
    if (TEXT_FIT_STYLES.indexOf(lower) !== -1) {
      if (style !== null || percent !== null) return null;
      style = lower;
      continue;
    }
    if (percent === null && /^\d+(?:\.\d+)?%$/.test(lower)) {
      percent = lower;
      continue;
    }
    return null;
  }
  var out = [first];
  if (style !== null) out.push(style);
  if (percent !== null) out.push(percent);
  return out.join(' ');
}

var TEXT_INDENT_KEYWORDS = ['hanging', 'each-line'];

function parseTextIndent(text: string): string | null {
  var wide = wideLower(text);
  if (wide !== null) return wide;
  var pass = rawPassThrough(text);
  if (pass !== null) return pass;
  var tokens = tokensOf(text);
  if (tokens.length === 0) return null;
  var length: string | null = null;
  var hanging = false;
  var eachLine = false;
  for (var i = 0; i < tokens.length; i++) {
    var token = tokens[i]!;
    var lower = token.toLowerCase();
    if (lower === 'hanging') {
      if (hanging) return null;
      hanging = true;
      continue;
    }
    if (lower === 'each-line') {
      if (eachLine) return null;
      eachLine = true;
      continue;
    }
    if (length !== null) return null;
    var parsed = normalizeLength(
      {
        kind: 'length',
        allowUnitlessZero: true,
        allowPercent: true,
        nonneg: false,
        initial: '0px',
      },
      token,
      'specified',
    );
    if (parsed === null) return null;
    length = parsed;
  }
  if (length === null) return null;
  var out = [length];
  if (hanging) out.push('hanging');
  if (eachLine) out.push('each-line');
  return out.join(' ');
}

var TEXT_JUSTIFY_KEYWORDS = ['auto', 'none', 'inter-word', 'inter-character', 'distribute'];

var TRIM_KEYWORDS = ['normal', 'trim-start', 'space-all', 'space-first', 'trim-both', 'trim-all'];

function parseTextSpacing(text: string): string | null {
  var wide = wideLower(text);
  if (wide !== null) return wide;
  var pass = rawPassThrough(text);
  if (pass !== null) return pass;
  var tokens = tokensOf(text);
  if (tokens.length === 0) return null;
  var lowers: string[] = [];
  for (var i = 0; i < tokens.length; i++) lowers.push(tokens[i]!.toLowerCase());
  if (lowers.length === 1) {
    var single = lowers[0]!;
    if (
      single === 'none' ||
      single === 'auto' ||
      single === 'no-autospace' ||
      TRIM_KEYWORDS.indexOf(single) !== -1
    ) {
      return single;
    }
    return null;
  }
  var trim: string | null = null;
  var autospace: string | null = null;
  var normalCount = 0;
  for (var t = 0; t < lowers.length; t++) {
    var token = lowers[t]!;
    if (token === 'none' || token === 'auto') return null;
    if (token === 'no-autospace') {
      if (autospace !== null) return null;
      autospace = 'no-autospace';
      continue;
    }
    if (token === 'normal') {
      normalCount++;
      continue;
    }
    if (TRIM_KEYWORDS.indexOf(token) !== -1) {
      if (trim !== null) return null;
      trim = token;
      continue;
    }
    return null;
  }
  var slots = (trim === null ? 1 : 0) + (autospace === null ? 1 : 0);
  if (normalCount > slots) return null;
  if (normalCount > 0) {
    if (trim === null) trim = 'normal';
    else if (autospace === null) autospace = 'normal';
  }
  if (trim === null) trim = 'normal';
  if (autospace === null) autospace = 'normal';
  if (trim === 'normal' && autospace === 'normal') return 'normal';
  if (trim === 'space-all' && autospace === 'no-autospace') return 'none';
  if (trim === 'normal') return autospace;
  if (autospace === 'normal') return trim;
  return trim + ' ' + autospace;
}

var TEXT_TRANSFORM_CASES = ['capitalize', 'uppercase', 'lowercase'];

function parseTextTransform(text: string): string | null {
  var wide = wideLower(text);
  if (wide !== null) return wide;
  var pass = rawPassThrough(text);
  if (pass !== null) return pass;
  var tokens = tokensOf(text);
  if (tokens.length === 0) return null;
  var lowers: string[] = [];
  for (var i = 0; i < tokens.length; i++) lowers.push(tokens[i]!.toLowerCase());
  if (lowers.length === 1 && (lowers[0] === 'none' || lowers[0] === 'math-auto')) {
    return lowers[0];
  }
  var caseValue: string | null = null;
  var fullWidth = false;
  var fullSizeKana = false;
  for (var t = 0; t < lowers.length; t++) {
    var token = lowers[t]!;
    if (token === 'none' || token === 'math-auto') return null;
    if (TEXT_TRANSFORM_CASES.indexOf(token) !== -1) {
      if (caseValue !== null) return null;
      caseValue = token;
      continue;
    }
    if (token === 'full-width') {
      if (fullWidth) return null;
      fullWidth = true;
      continue;
    }
    if (token === 'full-size-kana') {
      if (fullSizeKana) return null;
      fullSizeKana = true;
      continue;
    }
    return null;
  }
  var out: string[] = [];
  if (caseValue !== null) out.push(caseValue);
  if (fullWidth) out.push('full-width');
  if (fullSizeKana) out.push('full-size-kana');
  return out.length === 0 ? null : out.join(' ');
}

var WHITE_SPACE_TRIMS = ['discard-before', 'discard-after', 'discard-inner'];

function parseWhiteSpaceTrim(text: string): string | null {
  var wide = wideLower(text);
  if (wide !== null) return wide;
  var pass = rawPassThrough(text);
  if (pass !== null) return pass;
  var tokens = tokensOf(text);
  if (tokens.length === 0) return null;
  if (tokens.length === 1 && tokens[0]!.toLowerCase() === 'none') return 'none';
  var seen: Record<string, boolean> = {};
  for (var i = 0; i < tokens.length; i++) {
    var token = tokens[i]!.toLowerCase();
    if (WHITE_SPACE_TRIMS.indexOf(token) === -1) return null;
    if (seen[token] === true) return null;
    seen[token] = true;
  }
  var out: string[] = [];
  for (var t = 0; t < WHITE_SPACE_TRIMS.length; t++) {
    if (seen[WHITE_SPACE_TRIMS[t]!] === true) out.push(WHITE_SPACE_TRIMS[t]!);
  }
  return out.join(' ');
}

function parseWordSpaceTransform(text: string): string | null {
  var wide = wideLower(text);
  if (wide !== null) return wide;
  var pass = rawPassThrough(text);
  if (pass !== null) return pass;
  var tokens = tokensOf(text);
  if (tokens.length === 0) return null;
  if (tokens.length === 1 && tokens[0]!.toLowerCase() === 'none') return 'none';
  var phrase = false;
  var space: string | null = null;
  var out: string[] = [];
  for (var i = 0; i < tokens.length; i++) {
    var token = tokens[i]!.toLowerCase();
    if (token === 'auto-phrase') {
      if (phrase) return null;
      phrase = true;
      out.push(token);
      continue;
    }
    if (token === 'space' || token === 'ideographic-space') {
      if (space !== null) return null;
      space = token;
      out.push(token);
      continue;
    }
    return null;
  }
  if (space === null) return null;
  return out.join(' ');
}

export function expandTextWrapShorthand(text: string): Array<[string, string]> | null {
  var wide = wideLower(text);
  if (wide !== null) {
    return [
      ['text-wrap-mode', wide],
      ['text-wrap-style', wide],
    ];
  }
  if (hasVar(text)) return null;
  var tokens = tokensOf(text);
  if (tokens.length === 0 || tokens.length > 2) return null;
  var mode: string | null = null;
  var style: string | null = null;
  for (var i = 0; i < tokens.length; i++) {
    var token = tokens[i]!.toLowerCase();
    if (token === 'wrap' || token === 'nowrap') {
      if (mode !== null) return null;
      mode = token;
      continue;
    }
    if (token === 'auto' || token === 'balance' || token === 'stable' || token === 'pretty') {
      if (style !== null) return null;
      style = token;
      continue;
    }
    return null;
  }
  return [
    ['text-wrap-mode', mode === null ? 'wrap' : mode],
    ['text-wrap-style', style === null ? 'auto' : style],
  ];
}

export function textWrapShorthandValue(get: (longhand: string) => string): string {
  var mode = get('text-wrap-mode');
  var style = get('text-wrap-style');
  if (mode === '' || style === '') return '';
  var modeLower = mode.toLowerCase();
  var styleLower = style.toLowerCase();
  if (WIDE_KEYWORDS[modeLower] === true || WIDE_KEYWORDS[styleLower] === true) {
    return modeLower === styleLower ? modeLower : '';
  }
  if (modeLower === 'wrap') return styleLower === 'auto' ? 'wrap' : styleLower;
  if (styleLower === 'auto') return modeLower;
  return modeLower + ' ' + styleLower;
}

function expandWhiteSpaceCore(
  tokens: string[],
): { collapse: string; mode: string; trim: string } | null {
  var collapse: string | null = null;
  var mode: string | null = null;
  var trims: Record<string, boolean> = {};
  for (var i = 0; i < tokens.length; i++) {
    var token = tokens[i]!.toLowerCase();
    if (
      token === 'collapse' ||
      token === 'preserve' ||
      token === 'preserve-breaks' ||
      token === 'break-spaces'
    ) {
      if (collapse !== null) return null;
      collapse = token;
      continue;
    }
    if (token === 'wrap' || token === 'nowrap') {
      if (mode !== null) return null;
      mode = token;
      continue;
    }
    if (WHITE_SPACE_TRIMS.indexOf(token) !== -1) {
      if (trims[token] === true) return null;
      trims[token] = true;
      continue;
    }
    return null;
  }
  var trimParts: string[] = [];
  for (var t = 0; t < WHITE_SPACE_TRIMS.length; t++) {
    if (trims[WHITE_SPACE_TRIMS[t]!] === true) trimParts.push(WHITE_SPACE_TRIMS[t]!);
  }
  return {
    collapse: collapse === null ? 'collapse' : collapse,
    mode: mode === null ? 'wrap' : mode,
    trim: trimParts.length === 0 ? 'none' : trimParts.join(' '),
  };
}

var WHITE_SPACE_PREDEFINED: Record<string, [string, string]> = {
  normal: ['collapse', 'wrap'],
  pre: ['preserve', 'nowrap'],
  'pre-wrap': ['preserve', 'wrap'],
  'pre-line': ['preserve-breaks', 'wrap'],
  nowrap: ['collapse', 'nowrap'],
  'break-spaces': ['break-spaces', 'wrap'],
};

export function expandWhiteSpaceShorthand(text: string): Array<[string, string]> | null {
  var wide = wideLower(text);
  if (wide !== null) {
    return [
      ['white-space-collapse', wide],
      ['text-wrap-mode', wide],
      ['white-space-trim', wide],
    ];
  }
  if (hasVar(text)) return null;
  var tokens = tokensOf(text);
  if (tokens.length === 0) return null;
  if (tokens.length === 1) {
    var single = tokens[0]!.toLowerCase();
    if (single === 'normal' || single === 'pre' || single === 'pre-wrap' || single === 'pre-line') {
      var pair = WHITE_SPACE_PREDEFINED[single]!;
      return [
        ['white-space-collapse', pair[0]],
        ['text-wrap-mode', pair[1]],
        ['white-space-trim', 'none'],
      ];
    }
  }
  for (var i = 0; i < tokens.length; i++) {
    var lower = tokens[i]!.toLowerCase();
    if (lower === 'normal' || lower === 'pre' || lower === 'pre-wrap' || lower === 'pre-line') {
      return null;
    }
  }
  var parsed = expandWhiteSpaceCore(tokens);
  if (parsed === null) return null;
  return [
    ['white-space-collapse', parsed.collapse],
    ['text-wrap-mode', parsed.mode],
    ['white-space-trim', parsed.trim],
  ];
}

export function whiteSpaceShorthandValue(get: (longhand: string) => string): string {
  var collapse = get('white-space-collapse');
  var mode = get('text-wrap-mode');
  var trim = get('white-space-trim');
  if (collapse === '' || mode === '' || trim === '') return '';
  var collapseLower = collapse.toLowerCase();
  var modeLower = mode.toLowerCase();
  var trimLower = trim.toLowerCase();
  if (WIDE_KEYWORDS[collapseLower] === true) {
    return collapseLower === modeLower && collapseLower === trimLower ? collapseLower : '';
  }
  if (WIDE_KEYWORDS[modeLower] === true || WIDE_KEYWORDS[trimLower] === true) return '';
  if (trimLower !== 'none' && trimLower !== '') {
    if (collapseLower === 'collapse' && modeLower === 'wrap') return trim;
    var trimmedParts: string[] = [];
    if (collapseLower !== 'collapse') trimmedParts.push(collapse);
    if (modeLower !== 'wrap') trimmedParts.push(mode);
    trimmedParts.push(trim);
    return trimmedParts.join(' ');
  }
  if (collapseLower === 'collapse' && modeLower === 'wrap') return 'normal';
  if (collapseLower === 'collapse') return 'nowrap';
  if (collapseLower === 'preserve') return modeLower === 'nowrap' ? 'pre' : 'pre-wrap';
  if (collapseLower === 'preserve-breaks') {
    return modeLower === 'wrap' ? 'pre-line' : 'preserve-breaks nowrap';
  }
  if (collapseLower === 'break-spaces') {
    return modeLower === 'wrap' ? 'break-spaces' : 'break-spaces nowrap';
  }
  return collapse + ' ' + mode;
}

export function prepareTextProperty(name: string, text: string): string | null | undefined {
  if (name === 'text-wrap') {
    var wrapExpansion = expandTextWrapShorthand(text);
    if (wrapExpansion === null) return null;
    var wrapValues: Record<string, string> = {};
    for (var wi = 0; wi < wrapExpansion.length; wi++) {
      wrapValues[wrapExpansion[wi]![0]] = wrapExpansion[wi]![1];
    }
    return textWrapShorthandValue(function (longhand: string): string {
      return wrapValues[longhand] ?? '';
    });
  }
  if (name === 'white-space') {
    var spaceExpansion = expandWhiteSpaceShorthand(text);
    if (spaceExpansion === null) return null;
    var spaceValues: Record<string, string> = {};
    for (var si = 0; si < spaceExpansion.length; si++) {
      spaceValues[spaceExpansion[si]![0]] = spaceExpansion[si]![1];
    }
    return whiteSpaceShorthandValue(function (longhand: string): string {
      return spaceValues[longhand] ?? '';
    });
  }
  if (name === 'hanging-punctuation') return parseHangingPunctuation(text);
  if (name === 'hyphenate-character') return parseHyphenateCharacter(text);
  if (name === 'hyphenate-limit-chars') return parseHyphenateLimitChars(text);
  if (name === 'hyphenate-limit-lines') return parseHyphenateLimitLines(text);
  if (name === 'hyphens') return parseKeyword(text, ['none', 'manual', 'auto']);
  if (name === 'line-break')
    return parseKeyword(text, ['auto', 'loose', 'normal', 'strict', 'anywhere']);
  if (name === 'text-align' || name === 'text-align-all') return parseTextAlign(text);
  if (name === 'text-align-last') return parseTextAlignLast(text);
  if (name === 'text-autospace') return parseTextAutospace(text);
  if (name === 'text-autospace-size') return parseTextAutospaceSize(text);
  if (name === 'text-fit') return parseTextFit(text);
  if (name === 'text-group-align') {
    return parseKeyword(text, ['none', 'start', 'end', 'left', 'right', 'center']);
  }
  if (name === 'text-indent') return parseTextIndent(text);
  if (name === 'text-justify') return parseKeyword(text, TEXT_JUSTIFY_KEYWORDS);
  if (name === 'text-spacing') return parseTextSpacing(text);
  if (name === 'text-spacing-trim') {
    return parseKeyword(text, [
      'normal',
      'auto',
      'space-all',
      'trim-both',
      'trim-all',
      'trim-start',
      'space-first',
    ]);
  }
  if (name === 'text-transform') return parseTextTransform(text);
  if (name === 'text-wrap-mode') return parseKeyword(text, ['wrap', 'nowrap']);
  if (name === 'text-wrap-style')
    return parseKeyword(text, ['auto', 'balance', 'stable', 'pretty']);
  if (name === 'white-space-collapse') {
    return parseKeyword(text, ['collapse', 'preserve', 'preserve-breaks', 'break-spaces']);
  }
  if (name === 'white-space-trim') return parseWhiteSpaceTrim(text);
  if (name === 'word-space-transform') return parseWordSpaceTransform(text);
  if (name === 'wrap-inside') return parseKeyword(text, ['auto', 'avoid']);
  return undefined;
}

// Applies the computed-value steps of these properties after the cascade.
export function finalizeTextProperties(
  items: StyleItem[],
  flexCtx: { fontSize: number; rootFontSize: number },
  element: Element,
): void {
  var fitPosition = findTextItem(items, 'text-fit');
  if (fitPosition !== -1) {
    var fitValue = String(items[fitPosition]!.value);
    var fitLower = fitValue.trim().toLowerCase();
    if (fitLower === 'grow consistent' || fitLower === 'shrink consistent') {
      items[fitPosition]!.value = fitLower.slice(0, -11);
    } else if (fitLower.indexOf(' consistent ') !== -1) {
      items[fitPosition]!.value = fitLower.replace(' consistent ', ' ');
    }
  }
  var justifyPosition = findTextItem(items, 'text-justify');
  if (justifyPosition !== -1) {
    if (String(items[justifyPosition]!.value).trim().toLowerCase() === 'distribute') {
      items[justifyPosition]!.value = 'inter-character';
    }
  }
  var alignPosition = findTextItem(items, 'text-align');
  if (alignPosition !== -1) {
    if (String(items[alignPosition]!.value).trim().toLowerCase() === 'match-parent') {
      var parent: Node | null =
        element.assignedSlot !== null && element.assignedSlot !== undefined
          ? element.assignedSlot
          : element.parentNode;
      if (parent !== null && parent !== undefined && parent.nodeType === 11) {
        var host = (parent as ShadowRoot).host;
        if (host !== null && host !== undefined) parent = host;
      }
      var resolved = 'start';
      if (parent !== null && parent !== undefined && parent.nodeType === 1) {
        var parentValue = (
          globalThis as unknown as {
            getComputedStyle: (element: Element) => CSSStyleDeclaration;
          }
        )
          .getComputedStyle(parent as Element)
          .getPropertyValue('text-align')
          .trim();
        if (parentValue !== '' && parentValue !== 'match-parent') resolved = parentValue;
      }
      items[alignPosition]!.value = resolved;
    }
  }
  var autoSizePosition = findTextItem(items, 'text-autospace-size');
  if (autoSizePosition !== -1) {
    var autoSizeRaw = String(items[autoSizePosition]!.value).trim();
    if (/[a-z(]/i.test(autoSizeRaw)) {
      var evaluated = evaluateMathNumberText(autoSizeRaw, flexCtx, element, false);
      if (evaluated !== null && isFinite(evaluated)) {
        items[autoSizePosition]!.value = fmtNum(evaluated);
      }
    }
  }
}
