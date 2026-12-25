// CSS `env()` values for the viewport segments of the window:
// `env(viewport-segment-top|left|bottom|right|width|height <col> <row>, <fallback>)`.
// An unknown name, an out-of-range index or a window with no display feature
// falls back to the fallback value.

import { windowState } from '../../../../shared/window-state';
import { viewportSegmentRects } from '../../../../shared/viewport';

function isNameChar(ch: string): boolean {
  return /[A-Za-z0-9_-]/.test(ch) || ch.charCodeAt(0) >= 0x80;
}

function isNameStart(ch: string): boolean {
  return /[A-Za-z_-]/.test(ch) || ch.charCodeAt(0) >= 0x80;
}

function topLevelComma(text: string): number {
  var depth = 0;
  var quote = '';
  for (var index = 0; index < text.length; index++) {
    var ch = text.charAt(index);
    if (quote !== '') {
      if (ch === '\\') index++;
      else if (ch === quote) quote = '';
      continue;
    }
    if (text.slice(index, index + 2) === '/*') {
      var close = text.indexOf('*/', index + 2);
      if (close === -1) return -1;
      index = close + 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '(' || ch === '{' || ch === '[') depth++;
    else if ((ch === ')' || ch === '}' || ch === ']') && depth > 0) depth--;
    else if (ch === ',' && depth === 0) return index;
  }
  return -1;
}

function matchingParenEnd(text: string, open: number): number {
  var depth = 0;
  var quote = '';
  for (var index = open; index < text.length; index++) {
    var ch = text.charAt(index);
    if (quote !== '') {
      if (ch === '\\') index++;
      else if (ch === quote) quote = '';
      continue;
    }
    if (text.slice(index, index + 2) === '/*') {
      var close = text.indexOf('*/', index + 2);
      if (close === -1) return -1;
      index = close + 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth === 0) return index;
    }
  }
  return -1;
}

function matchingBraceEnd(text: string, open: number): number {
  var depth = 0;
  var quote = '';
  for (var index = open; index < text.length; index++) {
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
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return index;
    }
  }
  return -1;
}

// Strips leading whitespace and comments and trailing whitespace from an
// env() fallback. A trailing comment stays, as it does for var().
function cleanFallback(text: string): string {
  var index = 0;
  for (;;) {
    while (index < text.length && /\s/.test(text.charAt(index))) index++;
    if (text.slice(index, index + 2) === '/*') {
      var close = text.indexOf('*/', index + 2);
      if (close === -1) return text.slice(index).replace(/\s+$/, '');
      index = close + 2;
      continue;
    }
    break;
  }
  var result = text.slice(index);
  for (;;) {
    result = result.replace(/\s+$/, '');
    if (result.slice(-2) === '*/') {
      var commentStart = result.lastIndexOf('/*');
      if (commentStart === -1) break;
      result = result.slice(0, commentStart);
      continue;
    }
    break;
  }
  return result;
}

function envArgumentValid(inside: string): boolean {
  var comma = topLevelComma(inside);
  var namePart = comma < 0 ? inside : inside.slice(0, comma);
  var nameTrim = namePart.trim();
  if (nameTrim === '') return false;
  if (nameTrim.indexOf('{') !== -1 || nameTrim.indexOf('}') !== -1) return false;
  if (comma < 0) return true;
  var fallback = cleanFallback(inside.slice(comma + 1));
  if (fallback.charAt(0) === '{') {
    var close = matchingBraceEnd(fallback, 0);
    if (close < 0) return false;
    var rest = fallback
      .slice(close + 1)
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .trim();
    if (rest !== '') return false;
  }
  return true;
}

