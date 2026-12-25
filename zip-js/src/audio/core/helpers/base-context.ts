import { AnalyserNode } from './analyser';
import { QUANTUM, __audioInternal, audioDomError, audioTypeError, dictMember, f32 } from './base';
import { AudioBuffer } from './buffer';
import { ConvolverNode, DynamicsCompressorNode } from './convolver';
import { AudioListener } from './events';
import { BiquadFilterNode, IIRFilterNode, WaveShaperNode } from './filters';
import {
  ChannelMergerNode,
  ChannelSplitterNode,
  ConstantSourceNode,
  DelayNode,
  GainNode,
  StereoPannerNode,
} from './gain';
import { ScriptProcessorNode } from './media-nodes';
import { AudioDestinationNode, AudioNode } from './node';
import { PannerNode } from './panner';
import {
  audioRealmIsFullyActive,
  audioRealmPlaybackBlocked,
  noteAudioContext,
  wakeAllAudioContexts,
} from './render';
import { AudioBufferSourceNode, OscillatorNode, PeriodicWave } from './sources';
import type {
  AudioBufferResult,
  AudioCtor,
  AudioListenerState,
  BaseAudioContextInternal,
} from './types';
import { AudioWorklet } from './worklet-core';

export interface BaseAudioContext {
  _nodes: AudioNode[];
  _sampleRate: number;
  _renderTime: number;
  _quantumStart: number;
  _quantum: number;
  _frame: number;
  _inRender: boolean;
  _visiting: Set<object>;
  _stack: AudioNode[];
  _cycleMuted: Set<object>;
  listener: AudioListenerState | null;
  _advanceRealtimeForRead: (...args: unknown[]) => unknown;
  _wakeRealtimePump: (...args: unknown[]) => unknown;
  _channels: number;
  _destinationView?: (start: number, count: number) => Float32Array[] | null;
  _state?: string;
  _closing?: boolean;
  _startRealtimePump?: () => void;
  _syncVisibilityState?: () => void;
}

export function BaseAudioContext(this: BaseAudioContextInternal, channels?: number) {
  if (new.target !== undefined) {
    throw audioTypeError('Illegal constructor');
  }
  var channelCount = channels === undefined ? 2 : channels;
  this._nodes = [];
  this._state = 'suspended';
  this._sampleRate = 44100;
  this._channels = channelCount;
  this._length = 0;
  this._quantum = QUANTUM;
  this._frame = 0;
  this._quantumStart = 0;
  this._renderTime = 0;
  this._rendering = false;
  this._suspends = [];
  this._suspendAt = null;
  this._suspendResolve = null;
  this._renderResolve = null;
  this._renderReject = null;
  this._buffer = null;
  this._listener = new (AudioListener as unknown as AudioCtor<
    AudioListenerState & { [key: string]: unknown }
  >)(this, __audioInternal);
  this._destination = new (AudioDestinationNode as unknown as AudioCtor<unknown>)(
    this,
    channelCount,
    __audioInternal,
  );
  this._audioWorklet = new (AudioWorklet as unknown as AudioCtor<unknown>)(this, __audioInternal);
  this._documentDetached = false;
  this._inRender = false;
  noteAudioContext(this);
  var self = this;
  try {
    var realmWindow = typeof window !== 'undefined' ? window : null;
    if (
      realmWindow !== null &&
      realmWindow !== undefined &&
      typeof realmWindow.addEventListener === 'function'
    ) {
      var closeForUnload = function (event: { persisted?: boolean }) {
        if (event !== undefined && event !== null && event.persisted === true) {
          return;
        }
        self._closeForDocumentUnload();
      };
      realmWindow.addEventListener('pagehide', closeForUnload as unknown as EventListener);
      realmWindow.addEventListener('unload', closeForUnload as unknown as EventListener);
    }
  } catch (error) {}
}
BaseAudioContext.prototype = Object.create(EventTarget.prototype);
BaseAudioContext.prototype.constructor = BaseAudioContext;
Object.defineProperty(BaseAudioContext.prototype, 'destination', {
  get: function (this: BaseAudioContextInternal) {
    return this._destination;
  },
  configurable: true,
});
Object.defineProperty(BaseAudioContext.prototype, 'listener', {
  get: function (this: BaseAudioContextInternal) {
    return this._listener;
  },
  configurable: true,
});

