import { Animation } from './animation-class';
import type { AnimationInternal } from './animation-types';
import { bumpAnimationVersion } from './state';
import {
  endTimeOf,
  fireAnimationEvent,
  isProgressTimeline,
  newFinished,
  newReady,
  resolvePendingPlay,
  scheduleFinishNotification,
  scheduleFinishTimer,
  settleFinished,
  settleReady,
  rawCurrent,
  stateForCurrent,
  timelineNow,
} from './lifecycle';

export function defineAnimationMethods(): void {
  Animation.prototype.play = function (this: AnimationInternal) {
    var shouldSchedulePending = false;
    var effectiveRate =
      this._pendingPlaybackRate !== null ? this._pendingPlaybackRate : this._playbackRate;
    var progressPlay = isProgressTimeline(this._timeline);
    if (this._state === 'finished' || this.playState === 'finished') {
      if (this._finishedSettled) newFinished(this);
      this._state = 'running';
      this._startTime = null;
      this._didSeek = false;
      this._holdTime = effectiveRate > 0 ? 0 : endTimeOf(this);
      shouldSchedulePending = true;
    } else if (progressPlay && this._startTime === null && this._holdTime !== null && this._effect !== null) {
      var progressStart = this._rangeStart === undefined ? 0 : this._rangeStart;
      var progressEnd = this._rangeEnd === undefined ? 100 : this._rangeEnd;
      this._startTime = effectiveRate < 0 ? progressEnd : progressStart;
      this._holdTime = null;
      this._didSeek = false;
      this._state = 'running';
      bumpAnimationVersion();
      return;
    } else if (this._startTime === null && this._holdTime !== null && this._effect !== null) {
      var playEnd = endTimeOf(this);
      if (effectiveRate > 0 && this._holdTime >= playEnd) {
        this._state = 'running';
        this._holdTime = 0;
        shouldSchedulePending = true;
      } else if (effectiveRate < 0 && this._holdTime <= 0) {
        this._state = 'running';
        this._holdTime = playEnd;
        shouldSchedulePending = true;
      }
    }
    var autoCurrent = rawCurrent(this);
    if (autoCurrent !== null && this._effect !== null) {
      var autoEnd = endTimeOf(this);
      var needsRewind =
        autoCurrent < 0 ||
        (effectiveRate > 0 && autoCurrent >= autoEnd) ||
        (effectiveRate < 0 && autoCurrent <= 0);
      if (needsRewind && !shouldSchedulePending) {
        this._state = 'running';
        this._startTime = null;
        this._didSeek = false;
        this._holdTime = effectiveRate > 0 ? 0 : autoEnd;
        shouldSchedulePending = true;
      }
    }
    if (this._pending && this._pendingKind === 'pause') {
      this._pendingKind = 'play';
      this._state = 'running';
      if (progressPlay) this._didSeek = false;
      var self0 = this;
      void Promise.resolve().then(function () {
        resolvePendingPlay(self0);
      });
      return;
    }
    if (this._startTime !== null && this._holdTime === null) {
      this._state = 'running';
      if (progressPlay && !this._pending) {
        var runningStart = this._rangeStart === undefined ? 0 : this._rangeStart;
        var runningEnd = this._rangeEnd === undefined ? 100 : this._rangeEnd;
        this._startTime = effectiveRate < 0 ? runningEnd : runningStart;
        this._didSeek = false;
      }
      scheduleFinishTimer(this);
      bumpAnimationVersion();
      return;
    }
    if (
      this._holdTime !== null &&
      this._startTime === null &&
      !this._pending &&
      !shouldSchedulePending
    ) {
      var now = timelineNow(this._timeline);
      if (now !== null && this._playbackRate !== 0) {
        if (progressPlay && !this._didSeek) {
          var heldStart = this._rangeStart === undefined ? 0 : this._rangeStart;
          var heldEnd = this._rangeEnd === undefined ? 100 : this._rangeEnd;
          this._startTime = effectiveRate < 0 ? heldEnd : heldStart;
        } else {
          this._startTime = now - this._holdTime / this._playbackRate;
        }
        this._holdTime = null;
        this._state = stateForCurrent(this, rawCurrent(this));
        bumpAnimationVersion();
        return;
      }
    }
    if (this._holdTime === null && this._startTime === null) {
      if (effectiveRate < 0) {
        this._holdTime = endTimeOf(this);
      } else {
        this._holdTime = 0;
      }
    }
    if (this._timeline === null) {
      this._state = 'running';
      this._pending = true;
      this._pendingKind = 'play';
      newReady(this);
      return;
    }
    this._state = 'running';
    this._pending = true;
    this._pendingKind = 'play';
    newReady(this);
    var self = this;
    void Promise.resolve().then(function () {
      resolvePendingPlay(self);
    });
  };

  Animation.prototype.pause = function (this: AnimationInternal) {
    if (this._pending && this._pendingKind === 'play') {
      this._holdTime = this._holdTime !== null ? this._holdTime : 0;
      this._startTime = null;
      this._pendingKind = 'pause';
      this._state = 'paused';
      var selfP = this;
      void Promise.resolve().then(function () {
        if (selfP._pending && selfP._pendingKind === 'pause' && selfP._timeline !== null) {
          selfP._pending = false;
          selfP._pendingKind = null;
          if (selfP._pendingPlaybackRate !== null) {
            selfP._playbackRate = selfP._pendingPlaybackRate;
            selfP._pendingPlaybackRate = null;
          }
          settleReady(selfP);
          bumpAnimationVersion();
        }
      });
      return;
    }
    if (this._holdTime === null) {
      var current = rawCurrent(this);
      if (isProgressTimeline(this._timeline) && current === null) {
        this._holdTime = null;
      } else {
        this._holdTime = current === null ? 0 : current;
      }
    }
    this._pending = true;
    this._pendingKind = 'pause';
    this._state = 'paused';
    newReady(this);
    var self = this;
    void Promise.resolve().then(function () {
      if (self._pending && self._pendingKind === 'pause' && self._timeline !== null) {
        if (isProgressTimeline(self._timeline) && timelineNow(self._timeline) === null) return;
        if (self._holdTime === null) {
          var live = self._startTime === null ? timelineNow(self._timeline) : rawCurrent(self);
          self._holdTime = live === null ? 0 : live;
        }
        self._pending = false;
        self._pendingKind = null;
        if (self._pendingPlaybackRate !== null) {
          self._playbackRate = self._pendingPlaybackRate;
          self._pendingPlaybackRate = null;
        }
        if (self._holdTime !== null) self._startTime = null;
        settleReady(self);
        bumpAnimationVersion();
      }
    });
  };

  Animation.prototype.cancel = function (this: AnimationInternal) {
    if (this.playState === 'idle') return;
    var reject = this._readyReject;
    this._state = 'idle';
    this._didSeek = false;
    this._pending = false;
    this._pendingKind = null;
    this._startTime = null;
    this._holdTime = null;
    if (this._finishTimer !== null && this._finishTimer !== undefined) {
      clearTimeout(this._finishTimer as never);
      this._finishTimer = null;
    }
    if (this._finishNotifyToken !== null && this._finishNotifyToken !== undefined) {
      this._finishNotifyToken = null;
    }
    if (reject !== null) {
      this._readyResolve = null;
      this._readyReject = null;
      reject(new DOMException('The user aborted a request.', 'AbortError'));
    } else {
      settleReady(this);
    }
    this._readyPromise = Promise.resolve(this);
    settleFinished(this, true);
    newFinished(this);
    bumpAnimationVersion();
    var cancelled = this;
    void Promise.resolve().then(function () {
      fireAnimationEvent(cancelled, 'cancel');
    });
  };

  Animation.prototype.finish = function (this: AnimationInternal) {
    var effectiveRate =
      this._pendingPlaybackRate !== null ? this._pendingPlaybackRate : this._playbackRate;
    if (effectiveRate === 0) {
      throw new DOMException(
        'Cannot finish an animation with a zero playback rate',
        'InvalidStateError',
      );
    }
    var end = endTimeOf(this);
    if (!isFinite(end) && effectiveRate > 0) {
      throw new DOMException(
        'Cannot finish an animation with an infinite effect end',
        'InvalidStateError',
      );
    }
    var finishNow = timelineNow(this._timeline);
    var inactivePendingPlay = finishNow === null && this._pending && this._pendingKind === 'play';
    if (!inactivePendingPlay) {
      this._pending = false;
      this._pendingKind = null;
    }
    var inactivePause =
      finishNow === null && isProgressTimeline(this._timeline) && !inactivePendingPlay;
    this._state = inactivePause ? 'paused' : 'finished';
    this._didSeek = false;
    this._playbackRate = effectiveRate;
    this._pendingPlaybackRate = null;
    var finishHold = effectiveRate < 0 ? 0 : end;
    if (finishNow !== null && effectiveRate !== 0) {
      this._startTime = finishNow - finishHold / effectiveRate;
      this._holdTime = null;
    } else {
      this._holdTime = finishHold;
      this._startTime = null;
    }
    if (this._finishTimer !== null && this._finishTimer !== undefined) {
      clearTimeout(this._finishTimer as never);
      this._finishTimer = null;
    }
    if (!inactivePendingPlay) settleReady(this);
    if (!inactivePause) settleFinished(this, false);
    bumpAnimationVersion();
    if (!inactivePause) scheduleFinishNotification(this);
  };

  Animation.prototype.reverse = function (this: AnimationInternal) {
    if (this._timeline === null) {
      throw new DOMException('Cannot reverse an animation without a timeline', 'InvalidStateError');
    }
    var current = rawCurrent(this);
    var oldRate =
      this._pendingPlaybackRate !== null ? this._pendingPlaybackRate : this._playbackRate;
    if (oldRate === 0) return;
    if (current === null) {
      this._pendingPlaybackRate = -oldRate;
      this.play();
      return;
    }
    var end = endTimeOf(this);
    if (oldRate > 0 && current <= 0) {
      if (!isFinite(end)) {
        throw new DOMException(
          'Cannot reverse an animation with an infinite effect end',
          'InvalidStateError',
        );
      }
      current = end;
    } else if (oldRate > 0 && current >= end) current = end;
    else if (oldRate < 0 && (current <= 0 || current >= end)) current = 0;
    this._holdTime = current;
    this._startTime = null;
    this._pendingPlaybackRate = oldRate === 0 ? 0 : -oldRate;
    if (this._pending && this._pendingKind === 'play') {
      this._state = stateForCurrent(this, current);
      bumpAnimationVersion();
      return;
    }
    this._state = 'running';
    this._pending = true;
    this._pendingKind = 'play';
    newReady(this);
    var self = this;
    void Promise.resolve().then(function () {
      resolvePendingPlay(self);
    });
  };

  Animation.prototype.updatePlaybackRate = function (this: AnimationInternal, rate: unknown) {
    var number = Number(rate);
    if (isNaN(number)) throw new TypeError('playbackRate must be a number');
    if (
      this.playState === 'idle' ||
      this.playState === 'finished' ||
      rawCurrent(this) === null ||
      (this.playState === 'paused' && !this._pending)
    ) {
      var immediateCurrent = rawCurrent(this);
      this._playbackRate = number;
      this._pendingPlaybackRate = null;
      if (this._startTime !== null) {
        var immediateNow = timelineNow(this._timeline);
        if (immediateNow !== null && immediateCurrent !== null) {
          if (number === 0) {
            this._holdTime = immediateCurrent;
            this._startTime = immediateNow;
          } else {
            this._startTime = immediateNow - immediateCurrent / number;
          }
        }
      }
      bumpAnimationVersion();
      return;
    }
    this._pendingPlaybackRate = number;
    if (this._pending) {
      bumpAnimationVersion();
      return;
    }
    this._pending = true;
    this._pendingKind = 'play';
    var self = this;
    void Promise.resolve().then(function () {
      if (!(self._pending && self._pendingKind === 'play')) return;
      if (self._startTime === null || self._holdTime !== null) {
        resolvePendingPlay(self);
        return;
      }
      if (self._pendingPlaybackRate !== null) {
        var current = rawCurrent(self);
        var now = timelineNow(self._timeline);
        var pendingRate = self._pendingPlaybackRate;
        self._pendingPlaybackRate = null;
        if (
          self._holdTime === null &&
          self._startTime !== null &&
          current !== null &&
          now !== null
        ) {
          self._playbackRate = pendingRate;
          if (pendingRate === 0) {
            self._holdTime = current;
          } else {
            self._startTime = now - current / pendingRate;
          }
        } else {
          self._playbackRate = pendingRate;
        }
      }
      self._pending = false;
      self._pendingKind = null;
      settleReady(self);
      bumpAnimationVersion();
    });
    bumpAnimationVersion();
  };
}
