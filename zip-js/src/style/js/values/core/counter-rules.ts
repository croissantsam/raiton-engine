import { S, SHEETS } from './state';
import { parse, put, toUnsignedLong } from './properties';
import { prepareDeclaration } from './declaration';
import type { StyleItem } from './computed-values';
import { canonicalNestedSelector, canonicalSelector } from './selector-text';
import { validLocationPrelude, validNavigationPrelude } from './navigation-rules';
import { parseContainerAtPrelude } from './container-query';
import { fontPaletteRuleName } from './font-descriptors';
import { atPropertyDefinition, syntaxStringForRule } from './registered-properties';
import { isMarginAtName, validPagePrelude } from './page';

export interface MediaListLike {
  length: number;
  item(index: number): string;
  mediaText?: string;
}

export interface StyleSheetListLike extends Array<unknown> {
  item?: (index: number) => unknown;
}

export interface ParsedRule {
  importPrelude?: string;
  importHref?: string;
  atPrelude?: string;
  atBody?: string;
  selectorText?: string;
  declarations?: StyleItem[];
  prelude?: string;
  mediaText?: string;
  cssText?: string;
  children?: ParsedRule[];
  __zipNestedDeclarations?: boolean;
  __zipCounter?: unknown;
  [key: string]: unknown;
}

export function parseLayerNamePath(name: string): string[] | null {
  var trimmed = name.trim();
  if (trimmed === '') return null;
  var parts = trimmed.split('.');
  for (var index = 0; index < parts.length; index++) {
    if (!/^(?:--|-?[A-Za-z_])[A-Za-z0-9_-]*$/.test(parts[index]!)) return null;
  }
  return parts;
}

export function parseLayerStatementNames(prelude: string): string[] | null {
  var trimmed = prelude.trim();
  if (!/^@layer\b/i.test(trimmed)) return null;
  var rest = trimmed.replace(/^@layer\b/i, '').trim();
  if (rest === '') return null;
  var parts = rest.split(',');
  var names: string[] = [];
  for (var index = 0; index < parts.length; index++) {
    var part = parts[index]!.trim();
    if (parseLayerNamePath(part) === null) return null;
    names.push(part);
  }
  return names;
}

function readParenGroup(text: string, start: number): { inner: string; next: number } | null {
  if (text.charAt(start) !== '(') return null;
  var depth = 0;
  var quote = '';
  for (var index = start; index < text.length; index++) {
    var ch = text.charAt(index);
    if (quote !== '') {
      if (ch === '\\') index++;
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
      if (depth === 0) return { inner: text.slice(start + 1, index), next: index + 1 };
    }
  }
  return null;
}

function scopeSelectorListValid(inner: string): boolean {
  if (inner.trim() === '') return false;
  var depth = 0;
  var quote = '';
  var part = '';
  var parts: string[] = [];
  for (var index = 0; index < inner.length; index++) {
    var ch = inner.charAt(index);
    if (quote !== '') {
      part += ch;
      if (ch === '\\' && index + 1 < inner.length) {
        part += inner.charAt(++index);
        continue;
      }
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      part += ch;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth < 0) return false;
    } else if (ch === ',' && depth === 0) {
      parts.push(part);
      part = '';
      continue;
    }
    part += ch;
  }
  if (depth !== 0 || quote !== '') return false;
  parts.push(part);
  for (var partIndex = 0; partIndex < parts.length; partIndex++) {
    var selector = parts[partIndex]!.trim();
    if (selector === '') return false;
    var skeleton = '';
    var bracketDepth = 0;
    var selectorQuote = '';
    for (var sc = 0; sc < selector.length; sc++) {
      var sch = selector.charAt(sc);
      if (selectorQuote !== '') {
        if (sch === '\\' && sc + 1 < selector.length) {
          sc++;
          skeleton += ' ';
          continue;
        }
        if (sch === selectorQuote) selectorQuote = '';
        skeleton += ' ';
        continue;
      }
      if (sch === '"' || sch === "'") {
        selectorQuote = sch;
        skeleton += ' ';
        continue;
      }
      if (sch === '[') {
        bracketDepth++;
        skeleton += ' ';
        continue;
      }
      if (sch === ']' && bracketDepth > 0) {
        bracketDepth--;
        skeleton += ' ';
        continue;
      }
      skeleton += bracketDepth === 0 ? sch : ' ';
    }
    if (/<>|>>|<<|::/.test(skeleton)) return false;
    if (/\bslotted\s*\(/i.test(skeleton)) return false;
  }
  return true;
}