// Reports whether every `env()` function in a value has a valid argument.
// The argument is a <declaration-value> at parse time, so only the top-level
// structure is checked: the name cannot be empty or hold a brace block, and
// a brace-wrapped fallback cannot be followed by more tokens.
export function envSyntaxValid(text: string): boolean {
  var lower = text.toLowerCase();
  if (lower.indexOf('env(') === -1) return true;
  var index = 0;
  while (index < text.length) {
    var ch = text.charAt(index);
    if (ch === '"' || ch === "'") {
      var quote = ch;
      index++;
      while (index < text.length) {
        var qch = text.charAt(index);
        if (qch === '\\') {
          index += 2;
          continue;
        }
        if (qch === quote) {
          index++;
          break;
        }
        index++;
      }
      continue;
    }
    if (text.slice(index, index + 2) === '/*') {
      var commentEnd = text.indexOf('*/', index + 2);
      if (commentEnd === -1) return true;
      index = commentEnd + 2;
      continue;
    }
    if (isNameStart(ch)) {
      var start = index;
      index++;
      while (index < text.length && isNameChar(text.charAt(index))) index++;
      var word = text.slice(start, index).toLowerCase();
      if (text.charAt(index) === '(') {
        if (word === 'env') {
          var close = matchingParenEnd(text, index);
          if (close < 0) return false;
          var inside = text.slice(index + 1, close);
          if (!envArgumentValid(inside)) return false;
          if (!envSyntaxValid(inside)) return false;
          index = close + 1;
          continue;
        }
      }
      continue;
    }
    index++;
  }
  return true;
}

function braceFallback(text: string): string | null {
  var close = matchingBraceEnd(text, 0);
  if (close < 0) return null;
  var rest = text
    .slice(close + 1)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .trim();
  if (rest !== '') return null;
  return text.slice(1, close).trim();
}

// The `keyboard-inset-*` environment values of the VirtualKeyboard API. The
// page module writes the reader into the window state; a page without the
// API (insecure context or worker) falls back to the css fallback.
function keyboardInsetValue(windowObject: unknown, name: string): string | null {
  if (name.slice(0, 15) !== 'keyboard-inset-') return null;
  var state = windowState(windowObject);
  var read = state['keyboardInset'] as ((name: string) => unknown) | undefined;
  if (typeof read !== 'function') return null;
  try {
    var value = read(name);
    return typeof value === 'string' ? value : null;
  } catch (error) {
    return null;
  }
}

// Zero-dimensional environment values that have no display feature, such as
// the safe-area insets on a desktop window.
function zeroEnvironment(name: string): string | null {
  if (
    name === 'safe-area-inset-top' ||
    name === 'safe-area-inset-right' ||
    name === 'safe-area-inset-bottom' ||
    name === 'safe-area-inset-left' ||
    name === 'safe-area-max-inset-top' ||
    name === 'safe-area-max-inset-right' ||
    name === 'safe-area-max-inset-bottom' ||
    name === 'safe-area-max-inset-left'
  ) {
    return '0px';
  }
  return null;
}

function segmentValue(windowObject: unknown, name: string, tokens: string[]): string | null {
  if (name.slice(0, 17) !== 'viewport-segment-') return null;
  var axis = name.slice(17);
  var state = windowState(windowObject);
  var features = Array.isArray(state['displayFeatures'])
    ? (state['displayFeatures'] as Array<{ orientation?: unknown }>)
    : [];
  var cols = 1;
  var rows = 1;
  for (var index = 0; index < features.length; index++) {
    var feature = features[index];
    if (feature === null || typeof feature !== 'object') continue;
    if (feature.orientation === 'vertical') cols++;
    else if (feature.orientation === 'horizontal') rows++;
  }
  var col = Number(tokens[1]);
  var row = Number(tokens[2]);
  if (
    !Number.isInteger(col) ||
    !Number.isInteger(row) ||
    col < 0 ||
    row < 0 ||
    col >= cols ||
    row >= rows
  ) {
    return null;
  }
  var rects = viewportSegmentRects(windowObject);
  var rect = rects[row * cols + col];
  if (rect === undefined) return null;
  var value: number | null = null;
  if (axis === 'top') value = rect.y;
  else if (axis === 'left') value = rect.x;
  else if (axis === 'bottom') value = rect.y + rect.height;
  else if (axis === 'right') value = rect.x + rect.width;
  else if (axis === 'width') value = rect.width;
  else if (axis === 'height') value = rect.height;
  if (value === null || !isFinite(value)) return null;
  return String(Math.round(value * 10000) / 10000) + 'px';
}

