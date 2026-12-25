import { S, SHEETS } from './state';
import { parse, toUnsignedLong } from './properties';
import type { StyleItem } from './computed-values';
import { canonicalSelector } from './selector-text';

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
  __zipCounter?: unknown;
  [key: string]: unknown;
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
  'decimal-leading-zero',
  'arabic-indic',
  'armenian',
  'upper-armenian',
  'lower-armenian',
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
  'japanese-informal',
  'japanese-formal',
  'korean-hangul-formal',
  'korean-hanja-informal',
  'korean-hanja-formal',
  'simp-chinese-informal',
  'simp-chinese-formal',
  'trad-chinese-informal',
  'trad-chinese-formal',
  'ethiopic-numeric',
];

export function counterStyleIdent(word: string): boolean {
  return (
    /^--?[A-Za-z_\u0080-\uFFFF][A-Za-z0-9_\-\u0080-\uFFFF]*$/.test(word) ||
    /^[A-Za-z_\u0080-\uFFFF][A-Za-z0-9_\-\u0080-\uFFFF]*$/.test(word)
  );
}

export function parseCounterSymbols(text: unknown): string[] | null {
  var source = String(text);
  var symbols: string[] = [];
  var index = 0;
  while (index < source.length) {
    while (index < source.length && /\s/.test(source.charAt(index))) index++;
    if (index >= source.length) break;
    var ch = source.charAt(index);
    if (ch === '"' || ch === "'") {
      var quote = ch;
      var start = index;
      index++;
      var closed = false;
      while (index < source.length) {
        var code = source.charAt(index);
        if (code === '\\') {
          index += 2;
          continue;
        }
        if (code === quote) {
          closed = true;
          index++;
          break;
        }
        index++;
      }
      if (!closed) return null;
      symbols.push(source.slice(start, index));
      continue;
    }
    var begin = index;
    while (index < source.length && !/\s/.test(source.charAt(index))) index++;
    var word = source.slice(begin, index);
    if (!counterStyleIdent(word)) return null;
    symbols.push(word);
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
    var target = ext[1];
    var lower = target!.toLowerCase();
    if (!counterStyleIdent(target!) || COUNTER_STYLE_FORBIDDEN.indexOf(lower) !== -1) return null;
    if (COUNTER_STYLE_PREDEFINED.indexOf(lower) !== -1) target = lower;
    return 'extends ' + target;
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
    var match = /^([+-]?\d+)\s+(.+)$/.exec(part);
    if (match === null) return null;
    var weight = parseInt(match[1]!, 10);
    if (weight < 0) return null;
    if (previous !== null && weight >= previous) return null;
    previous = weight;
    var symbols = parseCounterSymbols(match[2]);
    if (symbols === null || symbols.length !== 1) return null;
    entries.push(weight + ' ' + symbols[0]);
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
    var first = /^[+-]?\d+$/.test(words[0]!) ? parseInt(words[0]!, 10) : null;
    if (first === null) return null;
    var second;
    if (/^[+-]?\d+$/.test(words[1]!)) {
      second = parseInt(words[1]!, 10);
    } else if (/^infinity$/i.test(words[1]!)) {
      second = Infinity;
    } else {
      return null;
    }
    if (second < first) return null;
    out.push(first + ' ' + (second === Infinity ? 'infinity' : String(second)));
  }
  return out.length === 0 ? null : out.join(', ');
}

export function parseCounterPad(text: unknown): string | null {
  var match = /^([+-]?\d+)\s+(.+)$/.exec(String(text).trim());
  if (match === null) return null;
  var length = parseInt(match[1]!, 10);
  if (length < 0) return null;
  var symbols = parseCounterSymbols(match[2]);
  if (symbols === null || symbols.length !== 1) return null;
  return length + ' ' + symbols[0];
}

export function parseCounterNegative(text: unknown): string | null {
  var symbols = parseCounterSymbols(text);
  if (symbols === null || symbols.length > 2) return null;
  return symbols.join(' ');
}

export function parseCounterFallback(text: unknown): string | null {
  var value = String(text).trim();
  if (!counterStyleIdent(value)) return null;
  var lower = value.toLowerCase();
  if (COUNTER_STYLE_FORBIDDEN.indexOf(lower) !== -1) return null;
  if (COUNTER_STYLE_PREDEFINED.indexOf(lower) !== -1) return lower;
  return value;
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
  var data = {
    name: String(name).trim(),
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
    else if (property === 'speak-as') data.speakAs = value;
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
  return function (this: Record<string, string>): string {
    return counterData(this)[key || property]!;
  };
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
      } else {
        break;
      }
    }
    if (index >= length) break;
    var start = index;
    var quote = '';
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
      if (code === '{' || code === ';') break;
      index++;
    }
    if (index >= length) break;
    if (source.charAt(index) === ';') {
      var semiPrelude = source.slice(start, index).trim();
      if (/^@import\b/i.test(semiPrelude)) {
        rules.push({ importPrelude: semiPrelude, cssText: semiPrelude + ';' });
      } else if (/^@[a-z-]+/i.test(semiPrelude)) {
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
      if (bodyCode === '{') depth++;
      else if (bodyCode === '}') depth--;
      index++;
    }
    var bodyEnd = depth === 0 ? index - 1 : length;
    var body = source.slice(bodyStart, bodyEnd);
    var counterMatch = /^@counter-style\s+(\S+)\s*$/i.exec(prelude);
    if (counterMatch !== null) {
      rules.push(makeCounterStyleRule(counterMatch[1], body));
    } else if (prelude !== '' && prelude.charAt(0) !== '@') {
      if (validateSelectors) {
        var canonical = canonicalSelector(prelude);
        // An invalid selector drops the whole style rule, as CSS requires.
        if (canonical === null) continue;
        rules.push({
          selectorText: canonical,
          cssText: canonical + ' {' + body + '}',
          declarations: parse(body),
        });
      } else {
        rules.push({
          selectorText: prelude,
          cssText: prelude + ' {' + body + '}',
          declarations: parse(body),
        });
      }
    } else if (/^@[a-z-]+/i.test(prelude)) {
      rules.push({
        atPrelude: prelude,
        atBody: body,
        cssText: prelude + ' {' + body + '}',
      });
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