Object.defineProperty(BaseAudioContext.prototype, 'sampleRate', {
  get: function (this: BaseAudioContextInternal) {
    return this._sampleRate;
  },
  configurable: true,
});
Object.defineProperty(BaseAudioContext.prototype, 'currentTime', {
  get: function (this: BaseAudioContextInternal) {
    return this._renderTime;
  },
  configurable: true,
});
Object.defineProperty(BaseAudioContext.prototype, 'state', {
  get: function (this: BaseAudioContextInternal) {
    if (!this._documentDetached && !audioRealmIsFullyActive()) {
      this._closeForDocumentUnload();
    }
    if (typeof this._syncVisibilityState === 'function') {
      this._syncVisibilityState();
    }
    return this._state;
  },
  configurable: true,
});
Object.defineProperty(BaseAudioContext.prototype, 'renderQuantumSize', {
  get: function (this: BaseAudioContextInternal) {
    return this._quantum;
  },
  configurable: true,
});
Object.defineProperty(BaseAudioContext.prototype, 'audioWorklet', {
  get: function (this: BaseAudioContextInternal) {
    return this._audioWorklet;
  },
  configurable: true,
});

BaseAudioContext.prototype._setState = function (this: BaseAudioContextInternal, state: string) {
  if (this._state === state) {
    return;
  }
  this._state = state;
  var context = this;
  void Promise.resolve().then(function () {
    context.dispatchEvent(new Event('statechange'));
  });
};
BaseAudioContext.prototype._closeForDocumentUnload = function (this: BaseAudioContextInternal) {
  if (this._documentDetached) {
    return;
  }
  this._documentDetached = true;
  if (this._interfaceName === 'OfflineAudioContext') {
    this._abortRenders!('InvalidStateError');
    this._rejectSuspends!();
    this._rendering = false;
    this._state = 'closed';
    return;
  }
  if (this._interfaceName === 'AudioContext') {
    this._closing = true;
    this._state = 'closed';
    if (typeof this._stopRealtimePump === 'function') {
      this._stopRealtimePump();
    }
    wakeAllAudioContexts();
    var queue = this._stateQueue || [];
    this._stateQueue = [];
    for (var index = 0; index < queue.length; ++index) {
      queue[index]!.reject(audioDomError('InvalidStateError', 'The context is closed'));
    }
    var sinks = this._pendingSinks || [];
    this._pendingSinks = [];
    for (var sinkIndex = 0; sinkIndex < sinks.length; ++sinkIndex) {
      if (!sinks[sinkIndex]!.settled) {
        sinks[sinkIndex]!.settled = true;
        sinks[sinkIndex]!.reject(audioDomError('InvalidStateError', 'The context is closed'));
      }
    }
  }
};

