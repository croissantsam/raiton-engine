// Parsing and computed values of the scroll-animation CSS properties:
// scroll-timeline-*, view-timeline-*, animation-timeline, animation-range-*,
// timeline-scope and the animation-trigger tail.

import { computedMathValue, mathValueKind } from './math-canonical';
import { fmtNum, isLengthUnit, lengthFactor, numericToken } from './normalize-length';
import type { StyleItem } from './computed-values';
import { find } from './properties';

var WIDE = /^(?:inherit|initial|unset|revert|revert-layer)$/;
var AXES = ['block', 'inline', 'x', 'y'];
var SCOPES = ['root', 'nearest', 'self'];
var RANGE_NAMES = [
  'cover',
  'contain',
  'entry',
  'exit',
  'entry-crossing',
  'exit-crossing',
  'scroll',
];

export function isTimelineProperty(name: string): boolean {
  return (
    name === 'scroll-timeline-name' ||
    name === 'scroll-timeline-axis' ||
    name === 'view-timeline-name' ||
    name === 'view-timeline-axis' ||
    name === 'view-timeline-inset' ||
    name === 'animation-timeline' ||
    name === 'animation-range-start' ||
    name === 'animation-range-end' ||
    name === 'timeline-scope' ||
    name === 'animation-trigger' ||
    name === 'timeline-trigger-name' ||
    name === 'timeline-trigger-axis' ||
    name === 'timeline-trigger' ||
    name === 'timeline-trigger-entry-range-start' ||
    name === 'timeline-trigger-entry-range-end' ||
    name === 'timeline-trigger-active-range-start' ||
    name === 'timeline-trigger-active-range-end' ||
    name === 'timeline-trigger-exit-range-start' ||
    name === 'timeline-trigger-exit-range-end' ||
    name === 'trigger-scope'
  );
}

function isDashedIdent(token: string): boolean {
  return /^--[A-Za-z0-9_-]+$/.test(token);
}

