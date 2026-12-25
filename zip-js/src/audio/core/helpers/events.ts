import { MOST_POSITIVE_FLOAT, __audioInternal, audioTypeError, isObject, toFloat } from './base';
import { BaseAudioContext } from './base-context';
import { audioNewParam } from './param';
import type { AudioBufferInstance, AudioListenerLike } from './types';

// The audio contexts, the render loop and the events. A context owns its
// nodes; an offline context renders quanta on demand and a realtime context
// keeps a virtual clock, so a test never waits on a wall clock or a device.

// ---------------------------------------------------------------------------
// The events

export function OfflineAudioCompletionEvent(type: string, options: unknown): Event {
  if (arguments.length < 1) {
    throw audioTypeError(
      "Failed to construct 'OfflineAudioCompletionEvent': 1 argument required, but only 0 present",
    );
  }
  if (!isObject(options) || !('renderedBuffer' in (options as object))) {
    throw audioTypeError(
      "Failed to construct 'OfflineAudioCompletionEvent': required member 'renderedBuffer' is not present",
    );
  }
  var event = new Event(type, {});
  Object.setPrototypeOf(event, OfflineAudioCompletionEvent.prototype);
  Object.defineProperty(event, '_renderedBuffer', {
    value: (options as { renderedBuffer: AudioBufferInstance }).renderedBuffer,
    writable: true,
    configurable: true,
  });
  return event;
}
OfflineAudioCompletionEvent.prototype = Object.create(Event.prototype);
OfflineAudioCompletionEvent.prototype.constructor = OfflineAudioCompletionEvent;
Object.defineProperty(OfflineAudioCompletionEvent.prototype, 'renderedBuffer', {
  get: function (this: { _renderedBuffer?: AudioBufferInstance }) {
    return this._renderedBuffer;
  },
  configurable: true,
});
Object.defineProperty(OfflineAudioCompletionEvent.prototype, Symbol.toStringTag, {
  value: 'OfflineAudioCompletionEvent',
  configurable: true,
});

