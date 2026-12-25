import { Animation } from './animation-class';
import type { AnimationInternal } from './animation-types';
import type { EffectInstance } from './effect';
import { bumpAnimationVersion } from './state';
import {
  attachEffect,
  newFinished,
  resolvePendingPlay,
  scheduleFinishNotification,
  scheduleFinishTimer,
  settleReady,
  stateForCurrent,
  timeValue,
  timelineNow,
} from './lifecycle';
import type { AnimationTimelineInstance } from './timeline';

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
      this._timeline =
        value === null || value === undefined ? null : (value as AnimationTimelineInstance);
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
      bumpAnimationVersion();
    },
  });

  Object.defineProperty(Animation.prototype, 'currentTime', {
    configurable: true,
    enumerable: true,
    get: function (this: AnimationInternal): number | null {
      if (this._holdTime !== null) return this._holdTime;
      if (this._startTime === null) return null;
      var now = timelineNow(this._timeline);
      if (now === null) return null;
      var computedTime = (now - this._startTime) * this._playbackRate;
      return computedTime === 0 ? 0 : computedTime;
    },
    set: function (this: AnimationInternal, value: unknown) {
      if (value === null || value === undefined) {
        if (this.currentTime === null) {
          this._holdTime = null;
          bumpAnimationVersion();
          return;
        }
        throw new TypeError('currentTime must be a finite number');
      }
      var number = timeValue(value);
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
      return this._startTime;
    },
    set: function (this: AnimationInternal, value: unknown) {
      if (value === null || value === undefined) {
        var heldCurrent = this.currentTime;
        this._startTime = null;
        if (this._holdTime === null) this._holdTime = heldCurrent;
        if (this._pending) {
          this._pending = false;
          this._pendingKind = null;
          settleReady(this);
        }
        bumpAnimationVersion();
        return;
      }
      var number = timeValue(value);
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
        var startCurrent = this.currentTime;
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
        var finishedCurrent = this.currentTime;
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
      if (this._startTime !== null || (this._pending && this._pendingKind === 'play')) {
        var current = this.currentTime;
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
      if (this._startTime !== null) return stateForCurrent(this, this.currentTime);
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