export function parseScopePrelude(prelude: string): { start: string; end: string } | null {
  if (!/^@scope(?:\s|$|\()/i.test(prelude.trim())) return null;
  var rest = prelude
    .trim()
    .replace(/^@scope/i, '')
    .trim();
  if (rest === '') return { start: '', end: '' };
  var start = '';
  var end = '';
  if (rest.charAt(0) === '(') {
    var startGroup = readParenGroup(rest, 0);
    if (startGroup === null) return null;
    if (!scopeSelectorListValid(startGroup.inner)) return null;
    start = '(' + startGroup.inner + ')';
    rest = rest.slice(startGroup.next).trim();
  } else if (!/^to(?![A-Za-z0-9_-])/i.test(rest)) {
    return null;
  }
  if (rest !== '') {
    if (!/^to(?![A-Za-z0-9_-])/i.test(rest)) return null;
    var afterTo = rest.slice(2).trim();
    var endGroup = readParenGroup(afterTo, 0);
    if (endGroup === null) return null;
    if (!scopeSelectorListValid(endGroup.inner)) return null;
    if (afterTo.slice(endGroup.next).trim() !== '') return null;
    end = '(' + endGroup.inner + ')';
  }
  return { start: start, end: end };
}

function validAtPropertyPrelude(prelude: string, body: string): boolean {
  var match = /^@property[\t\n\f\r ]+([\s\S]+)$/i.exec(prelude.trim());
  if (match === null) return false;
  var name = match[1]!.trim();
  if (name === '' || (/[\s\t\n\r\f]/.test(name) && !name.startsWith('--'))) return false;
  var items = parse(body);
  var syntax: string | null = null;
  var inherits: string | null = null;
  var initial: string | null = null;
  var hasInitialDescriptor = false;
  for (var index = 0; index < items.length; index++) {
    var item = items[index]!;
    if (item.name === 'syntax') syntax = syntaxStringForRule(String(item.value));
    else if (item.name === 'inherits') inherits = String(item.value);
    else if (item.name === 'initial-value') {
      initial = String(item.value);
      hasInitialDescriptor = true;
    }
  }
  if (!hasInitialDescriptor && /(?:^|;)\s*initial-value\s*:/i.test(body)) initial = '';
  return atPropertyDefinition(name, syntax, inherits, initial) !== null;
}

export function validAtRulePrelude(prelude: string): boolean {
  var trimmed = prelude.trim();
  var match = /^@([a-z-]+)/i.exec(trimmed);
  if (match === null) return false;
  var name = match[1]!.toLowerCase();
  if (name === 'scope') return parseScopePrelude(trimmed) !== null;
  if (name === 'container') return parseContainerAtPrelude(trimmed) !== null;
  if (name === 'page') return validPagePrelude(trimmed);
  if (name === 'location') return validLocationPrelude(trimmed);
  if (name === 'navigation') return validNavigationPrelude(trimmed);
  if (name === 'starting-style') {
    return trimmed.replace(/^@starting-style\b/i, '').trim() === '';
  }
  if (name === 'keyframes' || name === '-webkit-keyframes') {
    var keyRest = trimmed.replace(/^@[a-z-]*keyframes\b/i, '').trim();
    if (keyRest === '') return false;
    var keyFirst = keyRest.charAt(0);
    if (keyFirst === '"' || keyFirst === "'") {
      return keyRest.length >= 3 && keyRest.charAt(keyRest.length - 1) === keyFirst;
    }
    if (!/^(?:--|-?[A-Za-z_])[A-Za-z0-9_-]*$/.test(keyRest)) return false;
    var keyLower = keyRest.toLowerCase();
    return (
      keyLower !== 'none' &&
      keyLower !== 'initial' &&
      keyLower !== 'inherit' &&
      keyLower !== 'unset' &&
      keyLower !== 'revert' &&
      keyLower !== 'revert-layer' &&
      keyLower !== 'default'
    );
  }
  if (isMarginAtName(name)) return false;
  if (name === 'layer') {
    var rest = trimmed.replace(/^@layer\b/i, '').trim();
    if (rest === '') return true;
    return parseLayerNamePath(rest) !== null;
  }
  return true;
}

export var COUNTER_STYLE_FORBIDDEN = [
  'initial',
  'inherit',
  'unset',
  'revert',
  'revert-layer',
  'default',
  'none',
  'decimal',
  'disc',
  'circle',
  'square',
  'disclosure-open',
  'disclosure-closed',
];

export var COUNTER_STYLE_PREDEFINED = [
  'arabic-indic',
  'armenian',
  'bengali',
  'cambodian',
  'khmer',
  'cjk-decimal',
  'devanagari',
  'georgian',
  'gujarati',
  'gurmukhi',
  'hebrew',
  'kannada',
  'lao',
  'malayalam',
  'mongolian',
  'myanmar',
  'oriya',
  'persian',
  'lower-roman',
  'upper-roman',
  'tamil',
  'telugu',
  'thai',
  'tibetan',
  'decimal-leading-zero',
  'lower-alpha',
  'lower-latin',
  'upper-alpha',
  'upper-latin',
  'lower-greek',
  'hiragana',
  'hiragana-iroha',
  'katakana',
  'katakana-iroha',
  'cjk-earthly-branch',
  'cjk-heavenly-stem',
  'japanese',
  'japanese-formal',
  'korean-hangul',
  'korean-hanja',
  'korean-hanja-formal',
  'simp-chinese',
  'simp-chinese-formal',
  'trad-chinese',
  'trad-chinese-formal',
  'ethiopic-numeric',
  'nko-ordinal',
];

// Every predefined counter style name, including the non-overridable ones and
// the legacy aliases, mapped to its canonical lower-case name.
var PREDEFINED_CANONICAL: Record<string, string> = {
  decimal: 'decimal',
  disc: 'disc',
  circle: 'circle',
  square: 'square',
  'disclosure-open': 'disclosure-open',
  'disclosure-closed': 'disclosure-closed',
  'japanese-informal': 'japanese',
  'korean-hangul-formal': 'korean-hangul',
  'korean-hanja-informal': 'korean-hanja',
  'simp-chinese-informal': 'simp-chinese',
  'trad-chinese-informal': 'trad-chinese',
  'cjk-ideographic': 'trad-chinese',
};
for (
  var predefinedIndex = 0;
  predefinedIndex < COUNTER_STYLE_PREDEFINED.length;
  predefinedIndex++
) {
  PREDEFINED_CANONICAL[COUNTER_STYLE_PREDEFINED[predefinedIndex]!] =
    COUNTER_STYLE_PREDEFINED[predefinedIndex]!;
}

export function predefinedCounterStyleName(lower: string): string | null {
  var canonical = PREDEFINED_CANONICAL[lower];
  return canonical === undefined ? null : canonical;
}

var COUNTER_STYLE_WIDE = ['initial', 'inherit', 'unset', 'revert', 'revert-layer', 'revert-rule'];

// Consumes one CSS escape at `index` and returns the index after it.
function escapeEnd(word: string, index: number): number {
  var next = index + 1;
  if (next >= word.length) return next;
  if (/[0-9a-fA-F]/.test(word.charAt(next))) {
    var digits = 0;
    while (next < word.length && digits < 6 && /[0-9a-fA-F]/.test(word.charAt(next))) {
      next++;
      digits++;
    }
    if (next < word.length && /[ \t\n\r\f]/.test(word.charAt(next))) {
      if (word.charAt(next) === '\r' && word.charAt(next + 1) === '\n') next += 2;
      else next++;
    }
    return next;
  }
  return next + 1;
}

function decodeCounterEscapes(word: string): string {
  var out = '';
  var index = 0;
  while (index < word.length) {
    var ch = word.charAt(index);
    if (ch !== '\\') {
      out += ch;
      index++;
      continue;
    }
    var end = escapeEnd(word, index);
    var body = word.slice(index + 1, end);
    var hex = /^[0-9a-fA-F]{1,6}/.exec(body);
    if (hex !== null) {
      var code = parseInt(hex[0], 16);
      if (code > 0 && code <= 0x10ffff) out += String.fromCodePoint(code);
    } else if (body !== '') {
      out += body.charAt(0);
    }
    index = end;
  }
  return out;
}

function identSkeleton(word: string): string | null {
  if (word === '') return null;
  var out = '';
  var index = 0;
  while (index < word.length) {
    var ch = word.charAt(index);
    if (ch === '\\') {
      if (index + 1 >= word.length) return null;
      var next = word.charAt(index + 1);
      if (next === '\n' || next === '\r' || next === '\f') return null;
      out += 'x';
      index = escapeEnd(word, index);
      continue;
    }
    if (/[A-Za-z0-9_\-\u0080-\uFFFF]/.test(ch)) {
      out += ch;
      index++;
      continue;
    }
    return null;
  }
  return out;
}

export function counterStyleIdent(word: string): boolean {
  var skeleton = identSkeleton(word);
  if (skeleton === null) return false;
  if (/^\d/.test(skeleton) || /^-\d/.test(skeleton)) return false;
  return true;
}

// A name used to define a counter style: no CSS-wide keyword, `none`,
// `default` or non-overridable name; predefined names are ASCII-lowercased.
export function counterStyleRuleName(word: string): string | null {
  if (!counterStyleIdent(word)) return null;
  var lower = decodeCounterEscapes(word).toLowerCase();
  if (COUNTER_STYLE_FORBIDDEN.indexOf(lower) !== -1) return null;
  if (COUNTER_STYLE_WIDE.indexOf(lower) !== -1) return null;
  var canonical = PREDEFINED_CANONICAL[lower];
  if (canonical !== undefined && canonical === lower) return lower;
  return word;
}

// A counter style name used by a descriptor: `none`, `default` and CSS-wide
// keywords are invalid, while non-overridable predefined names stay valid.
function counterStyleReference(word: string): string | null {
  if (!counterStyleIdent(word)) return null;
  var lower = decodeCounterEscapes(word).toLowerCase();
  if (lower === 'none' || lower === 'default') return null;
  if (COUNTER_STYLE_WIDE.indexOf(lower) !== -1) return null;
  var predefined = predefinedCounterStyleName(lower);
  if (predefined !== null) return predefined;
  return word;
}

function readSymbolString(source: string, start: number): { token: string; next: number } | null {
  var quote = source.charAt(start);
  var index = start + 1;
  while (index < source.length) {
    var ch = source.charAt(index);
    if (ch === '\\') {
      index = escapeEnd(source, index);
      continue;
    }
    if (ch === quote) return { token: source.slice(start, index + 1), next: index + 1 };
    index++;
  }
  return null;
}

function canonicalImageFunction(raw: string): string {
  var open = raw.indexOf('(');
  var name = raw.slice(0, open);
  var inner = raw.slice(open + 1, raw.length - 1).trim();
  if (name.toLowerCase() === 'url') {
    if (inner === '') return '';
    if (inner.charAt(0) === '"' || inner.charAt(0) === "'") return 'url(' + inner + ')';
    return 'url("' + inner + '")';
  }
  return name + '(' + inner + ')';
}

// Reads one <symbol> token: a string, an image function or a custom ident.
function readSymbolToken(source: string, start: number): { token: string; next: number } | null {
  var ch = source.charAt(start);
  if (ch === '"' || ch === "'") return readSymbolString(source, start);
  var index = start;
  while (index < source.length) {
    var current = source.charAt(index);
    if (current === '\\') {
      index = escapeEnd(source, index);
      continue;
    }
    if (current === '(') {
      var depth = 0;
      var quote = '';
      var cursor = index;
      while (cursor < source.length) {
        var inside = source.charAt(cursor);
        if (quote !== '') {
          if (inside === '\\') {
            cursor = escapeEnd(source, cursor);
            continue;
          }
          if (inside === quote) quote = '';
          cursor++;
          continue;
        }
        if (inside === '"' || inside === "'") {
          quote = inside;
          cursor++;
          continue;
        }
        if (inside === '(') depth++;
        else if (inside === ')') {
          depth--;
          if (depth === 0) {
            var token = canonicalImageFunction(source.slice(start, cursor + 1));
            return token === '' ? null : { token: token, next: cursor + 1 };
          }
        }
        cursor++;
      }
      return null;
    }
    if (/\s/.test(current)) break;
    index++;
  }
  if (index === start) return null;
  return { token: source.slice(start, index), next: index };
}

export function parseCounterSymbols(text: unknown): string[] | null {
  var source = String(text);
  var symbols: string[] = [];
  var index = 0;
  while (index < source.length) {
    while (index < source.length && /\s/.test(source.charAt(index))) index++;
    if (index >= source.length) break;
    var read = readSymbolToken(source, index);
    if (read === null) return null;
    var token = read.token;
    var ch = token.charAt(0);
    if (ch !== '"' && ch !== "'" && token.indexOf('(') === -1) {
      if (!counterStyleIdent(token)) return null;
      var lower = decodeCounterEscapes(token).toLowerCase();
      if (lower === 'default' || COUNTER_STYLE_WIDE.indexOf(lower) !== -1) return null;
    }
    symbols.push(token);
    index = read.next;
  }
  return symbols.length === 0 ? null : symbols;
}

export function parseCounterSystem(text: unknown): string | null {
  var value = String(text).trim().replace(/\s+/g, ' ');
  if (/^(cyclic|numeric|alphabetic|symbolic|additive)$/i.test(value)) {
    return value.toLowerCase();
  }
  var fixed = /^fixed(?:\s+([+-]?\d+))?$/i.exec(value);
  if (fixed !== null) {
    return fixed[1] === undefined ? 'fixed' : 'fixed ' + String(parseInt(fixed[1], 10));
  }
  var ext = /^extends\s+(\S+)$/i.exec(value);
  if (ext !== null) {
    var target = counterStyleReference(ext[1]!);
    if (target === null) return null;
    return 'extends ' + target;
  }
  return null;
}

function parseCounterWeightedSymbol(part: string): { weight: number; symbol: string } | null {
  var first = /^([+-]?\d+)\s+([\s\S]+)$/.exec(part);
  if (first !== null) {
    var symbols = parseCounterSymbols(first[2]);
    if (symbols !== null && symbols.length === 1) {
      return { weight: parseInt(first[1]!, 10), symbol: symbols[0]! };
    }
  }
  var second = /^([\s\S]+?)\s+([+-]?\d+)$/.exec(part);
  if (second !== null) {
    var prefix = parseCounterSymbols(second[1]);
    if (prefix !== null && prefix.length === 1) {
      return { weight: parseInt(second[2]!, 10), symbol: prefix[0]! };
    }
  }
  return null;
}

export function parseCounterAdditive(text: unknown): string | null {
  var parts = String(text).split(',');
  var entries: string[] = [];
  var previous: number | null = null;
  for (var index = 0; index < parts.length; index++) {
    var part = parts[index]!.trim();
    if (part === '') return null;
    var parsed = parseCounterWeightedSymbol(part);
    if (parsed === null) return null;
    var weight = parsed.weight;
    if (weight < 0) return null;
    if (previous !== null && weight >= previous) return null;
    previous = weight;
    entries.push(weight + ' ' + parsed.symbol);
  }
  return entries.length === 0 ? null : entries.join(', ');
}

export function parseCounterRange(text: unknown): string | null {
  var value = String(text).trim();
  if (/^auto$/i.test(value)) return 'auto';
  var parts = value.split(',');
  var out: string[] = [];
  for (var index = 0; index < parts.length; index++) {
    var words = parts[index]!.trim().split(/\s+/);
    if (words.length !== 2) return null;
    var first: number;
    if (/^[+-]?\d+$/.test(words[0]!)) first = parseInt(words[0]!, 10);
    else if (/^infinite$/i.test(words[0]!)) first = Infinity;
    else return null;
    var second: number;
    if (/^[+-]?\d+$/.test(words[1]!)) {
      second = parseInt(words[1]!, 10);
    } else if (/^infinite$/i.test(words[1]!)) {
      second = Infinity;
    } else {
      return null;
    }
    if (first !== Infinity && second !== Infinity && second < first) return null;
    out.push(
      (first === Infinity ? 'infinite' : String(first)) +
        ' ' +
        (second === Infinity ? 'infinite' : String(second)),
    );
  }
  return out.length === 0 ? null : out.join(', ');
}

export function parseCounterPad(text: unknown): string | null {
  var parsed = parseCounterWeightedSymbol(String(text).trim());
  if (parsed === null || parsed.weight < 0) return null;
  return parsed.weight + ' ' + parsed.symbol;
}

export function parseCounterNegative(text: unknown): string | null {
  var symbols = parseCounterSymbols(text);
  if (symbols === null || symbols.length > 2) return null;
  return symbols.join(' ');
}

export function parseCounterFallback(text: unknown): string | null {
  return counterStyleReference(String(text).trim());
}

export function parseCounterSpeakAs(text: unknown): string | null {
  var value = String(text).trim();
  if (value === '' || /\s/.test(value)) return null;
  var lower = value.toLowerCase();
  if (
    lower === 'auto' ||
    lower === 'bullets' ||
    lower === 'numbers' ||
    lower === 'words' ||
    lower === 'spell-out'
  ) {
    return lower;
  }
  return counterStyleReference(value);
}

export function counterStyleSystemName(value: unknown): string {
  if (value === undefined || value === '') return '';
  return String(value).trim().split(/\s+/)[0]!.toLowerCase();
}

export function syncCounterRule(rule: Record<string, unknown>): void {
  var sheet = (rule as { __zipSheet?: unknown }).__zipSheet;
  if (sheet === undefined || SHEETS === undefined) return;
  var state = SHEETS.get(sheet as object);
  if (state === undefined || state.ownerNode === undefined || state.ownerNode === null) return;
  var parts = [];
  for (var index = 0; index < state.rules.length; index++) {
    if (state.rules[index] && typeof state.rules[index].cssText === 'string') {
      parts.push(state.rules[index].cssText);
    }
  }
  state.ownerNode.textContent = parts.join('\n');
}

export function makeCounterStyleRule(name: unknown, body: unknown): Record<string, unknown> {
  var rule = Object.create(CSSCounterStyleRule.prototype);
  var ruleName = String(name).trim();
  var data = {
    name: counterStyleRuleName(ruleName) || ruleName,
    system: '',
    symbols: '',
    additiveSymbols: '',
    negative: '',
    prefix: '',
    suffix: '',
    range: '',
    pad: '',
    fallback: '',
    speakAs: '',
  };
  Object.defineProperty(rule, '__zipCounter', { value: data, configurable: true });
  var declarations = parse(String(body));
  for (var index = 0; index < declarations.length; index++) {
    var item = declarations[index];
    if (item === null || item === undefined || item.important === true) continue;
    var property = String(item.name).toLowerCase();
    var value = String(item.value).trim();
    if (property === 'system') data.system = parseCounterSystem(value) || data.system;
    else if (property === 'symbols')
      data.symbols = parseCounterSymbols(value)
        ? parseCounterSymbols(value)!.join(' ')
        : data.symbols;
    else if (property === 'additive-symbols')
      data.additiveSymbols = parseCounterAdditive(value) || data.additiveSymbols;
    else if (property === 'negative') data.negative = parseCounterNegative(value) || data.negative;
    else if (property === 'prefix') {
      var prefix = parseCounterSymbols(value);
      if (prefix && prefix.length === 1) data.prefix = prefix[0]!;
    } else if (property === 'suffix') {
      var suffix = parseCounterSymbols(value);
      if (suffix && suffix.length === 1) data.suffix = suffix[0]!;
    } else if (property === 'range') data.range = parseCounterRange(value) || data.range;
    else if (property === 'pad') data.pad = parseCounterPad(value) || data.pad;
    else if (property === 'fallback') data.fallback = parseCounterFallback(value) || data.fallback;
    else if (property === 'speak-as') {
      var speakAs = parseCounterSpeakAs(value);
      if (speakAs !== null) data.speakAs = speakAs;
    }
  }
  return rule;
}

export function CSSCounterStyleRule() {
  throw new TypeError('Illegal constructor');
}

export function counterData(rule: object): Record<string, string> {
  if (
    rule === null ||
    typeof rule !== 'object' ||
    (rule as { __zipCounter?: Record<string, string> }).__zipCounter === undefined
  ) {
    throw new TypeError('Illegal invocation');
  }
  return (rule as { __zipCounter?: Record<string, string> }).__zipCounter!;
}

export function counterGetter(property: string, key?: string): () => string {
  var getter = function (this: Record<string, string>): string {
    return counterData(this)[key || property]!;
  };
  Object.defineProperty(getter, 'name', { value: 'get ' + property, configurable: true });
  return getter;
}

export var COUNTER_DESCRIPTORS = [
  ['system', 'system'],
  ['symbols', 'symbols'],
  ['additiveSymbols', 'additive-symbols'],
  ['negative', 'negative'],
  ['prefix', 'prefix'],
  ['suffix', 'suffix'],
  ['range', 'range'],
  ['pad', 'pad'],
  ['fallback', 'fallback'],
  ['speakAs', 'speak-as'],
];

function skipStyleTrivia(source: string, index: number): number {
  while (index < source.length) {
    var ch = source.charAt(index);
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f') {
      index++;
    } else if (source.slice(index, index + 2) === '/*') {
      var close = source.indexOf('*/', index + 2);
      index = close === -1 ? source.length : close + 2;
    } else {
      break;
    }
  }
  return index;
}

