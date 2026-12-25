import { Animation } from './animation-class';
import type { AnimationInternal } from './animation-types';
import type { EffectInstance } from './effect';
import { bumpAnimationVersion } from './state';
import {
  attachEffect,
  isProgressTimeline,
  newFinished,
  newReady,
  rawCurrent,
  resolvePendingPlay,
  scheduleFinishNotification,
  scheduleFinishTimer,
  settleReady,
  stateForCurrent,
  timeValue,
  timelineNow,
  endTimeOf,
} from './lifecycle';
import { animationRangeValue, cssPercent } from './timeline-scroll';
import type { AnimationTimelineInstance } from './timeline';

function animationTimeValue(value: unknown, progress: boolean): number {
  if (progress) {
    if (typeof value === 'number') return value;
    if (typeof value === 'string') {
      var text = value.trim();
      if (text.endsWith('%')) {
        var pct = Number(text.slice(0, -1));
        if (isFinite(pct)) return pct;
      }
      throw new TypeError('currentTime must be a percentage');
    }
    if (value !== null && typeof value === 'object') {
      var numeric = value as { value?: unknown; unit?: unknown };
      var unit = String(numeric.unit);
      if (unit !== 'percent') throw new TypeError('Unsupported unit for animation time: ' + unit);
      var amount = Number(numeric.value);
      if (isFinite(amount)) return amount;
      throw new TypeError('currentTime must be a finite number');
    }
    throw new TypeError('currentTime must be a percentage');
  }
  return timeValue(value);
}

function effectTotalMs(animation: AnimationInternal): number {
  var effect = animation._effect as unknown as {
    _timing?: { duration?: unknown; delay?: unknown; endDelay?: unknown; iterations?: unknown };
  } | null;
  if (!effect || !effect._timing) return 0;
  var timing = effect._timing;
  var duration = typeof timing.duration === 'number' && isFinite(timing.duration) ? timing.duration : 0;
  var iterations = Number(timing.iterations);
  if (!isFinite(iterations)) iterations = 1;
  var delay = Number(timing.delay) || 0;
  var endDelay = Number(timing.endDelay) || 0;
  var total = delay + duration * iterations + endDelay;
  return total > 0 ? total : duration;
}

function updateAnimationRanges(animation: AnimationInternal): void {
  var record = animation as unknown as Record<string, unknown>;
  var startSpec = record['_rangeStartSpec'];
  var endSpec = record['_rangeEndSpec'];
  var timeline = animation._timeline;
  if (!isProgressTimeline(timeline)) {
    animation._rangeStart = 0;
    animation._rangeEnd = 100;
    return;
  }
  var startValue = animationRangeValue(timeline, 'start', startSpec);
  var endValue = animationRangeValue(timeline, 'end', endSpec);
  animation._rangeStart = startValue.percent;
  animation._rangeEnd = endValue.percent;
  record['_rangeStartStored'] = startValue.stored;
  record['_rangeEndStored'] = endValue.stored;
  if (
    animation._startTime !== null &&
    !animation._pending &&
    !animation._didSeek &&
    animation._holdTime === null
  ) {
    var rate = animation._playbackRate;
    if (rate >= 0 && animation._startTime < startValue.percent) {
      animation._startTime = startValue.percent;
    }
  }
}

