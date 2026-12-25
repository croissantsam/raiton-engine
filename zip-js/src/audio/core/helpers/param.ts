import {
  audioDomError,
  audioRangeError,
  audioTypeError,
  f32,
  toCurveValues,
  toFiniteNumber,
} from './base';
import { BaseAudioContext } from './base-context';
import { AudioNode } from './node';
import type { AudioNodeConnection, AudioParamEvent } from './types';

export var __audioParamConstructing = false;
export function audioNewParam(
  node: unknown,
  name: string,
  defaultValue: number,
  minValue: number,
  maxValue: number,
  rate: string,
  fixed: boolean,
): AudioParam {
  __audioParamConstructing = true;
  try {
    return new (AudioParam as unknown as new (
      node: unknown,
      name: string,
      defaultValue: number,
      minValue: number,
      maxValue: number,
      rate: string,
      fixed: boolean,
    ) => AudioParam)(node, name, defaultValue, minValue, maxValue, rate, fixed);
  } finally {
    __audioParamConstructing = false;
  }
}

// An `AudioParam`. The intrinsic value, the timeline and the nominal range
// live here; a node reads `valueAt` once per sample or once per quantum.
export function AudioParam(
  this: AudioParam,
  node: AudioNode | null,
  name: string,
  defaultValue: number,
  minValue: number,
  maxValue: number,
  rate: string,
  fixed: unknown,
) {
  if (__audioParamConstructing !== true) {
    throw audioTypeError('Illegal constructor');
  }
  this._node = node;
  this._name = name;
  this._defaultValue = defaultValue;
  this._minValue = minValue;
  this._maxValue = maxValue;
  this._rate = rate;
  this._fixed = fixed === true;
  this._intrinsic = f32(defaultValue);
  this._events = [];
  this._inputs = [];
  this._samples = null;
  this._blockValue = undefined;
  if (node && node._params) {
    node._params.push(this);
  }
}

AudioParam.prototype.constructor = AudioParam;
AudioParam.prototype._clamp = function (this: AudioParam, value: number): number {
  if (value !== value) {
    return this._defaultValue;
  }
  if (value < this._minValue) {
    return this._minValue;
  }
  if (value > this._maxValue) {
    return this._maxValue;
  }
  return value;
};

Object.defineProperty(AudioParam.prototype, 'defaultValue', {
  get: function (this: AudioParam) {
    return this._defaultValue;
  },
  configurable: true,
});
Object.defineProperty(AudioParam.prototype, 'minValue', {
  get: function (this: AudioParam) {
    return this._minValue;
  },
  configurable: true,
});
Object.defineProperty(AudioParam.prototype, 'maxValue', {
  get: function (this: AudioParam) {
    return this._maxValue;
  },
  configurable: true,
});
Object.defineProperty(AudioParam.prototype, 'automationRate', {
  get: function (this: AudioParam) {
    return this._rate;
  },
  set: function (this: AudioParam, value: unknown) {
    if (value !== 'a-rate' && value !== 'k-rate') {
      throw audioTypeError('The provided value is not a valid automation rate');
    }
    if (this._fixed) {
      throw audioDomError('InvalidStateError', 'The automation rate is fixed');
    }
    this._rate = value;
  },
  configurable: true,
});
Object.defineProperty(AudioParam.prototype, 'value', {
  get: function (this: AudioParam) {
    var context = this._node && this._node._context;
    if (this._events.length === 0 || !context) {
      return this._clamp(this._intrinsic);
    }
    return this._clamp(this.valueAt(context._renderTime));
  },
  set: function (this: AudioParam, value: unknown) {
    var number = toFiniteNumber(value, 'The provided value is not finite');
    var context = this._node && this._node._context;
    var time = context ? context._renderTime : 0;
    if (this._curveAt(time) !== null) {
      throw audioDomError('NotSupportedError', 'The parameter is automated by a curve');
    }
    this._intrinsic = f32(number);
    // A write while events exist inserts a `setValueAtTime` at the current
    // time, as the specification's value setter does.
    if (this._events.length > 0) {
      this._insert({ type: 'set', time: time, value: number });
    }
  },
  configurable: true,
});

AudioParam.prototype._curveAt = function (this: AudioParam, time: number): AudioParamEvent | null {
  for (var index = 0; index < this._events.length; ++index) {
    var event = this._events[index]!;
    if (event.type === 'curve' && time >= event.time && time < event.time + event.duration!) {
      return event;
    }
  }
  return null;
};

