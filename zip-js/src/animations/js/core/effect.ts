// KeyframeEffect: timing, keyframes and computed timing.

import type { EvalFrame, KeyframeRecord } from './types';
import { dashedName, bumpAnimationVersion, rememberAnimatedProperties } from './state';
import {
  expandAnimationValue,
  isLogicalAnimationProperty,
  physicalPropertyFor,
} from './logical';
import { parseEasing } from './timing';

export interface EffectTiming {
  delay: number;
  endDelay: number;
  fill: string;
  iterationStart: number;
  iterations: number;
  duration: number | string;
  direction: string;
  easing: string;
}

export interface EffectInstance {
  _target: unknown;
  _cssReflection?: boolean;
  _pseudoElement: string | null;
  _timing: EffectTiming;
  _frames: ComputedKeyframe[];
  _byProperty: Record<string, KeyframeRecord[]> | null;
  _animation: unknown;
  _composite: string;
  _iterationComposite: string;
}

export interface ComputedKeyframe {
  offset: number | null;
  computedOffset: number;
  easing: string;
  composite: string;
  props: Record<string, unknown>;
  priorities?: Record<string, number>;
}

interface TimingInput {
  delay?: unknown;
  endDelay?: unknown;
  fill?: unknown;
  iterationStart?: unknown;
  iterations?: unknown;
  duration?: unknown;
  direction?: unknown;
  easing?: unknown;
}

interface EffectOptionsInput extends TimingInput {
  composite?: unknown;
  iterationComposite?: unknown;
  pseudoElement?: unknown;
}

interface KeyframeEntry {
  offset?: unknown;
  easing?: unknown;
  composite?: unknown;
  [key: string]: unknown;
}

function timingFrom(options: unknown): EffectTiming {
  var result: EffectTiming = {
    delay: 0,
    endDelay: 0,
    fill: 'auto',
    iterationStart: 0,
    iterations: 1,
    duration: 'auto',
    direction: 'normal',
    easing: 'linear',
  };
  if (options === undefined || options === null) return result;
  if (typeof options === 'number') {
    result.duration = options;
    return result;
  }
  if (typeof options !== 'object') return result;
  var source = options as TimingInput;
  if (source.delay !== undefined) {
    var delayNumber = Number(source.delay);
    if (!isFinite(delayNumber)) throw new TypeError('Invalid delay');
    result.delay = delayNumber;
  }
  if (source.endDelay !== undefined) {
    var endDelayNumber = Number(source.endDelay);
    if (!isFinite(endDelayNumber)) throw new TypeError('Invalid endDelay');
    result.endDelay = endDelayNumber;
  }
  if (source.fill !== undefined) result.fill = String(source.fill);
  if (source.iterationStart !== undefined) {
    var startNumber = Number(source.iterationStart);
    if (!isFinite(startNumber) || startNumber < 0) throw new TypeError('Invalid iterationStart');
    result.iterationStart = startNumber;
  }
  if (source.iterations !== undefined) {
    var iterations = Number(source.iterations);
    if (!isFinite(iterations) || iterations < 0) throw new TypeError('Invalid iterations');
    result.iterations = iterations;
  }
  if (source.duration !== undefined) {
    if (typeof source.duration === 'string') {
      var text = source.duration.trim();
      if (/^[+-]?(?:\d+\.?\d*|\.\d+)%$/.test(text) || text.toLowerCase() === 'auto') {
        result.duration = text.toLowerCase();
      } else {
        throw new TypeError('Invalid duration');
      }
    } else {
      if (source.duration === null) {
        result.duration = 'auto';
      } else {
        var durationNumber = Number(source.duration);
        if (isNaN(durationNumber) || durationNumber === -Infinity || durationNumber < 0) {
          throw new TypeError('Invalid duration');
        }
        result.duration = durationNumber;
      }
    }
  }
  if (source.direction !== undefined) result.direction = String(source.direction);
  if (source.easing !== undefined) result.easing = String(source.easing);
  return result;
}

function frameOffset(value: unknown): number | null {
  if (value === undefined || value === null) return null;
  if (typeof value === 'number') return value;
  var text = String(value).trim();
  if (text.slice(-1) === '%') return Number(text.slice(0, -1)) / 100;
  return Number(text);
}

