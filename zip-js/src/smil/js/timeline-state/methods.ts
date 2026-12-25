import { host as zipHost } from 'zip:host';
import type { SmilElement } from './types';
import { beginTimes, intervalAt } from './timeline-graph';
import { bumpTimeline, currentTime, isElement, now, runtimeOf, stateOf, svgRootFor } from './state';
import { isAnimationElement, targetOf } from './values';
import { parseDuration } from './time';
import { scheduleTicker, seekEvents } from './events';

// ----- SVG animation methods -------------------------------------------

export function requireAnimation(element: SmilElement) {
  if (!isElement(element) || !isAnimationElement(element)) {
    throw new TypeError('Illegal invocation');
  }
  return element;
}

export function beginElementAt(animation: SmilElement, offset: unknown): void {
  requireAnimation(animation);
  var root = svgRootFor(animation);
  if (root === null) return;
  var runtime = runtimeOf(animation);
  var restart = (animation.getAttribute('restart') || 'always').toLowerCase();
  var time = currentTime(root) + (Number(offset) || 0);
  if (restart === 'never') {
    var existing = intervalAt(animation, root, currentTime(root), 0, false);
    if (existing !== null && time >= existing.start) return;
  }
  if (restart === 'whennotactive') {
    var current = intervalAt(animation, root, currentTime(root), 0, false);
    if (current !== null && current.start <= currentTime(root) && currentTime(root) < current.end)
      return;
  }
  runtime.begins.push(time);
  bumpTimeline();
  scheduleTicker();
}

export function endElementAt(animation: SmilElement, offset: unknown): void {
  requireAnimation(animation);
  var root = svgRootFor(animation);
  if (root === null) return;
  var time = currentTime(root) + (Number(offset) || 0);
  var info = intervalAt(animation, root, currentTime(root), 0, false);
  if (info === null || currentTime(root) < info.start || currentTime(root) >= info.end) {
    return;
  }
  runtimeOf(animation).ends.push(time);
  bumpTimeline();
  scheduleTicker();
}

export function installMethods(): void {
  var proto = Element.prototype as unknown as Record<string, unknown>;
  Object.defineProperty(proto, 'pauseAnimations', {
    configurable: true,
    writable: true,
    value: function (this: unknown) {
      if (!isElement(this) || this.localName !== 'svg') return;
      var state = stateOf(this);
      if (!state.paused) {
        state.time = currentTime(this);
        state.paused = true;
      }
    },
  });
  Object.defineProperty(proto, 'unpauseAnimations', {
    configurable: true,
    writable: true,
    value: function (this: unknown) {
      if (!isElement(this) || this.localName !== 'svg') return;
      var state = stateOf(this);
      if (state.paused) {
        state.paused = false;
        state.baseTime = state.time;
        state.baseReal = now();
        state.lastCheck = state.time;
        scheduleTicker();
      }
    },
  });
  Object.defineProperty(proto, 'animationsPaused', {
    configurable: true,
    writable: true,
    value: function (this: unknown) {
      if (!isElement(this) || this.localName !== 'svg') return false;
      return stateOf(this).paused;
    },
  });
  Object.defineProperty(proto, 'getCurrentTime', {
    configurable: true,
    writable: true,
    value: function (this: unknown) {
      if (!isElement(this) || this.localName !== 'svg') return 0;
      return currentTime(this);
    },
  });
  Object.defineProperty(proto, 'setCurrentTime', {
    configurable: true,
    writable: true,
    value: function (this: unknown, seconds: unknown) {
      if (!isElement(this) || this.localName !== 'svg') return;
      var state = stateOf(this);
      var oldTime = currentTime(this);
      var target = Number(seconds);
      if (!isFinite(target)) target = 0;
      state.time = target;
      if (!state.paused) {
        state.baseTime = target;
        state.baseReal = now();
      }
      seekEvents(this, oldTime, target);
      state.lastCheck = target;
    },
  });
  var animationNames = ['animate', 'set', 'animateMotion', 'animateTransform', 'animateColor'];
  function onAnimation(
    name: string,
    value: (this: SmilElement, ...args: unknown[]) => unknown,
  ): void {
    Object.defineProperty(proto, name, {
      configurable: true,
      writable: true,
      value: function (this: unknown) {
        if (!isElement(this) || animationNames.indexOf(this.localName) === -1) return;
        return value.apply(this, arguments as unknown as unknown[]);
      },
    });
  }
  onAnimation('beginElement', function (this: SmilElement) {
    beginElementAt(this, 0);
  });
  onAnimation('beginElementAt', function (this: SmilElement, offset: unknown) {
    beginElementAt(this, offset);
  });
  onAnimation('endElement', function (this: SmilElement) {
    endElementAt(this, 0);
  });
  onAnimation('endElementAt', function (this: SmilElement, offset: unknown) {
    endElementAt(this, offset);
  });
  onAnimation('getStartTime', function (this: SmilElement) {
    var root = svgRootFor(this);
    if (root === null) throw new DOMException('No current interval', 'InvalidStateError');
    var time = currentTime(root);
    var info = intervalAt(this, root, time, 0, true);
    if (info === null || !isFinite(info.start)) {
      throw new DOMException('No current interval', 'InvalidStateError');
    }
    if (isFinite(info.end) && time >= info.end) {
      var starts = beginTimes(this, root, time, 0);
      var nextStart = Infinity;
      for (var si = 0; si < starts.length; si++) {
        if (starts[si]! > time && starts[si]! < nextStart) nextStart = starts[si]!;
      }
      if (!isFinite(nextStart)) {
        throw new DOMException('No current interval', 'InvalidStateError');
      }
      return nextStart;
    }
    return info.start;
  });
  onAnimation('getSimpleDuration', function (this: SmilElement) {
    var dur = parseDuration(this);
    if (!isFinite(dur)) {
      throw new DOMException('No simple duration', 'NotSupportedError');
    }
    return Math.fround(dur);
  });
  Object.defineProperty(proto, 'targetElement', {
    configurable: true,
    enumerable: true,
    get: function (this: unknown) {
      if (!isAnimationElement(this as SmilElement)) return null;
      return targetOf(this as SmilElement);
    },
  });
  onAnimation('getTargetElement', function (this: SmilElement) {
    return targetOf(this);
  });
  (zipHost as unknown as { __zipSmilMethods: Record<string, unknown> }).__zipSmilMethods = {
    pauseAnimations: proto['pauseAnimations'],
    unpauseAnimations: proto['unpauseAnimations'],
    animationsPaused: proto['animationsPaused'],
    getCurrentTime: proto['getCurrentTime'],
    setCurrentTime: proto['setCurrentTime'],
    beginElement: proto['beginElement'],
    beginElementAt: proto['beginElementAt'],
    endElement: proto['endElement'],
    endElementAt: proto['endElementAt'],
    getStartTime: proto['getStartTime'],
    getSimpleDuration: proto['getSimpleDuration'],
  };
  zipHost.__zipSmilTargetOf = targetOf as unknown as (...args: unknown[]) => unknown;
}
