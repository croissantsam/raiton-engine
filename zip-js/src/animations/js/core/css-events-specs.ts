import { host as zipHost } from 'zip:host';
import type { AnimationSpec, AnimationState, CssElement, TransitionSpec } from './css-events-types';
import { ANIMATION_DEFAULTS, TRANSITION_DEFAULTS } from './css-events-state';
import { CSS_START } from './state';
import { parseTime } from './timing';
import { shorthandLonghands } from '../../../style/js/values/core/shorthands';

export function elementOf(value: unknown): CssElement | null {
  if (value === null || value === undefined || typeof value !== 'object') return null;
  var element = value as CssElement;
  return element.nodeType === 1 ? element : null;
}

function computedOf(element: CssElement): CSSStyleDeclaration | null {
  var host = zipHost as unknown as {
    __zipComputedStyleFor?: (element: Element, pseudo?: string | null) => CSSStyleDeclaration;
  };
  if (typeof host.__zipComputedStyleFor === 'function') {
    try {
      return host.__zipComputedStyleFor(element as unknown as Element, '') ?? null;
    } catch (error) {
      return null;
    }
  }
  var get = (
    globalThis as unknown as { getComputedStyle?: (element: Element) => CSSStyleDeclaration }
  ).getComputedStyle;
  if (typeof get !== 'function') return null;
  try {
    return get.call(globalThis, element as unknown as Element) ?? null;
  } catch (error) {
    return null;
  }
}

export function readBase(element: CssElement, name: string): string {
  var host = zipHost as unknown as {
    __zipSkipCssAnimationLookup?: unknown;
    __zipInReadBase?: unknown;
  };
  var previous = host.__zipSkipCssAnimationLookup;
  var previousReadBase = host.__zipInReadBase;
  host.__zipSkipCssAnimationLookup = true;
  host.__zipInReadBase = true;
  try {
    var style = computedOf(element);
    if (style === null) return '';
    var value = '';
    if (typeof style.getPropertyValue === 'function') {
      value = String(style.getPropertyValue(name) || '');
    }
    if (value === '') {
      var camel = name.replace(/-([a-z])/g, function (_match: string, letter: string) {
        return letter.toUpperCase();
      });
      var raw = (style as unknown as Record<string, unknown>)[camel];
      if (typeof raw === 'string') value = raw;
    }
    return value.trim();
  } finally {
    host.__zipSkipCssAnimationLookup = previous;
    host.__zipInReadBase = previousReadBase;
  }
}