function normalizeInput(keyframes: unknown): KeyframeEntry[] {
  if (keyframes === null || keyframes === undefined) return [];
  if (Array.isArray(keyframes)) {
    return keyframes.map(function (entry) {
      return entry && typeof entry === 'object' ? (entry as KeyframeEntry) : {};
    });
  }
  if (typeof keyframes !== 'object') return [];
  var source = keyframes as KeyframeEntry;
  var names = Object.keys(source);
  var count = 1;
  for (var i = 0; i < names.length; i++) {
    var value = source[names[i]!];
    if (Array.isArray(value)) count = Math.max(count, value.length);
  }
  var frames: KeyframeEntry[] = [];
  for (var index = 0; index < count; index++) {
    var frame: KeyframeEntry = {};
    for (var n = 0; n < names.length; n++) {
      var name = names[n]!;
      var propValue = source[name];
      frame[name] = Array.isArray(propValue)
        ? propValue[Math.min(index, propValue.length - 1)]
        : propValue;
    }
    frames.push(frame);
  }
  return frames;
}

function buildFrames(keyframes: unknown, timing: EffectTiming): ComputedKeyframe[] {
  var input = normalizeInput(keyframes);
  var frames: ComputedKeyframe[] = [];
  for (var i = 0; i < input.length; i++) {
    var entry = input[i]!;
    var props: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    var priorities: Record<string, number> = Object.create(null) as Record<string, number>;
    for (var key in entry) {
      if (key === 'offset' || key === 'easing' || key === 'composite' || key === 'computedOffset')
        continue;
      var propValue = entry[key];
      var cssName = key.indexOf('--') === 0 ? key : dashedName(key);
      if (cssName === 'writing-mode' || cssName === 'direction') continue;
      var value = typeof propValue === 'number' ? String(propValue) : propValue;
      var expanded = typeof value === 'string' ? expandAnimationValue(cssName, value) : null;
      var logicalShorthand =
        typeof value === 'string' && /^\s*logical(?:\s|$)/i.test(value);
      if (expanded !== null && expanded.length > 1) {
        for (var e = 0; e < expanded.length; e++) {
          var longhand = expanded[e]![0];
          var logicalKind = logicalShorthand || isLogicalAnimationProperty(longhand);
          var shorthandPriority =
            expanded.length === 1
              ? logicalKind
                ? 2000
                : 2010
              : (logicalKind ? 0 : 1000) + 400 - expanded.length * 100;
          if (priorities[longhand] !== undefined && priorities[longhand]! > shorthandPriority) continue;
          props[longhand] = expanded[e]![1];
          priorities[longhand] = shorthandPriority;
        }
      } else {
        var directName = expanded !== null && expanded.length === 1 ? expanded[0]![0] : cssName;
        var directValue = expanded !== null && expanded.length === 1 ? expanded[0]![1] : value;
        var directPriority = isLogicalAnimationProperty(directName) ? 2000 : 2010;
        if (priorities[directName] !== undefined && priorities[directName]! > directPriority) continue;
        props[directName] = directValue;
        priorities[directName] = directPriority;
      }
    }
    frames.push({
      offset: frameOffset(entry.offset),
      computedOffset: 0,
      easing: entry.easing === undefined ? 'linear' : String(entry.easing),
      composite: entry.composite === undefined ? 'replace' : String(entry.composite),
      props: props,
      priorities: priorities,
    });
  }
  if (frames.length === 0) return frames;
  if (
    frames.every(function (frame): boolean {
      for (var propName in frame.props) return false;
      return true;
    })
  ) {
    return [];
  }
  var explicit: Array<number | null> = frames.map(function (frame) {
    return frame.offset;
  });
  if (frames.length === 1) {
    frames[0]!.computedOffset = explicit[0] === null ? 1 : explicit[0]!;
  } else {
    for (var f = 0; f < frames.length; f++) {
      var known = explicit[f]!;
      if (known !== null) frames[f]!.computedOffset = known;
    }
    if (explicit[0] === null) {
      frames[0]!.computedOffset = 0;
      explicit[0] = 0;
    }
    if (explicit[frames.length - 1] === null) {
      frames[frames.length - 1]!.computedOffset = 1;
      explicit[frames.length - 1] = 1;
    }
    var cursor = 0;
    while (cursor < frames.length) {
      if (explicit[cursor] !== null) {
        cursor++;
        continue;
      }
      var start = cursor - 1;
      var end = cursor + 1;
      while (end < frames.length && explicit[end] === null) end++;
      var startOffset = frames[start]!.computedOffset;
      var endOffset = end < frames.length ? frames[end]!.computedOffset : 1;
      var steps = end - cursor + 1;
      for (var k = cursor; k < end && k < frames.length; k++) {
        frames[k]!.computedOffset =
          startOffset + ((endOffset - startOffset) * (k - cursor + 1)) / steps;
      }
      cursor = end;
    }
  }
  void timing;
  return frames;
}

