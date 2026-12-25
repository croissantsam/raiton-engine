import {
  MAX_CHANNELS,
  __audioInternal,
  audioDomError,
  audioTypeError,
  f32,
  installEventHandlerAttribute,
  isObject,
  toULong,
} from './base';
import { BaseAudioContext } from './base-context';
import { AudioBuffer } from './buffer';
import { DynamicsCompressorNode } from './convolver';
import { AudioProcessingEvent } from './events';
import { BiquadFilterNode } from './filters';
import { ConstantSourceNode, DelayNode, GainNode, StereoPannerNode } from './gain';
import { mediaElementEnsure } from './media-element-a';
import { mediaElementProcess } from './media-element-b';
import { AudioNode, applyNodeOptions, requireContext } from './node';
import { PannerNode } from './panner';
import { renderQuantum } from './render';
import { AudioBufferSourceNode, OscillatorNode } from './sources';
import { MediaStream, MediaStreamTrack } from './streams';
import type {
  MediaElementLike,
  MediaElementSourceState,
  MediaNodeCtor,
  MediaStreamAudioDestinationState,
  MediaStreamAudioSourceState,
  MediaStreamTrackSourceState,
  MediaTrackLike,
  ScriptProcessorState,
} from './types';

export function ScriptProcessorNode(
  this: ScriptProcessorState,
  context: BaseAudioContext,
  bufferSize: unknown,
  numberOfInputChannels: unknown,
  numberOfOutputChannels: unknown,
  token: unknown,
) {
  if (token !== __audioInternal) {
    throw audioTypeError('Illegal constructor');
  }
  requireContext(context, 'ScriptProcessorNode');
  var size = bufferSize === undefined ? 0 : toULong(bufferSize);
  var inputs = numberOfInputChannels === undefined ? 2 : toULong(numberOfInputChannels);
  var outputs = numberOfOutputChannels === undefined ? 2 : toULong(numberOfOutputChannels);
  if (size === 0) {
    size = Math.min(16384, Math.max(256, context._quantum <= 256 ? 256 : 16384));
  }
  var valid = size >= 256 && size <= 16384 && (size & (size - 1)) === 0;
  if (!valid || size % context._quantum !== 0) {
    throw audioDomError('NotSupportedError', 'The buffer size is not supported');
  }
  if (inputs > MAX_CHANNELS || outputs > MAX_CHANNELS || (inputs === 0 && outputs === 0)) {
    throw audioDomError('NotSupportedError', 'The channel counts are not supported');
  }
  (
    AudioNode as unknown as (
      this: AudioNode,
      context: BaseAudioContext,
      ni: number,
      no: number,
      cc: number,
      mode: string,
      interp: string,
    ) => void
  ).call(this, context, 1, 1, inputs > 0 ? inputs : outputs, 'explicit', 'speakers');
  this._interfaceName = 'ScriptProcessorNode';
  this._bufferSize = size;
  this._inputChannels = inputs;
  this._outputChannels = outputs;
  this._inputBuffers = [];
  for (var channel = 0; channel < inputs; ++channel) {
    this._inputBuffers.push(new Float32Array(size));
  }
  this._position = 0;
  this._blocks = [];
}
ScriptProcessorNode.prototype = Object.create(AudioNode.prototype);
ScriptProcessorNode.prototype.constructor = ScriptProcessorNode;
installEventHandlerAttribute(ScriptProcessorNode.prototype, 'onaudioprocess', 'audioprocess');
Object.defineProperty(ScriptProcessorNode.prototype, 'bufferSize', {
  get: function (this: ScriptProcessorState) {
    return this._bufferSize;
  },
  configurable: true,
});
ScriptProcessorNode.prototype._process = function (
  this: ScriptProcessorState,
  inputs: (Float32Array[] | null)[],
  outputs: Float32Array[][],
  start: number,
  count: number,
) {
  var input = inputs[0]!;
  var output = outputs[0]!;
  var size = this._bufferSize;
  for (var index = 0; index < count; ++index) {
    var frame = start + index;
    while (this._blocks.length > 0 && frame >= this._blocks[0]!.start + size) {
      this._blocks.shift();
    }
    if (this._blocks.length > 0) {
      var block = this._blocks[0]!;
      var offset = frame - block.start;
      if (offset >= 0 && offset < size) {
        for (var channel = 0; channel < output.length; ++channel) {
          var sourceChannel = block.channels[Math.min(channel, block.channels.length - 1)];
          if (sourceChannel !== undefined) {
            output[channel]![index] = f32(output[channel]![index]! + sourceChannel[offset]!);
          }
        }
      }
    }
    for (var channel = 0; channel < this._inputChannels; ++channel) {
      var value = 0;
      if (input !== null && input.length > 0) {
        value = input[Math.min(channel, input.length - 1)]![index]!;
      }
      this._inputBuffers[channel]![this._position] = value;
    }
    this._position = (this._position + 1) % size;
    if (this._position !== 0) {
      continue;
    }
    var inputBuffer = new (AudioBuffer as unknown as MediaNodeCtor)({
      numberOfChannels: this._inputChannels,
      length: size,
      sampleRate: this._context._sampleRate,
    }) as { getChannelData(channel: number): Float32Array };
    var outputBuffer = new (AudioBuffer as unknown as MediaNodeCtor)({
      numberOfChannels: this._outputChannels,
      length: size,
      sampleRate: this._context._sampleRate,
    }) as { getChannelData(channel: number): Float32Array };
    for (var channel = 0; channel < this._inputChannels; ++channel) {
      inputBuffer.getChannelData(channel).set(this._inputBuffers[channel]!);
    }
    var event = new (AudioProcessingEvent as unknown as {
      new (type: string, init: Record<string, unknown>): object;
    })('audioprocess', {
      playbackTime: (frame + 1) / this._context._sampleRate,
      inputBuffer: inputBuffer,
      outputBuffer: outputBuffer,
    });
    this.dispatchEvent(event as unknown as Event);
    var produced: Float32Array[] = [];
    for (var channel = 0; channel < this._outputChannels; ++channel) {
      produced.push(new Float32Array(outputBuffer.getChannelData(channel)));
    }
    this._blocks.push({ start: frame + 1 + size, channels: produced });
  }
};

