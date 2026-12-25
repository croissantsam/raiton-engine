import {
  MAX_CHANNELS,
  MAX_SAMPLE_RATE,
  MIN_SAMPLE_RATE,
  audioDomError,
  audioTypeError,
  dictMember,
  f32,
  hasMember,
  isObject,
  isSharedBufferView,
  toULong,
} from './base';
import type { AudioBufferInstance } from './types';

export function AudioBuffer(this: AudioBufferInstance, options: unknown) {
  if (!isObject(options)) {
    throw audioTypeError(
      "Failed to construct 'AudioBuffer': the provided value is not of type 'AudioBufferOptions'",
    );
  }
  if (!hasMember(options, 'length') || !hasMember(options, 'sampleRate')) {
    throw audioTypeError(
      "Failed to construct 'AudioBuffer': required member 'length' is not present",
    );
  }
  var channels = toULong(
    dictMember(options, 'numberOfChannels') === undefined
      ? 1
      : dictMember(options, 'numberOfChannels'),
  );
  var length = toULong((options as { length?: unknown }).length);
  var rate = Number((options as { sampleRate?: unknown }).sampleRate);
  if (
    channels < 1 ||
    channels > MAX_CHANNELS ||
    length < 1 ||
    !(rate >= MIN_SAMPLE_RATE && rate <= MAX_SAMPLE_RATE)
  ) {
    throw audioDomError('NotSupportedError', 'The buffer is not supported');
  }
  var data: Float32Array[] = [];
  for (var index = 0; index < channels; ++index) {
    data.push(new Float32Array(length));
  }
  this._channels = data;
  this._length = length;
  this._sampleRate = rate;
}

Object.defineProperty(AudioBuffer.prototype, 'numberOfChannels', {
  get: function (this: AudioBufferInstance) {
    return this._channels.length;
  },
  configurable: true,
});
Object.defineProperty(AudioBuffer.prototype, 'length', {
  get: function (this: AudioBufferInstance) {
    return this._length;
  },
  configurable: true,
});
Object.defineProperty(AudioBuffer.prototype, 'sampleRate', {
  get: function (this: AudioBufferInstance) {
    return this._sampleRate;
  },
  configurable: true,
});
Object.defineProperty(AudioBuffer.prototype, 'duration', {
  get: function (this: AudioBufferInstance) {
    return this._length / this._sampleRate;
  },
  configurable: true,
});
Object.defineProperty(AudioBuffer.prototype, 'getChannelData', {
  value: function getChannelData(this: AudioBufferInstance, channel: unknown) {
    var index = toULong(channel);
    if (index >= this._channels.length) {
      throw audioDomError('IndexSizeError', 'The channel index is out of range');
    }
    return this._channels[index]!;
  },
  writable: true,
  configurable: true,
});
Object.defineProperty(AudioBuffer.prototype, 'copyFromChannel', {
  value: function copyFromChannel(
    this: AudioBufferInstance,
    destination: unknown,
    channelNumber: unknown,
    bufferOffset: unknown,
  ) {
    var source = this._channels[toULong(channelNumber)];
    if (source === undefined) {
      throw audioDomError('IndexSizeError', 'The channel index is out of range');
    }
    if (!(destination instanceof Float32Array) || isSharedBufferView(destination)) {
      throw audioTypeError('The destination is not a Float32Array');
    }
    var offset = bufferOffset === undefined ? 0 : toULong(bufferOffset);
    var count = Math.min(destination.length, source.length - offset);
    if (count < 0) {
      count = 0;
    }
    for (var index = 0; index < count; ++index) {
      destination[index] = source[offset + index]!;
    }
  },
  writable: true,
  configurable: true,
});
Object.defineProperty(AudioBuffer.prototype, 'copyToChannel', {
  value: function copyToChannel(
    this: AudioBufferInstance,
    source: unknown,
    channelNumber: unknown,
    bufferOffset: unknown,
  ) {
    var target = this._channels[toULong(channelNumber)];
    if (target === undefined) {
      throw audioDomError('IndexSizeError', 'The channel index is out of range');
    }
    if (!(source instanceof Float32Array) || isSharedBufferView(source)) {
      throw audioTypeError('The source is not a Float32Array');
    }
    var offset = bufferOffset === undefined ? 0 : toULong(bufferOffset);
    var count = Math.min(source.length, target.length - offset);
    if (count < 0) {
      count = 0;
    }
    for (var index = 0; index < count; ++index) {
      target[offset + index] = source[index]!;
    }
  },
  writable: true,
  configurable: true,
});
Object.defineProperty(AudioBuffer.prototype, Symbol.toStringTag, {
  value: 'AudioBuffer',
  configurable: true,
});

