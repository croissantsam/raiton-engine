// Evaluation of the `CSS.supports` condition form.
//
// The one-argument form of `CSS.supports` takes a supports condition:
// `not`, `and`, `or`, parentheses, declarations and `selector()` functions.
// This module tokenizes the text and walks the grammar. A declaration is
// handed to the property checker of the realm; a selector is handed to the
// engine parser.

import { host as zipHost } from 'zip:host';

type DeclarationCheck = (name: string, value: string) => boolean;

interface ConditionToken {
  kind: 'ws' | 'word' | 'function' | 'open' | 'close' | 'colon' | 'comma' | 'string' | 'other';
  text: string;
  start: number;
  end: number;
}

const AT_RULES = [
  'supports',
  'media',
  'import',
  'charset',
  'namespace',
  'font-face',
  'keyframes',
  'page',
  'layer',
  'container',
  'property',
  'counter-style',
  'font-feature-values',
  'starting-style',
  'scope',
  'view-transition',
  'position-try',
  'font-palette-values',
];

function isNameStart(code: number): boolean {
  return (
    (code >= 0x41 && code <= 0x5a) ||
    (code >= 0x61 && code <= 0x7a) ||
    code === 0x5f ||
    code >= 0x80
  );
}

function isName(code: number): boolean {
  return isNameStart(code) || (code >= 0x30 && code <= 0x39) || code === 0x2d;
}

function tokenize(source: string): ConditionToken[] {
  const tokens: ConditionToken[] = [];
  let index = 0;
  while (index < source.length) {
    const start = index;
    const code = source.charCodeAt(index);
    if (code === 0x2f && source.charCodeAt(index + 1) === 0x2a) {
      const close = source.indexOf('*/', index + 2);
      index = close < 0 ? source.length : close + 2;
      tokens.push({ kind: 'ws', text: '', start, end: index });
      continue;
    }
    if (code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0d || code === 0x0c) {
      while (index < source.length) {
        const next = source.charCodeAt(index);
        if (next === 0x20 || next === 0x09 || next === 0x0a || next === 0x0d || next === 0x0c) {
          index += 1;
        } else {
          break;
        }
      }
      tokens.push({ kind: 'ws', text: '', start, end: index });
      continue;
    }
    if (code === 0x22 || code === 0x27) {
      index += 1;
      let closed = false;
      while (index < source.length) {
        const next = source.charCodeAt(index);
        if (next === 0x5c) {
          index += 2;
          continue;
        }
        if (next === code) {
          index += 1;
          closed = true;
          break;
        }
        if (next === 0x0a || next === 0x0d) break;
        index += 1;
      }
      tokens.push({
        kind: closed ? 'string' : 'other',
        text: source.slice(start, index),
        start,
        end: index,
      });
      continue;
    }
    if (isNameStart(code) || code === 0x2d) {
      index += 1;
      while (index < source.length) {
        const next = source.charCodeAt(index);
        if (next === 0x5c) {
          index += 2;
        } else if (isName(next)) {
          index += 1;
        } else {
          break;
        }
      }
      const word = source.slice(start, index);
      if (source.charCodeAt(index) === 0x28) {
        index += 1;
        tokens.push({ kind: 'function', text: word.toLowerCase(), start, end: index });
      } else {
        tokens.push({ kind: 'word', text: word, start, end: index });
      }
      continue;
    }
    index += 1;
    if (code === 0x28) tokens.push({ kind: 'open', text: '(', start, end: index });
    else if (code === 0x29) tokens.push({ kind: 'close', text: ')', start, end: index });
    else if (code === 0x3a) tokens.push({ kind: 'colon', text: ':', start, end: index });
    else if (code === 0x2c) tokens.push({ kind: 'comma', text: ',', start, end: index });
    else tokens.push({ kind: 'other', text: source.slice(start, index), start, end: index });
  }
  return tokens;
}