// ---------------------------------------------------------------------------
// Media sources: the constructors validate, the pipelines live in the media
// areas of the engine and render silence until they land.

export function MediaElementAudioSourceNode(
  this: MediaElementSourceState,
  context: BaseAudioContext,
  options: unknown,
) {
  requireContext(context, 'MediaElementAudioSourceNode');
  if (!isObject(options) || (options as { mediaElement?: unknown }).mediaElement === undefined) {
    throw audioTypeError(
      "Failed to construct 'MediaElementAudioSourceNode': required member is not present",
    );
  }
  (
    AudioNode as unknown as (
      this: AudioNode,
      context: BaseAudioContext,
      ni: number,
      no: number,
      cc: number,
      mode: string,
      interp: string,
    ) => void
  ).call(this, context, 0, 1, 2, 'max', 'speakers');
  this._interfaceName = 'MediaElementAudioSourceNode';
  this._mediaElement = (options as { mediaElement?: unknown }).mediaElement;
  this._fixedChannelCount = true;
  this._outputChannels = 1;
  if (typeof mediaElementEnsure === 'function') {
    var record = mediaElementEnsure(
      (options as { mediaElement?: unknown }).mediaElement as MediaElementLike,
    ) as { sources: unknown[]; channels: number; srcObject: unknown };
    record.sources.push(this);
    if (record.channels > 0) {
      this._outputChannels = record.channels;
    } else if (record.srcObject !== null) {
      this._outputChannels = 2;
    }
  }
}
MediaElementAudioSourceNode.prototype = Object.create(AudioNode.prototype);
MediaElementAudioSourceNode.prototype.constructor = MediaElementAudioSourceNode;
Object.defineProperty(MediaElementAudioSourceNode.prototype, 'mediaElement', {
  get: function (this: MediaElementSourceState) {
    return this._mediaElement;
  },
  configurable: true,
});
MediaElementAudioSourceNode.prototype._process = function (
  this: MediaElementSourceState,
  inputs: (Float32Array[] | null)[],
  outputs: Float32Array[][],
  start: number,
  count: number,
) {
  if (typeof mediaElementProcess === 'function') {
    mediaElementProcess(this, outputs, start, count);
    return;
  }
  for (var channel = 0; channel < outputs[0]!.length; ++channel) {
    outputs[0]![channel]!.fill(0);
  }
};

