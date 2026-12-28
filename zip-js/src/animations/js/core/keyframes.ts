import { host as zipHost } from 'zip:host';
import type { BasicElement, EvalFrame, KeyframeFrame, KeyframeOwner } from './types';
import { CSS_START, attributeOrInline, inlineMap, now, parseDeclarations } from './state';
import { parseEasing, parseTime } from './timing';
import { evaluateFrames } from './values';
import { animMap, animNames, animationsApply, documentStyleText } from '../style-hook';

// ----- CSS @keyframes ---------------------------------------------------

export var KEYFRAMES_CACHE = new WeakMap<object, Record<string, KeyframeFrame[] | null>>();

export function parseKeyframes(text: unknown, wanted: string): KeyframeFrame[] | null {
  var source = String(text || '');
  var index = 0;
  var last: KeyframeFrame[] | null = null;
  while (index < source.length) {
    var at = source.indexOf('@keyframes', index);
    if (at === -1) break;
    var cursor = at + 10;
    while (cursor < source.length && /\s/.test(source.charAt(cursor))) cursor++;
    var nameStart = cursor;
    while (
      cursor < source.length &&
      source.charAt(cursor) !== '{' &&
      !/\s/.test(source.charAt(cursor))
    )
      cursor++;
    var name = source.slice(nameStart, cursor).trim();
    while (cursor < source.length && source.charAt(cursor) !== '{') cursor++;
    if (cursor >= source.length) break;
    var depth = 1;
    var bodyStart = cursor + 1;
    cursor++;
    while (cursor < source.length && depth > 0) {
      if (source.charAt(cursor) === '{') depth++;
      else if (source.charAt(cursor) === '}') depth--;
      cursor++;
    }
    var body = source.slice(bodyStart, cursor - 1);
    if (name === wanted) {
      last = parseKeyframeBody(body);
    }
    index = cursor;
  }
  return last;
}

export function parseKeyframeBody(body: string): KeyframeFrame[] {
  var frames: KeyframeFrame[] = [];
  var index = 0;
  while (index < body.length) {
    var open = body.indexOf('{', index);
    if (open === -1) break;
    var selectors = body.slice(index, open).trim();
    var depth = 1;
    var cursor = open + 1;
    while (cursor < body.length && depth > 0) {
      if (body.charAt(cursor) === '{') depth++;
      else if (body.charAt(cursor) === '}') depth--;
      cursor++;
    }
    var declarations = parseDeclarations(body.slice(open + 1, cursor - 1));
    var composite = declarations['animation-composition'] || null;
    var props = Object.create(null) as Record<string, string>;
    for (var name in declarations) {
      if (name === 'animation-composition') continue;
      props[name] = declarations[name]!;
    }
    var parts = selectors.split(',');
    for (var p = 0; p < parts.length; p++) {
      var selector = parts[p]!.trim().toLowerCase();
      var offset = null;
      if (selector === 'from') offset = 0;
      else if (selector === 'to') offset = 1;
      else if (/^[0-9.]+%$/.test(selector)) offset = Number(selector.slice(0, -1)) / 100;
      if (offset === null) continue;
      frames.push({ offset: offset, props: props, composite: composite });
    }
    index = cursor;
  }
  return frames;
}

export function cssKeyframesFor(element: KeyframeOwner, name: string): KeyframeFrame[] | null {
  var document_ = element.ownerDocument || globalThis.document;
  if (!document_ || typeof document_.querySelectorAll !== 'function') return null;
  var cache = KEYFRAMES_CACHE.get(document_);
  if (cache === undefined) {
    cache = Object.create(null) as Record<string, KeyframeFrame[] | null>;
    KEYFRAMES_CACHE.set(document_, cache);
  }
  var styleText = documentStyleText(document_ as unknown as { querySelectorAll(selectors: string): NodeListOf<Element> });
  var key = name + '\u0001' + styleText;
  if (cache[key] !== undefined) return cache[key]!;
  var found = parseKeyframes(styleText, name);
  if (found !== null) {
    cache[key] = found;
    return found;
  }
  cache[key] = null;
  return null;
}

var ANIMATION_RULE_CACHE = new WeakMap<object, { text: string; has: boolean }>();