AudioParam.prototype._insert = function (this: AudioParam, event: AudioParamEvent): void {
  var events = this._events;
  var index = 0;
  while (index < events.length && events[index]!.time <= event.time) {
    ++index;
  }
  events.splice(index, 0, event);
};

// The value of the timeline at `time`, considering only the events before
// `limit` (exclusive), so a ramp can ask for the value its own start.
AudioParam.prototype.valueAt = function (this: AudioParam, time: number): number {
  return this._valueBefore(this._events.length, time);
};

AudioParam.prototype._valueOfEvent = function (
  this: AudioParam,
  events: AudioParamEvent[],
  index: number,
  time: number,
): number {
  var event = events[index]!;
  switch (event.type) {
    case 'set':
      return this._clamp(f32(event.value!));
    case 'curve':
      return this._clamp(f32(event.values![event.values!.length - 1]!));
    case 'linear':
    case 'exponential':
      return this._clamp(f32(event.value!));
    case 'target': {
      var startValue = this._valueBefore(index, event.time);
      if (event.timeConstant! <= 0) {
        return this._clamp(f32(event.value!));
      }
      var elapsed = time - event.time;
      var value =
        event.value! + (startValue - event.value!) * Math.exp(-elapsed / event.timeConstant!);
      return this._clamp(f32(value));
    }
    default:
      return this._clamp(f32(this._intrinsic));
  }
};

AudioParam.prototype._rampValue = function (
  this: AudioParam,
  event: AudioParamEvent,
  startValue: number,
  startTime: number,
  time: number,
): number {
  var span = event.time - startTime;
  if (span <= 0) {
    return this._clamp(f32(event.value!));
  }
  var ratio = (time - startTime) / span;
  if (ratio < 0) {
    ratio = 0;
  }
  if (ratio > 1) {
    ratio = 1;
  }
  if (event.type === 'linear') {
    return this._clamp(f32(startValue + f32((event.value! - startValue) * ratio)));
  }
  // An exponential ramp with a zero or opposite-signed start holds the start
  // value until the ramp end, where the timeline jumps to the end value.
  var start = f32(startValue);
  var end = f32(event.value!);
  if (start === 0 || end === 0 || start < 0 !== end < 0) {
    return this._clamp(start);
  }
  return this._clamp(f32(start * Math.pow(end / start, ratio)));
};

AudioParam.prototype._valueBefore = function (
  this: AudioParam,
  limit: number,
  time: number,
): number {
  var events = this._events;
  var index;
  for (index = 0; index < limit; ++index) {
    var curved = events[index]!;
    if (curved.type === 'curve' && time >= curved.time && time < curved.time + curved.duration!) {
      var overridden = false;
      for (var later = index + 1; later < limit; ++later) {
        if (events[later]!.time <= time) {
          overridden = true;
          break;
        }
      }
      if (overridden) {
        continue;
      }
      var count = curved.values!.length;
      var position = ((time - curved.time) / curved.duration!) * (count - 1);
      var lower = Math.floor(position);
      if (lower < 0) {
        return this._clamp(f32(curved.values![0]!));
      }
      if (lower >= count - 1) {
        return this._clamp(f32(curved.values![count - 1]!));
      }
      var upper = lower + 1;
      var fraction = position - lower;
      return this._clamp(
        f32(curved.values![lower]! * (1 - fraction) + curved.values![upper]! * fraction),
      );
    }
  }
  var last = -1;
  for (index = 0; index < limit; ++index) {
    if (events[index]!.time <= time) {
      last = index;
    } else {
      break;
    }
  }
  if (last + 1 < limit) {
    var next = events[last + 1]!;
    if ((next.type === 'linear' || next.type === 'exponential') && time < next.time) {
      var startTime = 0;
      var startValue = this._clamp(f32(this._intrinsic));
      if (last >= 0) {
        var previousEvent = events[last]!;
        startTime =
          previousEvent.type === 'curve'
            ? previousEvent.time + previousEvent.duration!
            : previousEvent.time;
        startValue = this._valueOfEvent(events, last, startTime);
      }
      if (time >= startTime) {
        return this._rampValue(next, startValue, startTime, time);
      }
      if (last >= 0) {
        return this._valueOfEvent(events, last, time);
      }
      return this._clamp(f32(this._intrinsic));
    }
  }
  if (last < 0) {
    return this._clamp(f32(this._intrinsic));
  }
  return this._valueOfEvent(events, last, time);
};