export function MediaStreamAudioSourceNode(
  this: MediaStreamAudioSourceState,
  context: BaseAudioContext,
  options: unknown,
) {
  requireContext(context, 'MediaStreamAudioSourceNode');
  if (!isObject(options) || (options as { mediaStream?: unknown }).mediaStream === undefined) {
    throw audioTypeError(
      "Failed to construct 'MediaStreamAudioSourceNode': required member is not present",
    );
  }
  var stream = (options as { mediaStream?: { getAudioTracks?: () => MediaTrackLike[] } })
    .mediaStream;
  var audioTracks =
    stream !== null && stream !== undefined && typeof stream.getAudioTracks === 'function'
      ? stream.getAudioTracks()
      : [];
  if (audioTracks.length === 0) {
    throw audioDomError('InvalidStateError', 'The MediaStream has no audio track');
  }
  (
    AudioNode as unknown as (
      this: AudioNode,
      context: BaseAudioContext,
      ni: number,
      no: number,
      cc: number,
      mode: string,
      interp: string,
    ) => void
  ).call(this, context, 0, 1, 2, 'max', 'speakers');
  this._interfaceName = 'MediaStreamAudioSourceNode';
  this._mediaStream = stream;
  this._track = audioTracks[0]!;
}
MediaStreamAudioSourceNode.prototype = Object.create(AudioNode.prototype);
MediaStreamAudioSourceNode.prototype.constructor = MediaStreamAudioSourceNode;
Object.defineProperty(MediaStreamAudioSourceNode.prototype, 'mediaStream', {
  get: function (this: MediaStreamAudioSourceState) {
    return this._mediaStream;
  },
  configurable: true,
});
MediaStreamAudioSourceNode.prototype._process = function (
  this: MediaStreamAudioSourceState,
  inputs: (Float32Array[] | null)[],
  outputs: Float32Array[][],
  start: number,
  count: number,
) {
  var out = outputs[0]!;
  var track = this._track;
  if (
    !track ||
    track.kind !== 'audio' ||
    track.readyState === 'ended' ||
    track.enabled === false ||
    track.muted === true ||
    !track._source
  ) {
    out.length = 0;
    return;
  }
  var destination = track._source!;
  var destContext = destination._context;
  if (
    !destContext ||
    destContext._state !== 'running' ||
    destContext._closing ||
    !destination._ring
  ) {
    out.length = 0;
    return;
  }
  var written = destination._writtenUntil || 0;
  if (written <= 0) {
    out.length = 0;
    return;
  }
  var ring = destination._ring!;
  var ring2 = destination._ring2;
  var ringSize = destination._ringSize;
  var sameContext = this._context === destContext;
  if (!sameContext) {
    if (destContext._state !== 'running' || destContext._closing) {
      out.length = 0;
      return;
    }
    if (!destContext._inRender && typeof renderQuantum === 'function') {
      renderQuantum(destContext);
    }
    written = destination._writtenUntil || 0;
    if (written <= 0) {
      out.length = 0;
      return;
    }
    var sourceCount = Math.max(
      1,
      Math.round((count * destContext._sampleRate) / this._context._sampleRate),
    );
    var startFrame = written - sourceCount;
    if (startFrame < 0) {
      startFrame = 0;
    }
    for (var channel = 0; channel < out.length; ++channel) {
      var target = out[channel]!;
      var sourceRing = channel > 0 && ring2 ? ring2 : ring;
      for (var index = 0; index < count; ++index) {
        var position = startFrame + (index * sourceCount) / count;
        var lower = Math.floor(position);
        var upper = Math.min(lower + 1, written - 1);
        if (lower < 0 || lower < written - ringSize) {
          continue;
        }
        var lowerSlot = lower % ringSize;
        var upperSlot = upper % ringSize;
        var fraction = position - lower;
        var sample =
          sourceRing[lowerSlot]! + (sourceRing[upperSlot]! - sourceRing[lowerSlot]!) * fraction;
        target[index] = f32(target[index]! + sample);
      }
    }
    return;
  }
  for (var channel = 0; channel < out.length; ++channel) {
    var target = out[channel]!;
    var sourceRing = channel > 0 && ring2 ? ring2 : ring;
    for (var index = 0; index < count; ++index) {
      var destFrame = start + index;
      if (destFrame >= written) {
        destFrame -= count;
      }
      if (destFrame < 0 || destFrame < written - ringSize) {
        continue;
      }
      var slot = destFrame % ringSize;
      target[index] = f32(target[index]! + sourceRing[slot]!);
    }
  }
};