interface StyleBlockResult {
  items: StyleItem[];
  children: ParsedRule[];
}

// Parses a style rule body into its own declarations and its nested rules and
// nested declaration groups. Declarations after a nested rule live in a
// CSSNestedDeclarations child.
export function parseStyleBlock(source: string, implicit = true): StyleBlockResult {
  var items: StyleItem[] = [];
  var children: ParsedRule[] = [];
  var declarationTexts: string[] = [];
  var seenChild = false;
  var index = 0;

  function flushDeclarations(): void {
    if (declarationTexts.length === 0) return;
    var parsed: StyleItem[] = [];
    for (var textIndex = 0; textIndex < declarationTexts.length; textIndex++) {
      var parsedOne = parse(declarationTexts[textIndex]!);
      for (var oneIndex = 0; oneIndex < parsedOne.length; oneIndex++) {
        var parsedItem = parsedOne[oneIndex]!;
        if (parsedItem.name === 'page-orientation') continue;
        if (
          parsedItem.name.slice(0, 2) !== '--' &&
          prepareDeclaration(parsedItem.name, parsedItem.value, null) === null
        ) {
          continue;
        }
        put(parsed, parsedItem.name, parsedItem.value, parsedItem.important);
      }
    }
    declarationTexts = [];
    if (parsed.length === 0) return;
    if (!seenChild) {
      for (var pi = 0; pi < parsed.length; pi++) items.push(parsed[pi]!);
    } else {
      children.push({ __zipNestedDeclarations: true, declarations: parsed });
    }
  }

  while (index < source.length) {
    index = skipStyleTrivia(source, index);
    if (index >= source.length) break;
    var start = index;
    var nameMatch = /^(--[A-Za-z0-9_\u0080-\uFFFF-]+|-?[A-Za-z][A-Za-z0-9-]*)/.exec(
      source.slice(start),
    );
    var isDeclaration = false;
    var isCustom = false;
    var afterName = -1;
    if (nameMatch !== null) {
      afterName = skipStyleTrivia(source, start + nameMatch[1]!.length);
      if (source.charAt(afterName) === ':') {
        isDeclaration = true;
        isCustom = nameMatch[1]!.slice(0, 2) === '--';
      }
    }
    if (isDeclaration && !isCustom) {
      // A standard property cannot hold a top-level block, so a prelude with
      // a block (such as `color:hover {}`) is a nested style rule instead.
      // A single leading block that contains the whole value, such as
      // `color: { var(--x) }`, stays a declaration.
      var probe = afterName + 1;
      var probeQuote = '';
      var probeParens = 0;
      while (probe < source.length) {
        var probeCh = source.charAt(probe);
        if (probeQuote !== '') {
          if (probeCh === '\\') probe++;
          else if (probeCh === probeQuote) probeQuote = '';
          probe++;
          continue;
        }
        if (source.slice(probe, probe + 2) === '/*') {
          var probeClose = source.indexOf('*/', probe + 2);
          probe = probeClose === -1 ? source.length : probeClose + 2;
          continue;
        }
        if (probeCh === '"' || probeCh === "'") probeQuote = probeCh;
        else if (probeCh === '(') probeParens++;
        else if (probeCh === ')') probeParens = Math.max(0, probeParens - 1);
        if (probeParens === 0 && probeCh === ';') break;
        if (probeParens === 0 && probeCh === '{') {
          // A block followed by `;` ends a declaration (valid only when the
          // whole value is a block or var()). Otherwise this is a nested rule
          // such as `color:hover {}`.
          var leadCursor = probe;
          var leadDepth = 0;
          var leadQuote = '';
          while (leadCursor < source.length) {
            var leadCh = source.charAt(leadCursor);
            if (leadQuote !== '') {
              if (leadCh === '\\') {
                leadCursor += 2;
                continue;
              }
              if (leadCh === leadQuote) leadQuote = '';
              leadCursor++;
              continue;
            }
            if (leadCh === '"' || leadCh === "'") {
              leadQuote = leadCh;
              leadCursor++;
              continue;
            }
            if (leadCh === '{') leadDepth++;
            else if (leadCh === '}') {
              leadDepth--;
              if (leadDepth === 0) {
                leadCursor++;
                break;
              }
            }
            leadCursor++;
          }
          var afterLead = skipStyleTrivia(source, leadCursor);
          if (source.charAt(afterLead) !== ';') isDeclaration = false;
          break;
        }
        probe++;
      }
    }
    if (isDeclaration) {
      var valueStart = source.indexOf(':', afterName) + 1;
      var cursor = valueStart;
      var quote = '';
      var parens = 0;
      var brackets = 0;
      var braces = 0;
      var invalid = false;
      while (cursor < source.length) {
        var ch = source.charAt(cursor);
        if (quote !== '') {
          if (ch === '\\') {
            cursor += 2;
            continue;
          }
          if (ch === quote) quote = '';
          cursor++;
          continue;
        }
        if (source.slice(cursor, cursor + 2) === '/*') {
          var commentClose = source.indexOf('*/', cursor + 2);
          cursor = commentClose === -1 ? source.length : commentClose + 2;
          continue;
        }
        if (ch === '"' || ch === "'") {
          quote = ch;
          cursor++;
          continue;
        }
        if (ch === '(') parens++;
        else if (ch === ')') {
          if (parens === 0) invalid = true;
          else parens--;
        } else if (ch === '[') brackets++;
        else if (ch === ']') {
          if (brackets === 0) invalid = true;
          else brackets--;
        } else if (ch === '{') braces++;
        else if (ch === '}') {
          if (braces === 0) invalid = true;
          else braces--;
        }
        if (isCustom && invalid) break;
        if (ch === ';' && parens === 0 && brackets === 0 && braces === 0) break;
        cursor++;
      }
      if (isCustom && invalid) {
        // Consume the rest of the block after a bad custom declaration.
        break;
      }
      declarationTexts.push(source.slice(start, cursor));
      index = source.charAt(cursor) === ';' ? cursor + 1 : cursor;
      if (cursor >= source.length) break;
      continue;
    }
    if (source.charAt(start) === '@') {
      var atCursor = start + 1;
      var atQuote = '';
      var atParens = 0;
      var atBrackets = 0;
      var atBraces = 0;
      var atBrace = -1;
      while (atCursor < source.length) {
        var atCh = source.charAt(atCursor);
        if (atQuote !== '') {
          if (atCh === '\\') {
            atCursor += 2;
            continue;
          }
          if (atCh === atQuote) atQuote = '';
          atCursor++;
          continue;
        }
        if (source.slice(atCursor, atCursor + 2) === '/*') {
          var atComment = source.indexOf('*/', atCursor + 2);
          atCursor = atComment === -1 ? source.length : atComment + 2;
          continue;
        }
        if (atCh === '"' || atCh === "'") {
          atQuote = atCh;
          atCursor++;
          continue;
        }
        if (atCh === '(') atParens++;
        else if (atCh === ')') atParens = Math.max(0, atParens - 1);
        else if (atCh === '[') atBrackets++;
        else if (atCh === ']') atBrackets = Math.max(0, atBrackets - 1);
        else if (atCh === '{') {
          if (atBraces === 0) atBrace = atCursor;
          atBraces++;
        } else if (atCh === '}') {
          if (atBraces > 0) atBraces--;
          atCursor++;
          if (atBraces === 0 && atParens === 0 && atBrackets === 0) break;
          continue;
        } else if (atCh === ';' && atParens === 0 && atBrackets === 0 && atBraces === 0) {
          atCursor++;
          break;
        }
        atCursor++;
      }
      var atPrelude = source.slice(start, atCursor).trim();
      var atNameMatch = /^@([a-z-]+)/i.exec(atPrelude);
      var atName = atNameMatch === null ? '' : atNameMatch[1]!.toLowerCase();
      var nestedGroup = false;
      if (
        atName === 'media' ||
        atName === 'supports' ||
        atName === 'container' ||
        atName === 'scope' ||
        atName === 'layer' ||
        atName === 'starting-style'
      ) {
        nestedGroup = true;
      }
      if (!nestedGroup) {
        index = atCursor;
        continue;
      }
      flushDeclarations();
      var atHasBlock = atBrace !== -1;
      if (atHasBlock) {
        var innerEnd = atCursor - 1;
        var nestedAtBody = source.slice(atBrace + 1, innerEnd);
        var nestedAtPrelude = source.slice(start, atBrace).trim();
        if (atName === 'scope' || atName === 'layer' || atName === 'container') {
          if (!validAtRulePrelude(nestedAtPrelude)) {
            index = atCursor;
            continue;
          }
        }
        var nestedAtParsed = parseStyleBlock(nestedAtBody, atName === 'scope' ? false : implicit);
        children.push({
          atPrelude: nestedAtPrelude,
          atBody: nestedAtBody,
          cssText: nestedAtPrelude + ' {' + nestedAtBody + '}',
          declarations: nestedAtParsed.items,
          children: nestedAtParsed.children,
        });
        seenChild = true;
      } else {
        var statementPrelude = atPrelude.replace(/;$/, '').trim();
        if (atName === 'layer' && parseLayerStatementNames(statementPrelude) === null) {
          index = atCursor;
          continue;
        }
        children.push({
          atPrelude: statementPrelude,
          cssText: atPrelude,
        });
        seenChild = true;
      }
      index = atCursor;
      continue;
    }
    // Nested style rule: scan the prelude up to its block.
    var preludeCursor = start;
    var preludeQuote = '';
    var preludeParens = 0;
    var preludeBrackets = 0;
    while (preludeCursor < source.length) {
      var preludeCh = source.charAt(preludeCursor);
      if (preludeQuote !== '') {
        if (preludeCh === '\\') {
          preludeCursor += 2;
          continue;
        }
        if (preludeCh === preludeQuote) preludeQuote = '';
        preludeCursor++;
        continue;
      }
      if (source.slice(preludeCursor, preludeCursor + 2) === '/*') {
        var preludeClose = source.indexOf('*/', preludeCursor + 2);
        preludeCursor = preludeClose === -1 ? source.length : preludeClose + 2;
        continue;
      }
      if (preludeCh === '"' || preludeCh === "'") {
        preludeQuote = preludeCh;
        preludeCursor++;
        continue;
      }
      if (preludeCh === '(') preludeParens++;
      else if (preludeCh === ')') preludeParens = Math.max(0, preludeParens - 1);
      else if (preludeCh === '[') preludeBrackets++;
      else if (preludeCh === ']') preludeBrackets = Math.max(0, preludeBrackets - 1);
      if (preludeParens === 0 && preludeBrackets === 0 && preludeCh === '{') break;
      if (preludeParens === 0 && preludeBrackets === 0 && preludeCh === ';') break;
      preludeCursor++;
    }
    if (preludeCursor >= source.length || source.charAt(preludeCursor) !== '{') {
      index = preludeCursor < source.length ? preludeCursor + 1 : source.length;
      continue;
    }
    var blockCursor = preludeCursor;
    var blockDepth = 0;
    var blockQuote = '';
    while (blockCursor < source.length) {
      var blockCh = source.charAt(blockCursor);
      if (blockQuote !== '') {
        if (blockCh === '\\') {
          blockCursor += 2;
          continue;
        }
        if (blockCh === blockQuote) blockQuote = '';
        blockCursor++;
        continue;
      }
      if (source.slice(blockCursor, blockCursor + 2) === '/*') {
        var blockComment = source.indexOf('*/', blockCursor + 2);
        blockCursor = blockComment === -1 ? source.length : blockComment + 2;
        continue;
      }
      if (blockCh === '"' || blockCh === "'") {
        blockQuote = blockCh;
        blockCursor++;
        continue;
      }
      if (blockCh === '{') blockDepth++;
      else if (blockCh === '}') {
        blockDepth--;
        if (blockDepth === 0) break;
      }
      blockCursor++;
    }
    var afterBlock = blockCursor < source.length ? blockCursor + 1 : source.length;
    var nestedPrelude = source.slice(start, preludeCursor).trim();
    var nestedBody = source.slice(preludeCursor + 1, blockCursor);
    var canonicalNested = canonicalNestedSelector(nestedPrelude, implicit);
    if (canonicalNested === null) {
      index = afterBlock;
      continue;
    }
    canonicalNested = canonicalNested.trim();
    if (canonicalNested === '') {
      index = afterBlock;
      continue;
    }
    flushDeclarations();
    var innerParsed = parseStyleBlock(nestedBody);
    children.push({
      selectorText: canonicalNested,
      cssText: canonicalNested + ' {' + nestedBody + '}',
      declarations: innerParsed.items,
      children: innerParsed.children,
    });
    seenChild = true;
    index = afterBlock;
  }
  flushDeclarations();
  return { items: items, children: children };
}