function byProperty(frames: ComputedKeyframe[]): Record<string, KeyframeRecord[]> | null {
  var map: Record<string, KeyframeRecord[]> | null = null;
  for (var i = 0; i < frames.length; i++) {
    var frame = frames[i]!;
    for (var name in frame.props) {
      if (map === null) map = Object.create(null) as Record<string, KeyframeRecord[]>;
      if (map[name] === undefined) map[name] = [];
      var value = frame.props[name];
      map[name]!.push({
        offset: frame.computedOffset,
        value: value === undefined || value === null ? null : String(value),
        composite: frame.composite,
        easing: frame.easing,
      });
    }
  }
  return map;
}

export function KeyframeEffect(
  this: EffectInstance,
  target?: unknown,
  keyframes?: unknown,
  options?: unknown,
) {
  if (!(this instanceof KeyframeEffect)) {
    throw new TypeError("Failed to construct 'KeyframeEffect': Please use the 'new' operator.");
  }
  this._target = null;
  this._pseudoElement = null;
  this._timing = timingFrom(options);
  this._composite = 'replace';
  this._iterationComposite = 'replace';
  if (options !== null && typeof options === 'object') {
    var optionInput = options as EffectOptionsInput;
    if (optionInput.composite !== undefined) this._composite = String(optionInput.composite);
    if (optionInput.iterationComposite !== undefined) {
      this._iterationComposite = String(optionInput.iterationComposite);
    }
    if (optionInput.pseudoElement !== undefined) {
      this._pseudoElement = String(optionInput.pseudoElement);
    }
  }
  if (
    target !== null &&
    target !== undefined &&
    typeof target === 'object' &&
    (target as EffectInstance)._byProperty !== undefined &&
    (target as EffectInstance)._timing !== undefined
  ) {
    var source = target as EffectInstance;
    this._target = source._target;
    this._pseudoElement = source._pseudoElement;
    this._timing = timingFrom(source._timing);
    this._composite = source._composite;
    this._iterationComposite = source._iterationComposite;
    var copiedOptions =
      options !== null && typeof options === 'object' ? (options as EffectOptionsInput) : null;
    if (copiedOptions !== null) {
      if (copiedOptions.composite !== undefined) this._composite = String(copiedOptions.composite);
      if (copiedOptions.iterationComposite !== undefined) {
        this._iterationComposite = String(copiedOptions.iterationComposite);
      }
    }
    this._frames = source._frames.map(function (frame) {
      var props: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
      for (var name in frame.props) props[name] = frame.props[name];
      var priorities: Record<string, number> | undefined =
        frame.priorities === undefined ? undefined : Object.create(null) as Record<string, number>;
      if (priorities !== undefined && frame.priorities !== undefined) {
        for (var priorityName in frame.priorities) {
          priorities[priorityName] = frame.priorities[priorityName]!;
        }
      }
      return {
        offset: frame.offset,
        timelineOffset: frame.timelineOffset,
        computedOffset: frame.computedOffset,
        easing: frame.easing,
        composite: frame.composite,
        props: props,
        priorities: priorities,
      };
    });
    this._byProperty = byProperty(this._frames);
    this._animation = null;
    rememberAnimatedProperties(this._target, this._byProperty);
    return;
  }
  this._frames = buildFrames(keyframes, this._timing);
  this._byProperty = byProperty(this._frames);
  this._animation = null;
  if (target !== undefined && target !== null) {
    if (typeof target !== 'object' || (target as { nodeType?: number }).nodeType !== 1) {
      throw new TypeError("Failed to construct 'KeyframeEffect': target is not an Element.");
    }
    this._target = target;
  }
}