// A per-sample reader for a-rate parameters. The renderer calls it inside
// the quantum; k-rate nodes call `valueAt` once instead.
AudioParam.prototype.sampleValue = function (
  this: AudioParam,
  frame: number,
  sampleRate: number,
): number {
  if (this._samples !== null && this._samples !== undefined) {
    return this._samples[frame]!;
  }
  if (this._rate === 'k-rate' && this._blockValue !== undefined) {
    return this._blockValue;
  }
  var context = this._node && this._node._context;
  if (!context) {
    return this._clamp(this._intrinsic);
  }
  return this.valueAt((context._quantumStart + frame) / sampleRate);
};

AudioParam.prototype._checkCurveOverlap = function (
  this: AudioParam,
  time: number,
  duration: number,
): void {
  var end = time + duration;
  var events = this._events;
  for (var index = 0; index < events.length; ++index) {
    var event = events[index]!;
    if (event.type === 'curve') {
      var curveEnd = event.time + event.duration!!;
      if (time < curveEnd && event.time < end) {
        throw audioDomError('NotSupportedError', 'The curve overlaps another curve');
      }
      continue;
    }
    if (event.time > time && event.time < end) {
      throw audioDomError('NotSupportedError', 'The curve overlaps an automation event');
    }
  }
};

AudioParam.prototype._effectiveTime = function (this: AudioParam, time: number): number {
  var context = this._node && this._node._context;
  if (time >= 0 && context && time < context._renderTime) {
    return context._renderTime;
  }
  return time;
};

AudioParam.prototype.setValueAtTime = function (
  this: AudioParam,
  value: unknown,
  startTime: unknown,
) {
  var number = toFiniteNumber(value, 'The provided value is not finite');
  var time = this._effectiveTime(toFiniteNumber(startTime, 'The provided time is not finite'));
  if (time < 0) {
    throw audioRangeError('The provided time is negative');
  }
  if (this._curveAt(time) !== null) {
    throw audioDomError('NotSupportedError', 'The parameter is automated by a curve');
  }
  this._insert({ type: 'set', time: time, value: number });
  return this;
};

AudioParam.prototype.linearRampToValueAtTime = function (
  this: AudioParam,
  value: unknown,
  endTime: unknown,
) {
  var number = toFiniteNumber(value, 'The provided value is not finite');
  var time = this._effectiveTime(toFiniteNumber(endTime, 'The provided time is not finite'));
  if (time < 0) {
    throw audioRangeError('The provided time is negative');
  }
  if (this._curveAt(time) !== null) {
    throw audioDomError('NotSupportedError', 'The parameter is automated by a curve');
  }
  this._insert({
    type: 'linear',
    time: time,
    startTime: this._previousTime(time),
    value: number,
  });
  return this;
};

AudioParam.prototype.exponentialRampToValueAtTime = function (
  this: AudioParam,
  value: unknown,
  endTime: unknown,
) {
  var number = toFiniteNumber(value, 'The provided value is not finite');
  var time = this._effectiveTime(toFiniteNumber(endTime, 'The provided time is not finite'));
  if (time < 0) {
    throw audioRangeError('The provided time is negative');
  }
  if (this._curveAt(time) !== null) {
    throw audioDomError('NotSupportedError', 'The parameter is automated by a curve');
  }
  if (f32(number) === 0) {
    throw audioRangeError('The exponential ramp value must be non-zero');
  }
  this._insert({
    type: 'exponential',
    time: time,
    startTime: this._previousTime(time),
    value: number,
  });
  return this;
};

AudioParam.prototype.setTargetAtTime = function (
  this: AudioParam,
  target: unknown,
  startTime: unknown,
  timeConstant: unknown,
) {
  var value = toFiniteNumber(target, 'The provided target is not finite');
  var time = this._effectiveTime(toFiniteNumber(startTime, 'The provided time is not finite'));
  var constant = toFiniteNumber(timeConstant, 'The provided time constant is not finite');
  if (time < 0 || constant < 0) {
    throw audioRangeError('The provided time is negative');
  }
  if (this._curveAt(time) !== null) {
    throw audioDomError('NotSupportedError', 'The parameter is automated by a curve');
  }
  this._insert({ type: 'target', time: time, value: value, timeConstant: constant });
  return this;
};