export function parseRules(text: unknown, validateSelectors = true): ParsedRule[] {
  var source = String(text);
  var rules = [];
  var index = 0;
  var length = source.length;
  while (index < length) {
    while (index < length) {
      var ch = source.charCodeAt(index);
      if (ch === 32 || ch === 9 || ch === 10 || ch === 12 || ch === 13) {
        index++;
      } else if (source.slice(index, index + 2) === '/*') {
        var closeComment = source.indexOf('*/', index + 2);
        index = closeComment === -1 ? length : closeComment + 2;
      } else if (source.slice(index, index + 4) === '<!--') {
        index += 4;
      } else if (source.slice(index, index + 3) === '-->') {
        index += 3;
      } else {
        break;
      }
    }
    if (index >= length) break;
    var start = index;
    var quote = '';
    var preludeParens = 0;
    var preludeBrackets = 0;
    while (index < length) {
      var code = source.charAt(index);
      if (quote !== '') {
        if (code === '\\') {
          index += 2;
          continue;
        }
        if (code === '\n' || code === '\r' || code === '\f') {
          quote = '';
        } else if (code === quote) {
          quote = '';
        }
        index++;
        continue;
      }
      if (code === '"' || code === "'") {
        quote = code;
        index++;
        continue;
      }
      if (source.slice(index, index + 2) === '/*') {
        var nextComment = source.indexOf('*/', index + 2);
        index = nextComment === -1 ? length : nextComment + 2;
        continue;
      }
      if (code === '\\') {
        index += 2;
        continue;
      }
      if (code === '(') preludeParens++;
      else if (code === ')') preludeParens = Math.max(0, preludeParens - 1);
      else if (code === '[') preludeBrackets++;
      else if (code === ']') preludeBrackets = Math.max(0, preludeBrackets - 1);
      if (preludeParens === 0 && preludeBrackets === 0 && (code === '{' || code === ';')) break;
      index++;
    }
    if (index >= length) break;
    if (source.charAt(index) === ';') {
      var semiPrelude = source.slice(start, index).trim();
      if (/^@charset\b/i.test(semiPrelude)) {
        index++;
        continue;
      }
      if (/^@import\b/i.test(semiPrelude)) {
        rules.push({ importPrelude: semiPrelude, cssText: semiPrelude + ';' });
      } else if (/^@[a-z-]+/i.test(semiPrelude)) {
        if (/^@layer\b/i.test(semiPrelude) && parseLayerStatementNames(semiPrelude) === null) {
          index++;
          continue;
        }
        rules.push({ atPrelude: semiPrelude, cssText: semiPrelude + ';' });
      }
      index++;
      continue;
    }
    var prelude = source.slice(start, index).trim();
    var bodyStart = index + 1;
    var depth = 1;
    index = bodyStart;
    quote = '';
    while (index < length && depth > 0) {
      var bodyCode = source.charAt(index);
      if (quote !== '') {
        if (bodyCode === '\\') {
          index += 2;
          continue;
        }
        if (bodyCode === '\n' || bodyCode === '\r' || bodyCode === '\f') {
          quote = '';
        } else if (bodyCode === quote) {
          quote = '';
        }
        index++;
        continue;
      }
      if (bodyCode === '"' || bodyCode === "'") {
        quote = bodyCode;
        index++;
        continue;
      }
      if (source.slice(index, index + 2) === '/*') {
        var bodyComment = source.indexOf('*/', index + 2);
        index = bodyComment === -1 ? length : bodyComment + 2;
        continue;
      }
      if (bodyCode === '\\') {
        index += 2;
        continue;
      }
      if (bodyCode === '{') depth++;
      else if (bodyCode === '}') depth--;
      index++;
    }
    var bodyEnd = depth === 0 ? index - 1 : length;
    var body = source.slice(bodyStart, bodyEnd);
    var counterMatch = /^@counter-style\s+([\s\S]+)$/i.exec(prelude);
    if (/^@counter-style(?![A-Za-z0-9_-])/i.test(prelude)) {
      var counterName =
        counterMatch === null ? null : counterStyleRuleName(counterMatch[1]!.trim());
      if (counterName !== null) rules.push(makeCounterStyleRule(counterName, body));
    } else if (prelude !== '' && prelude.charAt(0) !== '@') {
      if (validateSelectors) {
        // A top-level rule that looks like a custom property declaration is
        // ignored instead of parsed as a style rule.
        if (/^--[A-Za-z0-9_-]+\s*:/.test(prelude.trim())) continue;
        var canonical = canonicalSelector(prelude);
        // An invalid selector drops the whole style rule, as CSS requires.
        if (canonical === null) continue;
        var styleBlock = parseStyleBlock(body);
        rules.push({
          selectorText: canonical,
          cssText: canonical + ' {' + (body === '' ? ' ' : body) + '}',
          declarations: styleBlock.items,
          children: styleBlock.children,
        });
      } else {
        var unvalidatedBlock = parseStyleBlock(body);
        rules.push({
          selectorText: prelude,
          cssText: prelude + ' {' + body + '}',
          declarations: unvalidatedBlock.items,
          children: unvalidatedBlock.children,
        });
      }
    } else if (/^@[a-z-]+/i.test(prelude)) {
      if (
        validAtRulePrelude(prelude) &&
        (!/^@property\b/i.test(prelude) || validAtPropertyPrelude(prelude, body)) &&
        (!/^@font-palette-values\b/i.test(prelude) || fontPaletteRuleName(prelude) !== null)
      ) {
        rules.push({
          atPrelude: prelude,
          atBody: body,
          cssText: prelude + ' {' + body + '}',
        });
      }
    }
  }
  return rules;
}

export function ruleList(rules: ParsedRule[]): StyleSheetListLike {
  var list = {
    length: rules.length,
    item: function (index: number) {
      var position = toUnsignedLong(index);
      return position >= rules.length ? null : rules[position];
    },
  };
  Object.defineProperty(list, Symbol.iterator, {
    value: function () {
      return rules[Symbol.iterator]();
    },
    configurable: true,
  });
  for (var index = 0; index < rules.length; index++) {
    Object.defineProperty(list, index, {
      value: rules[index],
      enumerable: true,
      configurable: true,
    });
  }
  return list as unknown as StyleSheetListLike;
}