Object.defineProperty(KeyframeEffect.prototype, 'target', {
  configurable: true,
  enumerable: true,
  get: function (this: EffectInstance) {
    return this._target;
  },
  set: function (this: EffectInstance, value: unknown) {
    if (value !== null && value !== undefined) {
      if (typeof value !== 'object' || (value as { nodeType?: number }).nodeType !== 1) {
        throw new TypeError('target is not an Element');
      }
    }
    var previous = this._target as { __zip?: unknown } | null;
    this._target = value === undefined ? null : value;
    bumpAnimationVersion();
    rememberAnimatedProperties(this._target, this._byProperty);
    var animation = this._animation as {
      _onTargetChange?: (oldTarget: unknown, newTarget: unknown) => void;
    } | null;
    if (animation && typeof animation._onTargetChange === 'function') {
      animation._onTargetChange(previous, this._target);
    }
  },
});

Object.defineProperty(KeyframeEffect.prototype, 'pseudoElement', {
  configurable: true,
  enumerable: true,
  get: function (this: EffectInstance) {
    return this._pseudoElement;
  },
  set: function (this: EffectInstance, value: unknown) {
    this._pseudoElement = value === null || value === undefined ? null : String(value);
  },
});

Object.defineProperty(KeyframeEffect.prototype, 'composite', {
  configurable: true,
  enumerable: true,
  get: function (this: EffectInstance) {
    return this._composite;
  },
  set: function (this: EffectInstance, value: unknown) {
    this._composite = String(value);
  },
});

Object.defineProperty(KeyframeEffect.prototype, 'iterationComposite', {
  configurable: true,
  enumerable: true,
  get: function (this: EffectInstance) {
    return this._iterationComposite;
  },
  set: function (this: EffectInstance, value: unknown) {
    this._iterationComposite = String(value);
  },
});

KeyframeEffect.prototype.getTiming = function (this: EffectInstance) {
  var timing = this._timing;
  return {
    delay: timing.delay,
    endDelay: timing.endDelay,
    fill: timing.fill === 'auto' ? 'auto' : timing.fill,
    iterationStart: timing.iterationStart,
    iterations: timing.iterations,
    duration: timing.duration,
    direction: timing.direction,
    easing: timing.easing,
  };
};

KeyframeEffect.prototype.updateTiming = function (this: EffectInstance, input: unknown) {
  if (input === null || typeof input !== 'object') return;
  var merged: Record<string, unknown> = {
    delay: this._timing.delay,
    endDelay: this._timing.endDelay,
    fill: this._timing.fill,
    iterationStart: this._timing.iterationStart,
    iterations: this._timing.iterations,
    duration: this._timing.duration,
    direction: this._timing.direction,
    easing: this._timing.easing,
  };
  var source = input as Record<string, unknown>;
  for (var key in source) {
    if (source[key] !== undefined) merged[key] = source[key];
  }
  this._timing = timingFrom(merged);
  bumpAnimationVersion();
};

KeyframeEffect.prototype.getKeyframes = function (this: EffectInstance) {
  return this._frames.map(function (frame) {
    var result: Record<string, unknown> = {
      offset: frame.offset,
      computedOffset: frame.computedOffset,
      easing: frame.easing,
      composite: frame.composite,
    };
    for (var name in frame.props) {
      var sourceName = effect._cssReflection ? physicalPropertyFor(effect._target, name) : name;
      var key =
        sourceName.indexOf('--') === 0
          ? sourceName
          : sourceName.replace(/-([a-z])/g, function (_match: string, letter: string) {
              return letter.toUpperCase();
            });
      result[key] = frame.props[name];
    }
    return result;
  });
};