BaseAudioContext.prototype._enterInterrupted = function (this: BaseAudioContextInternal) {
  if (
    this._state === 'interrupted' ||
    this._state === 'closed' ||
    this._closing ||
    this._documentDetached
  ) {
    return;
  }
  this._state = 'interrupted';
  if (this._playbackStats && typeof this._playbackStats._onContextStopped === 'function') {
    this._playbackStats._onContextStopped();
  }
  if (typeof this._stopRealtimePump === 'function') {
    this._stopRealtimePump();
  }
  var context = this;
  void Promise.resolve().then(function () {
    context.dispatchEvent(new Event('statechange'));
  });
};
BaseAudioContext.prototype._leaveInterrupted = function (this: BaseAudioContextInternal) {
  if (this._state !== 'interrupted' || this._closing || this._documentDetached) {
    return;
  }
  this._state = 'running';
  if (this._playbackStats && typeof this._playbackStats._onContextRunning === 'function') {
    this._playbackStats._onContextRunning();
  }
  if (typeof this._startRealtimePump === 'function') {
    this._startRealtimePump();
  }
  var context = this;
  void Promise.resolve().then(function () {
    context.dispatchEvent(new Event('statechange'));
  });
};
BaseAudioContext.prototype._syncVisibilityState = function (this: BaseAudioContextInternal) {
  if (
    this._interfaceName !== 'AudioContext' ||
    this._state === 'closed' ||
    this._closing ||
    this._documentDetached
  ) {
    return;
  }
  if (audioRealmPlaybackBlocked()) {
    if (this._state === 'running') {
      this._enterInterrupted();
    }
  } else if (this._state === 'interrupted') {
    this._leaveInterrupted();
  }
};

BaseAudioContext.prototype.createBuffer = function (
  channels: number,
  length: number,
  sampleRate: number,
): AudioBufferResult {
  return new (AudioBuffer as unknown as AudioCtor<AudioBufferResult>)({
    numberOfChannels: channels,
    length: length,
    sampleRate: sampleRate,
  });
};
BaseAudioContext.prototype.createGain = function (this: BaseAudioContextInternal) {
  return new (GainNode as unknown as AudioCtor<unknown>)(this);
};
BaseAudioContext.prototype.createDelay = function (
  this: BaseAudioContextInternal,
  maxDelay?: number,
) {
  return new (DelayNode as unknown as AudioCtor<unknown>)(this, {
    maxDelayTime: maxDelay === undefined ? 1 : maxDelay,
  });
};
BaseAudioContext.prototype.createOscillator = function (this: BaseAudioContextInternal) {
  return new (OscillatorNode as unknown as AudioCtor<unknown>)(this);
};
BaseAudioContext.prototype.createConstantSource = function (this: BaseAudioContextInternal) {
  return new (ConstantSourceNode as unknown as AudioCtor<unknown>)(this);
};
BaseAudioContext.prototype.createBufferSource = function (this: BaseAudioContextInternal) {
  return new (AudioBufferSourceNode as unknown as AudioCtor<unknown>)(this);
};
BaseAudioContext.prototype.createChannelMerger = function (
  this: BaseAudioContextInternal,
  count?: number,
) {
  return new (ChannelMergerNode as unknown as AudioCtor<unknown>)(this, {
    numberOfInputs: count === undefined ? 6 : count,
  });
};
BaseAudioContext.prototype.createChannelSplitter = function (
  this: BaseAudioContextInternal,
  count?: number,
) {
  return new (ChannelSplitterNode as unknown as AudioCtor<unknown>)(this, {
    numberOfOutputs: count === undefined ? 6 : count,
  });
};
BaseAudioContext.prototype.createStereoPanner = function (this: BaseAudioContextInternal) {
  return new (StereoPannerNode as unknown as AudioCtor<unknown>)(this);
};
BaseAudioContext.prototype.createPanner = function (this: BaseAudioContextInternal) {
  return new (PannerNode as unknown as AudioCtor<unknown>)(this);
};
BaseAudioContext.prototype.createBiquadFilter = function (this: BaseAudioContextInternal) {
  return new (BiquadFilterNode as unknown as AudioCtor<unknown>)(this);
};
BaseAudioContext.prototype.createIIRFilter = function (
  this: BaseAudioContextInternal,
  feedforward: unknown,
  feedback: unknown,
) {
  return new (IIRFilterNode as unknown as AudioCtor<unknown>)(this, {
    feedforward: feedforward,
    feedback: feedback,
  });
};
BaseAudioContext.prototype.createWaveShaper = function (this: BaseAudioContextInternal) {
  return new (WaveShaperNode as unknown as AudioCtor<unknown>)(this);
};
BaseAudioContext.prototype.createAnalyser = function (this: BaseAudioContextInternal) {
  return new (AnalyserNode as unknown as AudioCtor<unknown>)(this);
};
BaseAudioContext.prototype.createConvolver = function (this: BaseAudioContextInternal) {
  return new (ConvolverNode as unknown as AudioCtor<unknown>)(this);
};
BaseAudioContext.prototype.createDynamicsCompressor = function (this: BaseAudioContextInternal) {
  return new (DynamicsCompressorNode as unknown as AudioCtor<unknown>)(this);
};
BaseAudioContext.prototype.createPeriodicWave = function (
  this: BaseAudioContextInternal,
  real: unknown,
  imag: unknown,
  constraints?: unknown,
) {
  return new (PeriodicWave as unknown as AudioCtor<unknown>)(this, {
    real: real,
    imag: imag,
    disableNormalization: dictMember(constraints, 'disableNormalization') === true,
  });
};
BaseAudioContext.prototype.createScriptProcessor = function (
  this: BaseAudioContextInternal,
  bufferSize: unknown,
  inputs: unknown,
  outputs: unknown,
) {
  return new (ScriptProcessorNode as unknown as AudioCtor<unknown>)(
    this,
    bufferSize,
    inputs,
    outputs,
    __audioInternal,
  );
};

