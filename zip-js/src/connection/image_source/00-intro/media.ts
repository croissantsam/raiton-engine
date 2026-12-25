import { anyValueValid } from './css-math';
import { cssTokens, lengthFromTokens, splitCommaList, trimTokens } from './css-tokens';
import type { CssToken, MediaResult, TokenPosition, Viewport } from './types';
import { asciiLower, trimAsciiWhitespace } from './util';

export function parseMediaFeature(tokens: CssToken[], viewport: Viewport): MediaResult {
  var trimmed = trimTokens(tokens);
  if (trimmed.length === 0) return { valid: false };
  // Range syntax: `width >= 100px` and `100px <= width`.
  var colon = -1;
  for (var index = 0; index < trimmed.length; index++) {
    if (trimmed[index]!.kind === 'delim' && trimmed[index]!.value === ':') {
      colon = index;
      break;
    }
  }
  var name: string;
  var valueTokens: CssToken[] | null;
  if (colon >= 0) {
    if (colon !== 1 || trimmed[0]!.kind !== 'ident' || colon >= trimmed.length - 1) {
      return { valid: false };
    }
    name = asciiLower(trimmed[0]!.value!);
    valueTokens = trimTokens(trimmed.slice(colon + 1));
  } else if (trimmed.length === 1 && trimmed[0]!.kind === 'ident') {
    name = asciiLower(trimmed[0]!.value!);
    valueTokens = null;
  } else {
    return { valid: false };
  }
  var known: Record<string, boolean> = {
    width: true,
    'min-width': true,
    'max-width': true,
    height: true,
    'min-height': true,
    'max-height': true,
    orientation: true,
    'aspect-ratio': true,
    resolution: true,
    color: true,
    'prefers-color-scheme': true,
    'prefers-reduced-motion': true,
    pointer: true,
    hover: true,
    scripting: true,
    'display-mode': true,
  };
  if (known[name] !== true) return { valid: true, value: 'unknown' };
  if (valueTokens === null) {
    if (name === 'width' || name === 'height') return { valid: true, value: true };
    return { valid: true, value: 'unknown' };
  }
  var size = viewport.width;
  if (name.indexOf('height') >= 0) size = viewport.height;
  if (name === 'orientation') {
    var ident =
      valueTokens.length === 1 && valueTokens[0]!.kind === 'ident'
        ? asciiLower(valueTokens[0]!.value!)
        : null;
    if (ident !== 'portrait' && ident !== 'landscape') return { valid: false };
    return { valid: true, value: (ident === 'landscape') === viewport.width > viewport.height };
  }
  if (
    name === 'width' ||
    name === 'min-width' ||
    name === 'max-width' ||
    name === 'height' ||
    name === 'min-height' ||
    name === 'max-height'
  ) {
    var length = lengthFromTokens(valueTokens, viewport);
    if (length === null) return { valid: false };
    if (name === 'min-width') return { valid: true, value: size >= length.px };
    if (name === 'max-width') return { valid: true, value: size <= length.px };
    if (name === 'min-height') return { valid: true, value: size >= length.px };
    if (name === 'max-height') return { valid: true, value: size <= length.px };
    return { valid: true, value: size === length.px };
  }
  return { valid: true, value: 'unknown' };
}

export function skipMediaWhitespace(tokens: CssToken[], positionRef: TokenPosition): void {
  while (positionRef.index < tokens.length && tokens[positionRef.index]!.kind === 'ws') {
    positionRef.index++;
  }
}

export function parseMediaInParens(
  tokens: CssToken[],
  positionRef: TokenPosition,
  viewport: Viewport,
): MediaResult {
  skipMediaWhitespace(tokens, positionRef);
  var current = tokens[positionRef.index];
  if (current === undefined) return { valid: false };
  if (current.kind === 'function') {
    positionRef.index++;
    if (!anyValueValid(current.tokens!)) return { valid: false };
    return { valid: true, value: 'unknown' };
  }
  if (current.kind !== 'block' || current.open !== '(') return { valid: false };
  positionRef.index++;
  var inner = trimTokens(current.tokens!);
  if (inner.length === 0) return { valid: false };
  var feature = parseMediaFeature(inner, viewport);
  if (feature.valid) return feature;
  // Try a nested media condition.
  var nested: MediaResult = parseMediaConditionTokens(inner, viewport);
  if (nested.valid) return nested;
  if (anyValueValid(current.tokens!)) return { valid: true, value: 'unknown' };
  return { valid: false };
}