function resolveDuration(timing: EffectTiming): number {
  var value = timing.duration;
  if (typeof value === 'number') return isFinite(value) ? Math.max(0, value) : value;
  if (value === 'auto') return 0;
  if (typeof value === 'string' && value.slice(-1) === '%') return 0;
  return 0;
}

export interface ComputedTiming {
  startTime: number;
  delay: number;
  endDelay: number;
  fill: string;
  iterationStart: number;
  iterations: number;
  duration: number;
  direction: string;
  easing: string;
  endTime: number;
  activeDuration: number;
  localTime: number | null;
  progress: number | null;
  currentIteration: number | null;
}

function percentUnit(value: number): unknown {
  var ctor = (globalThis as unknown as { CSSUnitValue?: new (v: number, u: string) => unknown })
    .CSSUnitValue;
  return typeof ctor === 'function'
    ? new ctor(value, 'percent')
    : { value: value, unit: 'percent' };
}

export function computedTimingFor(
  effect: EffectInstance,
  inputLocalTime: number | null,
  progressTimeline?: boolean,
  rangeStart?: number,
  rangeEnd?: number,
): ComputedTiming {
  var timing = effect._timing;
  var rawDuration = resolveDuration(timing);
  var iterations = timing.iterations;
  var duration = rawDuration;
  var delay = timing.delay;
  var endDelay = timing.endDelay;
  var localTime = inputLocalTime;
  var progressMode = progressTimeline === true;
  var rangeLength = 100;
  if (progressMode) {
    var start = rangeStart === undefined ? 0 : rangeStart;
    var end = rangeEnd === undefined ? 100 : rangeEnd;
    rangeLength = end - start;
    if (rangeLength < 0) rangeLength = 0;
    var rawDurationValue = timing.duration;
    if (typeof rawDurationValue === 'string' && rawDurationValue.slice(-1) === '%') {
      var pct = Number(rawDurationValue.slice(0, -1));
      duration = isFinite(pct) ? (pct / 100) * rangeLength : 0;
      delay = 0;
      endDelay = 0;
    } else if (rawDurationValue === 'auto') {
      duration = iterations > 0 ? rangeLength / iterations : 0;
      delay = 0;
      endDelay = 0;
    } else if (duration === Infinity) {
      delay = timing.delay === 0 ? 0 : rangeLength;
      duration = iterations > 0 ? rangeLength / iterations : 0;
      endDelay = timing.endDelay === 0 ? 0 : rangeLength;
    } else {
      var rawEnd = timing.delay + duration * iterations + timing.endDelay;
      var scale = rawEnd !== 0 && isFinite(rawEnd) ? rangeLength / rawEnd : 0;
      delay = timing.delay * scale;
      duration = duration * scale;
      endDelay = timing.endDelay * scale;
    }
  }
  var activeDuration =
    duration === Infinity ? (iterations === 0 ? 0 : Infinity) : duration * iterations;
  if (!isFinite(activeDuration)) activeDuration = activeDuration === Infinity ? Infinity : 0;
  var endTime = delay + activeDuration + endDelay;
  if (endTime < 0) endTime = 0;
  var fill = timing.fill === 'auto' ? 'none' : timing.fill;
  var beforeActive = Math.max(Math.min(delay, endTime), 0);
  var activeAfter = Math.max(Math.min(delay + activeDuration, endTime), 0);
  var phase = 'none';
  if (localTime !== null) {
    if (activeDuration === 0) {
      phase = localTime < beforeActive ? 'before' : 'after';
    } else if (localTime < beforeActive) {
      phase = 'before';
    } else if (localTime >= activeAfter) {
      phase = 'after';
    } else {
      phase = 'active';
    }
  }
  var progress: number | null = null;
  var currentIteration: number | null = null;
  if (localTime !== null && phase !== 'none') {
    var activeTime: number;
    if (phase === 'before') activeTime = 0;
    else if (phase === 'after') activeTime = activeDuration;
    else activeTime = localTime - delay;
    var overall: number;
    if (duration === 0) {
      if (!isFinite(iterations)) {
        overall = timing.iterationStart;
      } else {
        overall = timing.iterationStart + (phase === 'before' ? 0 : iterations);
      }
    } else {
      overall = timing.iterationStart + activeTime / duration;
    }
    var simple = overall % 1;
    if (simple === 0 && iterations !== 0) {
      if (duration === 0 && !isFinite(iterations)) {
        if (phase === 'after') simple = 1;
      } else if (overall > 0) {
        if (phase === 'after' || (phase === 'active' && activeTime === activeDuration)) simple = 1;
        else if (phase === 'active' && activeTime > 0) simple = 1;
      }
    }
    // Direction transforms a simple iteration progress into a directed
    // progress.
    var directed = simple;
    var direction = timing.direction;
    if (direction === 'reverse') directed = 1 - simple;
    else if (direction === 'alternate' || direction === 'alternate-reverse') {
      var iterationIndex = Math.floor(overall);
      var odd = iterationIndex % 2 !== 0;
      if (direction === 'alternate-reverse') odd = !odd;
      directed = odd ? 1 - simple : simple;
    }
    if (phase === 'before' && fill !== 'backwards' && fill !== 'both') progress = null;
    else if (phase === 'after' && fill !== 'forwards' && fill !== 'both') progress = null;
    else {
      // Easing operates on the directed progress.
      var ease = parseEasing(timing.easing);
      var eased = ease(directed);
      // Alternate phases with fill map the reversed progress back into the
      // iteration direction.
      if (fill === 'backwards' && phase === 'before') {
        if (direction === 'reverse') eased = 1 - ease(1 - directed);
      }
      progress = eased;
    }
    if (overall !== Infinity) {
      currentIteration = Math.floor(overall);
      if (phase === 'after' && isFinite(iterations) && iterations > 0) {
        currentIteration = Math.max(0, Math.floor(iterations - (simple === 0 ? 0 : 0)));
        if (simple === 1 || Number.isInteger(overall))
          currentIteration = Math.max(0, Math.round(overall) - 1);
      }
    } else {
      currentIteration = null;
    }
  }
  if (progress === null) currentIteration = null;
  return {
    delay: progressMode ? timing.delay : delay,
    endDelay: progressMode ? timing.endDelay : endDelay,
    fill: fill,
    iterationStart: timing.iterationStart,
    iterations: iterations,
    duration: (progressMode ? percentUnit(duration) : duration) as unknown as number,
    direction: timing.direction,
    easing: timing.easing,
    startTime: (progressMode ? percentUnit(0) : 0) as unknown as number,
    endTime: (progressMode ? percentUnit(endTime) : endTime) as unknown as number,
    activeDuration: activeDuration,
    localTime: (progressMode && localTime !== null
      ? percentUnit(localTime)
      : localTime) as unknown as number | null,
    progress: progress,
    currentIteration: currentIteration,
  };
}

