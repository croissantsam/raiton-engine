// Lifecycle helpers for Animation: promises, pending play resolution and ping timers.

import { WA, bumpAnimationVersion, rememberAnimatedProperties } from './state';
import { computedTimingFor, type EffectInstance } from './effect';
import { syncFrameTime, type AnimationTimelineInstance } from './timeline';
import type { AnimationInternal } from './animation';

export function timelineNow(timeline: AnimationTimelineInstance | null): number | null {
  if (timeline === null || timeline === undefined) return null;
  var value = (timeline as unknown as { currentTime?: unknown }).currentTime;
  if (typeof value === 'number' && isFinite(value)) return value;
  if (value !== null && typeof value === 'object') {
    var numeric = value as { value?: unknown; unit?: unknown };
    if (String(numeric.unit) === 'percent') {
      var amount = Number(numeric.value);
      if (isFinite(amount)) return amount;
    }
  }
  return null;
}

export function newReady(animation: AnimationInternal): void {
  animation._pending = true;
  animation._readyPromise = new Promise<unknown>(function (resolve, reject) {
    animation._readyResolve = function () {
      resolve(animation);
    };
    animation._readyReject = reject;
  });
}

export function settleReady(animation: AnimationInternal): void {
  if (animation._pending) animation._pending = false;
  var resolve = animation._readyResolve;
  animation._readyResolve = null;
  animation._readyReject = null;
  if (resolve !== null) resolve();
}

export function newFinished(animation: AnimationInternal): void {
  animation._finishedSettled = false;
  animation._finishedPromise = new Promise<unknown>(function (resolve, reject) {
    animation._finishedResolve = resolve;
    animation._finishedReject = reject;
  });
}

export function settleFinished(animation: AnimationInternal, rejected: boolean): void {
  if (animation._finishedSettled) return;
  animation._finishedSettled = true;
  var resolve = animation._finishedResolve;
  var reject = animation._finishedReject;
  animation._finishedResolve = null;
  animation._finishedReject = null;
  if (rejected) {
    if (reject !== null) reject(new DOMException('The user aborted a request.', 'AbortError'));
  } else if (resolve !== null) resolve(animation);
}

export function registerTarget(animation: AnimationInternal, target: unknown): void {
  bumpAnimationVersion();
  if (target === null || target === undefined || typeof target !== 'object') return;
  var records = WA.get(target as object);
  if (records === undefined) {
    records = [];
    WA.set(target as object, records);
  }
  var list = records as unknown as AnimationInternal[];
  if (list.indexOf(animation) === -1) list.push(animation);
}

export function unregisterTarget(animation: AnimationInternal, target: unknown): void {
  bumpAnimationVersion();
  if (target === null || target === undefined || typeof target !== 'object') return;
  var records = WA.get(target as object);
  if (records === undefined) return;
  var list = records as unknown as AnimationInternal[];
  var index = list.indexOf(animation);
  if (index !== -1) list.splice(index, 1);
}

export function attachEffect(animation: AnimationInternal, effect: EffectInstance | null): void {
  var old = animation._effect;
  if (old !== null) {
    unregisterTarget(animation, old._target);
    if (old._animation === animation) old._animation = null;
  }
  animation._effect = effect;
  if (
    effect !== null &&
    animation._pending &&
    animation._pendingKind === 'play' &&
    animation._state === 'finished'
  ) {
    animation._state = 'running';
  }
  if (
    old !== null &&
    effect === null &&
    !(animation._pending && animation._pendingKind === 'pause') &&
    (animation._startTime !== null ||
      animation._holdTime !== null ||
      animation._pending ||
      animation._state === 'running')
  ) {
    animation._state = 'finished';
  }
  if (effect !== null) {
    var previous = effect._animation as AnimationInternal | null;
    if (previous !== null && previous !== undefined && previous !== animation) {
      previous._effect = null;
      previous._holdTime = 0;
      previous._startTime = null;
      previous._state = 'finished';
      previous._pending = false;
      settleReady(previous);
      settleFinished(previous, false);
    }
    effect._animation = animation;
    rememberAnimatedProperties(effect._target, effect._byProperty);
    bumpAnimationVersion();
    registerTarget(animation, effect._target);
  }
}

export function isProgressTimeline(timeline: unknown): boolean {
  return (
    timeline !== null &&
    typeof timeline === 'object' &&
    (timeline as { _progress?: unknown })._progress === true
  );
}

export function rawCurrent(animation: AnimationInternal): number | null {
  if (animation._holdTime !== null) return animation._holdTime;
  if (animation._startTime === null) return null;
  var now = timelineNow(animation._timeline);
  if (now === null) return null;
  var computedTime = (now - animation._startTime) * animation._playbackRate;
  return computedTime === 0 ? 0 : computedTime;
}

export function endTimeOf(animation: AnimationInternal): number {
  if (isProgressTimeline(animation._timeline)) {
    var start = animation._rangeStart === undefined ? 0 : animation._rangeStart;
    var end = animation._rangeEnd === undefined ? 100 : animation._rangeEnd;
    return end - start;
  }
  if (animation._effect === null) return 0;
  return computedTimingFor(animation._effect, 0).endTime;
}

