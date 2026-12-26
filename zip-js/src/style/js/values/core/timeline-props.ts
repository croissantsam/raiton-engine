// Parsing and computed values of the scroll-animation CSS properties:
// scroll-timeline-*, view-timeline-*, animation-timeline, animation-range-*,
// timeline-scope and the animation-trigger tail.

import {
  canonicalMathFunction,
  computedMathValue,
  evaluatedMathNumber,
  evaluatedMathString,
  mathValueKind,
} from './math-canonical';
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
    name === 'timeline-trigger-source' ||
    name === 'timeline-trigger-activation-range' ||
    name === 'timeline-trigger-activation-range-start' ||
    name === 'timeline-trigger-activation-range-end' ||
    name === 'timeline-trigger-active-range' ||
    name === 'timeline-trigger-active-range-start' ||
    name === 'timeline-trigger-active-range-end' ||
    name === 'timeline-trigger-entry-range-start' ||
    name === 'timeline-trigger-entry-range-end' ||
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
    if (!computed) return canonicalMathFunction(token) || token;
    var fontCtx = ctx || { fontSize: 16, rootFontSize: 16 };
    var evaluatedString = evaluatedMathString(token, fontCtx);
    if (evaluatedString !== null) return evaluatedString;
    return computedMathValue(token, fontCtx);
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

function parseIdentFunction(
  text: string,
  computed: boolean,
  ctx: ComputedCtx | null,
): string | null {
  var trimmed = text.trim();
  if (trimmed.toLowerCase().indexOf('ident(') !== 0 || trimmed.slice(-1) !== ')') return null;
  var inner = trimmed.slice(6, -1).trim();
  var match = /^("(?:[^"\\]|\\.)*")\s+([\s\S]+)$/.exec(inner);
  if (match === null) return null;
  var quoted = match[1]!;
  var literal = quoted.slice(1, -1).replace(/\\(.)/g, '$1');
  var math = match[2]!.trim();
  if (mathValueKind(math) !== 'number') return null;
  if (!computed) return trimmed;
  var fontCtx = ctx || { fontSize: 16, rootFontSize: 16 };
  var evaluated = evaluatedMathNumber(math, fontCtx);
  if (evaluated === null) {
    var numberText = computedMathValue(math, fontCtx);
    if (numberText === null) return null;
    return literal + numberText;
  }
  return literal + fmtNum(evaluated);
}