AudioParam.prototype.setValueCurveAtTime = function (
  this: AudioParam,
  values: unknown,
  startTime: unknown,
  duration: unknown,
) {
  var curve = toCurveValues(values, 'The curve holds a non-finite value');
  var time = this._effectiveTime(toFiniteNumber(startTime, 'The provided time is not finite'));
  var span = toFiniteNumber(duration, 'The provided duration is not finite');
  if (time < 0) {
    throw audioRangeError('The provided time is negative');
  }
  if (span <= 0) {
    throw audioRangeError('The provided duration is not positive');
  }
  if (curve.length < 2) {
    throw audioDomError('InvalidStateError', 'The curve has too few values');
  }
  this._checkCurveOverlap(time, span);
  this._insert({ type: 'curve', time: time, duration: span, values: curve });
  return this;
};

AudioParam.prototype.cancelScheduledValues = function (this: AudioParam, cancelTime: unknown) {
  var time = toFiniteNumber(cancelTime, 'The provided time is not finite');
  if (time < 0) {
    throw audioRangeError('The provided time is negative');
  }
  var kept = [];
  for (var index = 0; index < this._events.length; ++index) {
    var event = this._events[index]!;
    if (event.type === 'curve') {
      if (event.time + event.duration! <= time) {
        kept.push(event);
      }
      continue;
    }
    if (event.time < time) {
      kept.push(event);
    }
  }
  this._events = kept;
  return this;
};

AudioParam.prototype.cancelAndHoldAtTime = function (this: AudioParam, cancelTime: unknown) {
  var time = toFiniteNumber(cancelTime, 'The provided time is not finite');
  if (time < 0) {
    throw audioRangeError('The provided time is negative');
  }
  var events = this._events;
  var boundary = events.length;
  for (var index = 0; index < events.length; ++index) {
    if (events[index]!.time >= time) {
      boundary = index;
      break;
    }
  }
  var next = boundary < events.length ? events[boundary]! : null;
  var heldLimit = boundary;
  var kind = 'set';
  if (next !== null && (next.type === 'linear' || next.type === 'exponential')) {
    heldLimit = boundary + 1;
    if (next.time > time) {
      kind = next.type;
    }
  }
  var held = this._valueBefore(heldLimit, time);
  var kept: AudioParamEvent[] = [];
  for (var keptIndex = 0; keptIndex < events.length; ++keptIndex) {
    if (events[keptIndex]!.time < time) {
      kept.push(events[keptIndex]!);
    }
  }
  this._events = kept;
  this._insert({ type: kind, time: time, value: held });
  return this;
};

// The time the ramp that ends at `time` starts from: the time of the event
// before it, or 0 when there is none.
AudioParam.prototype._previousTime = function (this: AudioParam, time: number): number {
  var previous = 0;
  for (var index = 0; index < this._events.length; ++index) {
    var event = this._events[index]!;
    if (event.time < time && event.time > previous) {
      previous = event.time;
    }
  }
  return previous;
};

Object.defineProperty(AudioParam.prototype, Symbol.toStringTag, {
  value: 'AudioParam',
  configurable: true,
});
export interface AudioParam {
  _context: BaseAudioContext;
  _inputs: AudioNodeConnection[];
  _node: AudioNode | null;
  _numberOfInputs: number;
  _name: string;
  _defaultValue: number;
  _minValue: number;
  _maxValue: number;
  _rate: string;
  _fixed: boolean;
  _intrinsic: number;
  _events: AudioParamEvent[];
  _samples: Float32Array | null;
  _blockValue: number | undefined;
  _clamp(value: number): number;
  _curveAt(time: number): AudioParamEvent | null;
  _insert(event: AudioParamEvent): void;
  _valueBefore(limit: number, time: number): number;
  _valueOfEvent(events: AudioParamEvent[], index: number, time: number): number;
  _rampValue(event: AudioParamEvent, startValue: number, startTime: number, time: number): number;
  _checkCurveOverlap(time: number, duration: number): void;
  _effectiveTime(time: number): number;
  _previousTime(time: number): number;
  valueAt(time: number): number;
  sampleValue(frame: number, sampleRate: number): number;
  value: number;
  _inputSignal?: Float32Array | null;
}
export interface AudioParam {
  value: number;
  sampleValue(index: number, rate: number): number;
}

export interface AudioParam {
  value: number;
  sampleValue(index: number, rate: number): number;
}