// Substitutes every `env()` function in a value. Returns null when an
// unknown environment value has no fallback, which makes the declaration
// invalid at computed-value time.
export function resolveEnvFunctions(text: string, windowObject: unknown): string | null {
  var result = text;
  var searchFrom = 0;
  for (var guard = 0; guard < 64; guard++) {
    var lower = result.toLowerCase();
    var at = lower.indexOf('env(', searchFrom);
    if (at < 0) break;
    if (at > 0 && isNameChar(result.charAt(at - 1))) {
      searchFrom = at + 4;
      continue;
    }
    var end = matchingParenEnd(result, at + 3);
    if (end < 0) return null;
    var inside = result.slice(at + 4, end);
    var comma = topLevelComma(inside);
    var head = comma < 0 ? inside : inside.slice(0, comma);
    var tokens = head.trim().split(/\s+/);
    var name = (tokens[0] || '').toLowerCase();
    var value: string | null = null;
    if (name !== '') {
      value = keyboardInsetValue(windowObject, name);
      if (value === null) value = segmentValue(windowObject, name, tokens);
      if (value === null) {
        var zero = zeroEnvironment(name);
        if (zero !== null && tokens.length === 1) value = zero;
      }
    }
    if (value === null) {
      if (comma < 0) return null;
      var cleaned = cleanFallback(inside.slice(comma + 1));
      var fallback: string | null;
      if (cleaned.charAt(0) === '{') {
        fallback = braceFallback(cleaned);
        if (fallback === null) return null;
      } else {
        fallback = cleaned;
      }
      if (/env\(/i.test(fallback)) {
        var nested = resolveEnvFunctions(fallback, windowObject);
        if (nested === null) return null;
        fallback = nested;
      }
      value = fallback;
    } else if (/env\(/i.test(value)) {
      var nestedValue = resolveEnvFunctions(value, windowObject);
      if (nestedValue === null) return null;
      value = nestedValue;
    }
    result = result.slice(0, at) + value + result.slice(end + 1);
    searchFrom = at + value.length;
  }
  return result;
}

// Resolves `var(--name[, fallback])` references against a custom property
// lookup. A missing reference without a fallback, an invalid name or a cycle
// returns null, which makes the declaration invalid at computed-value time.
export function resolveVariableFunctions(
  text: string,
  lookup: (name: string) => string | null,
  depth: number = 0,
): string | null {
  if (depth > 32) return null;
  var result = text;
  var searchFrom = 0;
  for (var guard = 0; guard < 64; guard++) {
    var lower = result.toLowerCase();
    var at = lower.indexOf('var(', searchFrom);
    if (at < 0) return result;
    var paren = 0;
    var end = -1;
    for (var index = at + 3; index < result.length; index++) {
      var ch = result.charAt(index);
      if (ch === '(') paren++;
      else if (ch === ')') {
        paren--;
        if (paren === 0) {
          end = index;
          break;
        }
      }
    }
    if (end < 0) return null;
    var inside = result.slice(at + 4, end);
    var comma = topLevelComma(inside);
    var name = (comma < 0 ? inside : inside.slice(0, comma)).trim();
    var fallback = comma < 0 ? '' : inside.slice(comma + 1).trim();
    if (!/^--[a-z0-9_-]+$/i.test(name)) return null;
    var value = lookup(name);
    if (value !== null && /var\(/i.test(value)) {
      var nested = resolveVariableFunctions(value, lookup, depth + 1);
      value = nested;
    }
    if (value === null || value.trim() === '') {
      if (fallback === '') return null;
      value = resolveVariableFunctions(fallback, lookup, depth + 1);
      if (value === null) return null;
    }
    result = result.slice(0, at) + value + result.slice(end + 1);
    searchFrom = at + value.length;
  }
  return result;
}

// Splits a shorthand value on top-level whitespace, keeping parentheses and
// function calls together.
export function splitValueTokens(text: string): string[] {
  var tokens: string[] = [];
  var current = '';
  var depth = 0;
  for (var index = 0; index < text.length; index++) {
    var ch = text.charAt(index);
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
