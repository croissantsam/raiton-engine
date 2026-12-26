// Parsing and computed serialization for the CSS Tables `border-spacing`
// property: `<length>{1,2}` with non-negative lengths and no percentages.

import { splitValueTokens } from './env';
import { normalizeLength } from './normalize-length';
import { WIDE_KEYWORDS } from './declaration-grammars';
import type { StyleCtx } from './state';

function spacingGrammar(): {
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

function parseSpacingTokens(
  tokens: string[],
  mode: 'specified' | 'computed',
  ctx?: StyleCtx,
): string | null {
  if (tokens.length < 1 || tokens.length > 2) return null;
  var out: string[] = [];
  for (var i = 0; i < tokens.length; i++) {
    var normalized = normalizeLength(spacingGrammar(), tokens[i]!, mode, ctx);
    if (normalized === null) return null;
    if (mode === 'computed') {
      var match = /^(-?\d+(?:\.\d+)?)px$/.exec(normalized);
      if (match !== null && Number(match[1]) < 0) normalized = '0px';
    }
    out.push(normalized);
  }
  if (mode === 'computed' && out.length === 2 && out[0] === out[1]) return out[0]!;
  return out.join(' ');
}

export function prepareBorderSpacing(text: string): string | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  var tokens = splitValueTokens(text.trim());
  if (tokens.length === 0) return null;
  return parseSpacingTokens(tokens, 'specified');
}

export function computeBorderSpacing(
  text: string,
  ctx: StyleCtx,
  _element: Element | null,
): string {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return text;
  var tokens = splitValueTokens(text.trim());
  if (tokens.length === 0) return text;
  var computed = parseSpacingTokens(tokens, 'computed', ctx);
  return computed === null ? text : computed;
}
