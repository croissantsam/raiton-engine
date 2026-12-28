import type { AnimationInstance, BasicElement, TransitionRecord } from './types';
import { expandShorthand } from '../../../style/js/values/core/shorthands';

export var SVG_NS = 'http://www.w3.org/2000/svg';
export var WA = new WeakMap<object, AnimationInstance[]>();
export var EVER_ANIMATED = new WeakMap<object, Set<string>>();
export var ANIMATION_VERSION = 0;
export function bumpAnimationVersion() {
  ANIMATION_VERSION++;
}
export function rememberAnimatedProperties(element: unknown, byProperty: unknown) {
  if (element === null || element === undefined || typeof element !== 'object') return;
  if (byProperty === null || byProperty === undefined || typeof byProperty !== 'object') return;
  var set = EVER_ANIMATED.get(element as object);
  if (set === undefined) {
    set = new Set<string>();
    EVER_ANIMATED.set(element as object, set);
  }
  for (var key in byProperty as Record<string, unknown>) set.add(key);
}
export var TRANSITIONS = new WeakMap<object, TransitionRecord[]>();
export var LAST = new WeakMap<object, Record<string, string>>();
export var CSS_START = new WeakMap<object, Record<string, number>>();

export function now() {
  return Date.now();
}

export function svgElement(value: unknown): boolean {
  return (
    value !== null &&
    value !== undefined &&
    typeof value === 'object' &&
    (value as BasicElement).nodeType === 1 &&
    (value as BasicElement).namespaceURI === SVG_NS
  );
}

export function dashedName(name: unknown): string {
  if (name === 'cssFloat') return 'float';
  if (name === 'cssOffset') return 'offset';
  return String(name).replace(/[A-Z]/g, function (letter) {
    return '-' + letter.toLowerCase();
  });
}

export function hookName(name: unknown): string {
  var key = String(name);
  if (key === 'pathLength') return 'path-length';
  return dashedName(key);
}

export function parseDeclarations(text: unknown): Record<string, string> {
  var result = Object.create(null) as Record<string, string>;
  var source = String(text || '');
  var current = '';
  var quote = '';
  var depth = 0;
  var parts: string[] = [];
  for (var index = 0; index < source.length; index++) {
    var ch = source.charAt(index);
    if (quote !== '') {
      current += ch;
      if (ch === '\\') {
        if (index + 1 < source.length) current += source.charAt(++index);
      } else if (ch === quote) {
        quote = '';
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')' && depth > 0) depth--;
    if (ch === ';' && depth === 0) {
      parts.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  if (current !== '') parts.push(current);
  for (var p = 0; p < parts.length; p++) {
    var part = parts[p]!;
    var colon = part.indexOf(':');
    if (colon === -1) continue;
    var name = part.slice(0, colon).trim().toLowerCase();
    if (name === '') continue;
    var value = part.slice(colon + 1).trim();
    var important = /!\s*important\s*$/i;
    if (important.test(value)) value = value.replace(important, '').trim();
    result[name] = value;
  }
  return result;
}

export function inlineMap(element: BasicElement | null | undefined): Record<string, string> {
  if (!element || typeof element.getAttribute !== 'function') return Object.create(null);
  return parseDeclarations(element.getAttribute('style') || '');
}

export function inlineValue(element: BasicElement | null | undefined, name: string): string {
  var map = inlineMap(element);
  return map[name] !== undefined ? map[name]! : '';
}

export function attributeOrInline(element: BasicElement | null | undefined, name: string): string {
  var map = inlineMap(element);
  if (map[name] !== undefined) return map[name]!;
  if (svgElement(element) && typeof (element as BasicElement).getAttribute === 'function') {
    var raw = (element as BasicElement).getAttribute(name === 'path-length' ? 'pathLength' : name);
    if (raw !== null && raw !== undefined) return String(raw);
  }
  return '';
}

// Expands a transitioned shorthand into its longhands so the style code can
// sample each longhand value.
export function transitionPairs(
  property: string,
  from: string,
  to: string,
): Array<[string, string, string]> {
  var fromParts = expandShorthand(property, from);
  var toParts = expandShorthand(property, to);
  if (
    fromParts !== null &&
    toParts !== null &&
    fromParts.length > 1 &&
    fromParts.length === toParts.length
  ) {
    var pairs: Array<[string, string, string]> = [];
    for (var i = 0; i < fromParts.length; i++) {
      if (fromParts[i]![0] !== toParts[i]![0]) {
        pairs = [];
        break;
      }
      pairs.push([fromParts[i]![0], fromParts[i]![1], toParts[i]![1]]);
    }
    if (pairs.length > 0) return pairs;
  }
  return [[property, from, to]];
}