function splitCommas(text: string): string[] {
  var parts: string[] = [];
  var current = '';
  var depth = 0;
  for (var i = 0; i < text.length; i++) {
    var ch = text.charAt(i);
    if (ch === '(') depth++;
    else if (ch === ')' && depth > 0) depth--;
    if (ch === ',' && depth === 0) {
      parts.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  parts.push(current.trim());
  return parts;
}

function splitTokens(text: string): string[] {
  var tokens: string[] = [];
  var current = '';
  var depth = 0;
  for (var i = 0; i < text.length; i++) {
    var ch = text.charAt(i);
    if (ch === '(') depth++;
    else if (ch === ')' && depth > 0) depth--;
    if (/\s/.test(ch) && depth === 0) {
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

// Validates one length-percentage token. Returns its canonical specified form.
function lengthPercentage(
  token: string,
  computed: boolean,
  ctx: ComputedCtx | null,
): string | null {
  var lower = token.toLowerCase();
  if (
    lower.indexOf('calc(') === 0 ||
    lower.indexOf('min(') === 0 ||
    lower.indexOf('max(') === 0 ||
    lower.indexOf('clamp(') === 0
  ) {
    var kind = mathValueKind(token);
    if (kind !== 'length' && kind !== 'percentage' && kind !== 'mixed') return null;
    if (!computed) return token;
    return computedMathValue(token, ctx || { fontSize: 16, rootFontSize: 16 });
  }
  var match = numericToken(token);
  if (match === null) return null;
  var number = Number(match[1]);
  if (!isFinite(number)) return null;
  var unit = match[2]!.toLowerCase();
  if (unit === '') return number === 0 ? '0px' : null;
  if (unit !== '%' && !isLengthUnit(unit)) return null;
  if (!computed || unit === '%' || unit === 'px') return fmtNum(number) + unit;
  var factor = lengthFactor(unit, ctx);
  if (factor === null) return null;
  return fmtNum(number * factor) + 'px';
}

interface ComputedCtx {
  fontSize: number;
  rootFontSize: number;
  viewport?: { width: number; height: number };
  lineHeight?: number;
  rootLineHeight?: number;
}

function parseListProperty(text: string, names: boolean, scopes: boolean): string | null {
  var lower = text.toLowerCase();
  if (WIDE.test(lower)) return lower;
  var parts = splitCommas(text);
  for (var i = 0; i < parts.length; i++) {
    if (parts[i] === '') return null;
  }
  if (scopes) {
    if (parts.length === 1) {
      var single = parts[0]!.toLowerCase();
      if (single === 'none' || single === 'all') return single;
    }
    for (var s = 0; s < parts.length; s++) {
      if (!isDashedIdent(parts[s]!)) return null;
    }
    return parts.join(', ');
  }
  for (var n = 0; n < parts.length; n++) {
    var item = parts[n]!;
    if (names) {
      if (item.toLowerCase() !== 'none' && !isDashedIdent(item)) return null;
    } else {
      if (AXES.indexOf(item.toLowerCase()) === -1) return null;
    }
  }
  return parts.join(', ');
}

function parseInsetItem(
  tokens: string[],
  computed: boolean,
  ctx: ComputedCtx | null,
): string | null {
  if (tokens.length === 0 || tokens.length > 2) return null;
  var out: string[] = [];
  for (var i = 0; i < tokens.length; i++) {
    if (tokens[i]!.toLowerCase() === 'auto') {
      out.push('auto');
      continue;
    }
    var parsed = lengthPercentage(tokens[i]!, computed, ctx);
    if (parsed === null) return null;
    out.push(parsed);
  }
  if (out.length === 2 && out[0] === out[1]) out.pop();
  return out.join(' ');
}

export function parseInsetList(
  text: string,
  computed: boolean,
  ctx: ComputedCtx | null,
): string | null {
  var lower = text.toLowerCase();
  if (WIDE.test(lower)) return lower;
  var parts = splitCommas(text);
  var out: string[] = [];
  for (var i = 0; i < parts.length; i++) {
    if (parts[i] === '') return null;
    var item = parseInsetItem(splitTokens(parts[i]!), computed, ctx);
    if (item === null) return null;
    out.push(item);
  }
  return out.join(', ');
}

function parseScrollFunction(inner: string): string | null {
  var tokens = splitTokens(inner);
  var axis: string | null = null;
  var scroller: string | null = null;
  for (var i = 0; i < tokens.length; i++) {
    var token = tokens[i]!.toLowerCase();
    if (AXES.indexOf(token) !== -1) {
      if (axis !== null) return null;
      axis = token;
    } else if (SCOPES.indexOf(token) !== -1) {
      if (scroller !== null) return null;
      scroller = token;
    } else {
      return null;
    }
  }
  var parts: string[] = [];
  if (scroller !== null && scroller !== 'nearest') parts.push(scroller);
  if (axis !== null && axis !== 'block') parts.push(axis);
  return 'scroll(' + parts.join(' ') + ')';
}

function parseViewFunction(
  inner: string,
  computed: boolean,
  ctx: ComputedCtx | null,
): string | null {
  var tokens = splitTokens(inner);
  var axis: string | null = null;
  var insets: string[] = [];
  var axisAfterInset = false;
  for (var i = 0; i < tokens.length; i++) {
    var token = tokens[i]!;
    var lowerToken = token.toLowerCase();
    if (AXES.indexOf(lowerToken) !== -1) {
      if (axis !== null) return null;
      axis = lowerToken;
      if (insets.length > 0) axisAfterInset = true;
      continue;
    }
    if (axisAfterInset) return null;
    if (lowerToken === 'auto') {
      insets.push('auto');
      continue;
    }
    var parsed = lengthPercentage(token, computed, ctx);
    if (parsed === null) return null;
    insets.push(parsed);
  }
  if (insets.length > 2) return null;
  if (insets.length === 2 && insets[0] === insets[1]) insets.pop();
  if (insets.length === 1 && insets[0] === 'auto') insets.pop();
  if (insets.length === 2 && insets[0] === 'auto' && insets[1] === 'auto') insets.length = 0;
  var parts: string[] = [];
  if (axis !== null && axis !== 'block') parts.push(axis);
  for (var k = 0; k < insets.length; k++) parts.push(insets[k]!);
  return 'view(' + parts.join(' ') + ')';
}

function parseTimelineItem(
  item: string,
  computed: boolean,
  ctx: ComputedCtx | null,
): string | null {
  var lower = item.toLowerCase();
  if (lower === 'auto' || lower === 'none') return lower;
  if (isDashedIdent(item)) return item;
  var open = item.indexOf('(');
  if (open === -1 || item.charAt(item.length - 1) !== ')') return null;
  var fname = item.slice(0, open).toLowerCase();
  var inner = item.slice(open + 1, -1).trim();
  if (fname === 'scroll') return parseScrollFunction(inner);
  if (fname === 'view') return parseViewFunction(inner, computed, ctx);
  return null;
}

export function parseAnimationTimeline(
  text: string,
  computed: boolean,
  ctx: ComputedCtx | null,
): string | null {
  var lower = text.toLowerCase();
  if (WIDE.test(lower)) return lower;
  var parts = splitCommas(text);
  var out: string[] = [];
  for (var i = 0; i < parts.length; i++) {
    if (parts[i] === '') return null;
    var parsed = parseTimelineItem(parts[i]!, computed, ctx);
    if (parsed === null) return null;
    out.push(parsed);
  }
  return out.join(', ');
}

function parseRangeItem(item: string, computed: boolean, ctx: ComputedCtx | null): string | null {
  var lower = item.toLowerCase();
  if (lower === 'normal') return 'normal';
  var tokens = splitTokens(item);
  var rangeName: string | null = null;
  var valueToken: string | null = null;
  if (tokens.length === 1) {
    valueToken = tokens[0]!;
  } else if (tokens.length === 2) {
    if (RANGE_NAMES.indexOf(tokens[0]!.toLowerCase()) === -1) return null;
    rangeName = tokens[0]!.toLowerCase();
    valueToken = tokens[1]!;
  } else {
    return null;
  }
  var value = lengthPercentage(valueToken!, computed, ctx);
  if (value === null) return null;
  return rangeName === null ? value : rangeName + ' ' + value;
}

export function parseAnimationRange(
  text: string,
  computed: boolean,
  ctx: ComputedCtx | null,
): string | null {
  var lower = text.toLowerCase();
  if (WIDE.test(lower)) return lower;
  var parts = splitCommas(text);
  var out: string[] = [];
  for (var i = 0; i < parts.length; i++) {
    if (parts[i] === '') return null;
    var parsed = parseRangeItem(parts[i]!, computed, ctx);
    if (parsed === null) return null;
    out.push(parsed);
  }
  return out.join(', ');
}

export function prepareTimelineDeclaration(name: string, text: string): string | null {
  if (name === 'scroll-timeline-name' || name === 'view-timeline-name') {
    return parseListProperty(text, true, false);
  }
  if (name === 'scroll-timeline-axis' || name === 'view-timeline-axis') {
    return parseListProperty(text, false, false);
  }
  if (name === 'timeline-scope') return parseListProperty(text, false, true);
  if (name === 'view-timeline-inset') return parseInsetList(text, false, null);
  if (name === 'animation-timeline') return parseAnimationTimeline(text, false, null);
  if (name === 'animation-range-start' || name === 'animation-range-end') {
    return parseAnimationRange(text, false, null);
  }
  if (name === 'animation-trigger') return text.trim();
  if (name === 'timeline-trigger-name') {
    var lowerName = text.trim().toLowerCase();
    if (lowerName === 'none' || lowerName === 'auto') return lowerName;
    return isDashedIdent(text.trim()) ? text.trim() : null;
  }
  if (name === 'timeline-trigger-axis') {
    return AXES.indexOf(text.trim().toLowerCase()) === -1 ? null : text.trim().toLowerCase();
  }
  if (name === 'trigger-scope') return parseListProperty(text, true, false);
  if (
    name === 'timeline-trigger-entry-range-start' ||
    name === 'timeline-trigger-entry-range-end' ||
    name === 'timeline-trigger-active-range-start' ||
    name === 'timeline-trigger-active-range-end' ||
    name === 'timeline-trigger-exit-range-start' ||
    name === 'timeline-trigger-exit-range-end'
  ) {
    if (text.trim().toLowerCase() === 'normal') return 'normal';
    var rangeTokens = splitTokens(text.trim());
    if (rangeTokens.length !== 2) return null;
    if (RANGE_NAMES.indexOf(rangeTokens[0]!.toLowerCase()) === -1) return null;
    var rangeValue = lengthPercentage(rangeTokens[1]!, false, null);
    if (rangeValue === null) return null;
    return rangeTokens[0]!.toLowerCase() + ' ' + rangeValue;
  }
  return text.trim();
}

// Serializes the scroll-timeline shorthand from its longhands.
export function scrollTimelineShorthand(get: (name: string) => string): string {
  var names = get('scroll-timeline-name')
    .split(',')
    .map(function (v) {
      return v.trim();
    });
  var axes = get('scroll-timeline-axis')
    .split(',')
    .map(function (v) {
      return v.trim();
    });
  if (names.length !== axes.length || names[0] === '' || axes[0] === '') return '';
  var parts: string[] = [];
  for (var i = 0; i < names.length; i++) {
    if (WIDE.test(names[i]!.toLowerCase()) || WIDE.test(axes[i]!.toLowerCase())) return '';
    parts.push(axes[i] === 'block' ? names[i]! : names[i] + ' ' + axes[i]);
  }
  return parts.join(', ');
}

export function viewTimelineShorthand(get: (name: string) => string): string {
  var names = get('view-timeline-name')
    .split(',')
    .map(function (v) {
      return v.trim();
    });
  var axes = get('view-timeline-axis')
    .split(',')
    .map(function (v) {
      return v.trim();
    });
  var insets = get('view-timeline-inset')
    .split(',')
    .map(function (v) {
      return v.trim();
    });
  if (names[0] === '' || axes[0] === '' || insets[0] === '') return '';
  if (names.length !== axes.length || names.length !== insets.length) return '';
  var parts: string[] = [];
  for (var i = 0; i < names.length; i++) {
    if (
      WIDE.test(names[i]!.toLowerCase()) ||
      WIDE.test(axes[i]!.toLowerCase()) ||
      WIDE.test(insets[i]!.toLowerCase())
    ) {
      return '';
    }
    var item = names[i]!;
    if (axes[i] !== 'block') item += ' ' + axes[i];
    if (insets[i] !== 'auto') item += ' ' + insets[i];
    parts.push(item);
  }
  return parts.join(', ');
}

export function applyTimelineComputedValues(items: StyleItem[], ctx: ComputedCtx): void {
  var insetPos = find(items, 'view-timeline-inset');
  if (insetPos !== -1) {
    var inset = parseInsetList(String(items[insetPos]!.value), true, ctx);
    if (inset !== null) items[insetPos]!.value = inset;
  }
  var timelinePos = find(items, 'animation-timeline');
  if (timelinePos !== -1) {
    var timeline = parseAnimationTimeline(String(items[timelinePos]!.value), true, ctx);
    if (timeline !== null) items[timelinePos]!.value = timeline;
  }
  var rangeNames = ['animation-range-start', 'animation-range-end'];
  for (var r = 0; r < rangeNames.length; r++) {
    var rangePos = find(items, rangeNames[r]!);
    if (rangePos === -1) continue;
    var range = parseAnimationRange(String(items[rangePos]!.value), true, ctx);
    if (range !== null) items[rangePos]!.value = range;
  }
}

// The initial computed values of the timeline properties.
export function installTimelineInitials(values: Record<string, string>): void {
  values['scroll-timeline-name'] = 'none';
  values['scroll-timeline-axis'] = 'block';
  values['view-timeline-name'] = 'none';
  values['view-timeline-axis'] = 'block';
  values['view-timeline-inset'] = 'auto';
  values['animation-timeline'] = 'auto';
  values['animation-range-start'] = 'normal';
  values['animation-range-end'] = 'normal';
  values['timeline-scope'] = 'none';
  values['animation-trigger'] = 'none';
  values['timeline-trigger-name'] = 'none';
  values['timeline-trigger-axis'] = 'block';
  values['timeline-trigger-entry-range-start'] = 'normal';
  values['timeline-trigger-entry-range-end'] = 'normal';
  values['timeline-trigger-active-range-start'] = 'normal';
  values['timeline-trigger-active-range-end'] = 'normal';
  values['timeline-trigger-exit-range-start'] = 'normal';
  values['timeline-trigger-exit-range-end'] = 'normal';
  values['trigger-scope'] = 'none';
}