// A WAV decoder: integer and float PCM, one to thirty-two channels. The
// input is detached, as the specification requires.
// decodeAudioData must work on a closed context (per spec).
BaseAudioContext.prototype.decodeAudioData = function (
  this: BaseAudioContextInternal,
  audioData: unknown,
  success?: (value: unknown) => void,
  error?: (reason: unknown) => void,
): Promise<unknown> {
  var context = this;
  if (context._documentDetached || !audioRealmIsFullyActive()) {
    if (!context._documentDetached) {
      context._closeForDocumentUnload();
    }
    return Promise.reject(audioDomError('InvalidStateError', 'The context is closed'));
  }
  var buffer = audioData;
  if (!(buffer instanceof ArrayBuffer)) {
    return Promise.reject(audioTypeError('The audio data is not an ArrayBuffer'));
  }
  var detachedError = null;
  if ((buffer as unknown as { __zipDetached?: boolean }).__zipDetached === true) {
    detachedError = audioDomError('DataCloneError', 'The ArrayBuffer is detached');
  } else {
    try {
      new Uint8Array(buffer);
    } catch (detached) {
      detachedError = audioDomError('DataCloneError', 'The ArrayBuffer is detached');
    }
  }
  if (detachedError !== null) {
    var detachedPromise = Promise.reject(detachedError);
    if (typeof error === 'function') {
      detachedPromise.then(null, function (reason) {
        error(reason);
      });
    }
    return detachedPromise;
  }
  var bytes = new Uint8Array(buffer);
  var view = new DataView(buffer);
  var decoded: AudioBufferResult | null = null;
  var failure: unknown = null;
  try {
    decoded = decodeWav(view, bytes.length, context._sampleRate);
  } catch (caught) {
    failure = caught;
  }
  // Detach the input: the page sees a zero length afterwards.
  try {
    Object.defineProperty(buffer, 'byteLength', { value: 0, configurable: true, writable: true });
  } catch (ignored) {}
  var promise = new Promise(function (resolve, reject) {
    if (failure !== null) {
      reject(failure);
      return;
    }
    resolve(decoded);
  });
  if (typeof success === 'function') {
    promise.then(
      function (value) {
        success(value);
      },
      function () {},
    );
  }
  if (typeof error === 'function') {
    promise.then(null, function (reason) {
      error(reason);
    });
  }
  return promise;
};

