// Parsing and serialization of the `animation` shorthand with the animation
// timeline and range longhands it resets.

import { splitValueTokens } from './env';
import { normalizeEasing } from './easing';

var WIDE = /^(?:inherit|initial|unset|revert|revert-layer)$/;
var TIME = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:ms|s)$/i;
var NUMBER = /^(?:\d+(?:\.\d+)?|\.\d+)$/;
var DIRECTIONS = ['normal', 'reverse', 'alternate', 'alternate-reverse'];
var FILL_MODES = ['none', 'forwards', 'backwards', 'both'];
var PLAY_STATES = ['running', 'paused'];

var LONGHANDS = [
  'animation-duration',
  'animation-timing-function',
  'animation-delay',
  'animation-iteration-count',
  'animation-direction',
  'animation-fill-mode',
  'animation-play-state',
  'animation-name',
  'animation-timeline',
  'animation-range-start',
  'animation-range-end',
];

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

function isTimingFunction(token: string): boolean {
  return normalizeEasing(token) !== null;
}

function isCustomIdent(token: string): boolean {
  if (token === '' || token.indexOf('--') === 0) return false;
  if (WIDE.test(token.toLowerCase())) return false;
  return /^-?[A-Za-z_][A-Za-z0-9_-]*$/.test(token);
}

interface AnimationItem {
  duration: string;
  timing: string;
  delay: string;
  iteration: string;
  direction: string;
  fill: string;
  play: string;
  name: string;
}

function parseAnimationItem(text: string): AnimationItem | null {
  var tokens = splitValueTokens(text);
  if (tokens.length === 0) return null;
  var item: AnimationItem = {
    duration: 'auto',
    timing: 'ease',
    delay: '0s',
    iteration: '1',
    direction: 'normal',
    fill: 'none',
    play: 'running',
    name: 'none',
  };
  var seenTimes = 0;
  var seenTiming = false;
  var seenIteration = false;
  var seenDirection = false;
  var seenFill = false;
  var seenPlay = false;
  var seenName = false;
  for (var i = 0; i < tokens.length; i++) {
    var token = tokens[i]!;
    var lower = token.toLowerCase();
    if (WIDE.test(lower)) return null;
    if (token.charAt(0) === '-' && token.charAt(1) === '-') return null;
    if (TIME.test(token)) {
      if (seenTimes === 0) {
        if (token.charAt(0) === '-') return null;
        item.duration = lower;
      } else if (seenTimes === 1) item.delay = lower;
      else return null;
      seenTimes++;
      continue;
    }
    if (lower === 'auto' && seenTimes === 0) {
      item.duration = 'auto';
      seenTimes++;
      continue;
    }
    if (isTimingFunction(token)) {
      if (seenTiming) return null;
      var normalizedEasing = normalizeEasing(token);
      if (normalizedEasing === null) return null;
      item.timing = normalizedEasing;
      seenTiming = true;
      continue;
    }
    if (lower === 'infinite') {
      if (seenIteration) return null;
      item.iteration = 'infinite';
      seenIteration = true;
      continue;
    }
    if (NUMBER.test(token)) {
      if (seenIteration) return null;
      var number = Number(token);
      if (!isFinite(number) || number < 0) return null;
      item.iteration = token;
      seenIteration = true;
      continue;
    }
    if (DIRECTIONS.indexOf(lower) !== -1 && !seenDirection) {
      item.direction = lower;
      seenDirection = true;
      continue;
    }
    if (FILL_MODES.indexOf(lower) !== -1 && !seenFill) {
      item.fill = lower;
      seenFill = true;
      continue;
    }
    if (PLAY_STATES.indexOf(lower) !== -1 && !seenPlay) {
      item.play = lower;
      seenPlay = true;
      continue;
    }
    if (!seenName && isCustomIdent(token)) {
      item.name = token;
      seenName = true;
      continue;
    }
    return null;
  }
  return item;
}

export function expandAnimationShorthand(trimmed: string): Array<[string, string]> | null {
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
    var item = parseAnimationItem(parts[i]!);
    if (item === null) return null;
    lists['animation-duration']!.push(item.duration);
    lists['animation-timing-function']!.push(item.timing);
    lists['animation-delay']!.push(item.delay);
    lists['animation-iteration-count']!.push(item.iteration);
    lists['animation-direction']!.push(item.direction);
    lists['animation-fill-mode']!.push(item.fill);
    lists['animation-play-state']!.push(item.play);
    lists['animation-name']!.push(item.name);
  }
  var result: Array<[string, string]> = [];
  for (var h = 0; h < 8; h++) {
    var longhand = LONGHANDS[h]!;
    result.push([longhand, lists[longhand]!.join(', ')]);
  }
  result.push(['animation-timeline', 'auto']);
  result.push(['animation-range-start', 'normal']);
  result.push(['animation-range-end', 'normal']);
  return result;
}

var DEFAULT_BY_LONGHAND: Record<string, string> = {
  'animation-duration': '0s',
  'animation-timing-function': 'ease',
  'animation-delay': '0s',
  'animation-iteration-count': '1',
  'animation-direction': 'normal',
  'animation-fill-mode': 'none',
  'animation-play-state': 'running',
  'animation-name': 'none',
};

export function animationShorthandValue(get: (name: string) => string): string {
  var columns: string[][] = [];
  for (var l = 0; l < LONGHANDS.length; l++) {
    var raw = get(LONGHANDS[l]!);
    if (raw === '') return '';
    if (raw.trim() === '') return '';
    var items = splitTopLevelCommas(raw);
    for (var c = 0; c < items.length; c++) {
      if (items[c] === '') return '';
    }
    columns.push(items);
  }
  var count = columns[0]!.length;
  for (var k = 1; k < 8; k++) {
    if (columns[k]!.length !== count) return '';
  }
  if (columns[8]!.length !== 1 || columns[8]![0]!.toLowerCase() !== 'auto') return '';
  if (columns[9]!.length !== 1 || columns[9]![0]!.toLowerCase() !== 'normal') return '';
  if (columns[10]!.length !== 1 || columns[10]![0]!.toLowerCase() !== 'normal') return '';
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
    var parts: string[] = [];
    for (var role = 0; role < 8; role++) {
      var value = columns[role]![index]!;
      var longhand = LONGHANDS[role]!;
      var fallback = DEFAULT_BY_LONGHAND[longhand]!;
      if (role === 0) {
        var delayRaw = columns[2]![index]!;
        var durationLower = value.toLowerCase();
        if (
          (durationLower !== fallback && durationLower !== 'auto') ||
          delayRaw.toLowerCase() !== '0s'
        ) {
          parts.push(value);
        }
      } else if (value.toLowerCase() !== fallback) {
        parts.push(value);
      }
    }
    out.push(parts.length === 0 ? 'none' : parts.join(' '));
  }
  return out.join(', ');
}