KeyframeEffect.prototype.getComputedTiming = function (this: EffectInstance) {
  var animation = this._animation as {
    currentTime?: unknown;
    _timeline?: { _progress?: unknown } | null;
    _rangeStart?: number;
    _rangeEnd?: number;
  } | null;
  var localTime: number | null = null;
  var progressMode = false;
  var rangeStart = 0;
  var rangeEnd = 100;
  if (animation !== null && animation !== undefined) {
    var current = animation.currentTime;
    if (typeof current === 'number' && isFinite(current)) localTime = current;
    else if (current !== null && typeof current === 'object') {
      var numeric = current as { value?: unknown; unit?: unknown };
      if (String(numeric.unit) === 'percent') {
        var amount = Number(numeric.value);
        if (isFinite(amount)) localTime = amount;
      }
    }
    progressMode = !!(animation._timeline && animation._timeline._progress === true);
    rangeStart = animation._rangeStart === undefined ? 0 : animation._rangeStart;
    rangeEnd = animation._rangeEnd === undefined ? 100 : animation._rangeEnd;
  }
  return computedTimingFor(this, localTime, progressMode, rangeStart, rangeEnd);
};

Object.defineProperty(KeyframeEffect.prototype, Symbol.toStringTag, {
  value: 'KeyframeEffect',
  configurable: true,
});
