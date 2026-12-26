// Parsing and computed serialization for CSS Sizing 4
// `contain-intrinsic-size` and its width/height/inline/block longhands.

import { splitValueTokens } from './env';
import { normalizeLength } from './normalize-length';
import { WIDE_KEYWORDS } from './declaration-grammars';
import type { StyleCtx } from './state';

function isProperty(name: string): boolean {
  return (
    name === 'contain-intrinsic-size' ||
    name === 'contain-intrinsic-width' ||
    name === 'contain-intrinsic-height' ||
    name === 'contain-intrinsic-inline-size' ||
    name === 'contain-intrinsic-block-size'
  );
}

function lengthGrammar(): {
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
    nonneg: true,
  };
}

function parseBase(token: string, mode: 'specified' | 'computed', ctx?: StyleCtx): string | null {
  if (token.toLowerCase() === 'none') return 'none';
  return normalizeLength(lengthGrammar(), token, mode, ctx);
}

function parseComponents(
  tokens: string[],
  mode: 'specified' | 'computed',
  ctx?: StyleCtx,
): string[] | null {
  var out: string[] = [];
  var i = 0;
  while (i < tokens.length) {
    var token = tokens[i]!;
    if (token.toLowerCase() === 'auto') {
      i++;
      if (i >= tokens.length) return null;
      var autoBase = parseBase(tokens[i]!, mode, ctx);
      if (autoBase === null) return null;
      out.push('auto ' + autoBase);
      i++;
      continue;
    }
    var base = parseBase(token, mode, ctx);
    if (base === null) return null;
    out.push(base);
    i++;
  }
  return out;
}

function serializeComponents(components: string[]): string {
  if (components.length === 2 && components[0] === components[1]) return components[0]!;
  return components.join(' ');
}

export function prepareContainIntrinsic(name: string, text: string): string | null {
  if (!isProperty(name)) return null;
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  var tokens = splitValueTokens(text.trim());
  if (tokens.length === 0) return null;
  var components = parseComponents(tokens, 'specified');
  if (components === null) return null;
  if (name === 'contain-intrinsic-size') {
    if (components.length < 1 || components.length > 2) return null;
    return serializeComponents(components);
  }
  if (components.length !== 1) return null;
  return components[0]!;
}

export function computeContainIntrinsic(name: string, text: string, ctx: StyleCtx): string {
  if (!isProperty(name)) return text;
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return text;
  var tokens = splitValueTokens(text.trim());
  if (tokens.length === 0) return text;
  var components = parseComponents(tokens, 'computed', ctx);
  if (components === null) return text;
  return serializeComponents(components);
}