function splitCommas(text: string): string[] {
  var source = String(text || '');
  var parts: string[] = [];
  var current = '';
  var depth = 0;
  var quote = '';
  for (var i = 0; i < source.length; i++) {
    var ch = source.charAt(i);
    if (quote !== '') {
      current += ch;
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
    if (ch === ',' && depth === 0) {
      parts.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  if (current.trim() !== '') parts.push(current.trim());
  return parts;
}

function isTimeToken(token: string): boolean {
  return /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:ms|s)$/i.test(token);
}

function isTimingToken(lower: string): boolean {
  return (
    lower === 'ease' ||
    lower === 'linear' ||
    lower === 'ease-in' ||
    lower === 'ease-out' ||
    lower === 'ease-in-out' ||
    lower.indexOf('cubic-bezier(') === 0 ||
    lower.indexOf('steps(') === 0
  );
}

function parseAnimationPart(part: string): AnimationSpec {
  var spec: AnimationSpec = {
    name: 'none',
    duration: 0,
    delay: 0,
    easing: 'ease',
    iterations: 1,
    direction: 'normal',
    fill: 'none',
    playState: 'running',
  };
  var tokens = part.split(/\s+/).filter(function (token) {
    return token !== '';
  });
  var times: number[] = [];
  for (var i = 0; i < tokens.length; i++) {
    var token = tokens[i]!;
    var lower = token.toLowerCase();
    if (isTimeToken(lower)) {
      times.push(parseTime(token));
    } else if (isTimingToken(lower)) {
      spec.easing = token;
    } else if (lower === 'infinite') {
      spec.iterations = Infinity;
    } else if (/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(lower)) {
      spec.iterations = Math.max(0, Number(lower));
    } else if (
      lower === 'normal' ||
      lower === 'reverse' ||
      lower === 'alternate' ||
      lower === 'alternate-reverse'
    ) {
      spec.direction = lower;
    } else if (
      lower === 'forwards' ||
      lower === 'backwards' ||
      lower === 'both' ||
      lower === 'none'
    ) {
      spec.fill = lower;
    } else if (lower === 'running' || lower === 'paused') {
      spec.playState = lower;
    } else {
      spec.name = token;
    }
  }
  spec.duration = times.length > 0 ? times[0]! : 0;
  spec.delay = times.length > 1 ? times[1]! : 0;
  return spec;
}

export function readAnimationSpecs(element: CssElement): AnimationSpec[] {
  var shorthand = readBase(element, 'animation');
  var longNames = [
    'animation-name',
    'animation-duration',
    'animation-delay',
    'animation-timing-function',
    'animation-iteration-count',
    'animation-direction',
    'animation-fill-mode',
    'animation-play-state',
  ];
  var longValues: Record<string, string> = Object.create(null);
  for (var n = 0; n < longNames.length; n++) {
    var longName = longNames[n]!;
    var value = readBase(element, longName);
    if (value === '') continue;
    if (shorthand !== '' && shorthand !== 'none' && value === ANIMATION_DEFAULTS[longName]) {
      continue;
    }
    longValues[longName] = value;
  }
  var parts = shorthand !== '' && shorthand !== 'none' ? splitCommas(shorthand) : [];
  var specs: AnimationSpec[] = [];
  if (parts.length > 0) {
    for (var p = 0; p < parts.length; p++) specs.push(parseAnimationPart(parts[p]!));
  }
  var nameText = longValues['animation-name'];
  var longNamesList = nameText !== undefined ? splitCommas(nameText) : [];
  if (longNamesList.length > 0 && specs.length === 0) {
    for (var li = 0; li < longNamesList.length; li++) {
      specs.push({
        name: longNamesList[li]!,
        duration: 0,
        delay: 0,
        easing: 'ease',
        iterations: 1,
        direction: 'normal',
        fill: 'none',
        playState: 'running',
      });
    }
  }
  if (specs.length > 0) {
    var durationList = longValues['animation-duration'];
    var delayList = longValues['animation-delay'];
    var easingList = longValues['animation-timing-function'];
    var iterationList = longValues['animation-iteration-count'];
    var directionList = longValues['animation-direction'];
    var fillList = longValues['animation-fill-mode'];
    var playList = longValues['animation-play-state'];
    var counts = [
      durationList !== undefined ? splitCommas(durationList) : [],
      delayList !== undefined ? splitCommas(delayList) : [],
      easingList !== undefined ? splitCommas(easingList) : [],
      iterationList !== undefined ? splitCommas(iterationList) : [],
      directionList !== undefined ? splitCommas(directionList) : [],
      fillList !== undefined ? splitCommas(fillList) : [],
      playList !== undefined ? splitCommas(playList) : [],
    ];
    for (var si = 0; si < specs.length; si++) {
      var spec = specs[si]!;
      if (counts[0]!.length > 0) spec.duration = parseTime(counts[0]![si % counts[0]!.length]);
      if (counts[1]!.length > 0) spec.delay = parseTime(counts[1]![si % counts[1]!.length]);
      if (counts[2]!.length > 0) spec.easing = counts[2]![si % counts[2]!.length] || 'ease';
      if (counts[3]!.length > 0) {
        var rawIterations = counts[3]![si % counts[3]!.length]!.toLowerCase();
        spec.iterations =
          rawIterations === 'infinite' ? Infinity : Math.max(0, Number(rawIterations) || 0);
      }
      if (counts[4]!.length > 0) spec.direction = counts[4]![si % counts[4]!.length] || 'normal';
      if (counts[5]!.length > 0) spec.fill = counts[5]![si % counts[5]!.length] || 'none';
      if (counts[6]!.length > 0) spec.playState = counts[6]![si % counts[6]!.length] || 'running';
    }
  }
  var filtered: AnimationSpec[] = [];
  for (var f = 0; f < specs.length; f++) {
    if (specs[f]!.name === 'none' || specs[f]!.name === '') continue;
    filtered.push(specs[f]!);
  }
  return filtered;
}

function splitTransitionTokens(part: string): string[] {
  var tokens: string[] = [];
  var current = '';
  var depth = 0;
  for (var index = 0; index < part.length; index++) {
    var ch = part.charAt(index);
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

function parseTransitionPart(part: string): TransitionSpec {
  var spec: TransitionSpec = {
    property: 'all',
    duration: 0,
    delay: 0,
    easing: 'ease',
    allowDiscrete: false,
  };
  var tokens = splitTransitionTokens(part);
  var times: number[] = [];
  for (var i = 0; i < tokens.length; i++) {
    var token = tokens[i]!;
    var lower = token.toLowerCase();
    if (isTimeToken(lower)) {
      times.push(parseTime(token));
    } else if (isTimingToken(lower)) {
      spec.easing = token;
    } else if (lower === 'allow-discrete' || lower === 'normal') {
      if (lower === 'allow-discrete') spec.allowDiscrete = true;
    } else {
      spec.property = lower;
    }
  }
  spec.duration = times.length > 0 ? times[0]! : 0;
  spec.delay = times.length > 1 ? times[1]! : 0;
  return spec;
}

export function readTransitionSpecs(element: CssElement): TransitionSpec[] {
  var shorthand = readBase(element, 'transition');
  var longNames = [
    'transition-property',
    'transition-duration',
    'transition-delay',
    'transition-timing-function',
    'transition-behavior',
  ];
  var longValues: Record<string, string> = Object.create(null);
  for (var n = 0; n < longNames.length; n++) {
    var longName = longNames[n]!;
    var value = readBase(element, longName);
    if (value === '') continue;
    if (shorthand !== '' && shorthand !== 'none' && value === TRANSITION_DEFAULTS[longName]) {
      continue;
    }
    longValues[longName] = value;
  }
  var parts = shorthand !== '' && shorthand !== 'none' ? splitCommas(shorthand) : [];
  var specs: TransitionSpec[] = [];
  if (parts.length > 0) {
    for (var p = 0; p < parts.length; p++) specs.push(parseTransitionPart(parts[p]!));
  }
  var propertyText = longValues['transition-property'];
  var propertyList = propertyText !== undefined ? splitCommas(propertyText) : [];
  if (propertyList.length > 0 && specs.length === 0) {
    for (var pi = 0; pi < propertyList.length; pi++) {
      specs.push({
        property: propertyList[pi]!.toLowerCase(),
        duration: 0,
        delay: 0,
        easing: 'ease',
        allowDiscrete: false,
      });
    }
  }
  if (specs.length > 0) {
    var durationList = longValues['transition-duration'];
    var delayList = longValues['transition-delay'];
    var easingList = longValues['transition-timing-function'];
    var behaviorList = longValues['transition-behavior'];
    var counts = [
      durationList !== undefined ? splitCommas(durationList) : [],
      delayList !== undefined ? splitCommas(delayList) : [],
      easingList !== undefined ? splitCommas(easingList) : [],
      behaviorList !== undefined ? splitCommas(behaviorList) : [],
    ];
    for (var si = 0; si < specs.length; si++) {
      var spec = specs[si]!;
      if (counts[0]!.length > 0) spec.duration = parseTime(counts[0]![si % counts[0]!.length]);
      if (counts[1]!.length > 0) spec.delay = parseTime(counts[1]![si % counts[1]!.length]);
      if (counts[2]!.length > 0) spec.easing = counts[2]![si % counts[2]!.length] || 'ease';
      if (counts[3]!.length > 0) {
        spec.allowDiscrete =
          (counts[3]![si % counts[3]!.length] || '').toLowerCase().indexOf('allow-discrete') !== -1;
      }
    }
  }
  var filtered: TransitionSpec[] = [];
  for (var f = 0; f < specs.length; f++) {
    var item = specs[f]!;
    if (item.property === 'none' || item.property === '') continue;
    filtered.push(item);
  }
  return filtered;
}

export function transitionPropertyMatches(specProperty: string, property: string): boolean {
  if (specProperty === property || specProperty === 'all') return true;
  var longhands = shorthandLonghands(specProperty);
  return longhands !== null && longhands.indexOf(property) !== -1;
}

export function transitionSpecFor(
  specs: TransitionSpec[],
  property: string,
): TransitionSpec | null {
  for (var i = specs.length - 1; i >= 0; i--) {
    var spec = specs[i]!;
    if (transitionPropertyMatches(spec.property, property)) return spec;
  }
  return null;
}

function animationKey(name: string, duration: number, delay: number, easing: string): string {
  return name + '\u0001' + duration + '\u0001' + delay + '\u0001' + easing;
}

export function setStartKey(element: CssElement, record: AnimationState, at: number): void {
  var starts = CSS_START.get(element);
  if (starts === undefined) {
    starts = Object.create(null) as Record<string, number>;
    CSS_START.set(element, starts);
  }
  record.startKey = animationKey(record.name, record.duration, record.delay, record.easing);
  starts[record.startKey] = at;
}

export function clearStartKey(element: CssElement, record: AnimationState): void {
  if (record.startKey === '') return;
  var starts = CSS_START.get(element);
  if (starts !== undefined) Reflect.deleteProperty(starts, record.startKey);
}