function parseListProperty(
  text: string,
  names: boolean,
  scopes: boolean,
  computed?: boolean,
  ctx?: ComputedCtx | null,
): string | null {
  var lower = text.toLowerCase();
  if (WIDE.test(lower)) return lower;
  var parts = splitCommas(text);
  for (var i = 0; i < parts.length; i++) {
    if (parts[i] === '') return null;
  }
  var isIdent = computed === true;
  if (scopes) {
    if (parts.length === 1) {
      var single = parts[0]!.toLowerCase();
      if (single === 'none' || single === 'all') return single;
    }
    for (var s = 0; s < parts.length; s++) {
      var scopeItem = parts[s]!;
      if (scopeItem.toLowerCase().indexOf('ident(') === 0) {
        var resolvedScope = parseIdentFunction(scopeItem, isIdent, ctx || null);
        if (resolvedScope === null) return null;
        if (isIdent) {
          if (!isDashedIdent(resolvedScope)) return null;
          parts[s] = resolvedScope;
        }
        continue;
      }
      if (!isDashedIdent(scopeItem)) return null;
    }
    return parts.join(', ');
  }
  for (var n = 0; n < parts.length; n++) {
    var item = parts[n]!;
    if (names) {
      if (item.toLowerCase().indexOf('ident(') === 0) {
        var resolvedName = parseIdentFunction(item, isIdent, ctx || null);
        if (resolvedName === null) return null;
        if (isIdent) {
          if (!isDashedIdent(resolvedName)) return null;
          parts[n] = resolvedName;
        }
        continue;
      }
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
  var afterAxisWithInset = false;
  for (var i = 0; i < tokens.length; i++) {
    var token = tokens[i]!;
    var lowerToken = token.toLowerCase();
    if (AXES.indexOf(lowerToken) !== -1) {
      if (axis !== null) return null;
      axis = lowerToken;
      if (insets.length > 0) afterAxisWithInset = true;
      continue;
    }
    if (afterAxisWithInset) return null;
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
  if (lower.indexOf('ident(') === 0) return parseIdentFunction(item, computed, ctx);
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

function parseRangeItem(
  item: string,
  computed: boolean,
  ctx: ComputedCtx | null,
  end: boolean,
): string | null {
  var lower = item.toLowerCase();
  if (lower === 'normal') return 'normal';
  var tokens = splitTokens(item);
  var rangeName: string | null = null;
  var valueToken: string | null = null;
  if (tokens.length === 1) {
    valueToken = tokens[0]!;
    if (RANGE_NAMES.indexOf(lower) !== -1) return lower;
  } else if (tokens.length === 2) {
    if (RANGE_NAMES.indexOf(tokens[0]!.toLowerCase()) === -1) return null;
    rangeName = tokens[0]!.toLowerCase();
    valueToken = tokens[1]!;
  } else {
    return null;
  }
  var value = lengthPercentage(valueToken!, computed, ctx);
  if (value === null) return null;
  if (rangeName === null) return value;
  if (value === (end ? '100%' : '0%')) return rangeName;
  return rangeName + ' ' + value;
}

export function parseAnimationRange(
  text: string,
  computed: boolean,
  ctx: ComputedCtx | null,
  end = false,
): string | null {
  var lower = text.toLowerCase();
  if (WIDE.test(lower)) return lower;
  var parts = splitCommas(text);
  var out: string[] = [];
  for (var i = 0; i < parts.length; i++) {
    if (parts[i] === '') return null;
    var parsed = parseRangeItem(parts[i]!, computed, ctx, end);
    if (parsed === null) return null;
    out.push(parsed);
  }
  return out.join(', ');
}

export function prepareTimelineDeclaration(name: string, text: string): string | null {
  if (
    name === 'scroll-timeline-name' ||
    name === 'view-timeline-name' ||
    name === 'timeline-trigger-name'
  ) {
    return parseListProperty(text, true, false);
  }
  if (name === 'scroll-timeline-axis' || name === 'view-timeline-axis') {
    return parseListProperty(text, false, false);
  }
  if (name === 'timeline-scope' || name === 'trigger-scope') {
    return parseListProperty(text, false, true);
  }
  if (name === 'view-timeline-inset') return parseInsetList(text, false, null);
  if (name === 'animation-timeline') return parseAnimationTimeline(text, false, null);
  if (name === 'timeline-trigger-source') return parseTriggerSourceList(text);
  if (name === 'animation-range-start' || name === 'animation-range-end') {
    return parseAnimationRange(text, false, null, name === 'animation-range-end');
  }
  if (name === 'animation-trigger') return parseAnimationTrigger(text);
  if (name === 'timeline-trigger-axis') {
    return AXES.indexOf(text.trim().toLowerCase()) === -1 ? null : text.trim().toLowerCase();
  }
  if (
    name === 'timeline-trigger-activation-range-start' ||
    name === 'timeline-trigger-entry-range-start'
  ) {
    return parseTriggerRangeList(text, 'start', false, null, false);
  }
  if (
    name === 'timeline-trigger-activation-range-end' ||
    name === 'timeline-trigger-entry-range-end'
  ) {
    return parseTriggerRangeList(text, 'end', false, null, false);
  }
  if (name === 'timeline-trigger-active-range-start') {
    return parseTriggerRangeList(text, 'start', false, null, true);
  }
  if (name === 'timeline-trigger-active-range-end') {
    return parseTriggerRangeList(text, 'end', false, null, true);
  }
  if (name === 'timeline-trigger-exit-range-start') {
    return parseTriggerRangeList(text, 'start', false, null, false);
  }
  if (name === 'timeline-trigger-exit-range-end') {
    return parseTriggerRangeList(text, 'end', false, null, false);
  }
  return text.trim();
}

var ANIMATION_TRIGGER_BEHAVIORS = [
  'play',
  'pause',
  'reset',
  'play-once',
  'play-forwards',
  'play-backwards',
  'replay',
  'none',
];

// `animation-trigger`: one trigger per animation with one or two behaviors.
function parseAnimationTrigger(text: string): string | null {
  var trimmed = text.trim();
  if (WIDE.test(trimmed.toLowerCase())) return trimmed.toLowerCase();
  var parts = splitCommas(trimmed);
  var out: string[] = [];
  for (var i = 0; i < parts.length; i++) {
    var tokens = splitTokens(parts[i]!);
    if (tokens.length === 0) return null;
    if (tokens.length === 1) {
      if (tokens[0]!.toLowerCase() !== 'none') return null;
      out.push('none');
      continue;
    }
    if (tokens.length > 3) return null;
    var name = tokens[0]!;
    if (!isDashedIdent(name)) return null;
    var pair: string[] = [];
    for (var b = 1; b < tokens.length; b++) {
      var behavior = tokens[b]!.toLowerCase();
      if (ANIMATION_TRIGGER_BEHAVIORS.indexOf(behavior) === -1) return null;
      pair.push(behavior);
    }
    if (pair.length === 2) {
      var validPair =
        (pair[0] === 'play' && (pair[1] === 'pause' || pair[1] === 'reset')) ||
        (pair[0] === 'pause' && (pair[1] === 'play' || pair[1] === 'reset')) ||
        (pair[0] === 'reset' && (pair[1] === 'play' || pair[1] === 'pause'));
      if (!validPair) return null;
    } else if (pair.length > 2) {
      return null;
    }
    out.push(name + ' ' + pair.join(' '));
  }
  return out.join(', ');
}

function parseTriggerSourceItem(item: string): string | null {
  var lower = item.toLowerCase();
  if (lower === 'auto' || lower === 'none') return lower;
  if (isDashedIdent(item)) return item;
  var open = item.indexOf('(');
  if (open === -1 || item.charAt(item.length - 1) !== ')') return null;
  var fname = item.slice(0, open).toLowerCase();
  var inner = item.slice(open + 1, -1).trim();
  if (fname === 'scroll') return parseScrollFunction(inner);
  if (fname === 'view') return parseViewFunction(inner, false, null);
  return null;
}

function parseTriggerSourceList(text: string): string | null {
  var trimmed = text.trim();
  if (WIDE.test(trimmed.toLowerCase())) return trimmed.toLowerCase();
  var parts = splitCommas(trimmed);
  var out: string[] = [];
  for (var i = 0; i < parts.length; i++) {
    if (parts[i] === '') return null;
    var parsed = parseTriggerSourceItem(parts[i]!);
    if (parsed === null) return null;
    out.push(parsed);
  }
  return out.join(', ');
}

function offsetIsPercent(value: string, target: number): boolean {
  var text = value.trim();
  if (text.toLowerCase().indexOf('calc(') === 0 && text.charAt(text.length - 1) === ')') {
    text = text.slice(5, -1).trim();
  }
  if (text.slice(-1) !== '%') return false;
  var amount = Number(text.slice(0, -1));
  return isFinite(amount) && amount === target;
}

interface TriggerRangeComponent {
  value: string;
  rangeName: string | null;
}

// Parses one range component: `normal`, `auto`, `<range-name>`,
// `<length-percentage>` or `<range-name> <length-percentage>`.
function parseTriggerRangeComponent(
  text: string,
  side: 'start' | 'end',
  computed: boolean,
  ctx: ComputedCtx | null,
  allowAuto: boolean,
): TriggerRangeComponent | null {
  var tokens = splitTokens(text.trim());
  if (tokens.length === 0 || tokens.length > 2) return null;
  var firstLower = tokens[0]!.toLowerCase();
  if (tokens.length === 1) {
    if (firstLower === 'auto') return allowAuto ? { value: 'auto', rangeName: null } : null;
    if (firstLower === 'normal') return { value: 'normal', rangeName: null };
    if (RANGE_NAMES.indexOf(firstLower) !== -1) {
      return { value: firstLower, rangeName: firstLower };
    }
    var bareOffset = lengthPercentage(tokens[0]!, computed, ctx);
    if (bareOffset === null) return null;
    return { value: bareOffset, rangeName: null };
  }
  if (RANGE_NAMES.indexOf(firstLower) === -1) return null;
  var offset = lengthPercentage(tokens[1]!, computed, ctx);
  if (offset === null) return null;
  var omit = side === 'start' ? offsetIsPercent(offset, 0) : offsetIsPercent(offset, 100);
  return {
    value: omit ? firstLower : firstLower + ' ' + offset,
    rangeName: firstLower,
  };
}

function parseTriggerRangeList(
  text: string,
  side: 'start' | 'end',
  computed: boolean,
  ctx: ComputedCtx | null,
  allowAuto: boolean,
): string | null {
  var trimmed = text.trim();
  var lower = trimmed.toLowerCase();
  if (WIDE.test(lower)) return lower;
  var parts = splitCommas(trimmed);
  var out: string[] = [];
  for (var i = 0; i < parts.length; i++) {
    if (parts[i] === '') return null;
    var component = parseTriggerRangeComponent(parts[i]!, side, computed, ctx, allowAuto);
    if (component === null) return null;
    out.push(component.value);
  }
  return out.join(', ');
}

function nextRangeComponent(
  tokens: string[],
  index: number,
  side: 'start' | 'end',
  computed: boolean,
  ctx: ComputedCtx | null,
  allowAuto: boolean,
): { component: TriggerRangeComponent; next: number } | null {
  if (index >= tokens.length) return null;
  var token = tokens[index]!;
  var lower = token.toLowerCase();
  if (RANGE_NAMES.indexOf(lower) !== -1) {
    if (index + 1 < tokens.length) {
      var offsetToken = tokens[index + 1]!;
      var offsetLower = offsetToken.toLowerCase();
      if (
        offsetLower !== 'auto' &&
        offsetLower !== 'normal' &&
        RANGE_NAMES.indexOf(offsetLower) === -1 &&
        splitTokens(offsetToken).length === 1 &&
        lengthPercentage(offsetToken, computed, ctx) !== null
      ) {
        var withOffset = parseTriggerRangeComponent(
          token + ' ' + offsetToken,
          side,
          computed,
          ctx,
          allowAuto,
        );
        if (withOffset === null) return null;
        return { component: withOffset, next: index + 2 };
      }
    }
    return { component: { value: lower, rangeName: lower }, next: index + 1 };
  }
  var single = parseTriggerRangeComponent(token, side, computed, ctx, allowAuto);
  if (single === null) return null;
  return { component: single, next: index + 1 };
}

function splitRangeComponents(
  tokens: string[],
  side: 'start' | 'end',
  computed: boolean,
  ctx: ComputedCtx | null,
  allowAuto: boolean,
): TriggerRangeComponent[] | null {
  var out: TriggerRangeComponent[] = [];
  var index = 0;
  while (index < tokens.length) {
    var componentSide: 'start' | 'end' = out.length === 0 ? side : 'end';
    var step = nextRangeComponent(tokens, index, componentSide, computed, ctx, allowAuto);
    if (step === null) return null;
    out.push(step.component);
    index = step.next;
  }
  if (out.length === 0 || out.length > 2) return null;
  return out;
}

function rangePair(
  components: TriggerRangeComponent[],
  mode: 'activation' | 'active',
): [string, string] | null {
  if (components.length === 1) {
    var only = components[0]!;
    if (mode === 'active') {
      if (only.rangeName !== null) return [only.value, only.rangeName];
      return [only.value, 'auto'];
    }
    if (only.rangeName !== null) return [only.value, only.rangeName];
    if (only.value === 'normal') return ['normal', 'normal'];
    return [only.value, 'normal'];
  }
  return [components[0]!.value, components[1]!.value];
}

function splitActiveRangeList(trimmed: string): string[] | null {
  var lower = trimmed.toLowerCase();
  if (WIDE.test(lower)) return [lower, lower];
  var parts = splitCommas(trimmed);
  var starts: string[] = [];
  var ends: string[] = [];
  for (var i = 0; i < parts.length; i++) {
    if (parts[i] === '') return null;
    var tokens = splitTokens(parts[i]!);
    var components = splitRangeComponents(tokens, 'start', false, null, true);
    if (components === null) return null;
    var pair = rangePair(components, 'activation');
    if (pair === null) return null;
    starts.push(pair[0]);
    ends.push(pair[1]);
  }
  return [starts.join(', '), ends.join(', ')];
}

function splitActiveShorthandActive(trimmed: string): string[] | null {
  var lower = trimmed.toLowerCase();
  if (WIDE.test(lower)) return [lower, lower];
  var parts = splitCommas(trimmed);
  var starts: string[] = [];
  var ends: string[] = [];
  for (var i = 0; i < parts.length; i++) {
    if (parts[i] === '') return null;
    var tokens = splitTokens(parts[i]!);
    var components = splitRangeComponents(tokens, 'start', false, null, true);
    if (components === null) return null;
    var pair = rangePair(components, 'active');
    if (pair === null) return null;
    starts.push(pair[0]);
    ends.push(pair[1]);
  }
  return [starts.join(', '), ends.join(', ')];
}

export function expandTimelineTriggerActivationRange(
  trimmed: string,
): Array<[string, string]> | null {
  var values = splitActiveRangeList(trimmed);
  if (values === null) return null;
  return [
    ['timeline-trigger-activation-range-start', values[0]!],
    ['timeline-trigger-activation-range-end', values[1]!],
  ];
}

export function expandTimelineTriggerActiveRange(trimmed: string): Array<[string, string]> | null {
  var values = splitActiveShorthandActive(trimmed);
  if (values === null) return null;
  return [
    ['timeline-trigger-active-range-start', values[0]!],
    ['timeline-trigger-active-range-end', values[1]!],
  ];
}

var TRIGGER_LONGHANDS = [
  'timeline-trigger-name',
  'timeline-trigger-source',
  'timeline-trigger-activation-range-start',
  'timeline-trigger-activation-range-end',
  'timeline-trigger-active-range-start',
  'timeline-trigger-active-range-end',
];

export function expandTimelineTrigger(trimmed: string): Array<[string, string]> | null {
  var lowerWhole = trimmed.toLowerCase();
  if (WIDE.test(lowerWhole)) {
    return TRIGGER_LONGHANDS.map(function (name): [string, string] {
      return [name, lowerWhole];
    });
  }
  var parts = splitCommas(trimmed);
  var columns: string[][] = TRIGGER_LONGHANDS.map(function () {
    return [];
  });
  for (var i = 0; i < parts.length; i++) {
    var part = parts[i]!;
    if (part === '') return null;
    var slashParts = part.split('/');
    if (slashParts.length > 2) return null;
    var leftText = slashParts[0]!.trim();
    var rightText = slashParts.length === 2 ? slashParts[1]!.trim() : null;
    if (slashParts.length === 2 && rightText === '') return null;
    if (leftText === '') return null;
    var tokens = splitTokens(leftText);
    if (tokens.length === 0) return null;
    var name = 'none';
    var source = 'auto';
    var index = 0;
    if (isDashedIdent(tokens[0]!)) {
      name = tokens[0]!;
      index = 1;
    }
    if (index < tokens.length) {
      var candidate = tokens[index]!;
      var candidateLower = candidate.toLowerCase();
      var sourceLike =
        candidateLower === 'auto' ||
        candidateLower === 'none' ||
        isDashedIdent(candidate) ||
        candidateLower.indexOf('scroll(') === 0 ||
        candidateLower.indexOf('view(') === 0;
      if (sourceLike && (index > 0 || name === 'none')) {
        var parsedSource = parseTriggerSourceItem(candidate);
        if (parsedSource === null) return null;
        source = parsedSource;
        index += 1;
      } else if (index === 0) {
        return null;
      }
    }
    var activationTokens = tokens.slice(index);
    var activationStart = 'normal';
    var activationEnd = 'normal';
    if (activationTokens.length > 0) {
      var activationComponents = splitRangeComponents(
        activationTokens,
        'start',
        false,
        null,
        false,
      );
      if (activationComponents === null) return null;
      var activationPair = rangePair(activationComponents, 'activation');
      if (activationPair === null) return null;
      activationStart = activationPair[0];
      activationEnd = activationPair[1];
    }
    var activeStart = 'auto';
    var activeEnd = 'auto';
    if (rightText !== null) {
      var rightTokens = splitTokens(rightText);
      var activeComponents = splitRangeComponents(rightTokens, 'start', false, null, true);
      if (activeComponents === null) return null;
      var activePair = rangePair(activeComponents, 'active');
      if (activePair === null) return null;
      activeStart = activePair[0];
      activeEnd = activePair[1];
    }
    columns[0]!.push(name);
    columns[1]!.push(source);
    columns[2]!.push(activationStart);
    columns[3]!.push(activationEnd);
    columns[4]!.push(activeStart);
    columns[5]!.push(activeEnd);
  }
  return TRIGGER_LONGHANDS.map(function (name, index): [string, string] {
    return [name, columns[index]!.join(', ')];
  });
}

function serializedActivationPair(start: string, end: string): string {
  if (end === 'normal' || start === end) return start;
  return start + ' ' + end;
}

function serializedActivePair(start: string, end: string): string {
  if (end === 'auto') return start;
  if (start === end) return start === 'normal' ? 'normal normal' : start;
  if (RANGE_NAMES.indexOf(end) !== -1 && start.indexOf(end + ' ') === 0) return start;
  return start + ' ' + end;
}

function commaItems(value: string): string[] | null {
  if (value === '') return null;
  var parts = splitCommas(value);
  for (var i = 0; i < parts.length; i++) {
    if (parts[i] === '') return null;
  }
  return parts;
}

export function activationRangeShorthand(get: (name: string) => string): string {
  var starts = commaItems(get('timeline-trigger-activation-range-start'));
  var ends = commaItems(get('timeline-trigger-activation-range-end'));
  if (starts === null || ends === null || starts.length !== ends.length) return '';
  if (WIDE.test(starts[0]!.toLowerCase()) || WIDE.test(ends[0]!.toLowerCase())) {
    return starts[0] === ends[0] && starts.length === 1 ? starts[0]! : '';
  }
  var out: string[] = [];
  for (var i = 0; i < starts.length; i++) {
    out.push(serializedActivationPair(starts[i]!, ends[i]!));
  }
  return out.join(', ');
}

export function activeRangeShorthand(get: (name: string) => string): string {
  var starts = commaItems(get('timeline-trigger-active-range-start'));
  var ends = commaItems(get('timeline-trigger-active-range-end'));
  if (starts === null || ends === null || starts.length !== ends.length) return '';
  if (WIDE.test(starts[0]!.toLowerCase()) || WIDE.test(ends[0]!.toLowerCase())) {
    return starts[0] === ends[0] && starts.length === 1 ? starts[0]! : '';
  }
  var out: string[] = [];
  for (var i = 0; i < starts.length; i++) {
    out.push(serializedActivePair(starts[i]!, ends[i]!));
  }
  return out.join(', ');
}

export function timelineTriggerShorthand(get: (name: string) => string): string {
  var columns: string[][] = [];
  for (var c = 0; c < TRIGGER_LONGHANDS.length; c++) {
    var items = commaItems(get(TRIGGER_LONGHANDS[c]!));
    if (items === null) return '';
    columns.push(items);
  }
  var count = columns[0]!.length;
  for (var k = 1; k < columns.length; k++) {
    if (columns[k]!.length !== count) return '';
  }
  if (WIDE.test(columns[0]![0]!.toLowerCase())) {
    var wide = columns[0]![0]!.toLowerCase();
    for (var w = 0; w < columns.length; w++) {
      for (var wi = 0; wi < columns[w]!.length; wi++) {
        if (columns[w]![wi]!.toLowerCase() !== wide) return '';
      }
    }
    return wide;
  }
  var out: string[] = [];
  for (var i = 0; i < count; i++) {
    var name = columns[0]![i]!;
    var source = columns[1]![i]!;
    var actStart = columns[2]![i]!;
    var actEnd = columns[3]![i]!;
    var activeStart = columns[4]![i]!;
    var activeEnd = columns[5]![i]!;
    var parts: string[] = [];
    if (name !== 'none') parts.push(name);
    if (source !== 'auto') parts.push(source);
    if (!(actStart === 'normal' && actEnd === 'normal')) {
      parts.push(serializedActivationPair(actStart, actEnd));
    }
    if (!(activeStart === 'auto' && activeEnd === 'auto')) {
      parts.push('/ ' + serializedActivePair(activeStart, activeEnd));
    }
    out.push(parts.join(' '));
  }
  return out.join(', ');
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
    var range = parseAnimationRange(
      String(items[rangePos]!.value),
      true,
      ctx,
      rangeNames[r] === 'animation-range-end',
    );
    if (range !== null) items[rangePos]!.value = range;
  }
  var triggerRanges: Array<[string, 'start' | 'end', boolean]> = [
    ['timeline-trigger-activation-range-start', 'start', false],
    ['timeline-trigger-activation-range-end', 'end', false],
    ['timeline-trigger-entry-range-start', 'start', false],
    ['timeline-trigger-entry-range-end', 'end', false],
    ['timeline-trigger-active-range-start', 'start', true],
    ['timeline-trigger-active-range-end', 'end', true],
    ['timeline-trigger-exit-range-start', 'start', false],
    ['timeline-trigger-exit-range-end', 'end', false],
  ];
  for (var t = 0; t < triggerRanges.length; t++) {
    var entry = triggerRanges[t]!;
    var pos = find(items, entry[0]);
    if (pos === -1) continue;
    var computedRange = parseTriggerRangeList(
      String(items[pos]!.value),
      entry[1],
      true,
      ctx,
      entry[2],
    );
    if (computedRange !== null) items[pos]!.value = computedRange;
  }
  var identLists: Array<[string, boolean, boolean]> = [
    ['animation-timeline', false, false],
    ['scroll-timeline-name', true, false],
    ['view-timeline-name', true, false],
    ['timeline-scope', false, true],
    ['timeline-trigger-name', true, false],
  ];
  for (var il = 0; il < identLists.length; il++) {
    var listEntry = identLists[il]!;
    var listPos = find(items, listEntry[0]);
    if (listPos === -1) continue;
    var listValue = String(items[listPos]!.value);
    if (listValue.toLowerCase().indexOf('ident(') === -1) continue;
    if (listEntry[0] === 'animation-timeline') {
      var computedTimeline = parseAnimationTimeline(listValue, true, ctx);
      if (computedTimeline !== null) items[listPos]!.value = computedTimeline;
    } else {
      var computedList = parseListProperty(listValue, listEntry[1], listEntry[2], true, ctx);
      if (computedList !== null) items[listPos]!.value = computedList;
    }
  }
  var triggerSourcePos = find(items, 'timeline-trigger-source');
  if (triggerSourcePos !== -1) {
    var sourceValue = String(items[triggerSourcePos]!.value).trim();
    if (!WIDE.test(sourceValue.toLowerCase())) {
      var sourceItems = splitCommas(sourceValue);
      var computedSources: string[] = [];
      var sourceOk = true;
      for (var s = 0; s < sourceItems.length; s++) {
        var parsedSource = parseTriggerSourceItem(sourceItems[s]!);
        if (parsedSource === null) {
          sourceOk = false;
          break;
        }
        computedSources.push(parsedSource);
      }
      if (sourceOk) items[triggerSourcePos]!.value = computedSources.join(', ');
    }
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
  values['timeline-trigger-source'] = 'auto';
  values['timeline-trigger-axis'] = 'block';
  values['timeline-trigger-entry-range-start'] = 'normal';
  values['timeline-trigger-entry-range-end'] = 'normal';
  values['timeline-trigger-activation-range-start'] = 'normal';
  values['timeline-trigger-activation-range-end'] = 'normal';
  values['timeline-trigger-active-range-start'] = 'auto';
  values['timeline-trigger-active-range-end'] = 'auto';
  values['timeline-trigger-exit-range-start'] = 'normal';
  values['timeline-trigger-exit-range-end'] = 'normal';
  values['trigger-scope'] = 'none';
}