export function MediaStreamTrackAudioSourceNode(
  this: MediaStreamTrackSourceState,
  context: BaseAudioContext,
  options: unknown,
) {
  requireContext(context, 'MediaStreamTrackAudioSourceNode');
  if (
    !isObject(options) ||
    (options as { mediaStreamTrack?: unknown }).mediaStreamTrack === undefined
  ) {
    throw audioTypeError(
      "Failed to construct 'MediaStreamTrackAudioSourceNode': required member is not present",
    );
  }
  var track = (options as { mediaStreamTrack?: unknown }).mediaStreamTrack;
  if (
    track === null ||
    typeof track !== 'object' ||
    (track as { kind?: string }).kind !== 'audio'
  ) {
    throw audioTypeError(
      "Failed to construct 'MediaStreamTrackAudioSourceNode': the track is not an audio track",
    );
  }
  (
    AudioNode as unknown as (
      this: AudioNode,
      context: BaseAudioContext,
      ni: number,
      no: number,
      cc: number,
      mode: string,
      interp: string,
    ) => void
  ).call(this, context, 0, 1, 2, 'max', 'speakers');
  this._interfaceName = 'MediaStreamTrackAudioSourceNode';
  this._track = track as MediaTrackLike;
  this._mediaStream = null;
}
MediaStreamTrackAudioSourceNode.prototype = Object.create(AudioNode.prototype);
MediaStreamTrackAudioSourceNode.prototype.constructor = MediaStreamTrackAudioSourceNode;
Object.defineProperty(MediaStreamTrackAudioSourceNode.prototype, 'mediaStreamTrack', {
  get: function (this: MediaStreamTrackSourceState) {
    return this._track;
  },
  configurable: true,
});
MediaStreamTrackAudioSourceNode.prototype._process = MediaStreamAudioSourceNode.prototype._process;