export function AudioProcessingEvent(type: string, options?: unknown): Event {
  if (arguments.length < 1) {
    throw audioTypeError(
      "Failed to construct 'AudioProcessingEvent': 1 argument required, but only 0 present",
    );
  }
  var init: {
    playbackTime?: number;
    inputBuffer?: AudioBufferInstance | null;
    outputBuffer?: AudioBufferInstance | null;
  } =
    options === undefined || options === null
      ? {}
      : (options as {
          playbackTime?: number;
          inputBuffer?: AudioBufferInstance | null;
          outputBuffer?: AudioBufferInstance | null;
        });
  var event = new Event(type, {});
  Object.setPrototypeOf(event, AudioProcessingEvent.prototype);
  Object.defineProperty(event, '_playbackTime', {
    value: init.playbackTime === undefined ? 0 : Number(init.playbackTime),
    writable: true,
    configurable: true,
  });
  Object.defineProperty(event, '_inputBuffer', {
    value: init.inputBuffer === undefined ? null : init.inputBuffer,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(event, '_outputBuffer', {
    value: init.outputBuffer === undefined ? null : init.outputBuffer,
    writable: true,
    configurable: true,
  });
  return event;
}
AudioProcessingEvent.prototype = Object.create(Event.prototype);
AudioProcessingEvent.prototype.constructor = AudioProcessingEvent;
['playbackTime', 'inputBuffer', 'outputBuffer'].forEach(function (name) {
  var key = '_' + name;
  Object.defineProperty(AudioProcessingEvent.prototype, name, {
    get: function (this: Record<string, unknown>) {
      return this[key];
    },
    configurable: true,
  });
});
Object.defineProperty(AudioProcessingEvent.prototype, Symbol.toStringTag, {
  value: 'AudioProcessingEvent',
  configurable: true,
});

// ---------------------------------------------------------------------------
// The listener

export function AudioListener(this: AudioListenerLike, context: BaseAudioContext, token: unknown) {
  if (token !== __audioInternal) {
    throw audioTypeError('Illegal constructor');
  }
  this._context = context;
  this._params = [];
  this._positionX = audioNewParam(
    this,
    'positionX',
    0,
    -MOST_POSITIVE_FLOAT,
    MOST_POSITIVE_FLOAT,
    'a-rate',
    false,
  );
  this._positionY = audioNewParam(
    this,
    'positionY',
    0,
    -MOST_POSITIVE_FLOAT,
    MOST_POSITIVE_FLOAT,
    'a-rate',
    false,
  );
  this._positionZ = audioNewParam(
    this,
    'positionZ',
    0,
    -MOST_POSITIVE_FLOAT,
    MOST_POSITIVE_FLOAT,
    'a-rate',
    false,
  );
  this._forwardX = audioNewParam(
    this,
    'forwardX',
    0,
    -MOST_POSITIVE_FLOAT,
    MOST_POSITIVE_FLOAT,
    'a-rate',
    false,
  );
  this._forwardY = audioNewParam(
    this,
    'forwardY',
    0,
    -MOST_POSITIVE_FLOAT,
    MOST_POSITIVE_FLOAT,
    'a-rate',
    false,
  );
  this._forwardZ = audioNewParam(
    this,
    'forwardZ',
    -1,
    -MOST_POSITIVE_FLOAT,
    MOST_POSITIVE_FLOAT,
    'a-rate',
    false,
  );
  this._upX = audioNewParam(
    this,
    'upX',
    0,
    -MOST_POSITIVE_FLOAT,
    MOST_POSITIVE_FLOAT,
    'a-rate',
    false,
  );
  this._upY = audioNewParam(
    this,
    'upY',
    1,
    -MOST_POSITIVE_FLOAT,
    MOST_POSITIVE_FLOAT,
    'a-rate',
    false,
  );
  this._upZ = audioNewParam(
    this,
    'upZ',
    0,
    -MOST_POSITIVE_FLOAT,
    MOST_POSITIVE_FLOAT,
    'a-rate',
    false,
  );
}
[
  'positionX',
  'positionY',
  'positionZ',
  'forwardX',
  'forwardY',
  'forwardZ',
  'upX',
  'upY',
  'upZ',
].forEach(function (name) {
  var key = '_' + name;
  Object.defineProperty(AudioListener.prototype, name, {
    get: function (this: AudioListenerLike) {
      return this[key];
    },
    configurable: true,
    enumerable: true,
  });
});
AudioListener.prototype.constructor = AudioListener;
AudioListener.prototype.setPosition = function (
  this: AudioListenerLike,
  x: unknown,
  y: unknown,
  z: unknown,
) {
  var px = toFloat(x, 'The position is not a valid float');
  var py = toFloat(y, 'The position is not a valid float');
  var pz = toFloat(z, 'The position is not a valid float');
  this._positionX.value = px;
  this._positionY.value = py;
  this._positionZ.value = pz;
};
AudioListener.prototype.setOrientation = function (
  this: AudioListenerLike,
  x: unknown,
  y: unknown,
  z: unknown,
  xUp: unknown,
  yUp: unknown,
  zUp: unknown,
) {
  var fx = toFloat(x, 'The orientation is not a valid float');
  var fy = toFloat(y, 'The orientation is not a valid float');
  var fz = toFloat(z, 'The orientation is not a valid float');
  var ux = toFloat(xUp, 'The orientation is not a valid float');
  var uy = toFloat(yUp, 'The orientation is not a valid float');
  var uz = toFloat(zUp, 'The orientation is not a valid float');
  this._forwardX.value = fx;
  this._forwardY.value = fy;
  this._forwardZ.value = fz;
  this._upX.value = ux;
  this._upY.value = uy;
  this._upZ.value = uz;
};
Object.defineProperty(AudioListener.prototype, Symbol.toStringTag, {
  value: 'AudioListener',
  configurable: true,
});

// AudioSinkInfo: a value returned by `sinkId` when the output is silent.
export function AudioSinkInfo() {
  throw audioTypeError('Illegal constructor');
}
Object.defineProperty(AudioSinkInfo.prototype, 'type', {
  get: function (this: { _type?: unknown }) {
    return this._type;
  },
  configurable: true,
});
Object.defineProperty(AudioSinkInfo.prototype, Symbol.toStringTag, {
  value: 'AudioSinkInfo',
  configurable: true,
});
export function createAudioSinkInfo(type: unknown): { _type?: unknown } {
  var info = Object.create(AudioSinkInfo.prototype);
  Object.defineProperty(info, '_type', { value: type, writable: true, configurable: true });
  return info;
}