export function defineAnimationProperties(): void {
  Object.defineProperty(Animation.prototype, 'effect', {
    configurable: true,
    enumerable: true,
    get: function (this: AnimationInternal) {
      return this._effect;
    },
    set: function (this: AnimationInternal, value: unknown) {
      attachEffect(this, value === null || value === undefined ? null : (value as EffectInstance));
    },
  });

  Object.defineProperty(Animation.prototype, 'timeline', {
    configurable: true,
    enumerable: true,
    get: function (this: AnimationInternal) {
      return this._timeline;
    },
    set: function (this: AnimationInternal, value: unknown) {
      var previousTimeline = this._timeline;
      var previousProgress = isProgressTimeline(previousTimeline);
      var previousCurrent = rawCurrent(this);
      var nextTimeline =
        value === null || value === undefined ? null : (value as AnimationTimelineInstance);
      var nextProgress = isProgressTimeline(nextTimeline);
      var paused = this._holdTime !== null || this._state === 'paused';
      this._timeline = nextTimeline;
      updateAnimationRanges(this);
      if (previousTimeline !== nextTimeline && previousCurrent !== null) {
        if (previousProgress !== nextProgress) {
          var total = effectTotalMs(this);
          if (previousProgress && !nextProgress) {
            var asMs = total > 0 ? (previousCurrent / 100) * total : previousCurrent;
            if (nextTimeline === null || paused) {
              this._holdTime = asMs;
              this._startTime = null;
            } else {
              var docNow = timelineNow(nextTimeline);
              if (docNow !== null && this._playbackRate !== 0) {
                this._startTime = docNow - asMs / this._playbackRate;
                this._holdTime = null;
              }
            }
          } else if (!previousProgress && nextProgress) {
            var asPercent = total > 0 ? (previousCurrent / total) * 100 : previousCurrent;
            if (paused) {
              this._holdTime = asPercent;
              this._startTime = null;
            } else {
              var nextStart = this._rangeStart === undefined ? 0 : this._rangeStart;
              var nextEnd = this._rangeEnd === undefined ? 100 : this._rangeEnd;
              this._startTime = this._playbackRate < 0 ? nextEnd : nextStart;
              this._holdTime = null;
              this._didSeek = false;
            }
          }
        } else if (previousProgress && nextProgress) {
          if (paused) {
            this._holdTime = previousCurrent;
          }
        }
      }
      var shouldPendPlay = !previousProgress && nextProgress && !paused && this._startTime !== null && !this._pending;
      if (this._timeline !== null && this._pending) {
        var pendingAnimation = this;
        if (this._pendingKind === 'play') {
          void Promise.resolve().then(function () {
            resolvePendingPlay(pendingAnimation);
          });
        } else if (this._pendingKind === 'pause') {
          void Promise.resolve().then(function () {
            if (
              pendingAnimation._pending &&
              pendingAnimation._pendingKind === 'pause' &&
              pendingAnimation._timeline !== null
            ) {
              pendingAnimation._pending = false;
              pendingAnimation._pendingKind = null;
              if (pendingAnimation._pendingPlaybackRate !== null) {
                pendingAnimation._playbackRate = pendingAnimation._pendingPlaybackRate;
                pendingAnimation._pendingPlaybackRate = null;
              }
              if (pendingAnimation._holdTime !== null) pendingAnimation._startTime = null;
              settleReady(pendingAnimation);
              bumpAnimationVersion();
            }
          });
        }
      }
      if (shouldPendPlay) {
        var pendTarget = this;
        this._pending = true;
        this._pendingKind = 'play';
        newReady(this);
        void Promise.resolve().then(function () {
          resolvePendingPlay(pendTarget);
        });
      }
      bumpAnimationVersion();
    },
  });

  Object.defineProperty(Animation.prototype, 'currentTime', {
    configurable: true,
    enumerable: true,
    get: function (this: AnimationInternal): unknown {
      if (
        this._state === 'finished' &&
        this._holdTime !== null &&
        isProgressTimeline(this._timeline)
      ) {
        return cssPercent(this._holdTime);
      }
      if (this._pending && this._pendingKind === 'play' && !this._didSeek && this._startTime === null) {
        return null;
      }
      var value = rawCurrent(this);
      if (value === null) return null;
      if (isProgressTimeline(this._timeline)) {
        if (this._holdTime !== null) return cssPercent(value);
        if (this._state === 'finished') {
          var limit = endTimeOf(this);
          if (this._playbackRate < 0) {
            if (value > 0) value = 0;
          } else if (value > limit) {
            value = limit;
          }
        } else if (!this._pending && stateForCurrent(this, value) === 'finished') {
          if (this._playbackRate < 0) {
            if (value < 0) value = 0;
          } else {
            var cap = endTimeOf(this);
            if (value > cap) value = cap;
          }
        }
        return cssPercent(value);
      }
      return value;
    },
    set: function (this: AnimationInternal, value: unknown) {
      var progress = isProgressTimeline(this._timeline);
      if (value === null || value === undefined) {
        if (rawCurrent(this) === null) {
          this._holdTime = null;
          bumpAnimationVersion();
          return;
        }
        throw new TypeError('currentTime must be a finite number');
      }
      var number = animationTimeValue(value, progress);
      if (!isFinite(number)) {
        throw new TypeError('currentTime must be a finite number');
      }
      var wasFinishedCurrent = this.playState === 'finished';
      if (this._pendingPlaybackRate !== null) {
        this._playbackRate = this._pendingPlaybackRate;
        this._pendingPlaybackRate = null;
      }
      var wasPendingCurrent = this._pending;
      this._didSeek = true;
      if (this._startTime !== null && this._pendingKind !== 'pause' && this._playbackRate !== 0) {
        var now = timelineNow(this._timeline);
        if (now !== null) {
          this._startTime = now - number / this._playbackRate;
          this._holdTime = null;
          if (this._effect !== null) {
            this._state = stateForCurrent(this, number);
            if (this._state === 'finished') {
              this._holdTime = number;
              this._startTime = null;
              scheduleFinishNotification(this);
            } else {
              if (wasFinishedCurrent) newFinished(this);
              scheduleFinishTimer(this);
            }
          }
          bumpAnimationVersion();
          return;
        }
      }
      if (
        this._startTime !== null &&
        this._playbackRate === 0 &&
        !(this._pending && this._pendingKind === 'pause')
      ) {
        this._holdTime = number;
        if (this._state === 'finished') this._state = 'running';
        bumpAnimationVersion();
        return;
      }
      if (this._pendingKind === 'play' && this._pending) {
        this._holdTime = number;
        if (this._state === 'finished') this._state = 'running';
        bumpAnimationVersion();
        return;
      }
      if (this._state === 'idle' || this._state === 'finished') this._state = 'paused';
      this._startTime = null;
      this._holdTime = number;
      this._pending = false;
      this._pendingKind = null;
      if (
        this._state === 'finished' &&
        (this._effect === null || stateForCurrent(this, number) !== 'finished')
      ) {
        this._state = 'running';
      }
      if (wasPendingCurrent) settleReady(this);
      if (wasFinishedCurrent) newFinished(this);
      bumpAnimationVersion();
    },
  });

  Object.defineProperty(Animation.prototype, 'startTime', {
    configurable: true,
    enumerable: true,
    get: function (this: AnimationInternal) {
      if (this._startTime === null) return null;
      return isProgressTimeline(this._timeline) ? cssPercent(this._startTime) : this._startTime;
    },
    set: function (this: AnimationInternal, value: unknown) {
      if (value === null || value === undefined) {
        var wasPlayPending = this._pending && this._pendingKind === 'play';
        var heldCurrent = rawCurrent(this);
        this._startTime = null;
        if (wasPlayPending) {
          this._holdTime = null;
          this._pending = false;
          this._pendingKind = null;
          this._state = 'idle';
          settleReady(this);
          bumpAnimationVersion();
          return;
        }
        if (this._holdTime === null) this._holdTime = heldCurrent;
        if (this._pending) {
          this._pending = false;
          this._pendingKind = null;
          settleReady(this);
        }
        bumpAnimationVersion();
        return;
      }
      var number = animationTimeValue(value, isProgressTimeline(this._timeline));
      if (!isFinite(number)) throw new TypeError('startTime must be a finite number');
      if (this._pendingPlaybackRate !== null) {
        this._playbackRate = this._pendingPlaybackRate;
        this._pendingPlaybackRate = null;
      }
      var wasPendingStart = this._pending;
      this._didSeek = true;
      this._startTime = number;
      this._holdTime = null;
      this._pending = false;
      this._pendingKind = null;
      if (wasPendingStart) settleReady(this);
      if (this._effect !== null && this._timeline !== null) {
        var startCurrent = rawCurrent(this);
        if (startCurrent !== null && stateForCurrent(this, startCurrent) === 'finished') {
          this._holdTime = startCurrent;
        }
      }
      bumpAnimationVersion();
    },
  });

  Object.defineProperty(Animation.prototype, 'playbackRate', {
    configurable: true,
    enumerable: true,
    get: function (this: AnimationInternal) {
      return this._playbackRate;
    },
    set: function (this: AnimationInternal, value: unknown) {
      var number = Number(value);
      if (isNaN(number)) throw new TypeError('playbackRate must be a number');
      this._pendingPlaybackRate = null;
      if (this._state === 'finished') {
        var finishedCurrent = rawCurrent(this);
        if (finishedCurrent === null) finishedCurrent = this._holdTime;
        this._playbackRate = number;
        this._state = 'running';
        var finishedNow = timelineNow(this._timeline);
        if (finishedCurrent !== null && finishedNow !== null && number !== 0) {
          this._startTime = finishedNow - finishedCurrent / number;
          this._holdTime = null;
        }
        bumpAnimationVersion();
        return;
      }
      if (isProgressTimeline(this._timeline)) {
        var oldProgressRate = this._playbackRate;
        if (!this._pending) {
          this._playbackRate = number;
          if (
            this._startTime !== null &&
            oldProgressRate !== 0 &&
            number !== 0 &&
            (oldProgressRate < 0) !== (number < 0)
          ) {
            this._startTime = 100 - this._startTime;
          }
          bumpAnimationVersion();
          return;
        }
      }
      if (this._startTime !== null || (this._pending && this._pendingKind === 'play')) {
        var current = rawCurrent(this);
        if (current === null && this._pendingKind === 'play') current = this._holdTime;
        this._playbackRate = number;
        var now = timelineNow(this._timeline);
        if (current !== null && now !== null) {
          if (number === 0) {
            if (this._startTime === null) this._startTime = now;
            this._holdTime = current;
          } else {
            this._startTime = now - current / number;
            this._holdTime = null;
          }
        }
      } else {
        this._playbackRate = number;
      }
      bumpAnimationVersion();
    },
  });

  Object.defineProperty(Animation.prototype, 'rangeStart', {
    configurable: true,
    enumerable: true,
    get: function (this: AnimationInternal) {
      var record = this as unknown as Record<string, unknown>;
      var stored = record['_rangeStartStored'];
      if (stored && typeof stored === 'object') return stored;
      return { offset: cssPercent(0) };
    },
    set: function (this: AnimationInternal, value: unknown) {
      var record = this as unknown as Record<string, unknown>;
      if (value === null || value === undefined) {
        record['_rangeStartSpec'] = undefined;
      } else {
        animationRangeValue(this._timeline, 'start', value);
        record['_rangeStartSpec'] = value;
      }
      updateAnimationRanges(this);
      bumpAnimationVersion();
    },
  });

  Object.defineProperty(Animation.prototype, 'rangeEnd', {
    configurable: true,
    enumerable: true,
    get: function (this: AnimationInternal) {
      var record = this as unknown as Record<string, unknown>;
      var stored = record['_rangeEndStored'];
      if (stored && typeof stored === 'object') return stored;
      return { offset: cssPercent(100) };
    },
    set: function (this: AnimationInternal, value: unknown) {
      var record = this as unknown as Record<string, unknown>;
      if (value === null || value === undefined) {
        record['_rangeEndSpec'] = undefined;
      } else {
        animationRangeValue(this._timeline, 'end', value);
        record['_rangeEndSpec'] = value;
      }
      updateAnimationRanges(this);
      bumpAnimationVersion();
    },
  });

  Object.defineProperty(Animation.prototype, 'pending', {
    configurable: true,
    enumerable: true,
    get: function (this: AnimationInternal) {
      return this._pending;
    },
  });

  Object.defineProperty(Animation.prototype, 'playState', {
    configurable: true,
    enumerable: true,
    get: function (this: AnimationInternal) {
      if (this._state === 'finished') return 'finished';
      if (this._pending && this._pendingKind === 'pause') return 'paused';
      if (this._pending && this._pendingKind === 'play') {
        return stateForCurrent(this, this._holdTime !== null ? this._holdTime : 0);
      }
      if (this._startTime !== null && this._timeline === null) return 'running';
      if (this._startTime !== null) return stateForCurrent(this, rawCurrent(this));
      if (this._holdTime !== null) return 'paused';
      return 'idle';
    },
  });

  Object.defineProperty(Animation.prototype, 'ready', {
    configurable: true,
    enumerable: true,
    get: function (this: AnimationInternal) {
      return this._readyPromise;
    },
  });

  Object.defineProperty(Animation.prototype, 'finished', {
    configurable: true,
    enumerable: true,
    get: function (this: AnimationInternal) {
      return this._finishedPromise;
    },
  });

  Object.defineProperty(Animation.prototype, 'id', {
    configurable: true,
    enumerable: true,
    get: function (this: AnimationInternal & { _id?: string }) {
      return this._id || '';
    },
    set: function (this: AnimationInternal & { _id?: string }, value: unknown) {
      if (!(this instanceof Animation)) {
        throw new TypeError('Illegal invocation');
      }
      this._id = String(value);
    },
  });

  Object.defineProperty(Animation.prototype, '_byProperty', {
    configurable: true,
    get: function (this: AnimationInternal) {
      return this._effect === null ? undefined : this._effect._byProperty;
    },
  });

  Object.defineProperty(Animation.prototype, '_cancelled', {
    configurable: true,
    get: function (this: AnimationInternal) {
      return this._state === 'idle';
    },
  });
}