export function decodeWav(view: DataView, length: number, sampleRate?: number): AudioBufferResult {
  if (
    length < 12 ||
    view.getUint32(0, false) !== 0x52494646 ||
    view.getUint32(8, false) !== 0x57415645
  ) {
    throw audioDomError('EncodingError', 'The audio data is not a WAV file');
  }
  var offset = 12;
  var format = 0;
  var channels = 0;
  var rate = 0;
  var bits = 0;
  var dataOffset = -1;
  var dataLength = 0;
  while (offset + 8 <= length) {
    var tag = view.getUint32(offset, false);
    var size = view.getUint32(offset + 4, true);
    var body = offset + 8;
    if (tag === 0x666d7420 && size >= 16 && body + 16 <= length) {
      format = view.getUint16(body, true);
      channels = view.getUint16(body + 2, true);
      rate = view.getUint32(body + 4, true);
      bits = view.getUint16(body + 14, true);
      if (format === 0xfffe && size >= 40 && body + 26 <= length) {
        format = view.getUint16(body + 24, true);
      }
    } else if (tag === 0x64617461) {
      dataOffset = body;
      dataLength = Math.min(size, length - body);
    }
    if (size > length) {
      break;
    }
    offset = body + size + (size % 2);
  }
  if (channels < 1 || channels > 32 || rate < 1 || dataOffset < 0) {
    throw audioDomError('EncodingError', 'The WAV header is invalid');
  }
  if (format !== 1 && format !== 3) {
    throw audioDomError('EncodingError', 'The WAV encoding is not supported');
  }
  if (format === 3 && bits !== 32) {
    throw audioDomError('EncodingError', 'The WAV float width is not supported');
  }
  var bytesPerSample = bits / 8;
  if (bytesPerSample < 1) {
    throw audioDomError('EncodingError', 'The WAV sample width is invalid');
  }
  var frames = Math.floor(dataLength / (bytesPerSample * channels));
  var data: Float32Array[] = [];
  for (var channel = 0; channel < channels; ++channel) {
    data.push(new Float32Array(frames));
  }
  for (var frame = 0; frame < frames; ++frame) {
    for (var channel = 0; channel < channels; ++channel) {
      var position = dataOffset + (frame * channels + channel) * bytesPerSample;
      var value;
      if (format === 3 && bits === 32) {
        value = view.getFloat32(position, true);
      } else if (bits === 8) {
        value = (view.getUint8(position) - 128) / 128;
      } else if (bits === 16) {
        value = view.getInt16(position, true) / 32768;
      } else if (bits === 24) {
        var low = view.getUint8(position);
        var middle = view.getUint8(position + 1);
        var high = view.getInt8(position + 2);
        value = ((high << 16) | (middle << 8) | low) / 8388608;
      } else if (bits === 32) {
        value = view.getInt32(position, true) / 2147483648;
      } else {
        throw audioDomError('EncodingError', 'The WAV sample width is not supported');
      }
      data[channel]![frame] = f32(value);
    }
  }
  var result = new (AudioBuffer as unknown as AudioCtor<AudioBufferResult>)({
    numberOfChannels: channels,
    length: frames,
    sampleRate: rate,
  });
  for (var channel = 0; channel < channels; ++channel) {
    result.getChannelData(channel).set(data[channel]!);
  }
  if (sampleRate === undefined || rate === sampleRate) {
    return result;
  }
  // Linear resampling to the context rate.
  var ratio = rate / sampleRate;
  var outLength = Math.max(1, Math.round(frames / ratio));
  if (outLength > 4294967295) {
    throw audioDomError('EncodingError', 'The resampled buffer is too long');
  }
  var resampled = new (AudioBuffer as unknown as AudioCtor<AudioBufferResult>)({
    numberOfChannels: channels,
    length: outLength,
    sampleRate: sampleRate,
  });
  for (var channel = 0; channel < channels; ++channel) {
    var source = result.getChannelData(channel);
    var target = resampled.getChannelData(channel);
    for (var index = 0; index < outLength; ++index) {
      var position = index * ratio;
      var lower = Math.floor(position);
      var upper = Math.min(lower + 1, frames - 1);
      var fraction = position - lower;
      target[index] = f32(source[lower]! + (source[upper]! - source[lower]!) * fraction);
    }
  }
  return resampled;
}
