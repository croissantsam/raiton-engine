// CSS `env()` values for the viewport segments of the window:
// `env(viewport-segment-top|left|bottom|right|width|height <col> <row>, <fallback>)`.
// An unknown name, an out-of-range index or a window with no display feature
// falls back to the fallback value.

import { windowState } from '../../../../shared/window-state';
import { viewportSegmentRects } from '../../../../shared/viewport';

function topLevelComma(text: string): number {
  var depth = 0;
  for (var index = 0; index < text.length; index++) {
    var ch = text.charAt(index);
    if (ch === '(') depth++;
    else if (ch === ')' && depth > 0) depth--;
    else if (ch === ',' && depth === 0) return index;
  }
  return -1;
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

export function resolveEnvFunctions(text: string, windowObject: unknown): string {
  var result = text;
  var searchFrom = 0;
  for (var guard = 0; guard < 64; guard++) {
    var lower = result.toLowerCase();
    var at = lower.indexOf('env(', searchFrom);
    if (at < 0) break;
    var depth = 0;
    var end = -1;
    for (var index = at + 3; index < result.length; index++) {
      var ch = result.charAt(index);
      if (ch === '(') depth++;
      else if (ch === ')') {
        depth--;
        if (depth === 0) {
          end = index;
          break;
        }
      }
    }
    if (end < 0) break;
    var inside = result.slice(at + 4, end);
    var comma = topLevelComma(inside);
    var head = comma < 0 ? inside : inside.slice(0, comma);
    var fallback = comma < 0 ? '' : inside.slice(comma + 1).trim();
    var tokens = head.trim().split(/\s+/);
    var name = (tokens[0] || '').toLowerCase();
    var value =
      name === ''
        ? null
        : (keyboardInsetValue(windowObject, name) ?? segmentValue(windowObject, name, tokens));
    var replacement = value === null ? fallback : value;
    if (replacement.indexOf('env(') >= 0) {
      replacement = resolveEnvFunctions(replacement, windowObject);
    }
    result = result.slice(0, at) + replacement + result.slice(end + 1);
    searchFrom = at + replacement.length;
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
