import { attachEffect, newFinished, registerTarget, unregisterTarget } from './lifecycle';
import { timelineForDocument, type AnimationTimelineInstance } from './timeline';
import type { EffectInstance } from './effect';
import type { AnimationInternal } from './animation-types';

export var ALL_ANIMATIONS: AnimationInternal[] = [];

export function allAnimations(): AnimationInternal[] {
  return ALL_ANIMATIONS;
}

export function Animation(this: AnimationInternal, effect?: unknown, timeline?: unknown) {
  if (!(this instanceof Animation)) {
    throw new TypeError("Failed to construct 'Animation': Please use the 'new' operator.");
  }
  this._effect = null;
  this._timeline = null;
  this._startTime = null;
  this._holdTime = null;
  this._playbackRate = 1;
  this._state = 'idle';
  this._pending = false;
  this._pendingKind = null;
  this._pendingPlaybackRate = null;
  this._finishTimer = null;
  this._finishNotifyToken = null;
  this._didSeek = false;
  this._readyResolve = null;
  this._readyReject = null;
  this._finishedResolve = null;
  this._finishedReject = null;
  this._finishedSettled = false;
  this._readyPromise = Promise.resolve();
  newFinished(this);
  this._onTargetChange = function (oldTarget: unknown, newTarget: unknown) {
    unregisterTarget(this, oldTarget);
    registerTarget(this, newTarget);
  };
  var chosen: AnimationTimelineInstance | null;
  if (timeline === undefined) {
    chosen = timelineForDocument((globalThis as unknown as { document?: Document }).document);
  } else if (timeline === null) {
    chosen = null;
  } else {
    chosen = timeline as AnimationTimelineInstance;
  }
  this._timeline = chosen;
  if (effect !== null && effect !== undefined) {
    if (typeof effect !== 'object') {
      throw new TypeError("Failed to construct 'Animation': effect is not an AnimationEffect.");
    }
    attachEffect(this, effect as EffectInstance);
  }
  ALL_ANIMATIONS.push(this);
}
