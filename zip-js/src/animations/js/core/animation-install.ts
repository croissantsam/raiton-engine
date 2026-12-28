import { host as zipHost } from 'zip:host';
import { Animation, ALL_ANIMATIONS } from './animation-class';
import type { AnimationInternal } from './animation-types';
import { KeyframeEffect, type EffectInstance } from './effect';
import {
  installDocumentTimelineSurface,
  installTimelines,
  onAnimationFrame,
  timelineForDocument,
} from './timeline';
import { bumpAnimationVersion } from './state';
import {
  endTimeOf,
  isProgressTimeline,
  newFinished,
  rawCurrent,
  scheduleFinishNotification,
  scheduleFinishTimer,
  settleReady,
  stateForCurrent,
  timelineNow,
} from './lifecycle';
import { animationRangeValue } from './timeline-scroll';
import { syncCssAnimations, syncCssAnimationsInTree } from './css-animations';
import { CSS_TRANSITIONS } from './css-events-state';

function relevant(animation: AnimationInternal, document_: Document): boolean {
  var state = animation.playState;
  if (state === 'idle' || state === 'finished') return false;
  var effect = animation._effect;
  if (effect === null) return false;
  var target = effect._target as {
    isConnected?: boolean;
    ownerDocument?: Document;
    getRootNode?: () => unknown;
  } | null;
  if (target === null || target === undefined || target.isConnected !== true) return false;
  if (target.ownerDocument !== document_) return false;
  if (typeof target.getRootNode === 'function') return target.getRootNode() === document_;
  return true;
}

function tickAnimations(): void {
  for (var i = 0; i < ALL_ANIMATIONS.length; i++) {
    var animation = ALL_ANIMATIONS[i]!;
    var progress = isProgressTimeline(animation._timeline);
    if (progress) {
      try {
        var timelineRecord = animation._timeline as unknown as {
          _geomKey?: string;
          _cachedGeometry?: unknown;
        };
        timelineRecord._geomKey = '';
        timelineRecord._cachedGeometry = undefined;
      } catch (error) {}
    }
    if (progress && animation._state !== 'finished' && animation._finishedSettled) {
      var liveCurrent = rawCurrent(animation);
      if (
        liveCurrent !== null &&
        !animation._pending &&
        animation._holdTime === null &&
        animation._startTime !== null &&
        stateForCurrent(animation, liveCurrent) !== 'finished'
      ) {
        newFinished(animation);
        animation._finishNotifyToken = null;
        scheduleFinishTimer(animation);
      }
    }
    if (
      progress &&
      animation._pending &&
      animation._pendingKind === 'pause' &&
      animation._timeline !== null &&
      animation._holdTime === null
    ) {
      var pauseNow = timelineNow(animation._timeline);
      if (pauseNow !== null) {
        animation._pending = false;
        animation._pendingKind = null;
        animation._holdTime = pauseNow;
        animation._startTime = null;
        settleReady(animation);
        bumpAnimationVersion();
      }
    }
    if (animation._finishedSettled) continue;
    if (animation._pending) continue;
    if (animation.playState !== 'finished') continue;
    if (
      !progress &&
      animation._holdTime === null &&
      animation._startTime !== null &&
      animation._effect !== null
    ) {
      var clampTarget = animation._playbackRate < 0 ? 0 : endTimeOf(animation);
      if (isFinite(clampTarget)) {
        animation._holdTime = clampTarget;
        animation._startTime = null;
        animation._state = 'finished';
      }
    }
    scheduleFinishNotification(animation);
    bumpAnimationVersion();
  }
}