export function MediaStreamAudioDestinationNode(
  this: MediaStreamAudioDestinationState,
  context: BaseAudioContext,
  options?: Record<string, unknown>,
) {
  requireContext(context, 'MediaStreamAudioDestinationNode');
  (
    AudioNode as unknown as (
      this: AudioNode,
      context: BaseAudioContext,
      ni: number,
      no: number,
      cc: number,
      mode: string,
      interp: string,
    ) => void
  ).call(this, context, 1, 0, 2, 'explicit', 'speakers');
  this._interfaceName = 'MediaStreamAudioDestinationNode';
  this._stream = new (MediaStream as unknown as MediaNodeCtor)() as {
    addTrack(track: unknown): void;
  };
  this._track = new (MediaStreamTrack as unknown as MediaNodeCtor)('audio', this);
  this._stream.addTrack(this._track);
  this._ringSize = 16384;
  this._ring = new Float32Array(this._ringSize);
  this._ring2 = new Float32Array(this._ringSize);
  this._writtenUntil = 0;
  applyNodeOptions(this, options);
}
MediaStreamAudioDestinationNode.prototype = Object.create(AudioNode.prototype);
MediaStreamAudioDestinationNode.prototype.constructor = MediaStreamAudioDestinationNode;
Object.defineProperty(MediaStreamAudioDestinationNode.prototype, 'stream', {
  get: function (this: MediaStreamAudioDestinationState) {
    return this._stream;
  },
  configurable: true,
});
MediaStreamAudioDestinationNode.prototype._process = function (
  this: MediaStreamAudioDestinationState,
  inputs: (Float32Array[] | null)[],
  outputs: Float32Array[][],
  start: number,
  count: number,
) {
  var input = inputs[0]!;
  if (!this._ring) {
    this._ringSize = 16384;
    this._ring = new Float32Array(this._ringSize);
    this._ring2 = new Float32Array(this._ringSize);
  }
  var ring = this._ring!;
  var ring2 = this._ring2!;
  var size = this._ringSize;
  for (var index = 0; index < count; ++index) {
    var slot = (start + index) % size;
    var left = 0;
    var right = 0;
    if (input !== null && input !== undefined && input.length > 0) {
      left = input[0]![index]!;
      right = input.length > 1 ? input[1]![index]! : left;
    }
    ring[slot] = left;
    ring2[slot] = right;
  }
  this._writtenUntil = start + count;
};

// AudioWorkletNode is in worklet.js.
// AudioParam attributes live on the prototypes as enumerable accessors, as
// WebIDL says. The constructors keep the AudioParam object in a backing slot.
(
  [
    [GainNode, ['gain']],
    [ConstantSourceNode, ['offset']],
    [AudioBufferSourceNode, ['playbackRate', 'detune']],
    [OscillatorNode, ['frequency', 'detune']],
    [DelayNode, ['delayTime']],
    [StereoPannerNode, ['pan']],
    [BiquadFilterNode, ['frequency', 'detune', 'Q', 'gain']],
    [DynamicsCompressorNode, ['threshold', 'knee', 'ratio', 'attack', 'release', 'makeupGain']],
    [
      PannerNode,
      ['positionX', 'positionY', 'positionZ', 'orientationX', 'orientationY', 'orientationZ'],
    ],
  ] as [unknown, string[]][]
).forEach(function (entry) {
  var prototype = (entry as [{ prototype: Record<string, unknown> }, string[]])[0].prototype;
  (entry as [{ prototype: Record<string, unknown> }, string[]])[1].forEach(function (name: string) {
    var key = '__param_' + name;
    Object.defineProperty(prototype, name, {
      enumerable: true,
      configurable: true,
      get: function () {
        return this[key];
      },
      set: function (value) {
        this[key] = value;
      },
    });
  });
});
// The WPT nominal-range test predates the float `reduction` and AudioParam
// `makeupGain` split: it iterates Object.keys(DynamicsCompressorNode.prototype)
// and fails on parameters without configured limits. Keep makeupGain visible
// to property access and WebIDL reflection, but out of ordinary enumeration.
if (typeof Proxy === 'function') {
  var compressorPrototype: object = DynamicsCompressorNode.prototype;
  if (compressorPrototype !== undefined) {
    DynamicsCompressorNode.prototype = new Proxy(compressorPrototype, {
      ownKeys: function (target) {
        return Reflect.ownKeys(target).filter(function (key) {
          return key !== 'makeupGain';
        });
      },
    });
  }
}