export function combineValues(
  left: MediaResult['value'],
  right: MediaResult['value'],
  operator: string,
): boolean | string {
  if (operator === 'and') {
    if (left === false || right === false) return false;
    if (left === 'unknown' || right === 'unknown') return 'unknown';
    return true;
  }
  if (left === true || right === true) return true;
  if (left === 'unknown' || right === 'unknown') return 'unknown';
  return false;
}

export function parseMediaConditionTokens(tokens: CssToken[], viewport: Viewport): MediaResult {
  var list = trimTokens(tokens);
  if (list.length === 0) return { valid: false };
  var positionRef: TokenPosition = { index: 0 };
  if (list[0]!.kind === 'ident' && asciiLower(list[0]!.value!) === 'not') {
    positionRef.index = 1;
    var inner: MediaResult = parseMediaInParens(list, positionRef, viewport);
    skipMediaWhitespace(list, positionRef);
    if (!inner.valid || positionRef.index !== list.length) return { valid: false };
    if (inner.value === 'unknown') return { valid: true, value: 'unknown' };
    return { valid: true, value: !inner.value };
  }
  var first: MediaResult = parseMediaInParens(list, positionRef, viewport);
  if (!first.valid) return { valid: false };
  var result: MediaResult['value'] = first.value;
  var operator: string | null = null;
  while (true) {
    skipMediaWhitespace(list, positionRef);
    if (positionRef.index >= list.length) break;
    var current = list[positionRef.index]!;
    if (current.kind !== 'ident') return { valid: false };
    var next = asciiLower(current.value!);
    if (next !== 'and' && next !== 'or') return { valid: false };
    if (operator !== null && operator !== next) return { valid: false };
    operator = next;
    positionRef.index++;
    var right: MediaResult = parseMediaInParens(list, positionRef, viewport);
    if (!right.valid) return { valid: false };
    result = combineValues(result, right.value, next);
  }
  return { valid: true, value: result };
}

// A media query list (the `media` attribute of `source`): true when at least
// one query matches.
export function mediaQueryListMatches(value: unknown, viewport: Viewport): boolean {
  var text = String(value);
  if (trimAsciiWhitespace(text) === '') return true;
  var tokens = cssTokens(text);
  var entries = splitCommaList(tokens);
  for (var index = 0; index < entries.length; index++) {
    var entry = trimTokens(entries[index]!);
    if (entry.length === 0) continue;
    if (mediaQueryMatchesTokens(entry, viewport) === true) return true;
  }
  return false;
}

export function mediaQueryMatchesTokens(tokens: CssToken[], viewport: Viewport): boolean {
  var positionRef: TokenPosition = { index: 0 };
  var negate = false;
  var first = tokens[0];
  if (first !== undefined && first.kind === 'ident') {
    var word = asciiLower(first.value!);
    if (word === 'not' || word === 'only') {
      negate = word === 'not';
      positionRef.index = 1;
      skipMediaWhitespace(tokens, positionRef);
    }
  }
  var current = tokens[positionRef.index];
  var result: MediaResult['value'];
  var mediaType: string | null = null;
  if (current !== undefined && current.kind === 'ident') {
    var name = asciiLower(current.value!);
    if (name !== 'not' && name !== 'and' && name !== 'or') {
      mediaType = name;
      positionRef.index++;
    }
  }
  if (mediaType !== null) {
    result = mediaType === 'all' || mediaType === 'screen';
    skipMediaWhitespace(tokens, positionRef);
    if (positionRef.index < tokens.length) {
      var next = tokens[positionRef.index]!;
      if (next.kind !== 'ident' || asciiLower(next.value!) !== 'and') return false;
      positionRef.index++;
      var condition = parseMediaConditionTokens(tokens.slice(positionRef.index), viewport);
      if (!condition.valid) return false;
      result = combineValues(result, condition.value, 'and');
      positionRef.index = tokens.length;
    }
  } else {
    // No media type: the query is a media condition that starts with a paren
    // or `not`.
    if (
      current === undefined ||
      (current.kind === 'ident' && asciiLower(current.value!) !== 'not')
    ) {
      return false;
    }
    // `not` before a condition belongs to the condition itself.
    var conditionOnly = parseMediaConditionTokens(tokens, viewport);
    if (!conditionOnly.valid) return false;
    result = conditionOnly.value;
    negate = false;
  }
  if (result === false) return negate;
  if (result === true) return !negate;
  return false;
}
