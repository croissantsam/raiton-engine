// Parsing and serialization of the `transition` shorthand.

import { splitValueTokens } from './env';
import { normalizeEasing } from './easing';

var WIDE = /^(?:inherit|initial|unset|revert|revert-layer)$/;
var TIME = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:ms|s)$/i;
var LONGHANDS = [
  'transition-property',
  'transition-duration',
  'transition-timing-function',
  'transition-delay',
  'transition-behavior',
];
var RESERVED_PROPS: Record<string, boolean> = {
  initial: true,
  inherit: true,
  unset: true,
  revert: true,
  'revert-layer': true,
  default: true,
};

function splitTopLevelCommas(text: string): string[] {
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

function isPropertyIdent(token: string): boolean {
  if (!/^(?:--|-?[A-Za-z_])[A-Za-z0-9_-]*$/.test(token)) return false;
  var lower = token.toLowerCase();
  if (RESERVED_PROPS[lower] === true) return false;
  return true;
}

interface TransitionItem {
  property: string;
  duration: string;
  timing: string;
  delay: string;
  behavior: string;
}

function parseTransitionItem(text: string): TransitionItem | null {
  var tokens = splitValueTokens(text);
  if (tokens.length === 0) return null;
  var item: TransitionItem = {
    property: 'all',
    duration: '0s',
    timing: 'ease',
    delay: '0s',
    behavior: 'normal',
  };
  var seenProperty = false;
  var seenTimes = 0;
  var seenTiming = false;
  var seenBehavior = false;
  for (var i = 0; i < tokens.length; i++) {
    var token = tokens[i]!;
    var lower = token.toLowerCase();
    if (WIDE.test(lower)) return null;
    if (TIME.test(token)) {
      if (seenTimes === 0) {
        if (token.charAt(0) === '-') return null;
        item.duration = lower;
      } else if (seenTimes === 1) {
        item.delay = lower;
      } else {
        return null;
      }
      seenTimes++;
      continue;
    }
    var easing = normalizeEasing(token);
    if (easing !== null) {
      if (seenTiming) return null;
      item.timing = easing;
      seenTiming = true;
      continue;
    }
    if (lower === 'normal' || lower === 'allow-discrete') {
      if (seenBehavior) return null;
      item.behavior = lower;
      seenBehavior = true;
      continue;
    }
    if (lower === 'none') {
      if (seenProperty) return null;
      item.property = 'none';
      seenProperty = true;
      continue;
    }
    if (isPropertyIdent(token)) {
      if (seenProperty) return null;
      item.property = lower === 'all' ? 'all' : token;
      seenProperty = true;
      continue;
    }
    return null;
  }
  return item;
}

export function expandTransitionShorthand(trimmed: string): Array<[string, string]> | null {
  var lower = trimmed.toLowerCase();
  if (WIDE.test(lower)) {
    return LONGHANDS.map(function (name): [string, string] {
      return [name, lower];
    });
  }
  var parts = splitTopLevelCommas(trimmed);
  var lists: Record<string, string[]> = {};
  for (var l = 0; l < LONGHANDS.length; l++) lists[LONGHANDS[l]!] = [];
  for (var i = 0; i < parts.length; i++) {
    if (parts[i] === '') return null;
    var item = parseTransitionItem(parts[i]!);
    if (item === null) return null;
    lists['transition-property']!.push(item.property);
    lists['transition-duration']!.push(item.duration);
    lists['transition-timing-function']!.push(item.timing);
    lists['transition-delay']!.push(item.delay);
    lists['transition-behavior']!.push(item.behavior);
  }
  var result: Array<[string, string]> = [];
  for (var h = 0; h < LONGHANDS.length; h++) {
    var longhand = LONGHANDS[h]!;
    result.push([longhand, lists[longhand]!.join(', ')]);
  }
  return result;
}

export function transitionShorthandValue(get: (name: string) => string): string {
  var columns: string[][] = [];
  for (var l = 0; l < LONGHANDS.length; l++) {
    var raw = get(LONGHANDS[l]!);
    if (raw === '' || raw.trim() === '') return '';
    var items = splitTopLevelCommas(raw);
    for (var c = 0; c < items.length; c++) {
      if (items[c] === '') return '';
    }
    columns.push(items);
  }
  var count = columns[0]!.length;
  for (var k = 1; k < LONGHANDS.length; k++) {
    if (columns[k]!.length !== count) return '';
  }
  var first = columns[0]![0]!.toLowerCase();
  if (WIDE.test(first)) {
    for (var w = 0; w < columns.length; w++) {
      for (var wi = 0; wi < columns[w]!.length; wi++) {
        if (columns[w]![wi]!.toLowerCase() !== first) return '';
      }
    }
    return first;
  }
  var out: string[] = [];
  for (var index = 0; index < count; index++) {
    var property = columns[0]![index]!;
    var duration = columns[1]![index]!;
    var timing = columns[2]![index]!;
    var delay = columns[3]![index]!;
    var behavior = columns[4]![index]!;
    var parts: string[] = [];
    if (property.toLowerCase() !== 'all') parts.push(property);
    var delayDefault = delay.toLowerCase() === '0s';
    if (duration.toLowerCase() !== '0s' || !delayDefault) parts.push(duration);
    if (timing.toLowerCase() !== 'ease') parts.push(timing);
    if (!delayDefault) parts.push(delay);
    if (behavior.toLowerCase() !== 'normal') parts.push(behavior);
    out.push(parts.length === 0 ? 'all' : parts.join(' '));
  }
  return out.join(', ');
}