/** Skips whitespace tokens from `index`. */
function skip(tokens: ConditionToken[], index: number): number {
  while (index < tokens.length && tokens[index]!.kind === 'ws') index += 1;
  return index;
}

/** Returns the index of the token that closes the block opened at `open`. */
function matchingClose(tokens: ConditionToken[], open: number): number {
  let depth = 0;
  for (let index = open; index < tokens.length; index++) {
    const kind = tokens[index]!.kind;
    if (kind === 'open' || kind === 'function') depth += 1;
    else if (kind === 'close') {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return -1;
}

function isKeyword(tokens: ConditionToken[], index: number, keyword: string): boolean {
  const token = tokens[index];
  return token !== undefined && token.kind === 'word' && token.text.toLowerCase() === keyword;
}

class ConditionParser {
  private readonly tokens: ConditionToken[];
  private readonly source: string;
  private readonly declarationCheck: DeclarationCheck;

  constructor(source: string, tokens: ConditionToken[], declarationCheck: DeclarationCheck) {
    this.source = source;
    this.tokens = tokens;
    this.declarationCheck = declarationCheck;
  }

  parse(): boolean | null {
    const result = this.parseOr(0);
    if (result === null) return null;
    if (skip(this.tokens, result.index) !== this.tokens.length) return null;
    return result.value;
  }

  private parseOr(index: number): { value: boolean; index: number } | null {
    const start = skip(this.tokens, index);
    if (isKeyword(this.tokens, start, 'not')) {
      const inner = this.parseInParens(skip(this.tokens, start + 1));
      if (inner === null) return null;
      // A leading `not` is a complete condition and cannot join `and` or `or`.
      const next = skip(this.tokens, inner.index);
      if (isKeyword(this.tokens, next, 'and') || isKeyword(this.tokens, next, 'or')) return null;
      return { value: !inner.value, index: inner.index };
    }
    const first = this.parseInParens(start);
    if (first === null) return null;
    let connector = '';
    let value = first.value;
    let cursor = first.index;
    for (;;) {
      const next = skip(this.tokens, cursor);
      let word = '';
      if (isKeyword(this.tokens, next, 'and')) word = 'and';
      else if (isKeyword(this.tokens, next, 'or')) word = 'or';
      if (word === '') return { value, index: cursor };
      if (connector !== '' && connector !== word) return null;
      connector = word;
      const right = this.parseInParens(skip(this.tokens, next + 1));
      if (right === null) return null;
      value = word === 'and' ? value && right.value : value || right.value;
      cursor = right.index;
    }
  }

  private parseInParens(index: number): { value: boolean; index: number } | null {
    const token = this.tokens[index];
    if (token === undefined) return null;
    if (token.kind === 'function') {
      const close = matchingClose(this.tokens, index);
      if (close < 0) return null;
      if (token.text === 'selector') {
        const body = this.source.slice(token.end, this.tokens[close]!.start);
        const check = (zipHost as unknown as { __zipSupportsSelector?: (text: string) => boolean })
          .__zipSupportsSelector;
        const valid = typeof check === 'function' ? check(body) === true : false;
        return { value: valid, index: close + 1 };
      }
      if (token.text === 'font-tech' || token.text === 'font-format') {
        var techBody = this.source.slice(token.end, this.tokens[close]!.start).trim().toLowerCase();
        var techWords = techBody.split(/\s+/).filter(function (word) {
          return word !== '';
        });
        if (techWords.length !== 1) return { value: false, index: close + 1 };
        var knownTech =
          token.text === 'font-tech'
            ? [
                'color-colrv0',
                'color-colrv1',
                'color-svg',
                'color-sbix',
                'color-cbdt',
                'features-opentype',
                'features-aat',
                'features-graphite',
                'variations',
                'palettes',
                'incremental',
              ]
            : ['woff2', 'woff', 'truetype', 'opentype', 'embedded-opentype', 'collection', 'svg'];
        return { value: knownTech.indexOf(techWords[0]!) !== -1, index: close + 1 };
      }
      if (token.text === 'at-rule') {
        const start = skip(this.tokens, index + 1);
        const nameToken = this.tokens[start];
        let valid = false;
        if (nameToken !== undefined && nameToken.kind === 'other' && nameToken.text === '@') {
          const namePart = this.tokens[start + 1];
          if (namePart !== undefined && namePart.kind === 'word') {
            valid = AT_RULES.indexOf(namePart.text.toLowerCase()) !== -1;
            return {
              value: valid && skip(this.tokens, start + 2) === close,
              index: close + 1,
            };
          }
        }
        return { value: false, index: close + 1 };
      }
      // Another function is an unknown general-enclosed condition, which is false.
      return { value: false, index: close + 1 };
    }
    if (token.kind === 'open') {
      const close = matchingClose(this.tokens, index);
      if (close < 0) return null;
      const inner = this.tokens.slice(index + 1, close);
      const first = skip(inner, 0);
      const innerToken = inner[first];
      const isCondition =
        innerToken !== undefined && (innerToken.kind === 'open' || isKeyword(inner, first, 'not'));
      let value: boolean;
      if (isCondition) {
        const nested = new ConditionParser(this.source, inner, this.declarationCheck);
        value = nested.parse() === true;
      } else {
        const declared = this.declaration(inner);
        if (declared === null) {
          const general =
            innerToken === undefined ||
            innerToken.kind === 'word' ||
            innerToken.kind === 'open' ||
            innerToken.kind === 'function';
          if (!general) return null;
          value = false;
        } else {
          value = declared;
        }
      }
      return { value, index: close + 1 };
    }
    return null;
  }

  /** Checks one `property: value` declaration; null when it is not one. */
  declaration(tokens: ConditionToken[]): boolean | null {
    let index = skip(tokens, 0);
    const nameToken = tokens[index];
    if (nameToken === undefined) return null;
    if (nameToken.kind !== 'word') return false;
    index = skip(tokens, index + 1);
    const colon = tokens[index];
    if (colon === undefined || colon.kind !== 'colon') {
      if (tokens.length === 0) return null;
      return null;
    }
    const name = nameToken.text.toLowerCase();
    const valueTokens = tokens.slice(index + 1);
    let last = valueTokens.length;
    while (last > 0 && valueTokens[last - 1]!.kind === 'ws') last -= 1;
    if (last === 0) return false;
    const custom = name.startsWith('--') && name.length > 2;
    if (!custom && name.startsWith('--')) return false;
    if (custom) return true;
    // Walk the value tokens and reject unbalanced blocks, bad tokens and a
    // top-level colon or semicolon.
    const stack: string[] = [];
    let content = false;
    for (let at = 0; at < last; at++) {
      const item = valueTokens[at]!;
      if (item.kind !== 'ws') content = true;
      if (item.kind === 'function' || item.kind === 'open') stack.push(')');
      else if (item.kind === 'close') {
        if (stack.pop() !== ')') return false;
      } else if (item.kind === 'colon' && stack.length === 0) return false;
      else if (item.kind === 'other' && (item.text === '!' || item.text === ';')) {
        if (stack.length === 0 && item.text === ';') return false;
      }
    }
    if (stack.length > 0 || !content) return false;
    let text = '';
    for (let at = 0; at < last; at++) {
      const item = valueTokens[at]!;
      text += this.source.slice(item.start, item.end);
    }
    var valueText = text.trim().replace(/\s*!\s*important\s*$/i, '');
    return this.declarationCheck(name, valueText);
  }
}

/** Evaluates one `CSS.supports` condition text. */
export function supportsCondition(text: string, declarationCheck: DeclarationCheck): boolean {
  const source = String(text);
  const tokens = tokenize(source);
  const parser = new ConditionParser(source, tokens, declarationCheck);
  const condition = parser.parse();
  if (condition !== null) return condition;
  // The single-argument form also accepts a bare declaration without
  // enclosing parentheses.
  return parser.declaration(tokens) === true;
}

export type { DeclarationCheck };
