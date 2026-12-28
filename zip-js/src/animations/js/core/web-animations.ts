// The SVG hook of the Web Animations model. The classes live in animation.ts,
// effect.ts and timeline.ts; this module keeps the bridge the style code asks.

import type { BasicElement } from './types';
import { WA, EVER_ANIMATED, ANIMATION_VERSION, attributeOrInline } from './state';
import { evaluateFrames } from './values';
import { computedTimingFor } from './effect';
import { installAnimations } from './animation';
import { rawCurrent } from './lifecycle';
import type { AnimationInternal } from './animation-types';
import { syncCssAnimations } from './css-animations';

export function webAnimationValue(
  element: BasicElement,
  prop: string,
  pseudo?: string,
): string | null {
  syncCssAnimations(element, pseudo);
  var wantedPseudo = pseudo === undefined ? '' : pseudo;
  var records = WA.get(element) as unknown as
    | Array<{
        _effect?: {
          _byProperty?: Record<string, unknown>;
          _pseudoElement?: string | null;
        } | null;
        _timeline?: { _progress?: unknown } | null;
        _rangeStart?: number;
        _rangeEnd?: number;
        currentTime?: unknown;
      }>
    | undefined;
  if (records === undefined) return null;
  for (var index = records.length - 1; index >= 0; index--) {
    var animation = records[index]!;
    var effect = animation._effect;
    if (effect === undefined || effect === null || !effect._byProperty) continue;
    var effectPseudo = effect._pseudoElement || '';
    if (effectPseudo !== wantedPseudo) continue;
    var propertyFrames = effect._byProperty[prop] as
      | Parameters<typeof evaluateFrames>[0]
      | undefined;
    if (propertyFrames === undefined) continue;
    var time = rawCurrent(animation as unknown as AnimationInternal);
    if (typeof time !== 'number') continue;
    var localTime = time;
    var progressMode = !!(animation._timeline && animation._timeline._progress === true);
    var timing = computedTimingFor(
      effect as Parameters<typeof computedTimingFor>[0],
      localTime,
      progressMode,
      animation._rangeStart === undefined ? 0 : animation._rangeStart,
      animation._rangeEnd === undefined ? 100 : animation._rangeEnd,
    );
    if (timing.progress === null || timing.progress === undefined) continue;
    var underlying = attributeOrInline(element, prop);
    return evaluateFrames(propertyFrames, timing.progress, underlying, prop);
  }
  return null;
}

export function animationCacheKey(element: BasicElement): string {
  if (!element || typeof element !== 'object') return '';
  syncCssAnimations(element);
  var ever = EVER_ANIMATED.get(element);
  if (ever === undefined) return '';
  var parts: string[] = [String(ANIMATION_VERSION)];
  var names = Array.from(ever).sort();
  parts.push(names.join(','));
  var records = WA.get(element) as unknown as
    | Array<{ _effect?: unknown; currentTime?: unknown; playState?: unknown }>
    | undefined;
  if (records !== undefined) {
    for (var i = 0; i < records.length; i++) {
      var record = records[i]!;
      parts.push(
        String(record.currentTime) +
          ':' +
          String(record.playState) +
          ':' +
          String(record._effect !== null),
      );
    }
  }
  return parts.join('|');
}

export function animatedPropertyNames(element: BasicElement): string[] {
  if (!element || typeof element !== 'object') return [];
  var ever = EVER_ANIMATED.get(element);
  if (ever === undefined) return [];
  return Array.from(ever);
}

export function defineAnimationAccessors(): void {
  installAnimations();
}

export function installAnimate(): void {
  // The constructor and Element.animate are installed by installAnimations.
}