// Acquires the content of a buffer for a source or a convolver: the channel
// data is copied so a later write through an old channel view does not change
// the audio the node renders.
export function acquireAudioBuffer(buffer: AudioBufferInstance | null | undefined): void {
  if (buffer === null || buffer === undefined) {
    return;
  }
  var copies: Float32Array[] = [];
  for (var index = 0; index < buffer._channels.length; ++index) {
    var original = buffer._channels[index]!;
    if (original.length === 0 && buffer._length > 0) {
      copies.push(new Float32Array(buffer._length));
    } else {
      copies.push(new Float32Array(original));
    }
  }
  buffer._channels = copies;
}

// The channel mixing rules of the specification, in place.
export function computeNumberOfChannels(
  connections: number[],
  channelCount: number,
  mode: string,
): number {
  if (mode === 'explicit') {
    return channelCount;
  }
  var computed = 1;
  for (var index = 0; index < connections.length; ++index) {
    computed = Math.max(computed, connections[index]!!);
  }
  if (mode === 'clamped-max') {
    computed = Math.min(computed, channelCount);
  }
  return computed;
}

export function discreteSum(input: AudioBufferInstance, output: AudioBufferInstance): void {
  var count = Math.min(input.numberOfChannels, output.numberOfChannels);
  for (var channel = 0; channel < count; ++channel) {
    var from = input.getChannelData(channel);
    var into = output.getChannelData(channel);
    for (var index = 0; index < into.length; ++index) {
      into[index] = f32(into[index]! + from[index]!);
    }
  }
}