export function installAnimations(): void {
  installTimelines();
  onAnimationFrame(tickAnimations);
  var g = globalThis as unknown as {
    Animation?: unknown;
    KeyframeEffect?: unknown;
    Element?: { prototype?: Record<string, unknown> };
    Document?: { prototype?: Record<string, unknown> };
  } & Record<string, unknown>;
  if (typeof g['Animation'] !== 'function') g['Animation'] = Animation;
  if (typeof g['KeyframeEffect'] !== 'function') g['KeyframeEffect'] = KeyframeEffect;
  var ElementCtor = g['Element'];
  var DocumentCtor = g['Document'];

  if (
    ElementCtor &&
    ElementCtor.prototype &&
    typeof ElementCtor.prototype['animate'] !== 'function'
  ) {
    Object.defineProperty(ElementCtor.prototype, 'animate', {
      configurable: true,
      enumerable: true,
      writable: true,
      value: function (this: Element, keyframes: unknown, options: unknown) {
        var effect = new (KeyframeEffect as unknown as new (
          target: unknown,
          keyframes: unknown,
          options: unknown,
        ) => EffectInstance)(this, keyframes, options);
        var timeline = undefined as unknown;
        if (options !== null && typeof options === 'object') {
          timeline = (options as { timeline?: unknown }).timeline;
        }
        if (timeline === undefined) {
          timeline = timelineForDocument(
            (globalThis as unknown as { document?: Document }).document,
          );
        }
        var animation = new (Animation as unknown as new (
          effect: unknown,
          timeline: unknown,
        ) => AnimationInternal)(effect, timeline);
        if (options !== null && typeof options === 'object') {
          var rangeOptions = options as { rangeStart?: unknown; rangeEnd?: unknown };
          var animationRecord = animation as unknown as Record<string, unknown>;
          if (rangeOptions.rangeStart !== undefined) {
            animationRangeValue(timeline, 'start', rangeOptions.rangeStart);
            animationRecord['_rangeStartSpec'] = rangeOptions.rangeStart;
          }
          if (rangeOptions.rangeEnd !== undefined) {
            animationRangeValue(timeline, 'end', rangeOptions.rangeEnd);
            animationRecord['_rangeEndSpec'] = rangeOptions.rangeEnd;
          }
          if (rangeOptions.rangeStart !== undefined || rangeOptions.rangeEnd !== undefined) {
            var startValue = animationRangeValue(timeline, 'start', rangeOptions.rangeStart);
            var endValue = animationRangeValue(timeline, 'end', rangeOptions.rangeEnd);
            animation._rangeStart = startValue.percent;
            animation._rangeEnd = endValue.percent;
            animationRecord['_rangeStartStored'] = startValue.stored;
            animationRecord['_rangeEndStored'] = endValue.stored;
          }
        }
        animation.play();
        return animation;
      },
    });
  }

  function installDocumentSurface(prototype: object): void {
    installDocumentTimelineSurface(prototype);
    if (typeof (prototype as Record<string, unknown>)['getAnimations'] === 'function') return;
    Object.defineProperty(prototype, 'getAnimations', {
      configurable: true,
      enumerable: true,
      writable: true,
      value: function (this: Document) {
        syncCssAnimationsInTree(this);
        var out: AnimationInternal[] = [];
        for (var i = 0; i < ALL_ANIMATIONS.length; i++) {
          if (relevant(ALL_ANIMATIONS[i]!, this)) out.push(ALL_ANIMATIONS[i]!);
        }
        return out;
      },
    });
  }
  (
    zipHost as unknown as { __zipInstallAnimationDocumentSurface?: unknown }
  ).__zipInstallAnimationDocumentSurface = installDocumentSurface;
  if (DocumentCtor && DocumentCtor.prototype) installDocumentSurface(DocumentCtor.prototype);

  var ShadowRootCtor = (
    globalThis as unknown as {
      ShadowRoot?: { prototype?: Record<string, unknown> };
    }
  ).ShadowRoot;
  if (
    ShadowRootCtor &&
    ShadowRootCtor.prototype &&
    typeof ShadowRootCtor.prototype['getAnimations'] !== 'function'
  ) {
    Object.defineProperty(ShadowRootCtor.prototype, 'getAnimations', {
      configurable: true,
      enumerable: true,
      writable: true,
      value: function (this: { getRootNode?: () => unknown; querySelectorAll?: (s: string) => unknown }) {
        syncCssAnimationsInTree(this);
        var out: AnimationInternal[] = [];
        for (var i = 0; i < ALL_ANIMATIONS.length; i++) {
          var animation = ALL_ANIMATIONS[i]!;
          var state = animation.playState;
          if (state === 'idle' || state === 'finished') continue;
          var effect = animation._effect;
          if (effect === null) continue;
          var target = effect._target as {
            isConnected?: boolean;
            getRootNode?: () => unknown;
          } | null;
          if (target === null || target === undefined || target.isConnected !== true) continue;
          var root = typeof target.getRootNode === 'function' ? target.getRootNode() : null;
          if (root === this) out.push(animation);
        }
        return out;
      },
    });
  }

  if (
    ElementCtor &&
    ElementCtor.prototype &&
    typeof ElementCtor.prototype['getAnimations'] !== 'function'
  ) {
    Object.defineProperty(ElementCtor.prototype, 'getAnimations', {
      configurable: true,
      enumerable: true,
      writable: true,
      value: function (this: Element, options?: unknown) {
        var subtree = false;
        if (options !== null && typeof options === 'object') {
          subtree = Boolean((options as { subtree?: unknown }).subtree);
        }
        syncCssAnimations(this);
        if (subtree) syncCssAnimationsInTree(this);
        var out: AnimationInternal[] = [];
        for (var i = 0; i < ALL_ANIMATIONS.length; i++) {
          var animation = ALL_ANIMATIONS[i]!;
          if (animation.playState === 'idle' || animation.playState === 'finished') continue;
          var effect = animation._effect;
          if (effect === null) continue;
          var target = effect._target as {
            isConnected?: boolean;
            contains?: (node: unknown) => boolean;
          } | null;
          if (target === null || target === undefined) continue;
          var inside =
            target === this ||
            (subtree &&
              typeof (this as { contains?: (node: unknown) => boolean }).contains === 'function' &&
              (this as { contains: (node: unknown) => boolean }).contains(target));
          if (inside && target.isConnected === true) out.push(animation);
        }
        var transitionList = CSS_TRANSITIONS.get(this);
        if (transitionList !== undefined) {
          for (var ti = 0; ti < transitionList.length; ti++) {
            var transitionRecord = transitionList[ti]!;
            if (transitionRecord.cancelled || transitionRecord.removed) continue;
            out.push({
              transitionProperty: transitionRecord.property,
              playState: 'running',
            } as unknown as AnimationInternal);
          }
        }
        return out;
      },
    });
  }
}