export function timeValue(value: unknown): number {
  if (typeof value === 'number') return value;
  if (value !== null && typeof value === 'object') {
    var numeric = value as { value?: unknown; unit?: unknown };
    if (numeric.value !== undefined && numeric.unit !== undefined) {
      var unit = String(numeric.unit);
      var amount = Number(numeric.value);
      if (unit === 'number' || unit === '') return amount;
      if (unit === 'ms') return amount;
      if (unit === 's') return amount * 1000;
      throw new TypeError('Unsupported unit for animation time: ' + unit);
    }
  }
  return Number(value);
}

export function stateForCurrent(animation: AnimationInternal, current: number | null): string {
  if (animation._effect !== null && current !== null) {
    var rate =
      animation._pendingPlaybackRate !== null
        ? animation._pendingPlaybackRate
        : animation._playbackRate;
    if (rate !== 0) {
      var end = endTimeOf(animation);
      if (rate > 0 && current >= end) return 'finished';
      if (rate < 0 && current <= 0) return 'finished';
    }
  }
  return 'running';
}

export function scheduleFinishNotification(animation: AnimationInternal): void {
  if (animation._finishNotifyToken !== null && animation._finishNotifyToken !== undefined) return;
  var token = {};
  animation._finishNotifyToken = token;
  setTimeout(function () {
    if (animation._finishNotifyToken !== token) return;
    animation._finishNotifyToken = null;
    settleFinished(animation, false);
    bumpAnimationVersion();
    setTimeout(function () {
      fireAnimationEvent(animation, 'finish');
    }, 0);
  }, 0);
}

export function scheduleFinishTimer(animation: AnimationInternal): void {
  if (animation._finishTimer !== null && animation._finishTimer !== undefined) {
    clearTimeout(animation._finishTimer as never);
    animation._finishTimer = null;
  }
  if (animation._pending || animation._effect === null) return;
  var rate = animation._playbackRate;
  if (rate <= 0) return;
  var current = rawCurrent(animation);
  if (current === null) return;
  var end = endTimeOf(animation);
  if (!isFinite(end)) return;
  var remaining = isProgressTimeline(animation._timeline)
    ? 16
    : Math.max(0, ((end - current) / rate) * 1) + 1;
  var token = {};
  animation._finishTimer = token;
  setTimeout(function () {
    if (animation._finishTimer !== token) return;
    animation._finishTimer = null;
    if (animation._finishedSettled || animation._pending) return;
    syncFrameTime();
    if (animation.playState === 'finished') {
      if (
        !isProgressTimeline(animation._timeline) &&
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
    } else if (
      isProgressTimeline(animation._timeline) &&
      animation.playState === 'running' &&
      !animation._finishedSettled
    ) {
      scheduleFinishTimer(animation);
    }
  }, remaining);
}

export function resolvePendingPlay(animation: AnimationInternal): void {
  if (!(animation._pending && animation._pendingKind === 'play')) return;
  var now = timelineNow(animation._timeline);
  if (animation._timeline !== null && now === null) return;
  var didSeek = animation._didSeek === true;
  animation._didSeek = false;
  if (animation._pendingPlaybackRate !== null) {
    animation._playbackRate = animation._pendingPlaybackRate;
    animation._pendingPlaybackRate = null;
  }
  if (animation._startTime === null) {
    var held = animation._holdTime !== null ? animation._holdTime : 0;
    var rate =
      animation._pendingPlaybackRate !== null
        ? animation._pendingPlaybackRate
        : animation._playbackRate;
    if (isProgressTimeline(animation._timeline) && !didSeek) {
      var rStart = animation._rangeStart === undefined ? 0 : animation._rangeStart;
      var rEnd = animation._rangeEnd === undefined ? 100 : animation._rangeEnd;
      animation._startTime = rate < 0 ? rEnd : rStart;
    } else if (rate === 0) {
      animation._startTime = now === null ? 0 : now;
    } else {
      animation._startTime = (now === null ? 0 : now) - held / rate;
    }
    animation._holdTime = null;
  }
  animation._pending = false;
  animation._pendingKind = null;
  if (animation._effect !== null) {
    animation._state = stateForCurrent(animation, rawCurrent(animation));
  }
  settleReady(animation);
  if (animation.playState === 'finished') settleFinished(animation, false);
  else scheduleFinishTimer(animation);
  bumpAnimationVersion();
}

export function fireAnimationEvent(animation: AnimationInternal, type: string): void {
  var EventCtor = (globalThis as unknown as { Event?: new (type: string) => object }).Event;
  if (typeof EventCtor !== 'function') return;
  var event = new EventCtor(type);
  try {
    var timelineTime =
      animation._timeline !== null
        ? (animation._timeline as unknown as { currentTime?: unknown }).currentTime
        : null;
    Object.defineProperty(event, 'timelineTime', { value: timelineTime, configurable: true });
    Object.defineProperty(event, 'currentTime', {
      value: animation.currentTime,
      configurable: true,
    });
  } catch (error) {}
  try {
    (animation as unknown as { dispatchEvent: (value: unknown) => void }).dispatchEvent(event);
  } catch (error) {}
}
