// The SVG hook of the Web Animations model. The classes live in animation.ts,
// effect.ts and timeline.ts; this module keeps the bridge the style code asks.

import type { BasicElement } from './types';
import { WA, EVER_ANIMATED, ANIMATION_VERSION, attributeOrInline } from './state';
import { evaluateFrames } from './values';
import {
  framePropertyValue,
  physicalPropertyFor,
  resolveAnimationVariables,
} from './logical';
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
          _frames?: Array<{
            computedOffset: number;
            easing: string;
            composite: string;
            props: Record<string, unknown>;
            priorities?: Record<string, number>;
          }>;
          _pseudoElement?: string | null;
          _cssReflection?: boolean;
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
    if (!Array.isArray(effect._frames)) continue;
    var propertyFrames: Array<{
      offset: number;
      composite: string;
      easing: string;
      value: string | null;
    }> = [];
    var foundProperty = false;
    for (var frameIndex = 0; frameIndex < effect._frames.length; frameIndex++) {
      var frame = effect._frames[frameIndex]!;
      var frameValue = framePropertyValue(
        element,
        frame.props,
        prop,
        effect._cssReflection ? undefined : frame.priorities,
      );
      if (frameValue !== undefined) foundProperty = true;
      propertyFrames.push({
        offset: frame.computedOffset,
        composite: frame.composite,
        easing: frame.easing,
        value:
          frameValue === undefined
            ? null
            : ((resolveAnimationValue(
                element,
                prop,
                resolveAnimationVariables(element, String(frameValue)),
              ) as string | null) ?? null),
      });
    }
    if (!foundProperty) continue;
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
    var underlying = resolveAnimationVariables(element, animationUnderlying(element, prop));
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
  var names: string[] = [];
  var seen: Record<string, boolean> = Object.create(null) as Record<string, boolean>;
  ever.forEach(function (name: string): void {
    var physical = physicalPropertyFor(element, name);
    if (seen[physical] === true) return;
    seen[physical] = true;
    names.push(physical);
  });
  return names;
}

export function defineAnimationAccessors(): void {
  installAnimations();
}

export function installAnimate(): void {
  // The constructor and Element.animate are installed by installAnimations.
}