export function speakersSum(input: AudioBufferInstance, output: AudioBufferInstance): void {
  var inCount = input.numberOfChannels;
  var outCount = output.numberOfChannels;
  var length = output.length;
  var index;
  if (inCount === outCount) {
    for (var channel = 0; channel < outCount; ++channel) {
      var from = input.getChannelData(channel);
      var into = output.getChannelData(channel);
      for (index = 0; index < length; ++index) {
        into[index] = f32(into[index]! + from[index]!);
      }
    }
    return;
  }
  if (inCount < outCount) {
    // Up-mixing.
    if (inCount === 1 && (outCount === 2 || outCount === 4)) {
      var mono = input.getChannelData(0);
      var left = output.getChannelData(0);
      var right = output.getChannelData(1);
      for (index = 0; index < length; ++index) {
        left[index] = f32(left[index]! + mono[index]!);
        right[index] = f32(right[index]! + mono[index]!);
      }
      return;
    }
    if (inCount === 1 && outCount === 6) {
      var center = input.getChannelData(0);
      var middle = output.getChannelData(2);
      for (index = 0; index < length; ++index) {
        middle[index] = f32(middle[index]! + center[index]!);
      }
      return;
    }
    if (inCount === 2 && (outCount === 4 || outCount === 6)) {
      var inLeft = input.getChannelData(0);
      var inRight = input.getChannelData(1);
      var outLeft = output.getChannelData(0);
      var outRight = output.getChannelData(1);
      for (index = 0; index < length; ++index) {
        outLeft[index] = f32(outLeft[index]! + inLeft[index]!);
        outRight[index] = f32(outRight[index]! + inRight[index]!);
      }
      return;
    }
    if (inCount === 4 && outCount === 6) {
      var quad0 = input.getChannelData(0);
      var quad1 = input.getChannelData(1);
      var quad2 = input.getChannelData(2);
      var quad3 = input.getChannelData(3);
      var six0 = output.getChannelData(0);
      var six1 = output.getChannelData(1);
      var six4 = output.getChannelData(4);
      var six5 = output.getChannelData(5);
      for (index = 0; index < length; ++index) {
        six0[index] = f32(six0[index]! + quad0[index]!);
        six1[index] = f32(six1[index]! + quad1[index]!);
        six4[index] = f32(six4[index]! + quad2[index]!);
        six5[index] = f32(six5[index]! + quad3[index]!);
      }
      return;
    }
    discreteSum(input, output);
    return;
  }
  // Down-mixing.
  if (inCount === 2 && outCount === 1) {
    var pair0 = input.getChannelData(0);
    var pair1 = input.getChannelData(1);
    var monoOut = output.getChannelData(0);
    for (index = 0; index < length; ++index) {
      monoOut[index] = f32(monoOut[index]! + 0.5 * (pair0[index]! + pair1[index]!));
    }
    return;
  }
  if (inCount === 4 && outCount === 1) {
    var four0 = input.getChannelData(0);
    var four1 = input.getChannelData(1);
    var four2 = input.getChannelData(2);
    var four3 = input.getChannelData(3);
    var fourOut = output.getChannelData(0);
    for (index = 0; index < length; ++index) {
      fourOut[index] = f32(
        fourOut[index]! + 0.25 * (four0[index]! + four1[index]! + four2[index]! + four3[index]!),
      );
    }
    return;
  }
  if (inCount === 6 && outCount === 1) {
    var sixIn0 = input.getChannelData(0);
    var sixIn1 = input.getChannelData(1);
    var sixIn2 = input.getChannelData(2);
    var sixIn4 = input.getChannelData(4);
    var sixIn5 = input.getChannelData(5);
    var sixOut = output.getChannelData(0);
    var scale = Math.sqrt(0.5);
    for (index = 0; index < length; ++index) {
      sixOut[index] = f32(
        sixOut[index]! +
          scale * (sixIn0[index]! + sixIn1[index]!) +
          sixIn2[index]! +
          0.5 * (sixIn4[index]! + sixIn5[index]!),
      );
    }
    return;
  }
  if (inCount === 4 && outCount === 2) {
    var quadTo2L = input.getChannelData(0);
    var quadTo2R = input.getChannelData(1);
    var quadTo2SL = input.getChannelData(2);
    var quadTo2SR = input.getChannelData(3);
    var quadOutL = output.getChannelData(0);
    var quadOutR = output.getChannelData(1);
    for (index = 0; index < length; ++index) {
      quadOutL[index] = f32(quadOutL[index]! + 0.5 * (quadTo2L[index]! + quadTo2SL[index]!));
      quadOutR[index] = f32(quadOutR[index]! + 0.5 * (quadTo2R[index]! + quadTo2SR[index]!));
    }
    return;
  }
  if (inCount === 6 && outCount === 2) {
    var surround0 = input.getChannelData(0);
    var surround1 = input.getChannelData(1);
    var surround2 = input.getChannelData(2);
    var surround4 = input.getChannelData(4);
    var surround5 = input.getChannelData(5);
    var surroundL = output.getChannelData(0);
    var surroundR = output.getChannelData(1);
    var surroundScale = Math.sqrt(0.5);
    for (index = 0; index < length; ++index) {
      surroundL[index] = f32(
        surroundL[index]! +
          surround0[index]! +
          surroundScale * (surround2[index]! + surround4[index]!),
      );
      surroundR[index] = f32(
        surroundR[index]! +
          surround1[index]! +
          surroundScale * (surround2[index]! + surround5[index]!),
      );
    }
    return;
  }
  if (inCount === 6 && outCount === 4) {
    var surroundQuad0 = input.getChannelData(0);
    var surroundQuad1 = input.getChannelData(1);
    var surroundQuad2 = input.getChannelData(2);
    var surroundQuad4 = input.getChannelData(4);
    var surroundQuad5 = input.getChannelData(5);
    var surroundOut0 = output.getChannelData(0);
    var surroundOut1 = output.getChannelData(1);
    var surroundOut2 = output.getChannelData(2);
    var surroundOut3 = output.getChannelData(3);
    var quadScale = Math.sqrt(0.5);
    for (index = 0; index < length; ++index) {
      surroundOut0[index] = f32(
        surroundOut0[index]! + surroundQuad0[index]! + quadScale * surroundQuad2[index]!,
      );
      surroundOut1[index] = f32(
        surroundOut1[index]! + surroundQuad1[index]! + quadScale * surroundQuad2[index]!,
      );
      surroundOut2[index] = f32(surroundOut2[index]! + surroundQuad4[index]!);
      surroundOut3[index] = f32(surroundOut3[index]! + surroundQuad5[index]!);
    }
    return;
  }
  discreteSum(input, output);
}

// Sums one rendered input into an output of the node's computed channel
// count, honouring the node's interpretation.
export function mixInto(
  input: AudioBufferInstance,
  output: AudioBufferInstance,
  interpretation: string,
): void {
  if (input.numberOfChannels === output.numberOfChannels) {
    if (interpretation === 'discrete') {
      discreteSum(input, output);
    } else {
      speakersSum(input, output);
    }
    return;
  }
  if (interpretation === 'discrete') {
    discreteSum(input, output);
  } else {
    speakersSum(input, output);
  }
}