function styleTextHasAnimationRule(document_: Document, styleText: string): boolean {
  var cached = ANIMATION_RULE_CACHE.get(document_ as object);
  if (cached !== undefined && cached.text === styleText) return cached.has;
  var has = false;
  var textParts = styleText.split('\u0000');
  for (var n = 0; n < textParts.length && !has; n++) {
    var text = String(textParts[n] || '');
    var index = 0;
    while (index < text.length) {
      while (index < text.length && /\s/.test(text.charAt(index))) index++;
      if (index >= text.length) break;
      if (text.slice(index, index + 10) === '@keyframes') {
        var keyOpen = text.indexOf('{', index);
        if (keyOpen === -1) break;
        var keyDepth = 1;
        var keyCursor = keyOpen + 1;
        while (keyCursor < text.length && keyDepth > 0) {
          if (text.charAt(keyCursor) === '{') keyDepth++;
          else if (text.charAt(keyCursor) === '}') keyDepth--;
          keyCursor++;
        }
        index = keyCursor;
        continue;
      }
      var open = text.indexOf('{', index);
      if (open === -1) break;
      var depth = 1;
      var cursor = open + 1;
      while (cursor < text.length && depth > 0) {
        if (text.charAt(cursor) === '{') depth++;
        else if (text.charAt(cursor) === '}') depth--;
        cursor++;
      }
      var body = text.slice(open + 1, cursor - 1);
      if (/(?:^|[;{])\s*animation(?:-[a-z-]+)?\s*:/i.test(body)) {
        has = true;
        break;
      }
      index = cursor;
    }
  }
  ANIMATION_RULE_CACHE.set(document_ as object, { text: styleText, has: has });
  return has;
}

export function stylesheetAnimationMap(
  element: KeyframeOwner,
  pseudo?: string,
): Record<string, string> | null {
  var document_ = element.ownerDocument || globalThis.document;
  if (!document_ || typeof document_.querySelectorAll !== 'function') return null;
  var pseudoText = pseudo === undefined ? '' : pseudo;
  var map = Object.create(null) as Record<string, string>;
  var found = false;
  var styleText = documentStyleText(document_ as unknown as { querySelectorAll(selectors: string): NodeListOf<Element> });
  if (!styleTextHasAnimationRule(document_, styleText)) return null;
  var textParts = styleText.split('\u0000');
  for (var n = 0; n < textParts.length; n++) {
    var text = String(textParts[n] || '');
    var index = 0;
    while (index < text.length) {
      while (index < text.length && /\s/.test(text.charAt(index))) index++;
      if (index >= text.length) break;
      if (text.slice(index, index + 10) === '@keyframes') {
        var keyOpen = text.indexOf('{', index);
        if (keyOpen === -1) break;
        var keyDepth = 1;
        var keyCursor = keyOpen + 1;
        while (keyCursor < text.length && keyDepth > 0) {
          if (text.charAt(keyCursor) === '{') keyDepth++;
          else if (text.charAt(keyCursor) === '}') keyDepth--;
          keyCursor++;
        }
        index = keyCursor;
        continue;
      }
      var open = text.indexOf('{', index);
      if (open === -1) break;
      var selectorText = text.slice(index, open).trim();
      var depth = 1;
      var cursor = open + 1;
      while (cursor < text.length && depth > 0) {
        if (text.charAt(cursor) === '{') depth++;
        else if (text.charAt(cursor) === '}') depth--;
        cursor++;
      }
      var body = text.slice(open + 1, cursor - 1);
      index = cursor;
      if (selectorText === '') continue;
      var selectors = selectorText.split(',');
      var matched = false;
      for (var s = 0; s < selectors.length; s++) {
        var selector = selectors[s]!.trim();
        if (selector === '') continue;
        if (pseudoText !== '') {
          if (selector.slice(-pseudoText.length) !== pseudoText) continue;
          selector = selector.slice(0, selector.length - pseudoText.length).trim();
          if (selector === '') selector = '*';
          if (selector.slice(-8) === '::before' || selector.slice(-7) === '::after') continue;
        }
        try {
          if (typeof element.matches === 'function' && element.matches(selector)) {
            matched = true;
            break;
          }
        } catch (error) {}
      }
      if (!matched) continue;
      var declarations = parseDeclarations(body);
      for (var name in declarations) {
        map[name] = declarations[name]!;
        found = true;
      }
    }
  }
  return found ? map : null;
}
export function expandAnimationShorthand(map: Record<string, string>): void {
  var shorthand = map['animation'];
  if (shorthand === undefined || map['animation-name'] !== undefined) return;
  var tokens: string[] = [];
  var current = '';
  var depth = 0;
  var source = String(shorthand);
  for (var index = 0; index < source.length; index++) {
    var ch = source.charAt(index);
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
  var times: string[] = [];
  var timing: string | null = null;
  var name: string | null = null;
  for (var t = 0; t < tokens.length; t++) {
    var token = tokens[t]!;
    var lower = token.toLowerCase();
    if (/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:ms|s)$/.test(lower)) {
      times.push(token);
    } else if (lower === 'auto') {
      map['animation-duration'] = 'auto';
    } else if (
      /^(?:cubic-bezier|steps|linear)\(/.test(lower) ||
      lower === 'linear' ||
      lower === 'ease' ||
      lower === 'ease-in' ||
      lower === 'ease-out' ||
      lower === 'ease-in-out'
    ) {
      timing = token;
    } else if (lower === 'paused' || lower === 'running') {
      if (map['animation-play-state'] === undefined) map['animation-play-state'] = lower;
    } else if (lower === 'infinite') {
      if (map['animation-iteration-count'] === undefined) map['animation-iteration-count'] = lower;
    } else if (
      lower === 'normal' ||
      lower === 'reverse' ||
      lower === 'alternate' ||
      lower === 'alternate-reverse'
    ) {
      if (map['animation-direction'] === undefined) map['animation-direction'] = lower;
    } else if (lower === 'forwards' || lower === 'backwards' || lower === 'both' || lower === 'none') {
      if (map['animation-fill-mode'] === undefined) map['animation-fill-mode'] = lower;
    } else {
      name = token;
    }
  }
  if (name !== null) map['animation-name'] = name;
  if (times.length > 0) map['animation-duration'] = times[0]!;
  if (times.length > 1) map['animation-delay'] = times[1]!;
  if (timing !== null) map['animation-timing-function'] = timing;
}
export function cssAnimationValue(element: KeyframeOwner, prop: string): string | null {
  if ((zipHost.__zipSkipCssAnimationLookup as unknown as boolean) === true) return null;
  if (!animationsApply(element)) return null;
  var map = animMap(element, inlineMap, stylesheetAnimationMap, expandAnimationShorthand);
  var names = animNames(map);
  if (names.length === 0) return null;
  var durations = (map['animation-duration'] || '0s').split(',').map(function (item: string) {
    return parseTime(item.trim());
  });
  var delays = (map['animation-delay'] || '0s').split(',').map(function (item: string) {
    return parseTime(item.trim());
  });
  var easings = splitCommaFunctions(map['animation-timing-function'] || 'ease');
  var underlying = attributeOrInline(element, prop);
  var frames: KeyframeFrame[] | null = null;
  var animationName: string | null = null;
  for (var i = 0; i < names.length; i++) {
    var candidate = cssKeyframesFor(element, names[i]!);
    if (candidate !== null) {
      frames = candidate;
      animationName = names[i]!;
      break;
    }
  }
  if (frames === null) return null;
  var duration = durations[i % durations.length]!;
  var delay = delays[i % delays.length]!;
  var easing = easings[i % easings.length]!;
  var starts = CSS_START.get(element);
  if (starts === undefined) {
    starts = Object.create(null) as Record<string, number>;
    CSS_START.set(element, starts);
  }
  var key = animationName! + '\u0001' + duration + '\u0001' + delay + '\u0001' + easing;
  if (starts[key] === undefined) starts[key] = now();
  var elapsed = now() - starts[key]!;
  var fraction = duration > 0 ? (elapsed - delay) / duration : 0;
  if (fraction < 0) fraction = 0;
  if (fraction > 1) fraction = 1;
  var progress = parseEasing(easing)(fraction);
  var propertyFrames: EvalFrame[] = [];
  var foundProperty = false;
  for (var f = 0; f < frames.length; f++) {
    var value = frames[f]!.props[prop];
    if (value !== undefined) foundProperty = true;
    propertyFrames.push({
      offset: frames[f]!.offset,
      value: value === undefined ? null : value,
      composite: frames[f]!.composite || map['animation-composition'] || 'replace',
    });
  }
  if (!foundProperty) return null;
  return evaluateFrames(propertyFrames, progress, underlying, prop);
}

export function splitCommaFunctions(text: unknown): string[] {
  var source = String(text || '');
  var parts: string[] = [];
  var current = '';
  var depth = 0;
  for (var i = 0; i < source.length; i++) {
    var ch = source.charAt(i);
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
  return parts.length === 0 ? ['ease'] : parts;
}
