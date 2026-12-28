// CSS Overflow parsing, shorthands and computed values.

import { canonicalMathValue, mathValueKind } from './math-canonical';
import { fmtNum, normalizeLength } from './normalize-length';
import { evaluateLengthText } from './zoom-value';
import type { StyleCtx } from './state';

var WIDE = /^(?:inherit|initial|unset|revert|revert-layer)$/;
var MATH_FUNCTION = /^(?:calc|min|max|clamp)\(/i;

function lower(text: string): string {
  return text.trim().toLowerCase();
}

function overflowTokens(text: string): string[] {
  var tokens: string[] = [];
  var current = '';
  var depth = 0;
  var quote = '';
  for (var index = 0; index < text.length; index++) {
    var ch = text.charAt(index);
    if (quote !== '') {
      current += ch;
      if (ch === '\\' && index + 1 < text.length) {
        index++;
        current += text.charAt(index);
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
    else if (ch === ')' && depth > 0) depth--;
    if (depth === 0 && /\s/.test(ch)) {
      if (current !== '') {
        tokens.push(current);
        current = '';
      }
      continue;
    }
    current += ch;
  }
  if (current !== '') tokens.push(current);
  return tokens;
}

function isWide(text: string): boolean {
  return WIDE.test(text);
}

function prepareCssString(token: string): string | null {
  if (token.length < 2) return null;
  var quote = token.charAt(0);
  if (quote !== '"' && quote !== "'") return null;
  if (token.charAt(token.length - 1) !== quote) return null;
  for (var index = 1; index < token.length - 1; index++) {
    var ch = token.charAt(index);
    if (ch === '\\') {
      index++;
      continue;
    }
    if (ch === '\n' || ch === '\r' || ch === '\f') return null;
  }
  return token;
}

function singleStringToken(token: string): string | null {
  if (token.length < 2) return null;
  if (token.charAt(0) !== '"' && token.charAt(0) !== "'") return null;
  return prepareCssString(token);
}

function positiveInteger(token: string): string | null {
  if (!/^\+?[0-9]+$/.test(token)) return null;
  var value = Number(token);
  if (!Number.isSafeInteger(value) || value < 1) return null;
  return String(value);
}

function prepareClipMarginLength(token: string): string | null {
  if (MATH_FUNCTION.test(token)) {
    if (mathValueKind(token) !== 'length') return null;
    if (!/^calc\(/i.test(token)) return null;
    return canonicalMathValue(token);
  }
  return normalizeLength(
    {
      kind: 'length',
      initial: '0px',
      allowPercent: false,
      allowUnitlessZero: true,
      nonneg: false,
    },
    token,
    'specified',
  );
}

function clipMarginValue(box: string, length: string | null): string {
  if (length === null) {
    if (box === 'content-box' || box === 'border-box') return box;
    return '0px';
  }
  if (box === 'padding-box') return length;
  if (length === '0px') return box;
  return box + ' ' + length;
}

function prepareOverflowClipMargin(text: string): string | null {
  var wide = lower(text);
  if (isWide(wide)) return wide;
  var tokens = overflowTokens(text);
  if (tokens.length === 0 || tokens.length > 2) return null;
  var box: string | null = null;
  var length: string | null = null;
  for (var index = 0; index < tokens.length; index++) {
    var token = tokens[index]!;
    var tokenLower = lower(token);
    if (tokenLower === 'content-box' || tokenLower === 'padding-box' || tokenLower === 'border-box') {
      if (box !== null) return null;
      box = tokenLower;
      continue;
    }
    if (length !== null) return null;
    var prepared = prepareClipMarginLength(token);
    if (prepared === null) return null;
    length = prepared;
  }
  return clipMarginValue(box === null ? 'padding-box' : box, length);
}

function prepareMaxLines(text: string): string | null {
  var wide = lower(text);
  if (isWide(wide)) return wide;
  var tokens = overflowTokens(text);
  if (tokens.length === 0 || tokens.length > 2) return null;
  var autoSeen = false;
  var integer: string | null = null;
  for (var index = 0; index < tokens.length; index++) {
    var token = lower(tokens[index]!);
    if (token === 'auto') {
      if (autoSeen) return null;
      autoSeen = true;
      continue;
    }
    var number = positiveInteger(token);
    if (number === null || integer !== null) return null;
    integer = number;
  }
  if (integer === null) return autoSeen ? 'auto' : null;
  return autoSeen ? integer + ' auto' : integer;
}

function prepareBlockEllipsis(text: string): string | null {
  var wide = lower(text);
  if (isWide(wide)) return wide;
  var tokens = overflowTokens(text);
  if (tokens.length !== 1) return null;
  var token = tokens[0]!;
  var tokenLower = lower(token);
  if (tokenLower === 'no-ellipsis' || tokenLower === 'ellipsis') return tokenLower;
  return singleStringToken(token);
}

function prepareScrollMarkerGroup(text: string): string | null {
  var wide = lower(text);
  if (isWide(wide)) return wide;
  var tokens = overflowTokens(text);
  if (tokens.length === 0 || tokens.length > 2) return null;
  var first = lower(tokens[0]!);
  if (first === 'none') return tokens.length === 1 ? 'none' : null;
  if (first !== 'before' && first !== 'after') return null;
  if (tokens.length === 1) return first;
  var second = lower(tokens[1]!);
  if (second !== 'links' && second !== 'tabs') return null;
  return first + ' ' + second;
}

function prepareScrollbarGutter(text: string): string | null {
  var wide = lower(text);
  if (isWide(wide)) return wide;
  var tokens = overflowTokens(text);
  if (tokens.length === 1) {
    var single = lower(tokens[0]!);
    if (single === 'auto' || single === 'stable') return single;
    return null;
  }
  if (tokens.length === 2) {
    var values = [lower(tokens[0]!), lower(tokens[1]!)].sort();
    if (values[0] === 'both-edges' && values[1] === 'stable') return 'stable both-edges';
  }
  return null;
}

function prepareOverflowKeyword(name: string, text: string): string | null {
  var wide = lower(text);
  if (isWide(wide)) return wide;
  var tokens = overflowTokens(text);
  var allowed = ['visible', 'hidden', 'clip', 'scroll', 'auto', 'overlay'];
  if (name === 'overflow') {
    if (tokens.length === 0 || tokens.length > 2) return null;
    var first = lower(tokens[0]!);
    if (allowed.indexOf(first) === -1) return null;
    if (tokens.length === 1) return first;
    var second = lower(tokens[1]!);
    if (allowed.indexOf(second) === -1) return null;
    return first === second ? first : first + ' ' + second;
  }
  if (tokens.length !== 1) return null;
  var value = lower(tokens[0]!);
  return allowed.indexOf(value) === -1 ? null : value;
}

function expandLineClamp(text: string): [string, string][] | null {
  var trimmed = text.trim();
  var wide = lower(trimmed);
  if (isWide(wide)) {
    return [
      ['max-lines', wide],
      ['block-ellipsis', wide],
      ['continue', wide],
    ];
  }
  var tokens = overflowTokens(trimmed);
  if (tokens.length === 0) return null;
  if (tokens.length === 1 && lower(tokens[0]!) === 'none') {
    return [
      ['max-lines', 'auto'],
      ['block-ellipsis', 'no-ellipsis'],
      ['continue', 'normal'],
    ];
  }
  var autoSeen = false;
  var integer: string | null = null;
  var ellipsis: string | null = null;
  var legacy = false;
  var legacyIndex = -1;
  for (var index = 0; index < tokens.length; index++) {
    var token = tokens[index]!;
    var tokenLower = lower(token);
    if (tokenLower === 'none') return null;
    if (tokenLower === 'auto') {
      if (autoSeen) return null;
      autoSeen = true;
      continue;
    }
    if (tokenLower === '-webkit-legacy') {
      if (legacy) return null;
      legacy = true;
      legacyIndex = index;
      continue;
    }
    if (tokenLower === 'ellipsis' || tokenLower === 'no-ellipsis') {
      if (ellipsis !== null) return null;
      ellipsis = tokenLower;
      continue;
    }
    var number = positiveInteger(tokenLower);
    if (number !== null) {
      if (integer !== null) return null;
      integer = number;
      continue;
    }
    var stringValue = singleStringToken(token);
    if (stringValue === null || ellipsis !== null) return null;
    ellipsis = stringValue;
  }
  if (legacy && legacyIndex !== tokens.length - 1) return null;
  if (integer === null && !autoSeen && ellipsis === null) return null;
  var maxLines: string;
  if (integer === null) maxLines = 'auto';
  else maxLines = autoSeen ? integer + ' auto' : integer;
  return [
    ['max-lines', maxLines],
    ['block-ellipsis', ellipsis === null ? 'ellipsis' : ellipsis],
    ['continue', legacy ? '-webkit-legacy' : 'normal'],
  ];
}

function expandWebkitLineClamp(text: string): [string, string][] | null {
  var trimmed = text.trim();
  var wide = lower(trimmed);
  if (isWide(wide)) {
    return [
      ['max-lines', wide],
      ['block-ellipsis', wide],
      ['continue', wide],
    ];
  }
  var tokens = overflowTokens(trimmed);
  if (tokens.length !== 1) return null;
  var token = lower(tokens[0]!);
  if (token === 'none') {
    return [
      ['max-lines', 'auto'],
      ['block-ellipsis', 'no-ellipsis'],
      ['continue', '-webkit-legacy'],
    ];
  }
  var number = positiveInteger(token);
  if (number === null) return null;
  return [
    ['max-lines', number],
    ['block-ellipsis', 'ellipsis'],
    ['continue', '-webkit-legacy'],
  ];
}

export function expandOverflowShorthand(name: string, text: string): [string, string][] | null {
  if (name === 'line-clamp') return expandLineClamp(text);
  if (name === '-webkit-line-clamp') return expandWebkitLineClamp(text);
  return null;
}

export function lineClampShorthandValue(
  name: string,
  get: (longhand: string) => string,
): string {
  var max = get('max-lines');
  var ellipsis = get('block-ellipsis');
  var continueValue = get('continue');
  if (max === '' && ellipsis === '' && continueValue === '') return '';
  if (max === '') max = 'auto';
  if (ellipsis === '') ellipsis = 'no-ellipsis';
  if (continueValue === '') continueValue = 'normal';
  if (name === '-webkit-line-clamp') {
    var maxLower = lower(max);
    var ellipsisLower = lower(ellipsis);
    if (continueValue === '-webkit-legacy') {
      if (ellipsisLower === 'ellipsis' && /^[1-9][0-9]*$/.test(maxLower)) return maxLower;
      if (ellipsisLower === 'no-ellipsis' && maxLower === 'auto') return 'none';
    }
    return '';
  }
  if (isWide(lower(max)) && max === ellipsis && max === continueValue) return max;
  var legacy = continueValue === '-webkit-legacy';
  if (!legacy && max === 'auto' && ellipsis === 'no-ellipsis') return 'none';
  var parts: string[] = [];
  if (max !== 'auto') parts.push(max);
  else if (ellipsis !== 'no-ellipsis') parts.push('auto');
  if (ellipsis !== 'ellipsis') parts.push(ellipsis);
  if (!legacy) {
    if (parts.length === 0) return 'none';
    return parts.join(' ');
  }
  parts.push('-webkit-legacy');
  return parts.join(' ');
}

export function prepareOverflowProperty(
  name: string,
  text: string,
): string | null | undefined {
  if (
    name === 'overflow' ||
    name === 'overflow-x' ||
    name === 'overflow-y' ||
    name === 'overflow-block' ||
    name === 'overflow-inline'
  ) {
    return prepareOverflowKeyword(name, text);
  }
  if (name === 'overflow-clip-margin') return prepareOverflowClipMargin(text);
  if (name === 'text-overflow') {
    var wide = lower(text);
    if (isWide(wide)) return wide;
    var tokens = overflowTokens(text);
    if (tokens.length !== 1) return null;
    var token = tokens[0]!;
    var tokenLower = lower(token);
    if (tokenLower === 'clip' || tokenLower === 'ellipsis') return tokenLower;
    return singleStringToken(token);
  }
  if (name === 'block-ellipsis') return prepareBlockEllipsis(text);
  if (name === 'max-lines') return prepareMaxLines(text);
  if (name === 'continue') {
    var continueLower = lower(text);
    if (isWide(continueLower)) return continueLower;
    if (
      continueLower === 'normal' ||
      continueLower === 'discard' ||
      continueLower === 'collapse' ||
      continueLower === '-webkit-legacy'
    ) {
      return continueLower;
    }
    return null;
  }
  if (name === 'scrollbar-gutter') return prepareScrollbarGutter(text);
  if (name === 'scroll-axis-lock' || name === 'scroll-target-group') {
    var keywordLower = lower(text);
    if (isWide(keywordLower)) return keywordLower;
    if (name === 'scroll-axis-lock') {
      return keywordLower === 'auto' || keywordLower === 'none' ? keywordLower : null;
    }
    return keywordLower === 'none' || keywordLower === 'auto' ? keywordLower : null;
  }
  if (name === 'scroll-marker-group') return prepareScrollMarkerGroup(text);
  if (name === '-webkit-box-orient') {
    var orientLower = lower(text);
    if (isWide(orientLower)) return orientLower;
    return orientLower === 'horizontal' || orientLower === 'vertical' ? orientLower : null;
  }
  if (name === 'line-clamp') {
    var lineExpansion = expandLineClamp(text);
    if (lineExpansion === null) return null;
    return lineClampExpansionValue(lineExpansion);
  }
  if (name === '-webkit-line-clamp') {
    var legacyExpansion = expandWebkitLineClamp(text);
    if (legacyExpansion === null) return null;
    return lineClampExpansionValue(legacyExpansion);
  }
  return undefined;
}

function lineClampExpansionValue(expansion: [string, string][]): string {
  var values: Record<string, string> = Object.create(null);
  for (var index = 0; index < expansion.length; index++) {
    values[expansion[index]![0]] = expansion[index]![1];
  }
  return lineClampShorthandValue('line-clamp', function (longhand) {
    return values[longhand] === undefined ? '' : values[longhand]!;
  });
}

function itemValue(items: { name: string; value: string }[], name: string): string {
  for (var index = 0; index < items.length; index++) {
    if (items[index]!.name === name) return String(items[index]!.value).trim();
  }
  return '';
}

function setItemValue(
  items: { name: string; value: string }[],
  name: string,
  value: string,
): boolean {
  for (var index = 0; index < items.length; index++) {
    if (items[index]!.name === name) {
      items[index]!.value = value;
      return true;
    }
  }
  return false;
}

export function finalizeOverflowProperties(
  items: { name: string; value: string }[],
  flexCtx: StyleCtx,
  element: Element,
): void {
  var clipMargin = itemValue(items, 'overflow-clip-margin');
  if (clipMargin !== '') {
    var clipTokens = overflowTokens(clipMargin);
    var box = 'padding-box';
    var lengthToken: string | null = null;
    for (var clipIndex = 0; clipIndex < clipTokens.length; clipIndex++) {
      var clipToken = lower(clipTokens[clipIndex]!);
      if (clipToken === 'content-box' || clipToken === 'padding-box' || clipToken === 'border-box') {
        box = clipToken;
      } else {
        lengthToken = clipTokens[clipIndex]!;
      }
    }
    var computedLength = '0px';
    if (lengthToken !== null) {
      var px = evaluateLengthText(lengthToken, flexCtx, element);
      if (px !== null) computedLength = fmtNum(px) + 'px';
    }
    setItemValue(items, 'overflow-clip-margin', clipMarginValue(box, computedLength));
  }
  var markerGroup = itemValue(items, 'scroll-marker-group');
  if (markerGroup === 'before' || markerGroup === 'after') {
    setItemValue(items, 'scroll-marker-group', markerGroup + ' links');
  }
  var overflowX = itemValue(items, 'overflow-x');
  var overflowY = itemValue(items, 'overflow-y');
  if (overflowX !== '' || overflowY !== '') {
    var x = overflowX === '' ? 'visible' : overflowX;
    var y = overflowY === '' ? 'visible' : overflowY;
    if (x === 'visible' && y !== 'visible' && y !== 'clip') x = 'auto';
    if (y === 'visible' && x !== 'visible' && x !== 'clip') y = 'auto';
    if (overflowX !== '') setItemValue(items, 'overflow-x', x);
    if (overflowY !== '') setItemValue(items, 'overflow-y', y);
  }
  var display = itemValue(items, 'display');
  if (display === '-webkit-box' || display === '-webkit-inline-box') {
    var orient = itemValue(items, '-webkit-box-orient');
    if (orient === '') orient = 'horizontal';
    var continueValue = itemValue(items, 'continue');
    if (continueValue === '') continueValue = 'normal';
    var maxLines = itemValue(items, 'max-lines');
    if (maxLines === '') maxLines = 'auto';
    var blockEllipsis = itemValue(items, 'block-ellipsis');
    if (blockEllipsis === '') blockEllipsis = 'no-ellipsis';
    var active =
      (continueValue !== 'normal' && continueValue !== '-webkit-legacy') ||
      maxLines !== 'auto' ||
      blockEllipsis !== 'no-ellipsis';
    if (orient === 'vertical' && active) {
      setItemValue(items, 'display', display === '-webkit-inline-box' ? 'inline-block' : 'flow-root');
    }
  }
}

var ALLOWED_SCROLL_BUTTON_ARGUMENTS: Record<string, boolean> = {
  up: true,
  down: true,
  left: true,
  right: true,
  'block-start': true,
  'block-end': true,
  'inline-start': true,
  'inline-end': true,
  '*': true,
};

var SCROLL_BUTTON_PREFIX = '::scroll-button(';

export function scrollButtonArgument(pseudo: string): string | null {
  if (pseudo.slice(0, SCROLL_BUTTON_PREFIX.length) !== SCROLL_BUTTON_PREFIX) return null;
  if (pseudo.charAt(pseudo.length - 1) !== ')') return null;
  if (pseudo.indexOf(')', SCROLL_BUTTON_PREFIX.length) !== pseudo.length - 1) return null;
  var argument = lower(pseudo.slice(SCROLL_BUTTON_PREFIX.length, -1));
  if (ALLOWED_SCROLL_BUTTON_ARGUMENTS[argument] !== true) return null;
  return argument;
}

export function scrollButtonDirection(
  argument: string,
  writingMode: string,
  direction: string,
): string | null {
  var arg = lower(argument);
  if (ALLOWED_SCROLL_BUTTON_ARGUMENTS[arg] !== true) return null;
  if (arg === '*' || arg === 'up' || arg === 'down' || arg === 'left' || arg === 'right') {
    return arg;
  }
  var mode = lower(writingMode || 'horizontal-tb');
  var dir = lower(direction || 'ltr');
  var rtl = dir === 'rtl';
  if (mode === 'vertical-rl' || mode === 'sideways-rl') {
    if (arg === 'block-start') return 'right';
    if (arg === 'block-end') return 'left';
    if (arg === 'inline-start') return rtl ? 'down' : 'up';
    if (arg === 'inline-end') return rtl ? 'up' : 'down';
  } else if (mode === 'vertical-lr' || mode === 'sideways-lr') {
    if (arg === 'block-start') return 'left';
    if (arg === 'block-end') return 'right';
    if (arg === 'inline-start') return rtl ? 'down' : 'up';
    if (arg === 'inline-end') return rtl ? 'up' : 'down';
  } else {
    if (arg === 'block-start') return 'up';
    if (arg === 'block-end') return 'down';
    if (arg === 'inline-start') return rtl ? 'right' : 'left';
    if (arg === 'inline-end') return rtl ? 'left' : 'right';
  }
  return null;
}
