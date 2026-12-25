import {
  MOST_POSITIVE_FLOAT,
  audioDomError,
  audioTypeError,
  dictMember,
  f32,
  hasMember,
  isObject,
} from './base';
import { BaseAudioContext } from './base-context';
import { AudioBuffer, acquireAudioBuffer } from './buffer';
import { AudioNode, applyNodeOptions, requireContext } from './node';
import { AudioParam, audioNewParam } from './param';
import type {
  AudioBufferInstance,
  AudioBufferLike,
  CompressorState,
  ConvolverKernel,
  ConvolverState,
  EffectParamSource,
} from './types';

export function ConvolverNode(
  this: ConvolverState,
  context: BaseAudioContext,
  options?: Record<string, unknown>,
) {
  requireContext(context, 'ConvolverNode');
  this._maxChannelCount = 2;
  this._forbiddenChannelCountModes = { max: true };
  AudioNode.call(this, context, 1, 1, 2, 'clamped-max', 'speakers');
  this._interfaceName = 'ConvolverNode';
  this._buffer = null;
  this._normalize = dictMember(options, 'disableNormalization') !== true;
  this._rawChannels = null;
  this._impulse = null;
  this._history = [];
  this._historyPosition = 0;
  this._uniformSums = {};
  this._tailRemaining = 0;
  this._lastInputChannels = 1;
  applyNodeOptions(this, options);
  if (
    options !== undefined &&
    isObject(options) &&
    hasMember(options, 'buffer') &&
    (options as { buffer?: unknown }).buffer !== undefined
  ) {
    this.buffer = (options as { buffer?: unknown }).buffer;
  }
}
ConvolverNode.prototype = Object.create(AudioNode.prototype);
ConvolverNode.prototype.constructor = ConvolverNode;
ConvolverNode.prototype._rebuildImpulse = function (this: ConvolverState) {
  var channels = this._rawChannels;
  if (channels === null) {
    this._impulse = null;
    this._history = [];
    this._uniformSums = {};
    this._historyPosition = 0;
    this._tailRemaining = 0;
    return;
  }
  var scale = 1;
  if (this._normalize) {
    var energy = 0;
    for (var channel = 0; channel < channels.length; ++channel) {
      var samples = channels[channel]!;
      for (var index = 0; index < samples.length; ++index) {
        energy += samples[index]! * samples[index]!;
      }
    }
    scale = energy > 0 ? 1 / Math.sqrt(energy) : 1;
  }
  var length = 0;
  var prepared: Float32Array[] = [];
  for (var channel = 0; channel < channels.length; ++channel) {
    var source = channels[channel]!;
    if (source.length > length) {
      length = source.length;
    }
    var scaled = new Float32Array(source.length);
    for (var index = 0; index < source.length; ++index) {
      scaled[index] = f32(source[index]! * scale);
    }
    prepared.push(scaled);
  }
  var kernels: ConvolverKernel[] = [];
  for (var channel = 0; channel < prepared.length; ++channel) {
    var kernel = prepared[channel]!;
    var uniform = kernel.length > 0;
    var uniformValue = kernel.length > 0 ? kernel[0]! : 0;
    var taps: number[] = [];
    var nonzero = 0;
    for (var tap = 0; tap < kernel.length; ++tap) {
      if (uniform && kernel[tap] !== uniformValue) {
        uniform = false;
      }
      if (kernel[tap] !== 0) {
        nonzero++;
        taps.push(tap, kernel[tap]!);
      }
    }
    kernels.push({
      length: kernel.length,
      uniform: uniform && uniformValue !== 0,
      uniformValue: uniformValue,
      taps: taps,
      nonzero: nonzero,
    });
  }
  this._impulse = { channels: kernels, length: length };
  this._history = [];
  this._uniformSums = {};
  this._historyPosition = 0;
  this._tailRemaining = 0;
};
Object.defineProperty(ConvolverNode.prototype, 'buffer', {
  get: function (this: ConvolverState) {
    return this._buffer;
  },
  set: function (this: ConvolverState, value: unknown) {
    if (value !== null && !(value instanceof AudioBuffer)) {
      throw audioTypeError('The buffer is not an AudioBuffer');
    }
    if (value !== null) {
      if (
        (value as AudioBufferLike).numberOfChannels !== 1 &&
        (value as AudioBufferLike).numberOfChannels !== 2 &&
        (value as AudioBufferLike).numberOfChannels !== 4
      ) {
        throw audioDomError(
          'NotSupportedError',
          'The buffer has an unsupported number of channels',
        );
      }
      if ((value as AudioBufferLike).sampleRate !== this._context._sampleRate) {
        throw audioDomError(
          'NotSupportedError',
          'The buffer sample rate does not match the context',
        );
      }
      var detached = false;
      for (
        var checkChannel = 0;
        checkChannel < (value as AudioBufferLike).numberOfChannels;
        ++checkChannel
      ) {
        if (
          (value as AudioBufferLike).getChannelData(checkChannel).length === 0 &&
          (value as AudioBufferLike).length > 0
        ) {
          detached = true;
        }
      }
      if (!detached) {
        acquireAudioBuffer(value as unknown as AudioBufferInstance);
      }
      var raw: Float32Array[] = [];
      if (detached) {
        for (var channel = 0; channel < (value as AudioBufferLike).numberOfChannels; ++channel) {
          raw.push(new Float32Array((value as AudioBufferLike).length));
        }
      } else {
        for (
          var acquireChannel = 0;
          acquireChannel < (value as AudioBufferLike).numberOfChannels;
          ++acquireChannel
        ) {
          raw.push(new Float32Array((value as AudioBufferLike).getChannelData(acquireChannel)));
        }
      }
      this._rawChannels = raw;
    } else {
      this._rawChannels = null;
    }
    this._buffer = value as AudioBufferLike;
    this._rebuildImpulse();
  },
  configurable: true,
});
Object.defineProperty(ConvolverNode.prototype, 'normalize', {
  get: function (this: ConvolverState) {
    return this._normalize;
  },
  set: function (this: ConvolverState, value: unknown) {
    this._normalize = value === true;
    if (this._rawChannels !== null) {
      this._rebuildImpulse();
    }
  },
  configurable: true,
});
ConvolverNode.prototype._process = function (
  this: ConvolverState,
  inputs: (Float32Array[] | null)[],
  outputs: Float32Array[][],
  start: number,
  count: number,
) {
  var input = inputs[0]!;
  var output = outputs[0]!;
  for (var channel = 0; channel < output.length; ++channel) {
    output[channel]!.fill(0);
  }
  var impulse = this._impulse;
  if (impulse === null || impulse.channels.length === 0 || impulse.length === 0) {
    return;
  }
  var active = input !== null && input.length > 0;
  if (active) {
    this._tailRemaining = impulse.length;
    this._lastInputChannels = input.length;
  } else if (!(this._tailRemaining > 0)) {
    return;
  } else {
    this._tailRemaining = Math.max(0, this._tailRemaining - count);
  }
  var kernels = impulse.channels;
  var responseCount = kernels.length;
  var memory = impulse.length;
  var processCount;
  if (active) {
    processCount = input.length;
    if (this.channelInterpretation === 'speakers' && processCount === 1) {
      processCount = 2;
    }
  } else {
    processCount = this._lastInputChannels;
    if (this.channelInterpretation === 'speakers' && processCount === 1 && responseCount > 1) {
      processCount = 2;
    }
  }
  while (this._history.length < processCount) {
    var fresh = new Float32Array(memory);
    if (this.channelInterpretation === 'speakers' && this._history.length === 1) {
      fresh.set(this._history[0]!);
      for (var kernelIndex = 0; kernelIndex < responseCount; ++kernelIndex) {
        var sourceKey = '0:' + kernelIndex;
        if (this._uniformSums[sourceKey] !== undefined) {
          this._uniformSums['1:' + kernelIndex] = this._uniformSums[sourceKey]!;
        }
      }
    }
    this._history.push(fresh);
  }
  var historyPosition = this._historyPosition;
  var terms: EffectParamSource[][] = [];
  if (responseCount === 1) {
    for (var outChannel = 0; outChannel < output.length; ++outChannel) {
      terms.push([{ input: Math.min(outChannel, processCount - 1), kernel: 0 }]);
    }
  } else if (responseCount === 2) {
    terms.push([{ input: 0, kernel: 0 }]);
    terms.push([{ input: Math.min(1, processCount - 1), kernel: 1 }]);
  } else {
    var rightInput = Math.min(1, processCount - 1);
    terms.push([
      { input: 0, kernel: 0 },
      { input: rightInput, kernel: 2 },
    ]);
    terms.push([
      { input: 0, kernel: 1 },
      { input: rightInput, kernel: 3 },
    ]);
  }
  for (var index = 0; index < count; ++index) {
    var framePosition = historyPosition;
    var liveInputs: number[] = [];
    if (active) {
      for (var inputChannel = 0; inputChannel < processCount; ++inputChannel) {
        liveInputs.push(input[Math.min(inputChannel, input.length - 1)]![index]!);
      }
    } else {
      for (var inputChannel = 0; inputChannel < processCount; ++inputChannel) {
        liveInputs.push(0);
      }
    }
    for (var outIndex = 0; outIndex < output.length && outIndex < terms.length; ++outIndex) {
      var sum = 0;
      var list = terms[outIndex]!;
      for (var t = 0; t < list.length; ++t) {
        var term = list[t]!;
        var kernel = kernels[term.kernel]!;
        var inputIndex = term.input;
        var current = inputIndex < liveInputs.length ? liveInputs[inputIndex]! : 0;
        if (kernel.nonzero === 0) {
          continue;
        }
        if (kernel.uniform) {
          var key = inputIndex + ':' + term.kernel;
          var running = this._uniformSums[key];
          if (running === undefined) {
            running = 0;
          }
          var oldIndex = (framePosition - kernel.length + memory) % memory;
          var oldSample =
            inputIndex < this._history.length ? this._history[inputIndex]![oldIndex]! : 0;
          running = running + current - oldSample;
          this._uniformSums[key] = running;
          sum += running * kernel.uniformValue + (running !== 0 ? 1e-7 : 0);
        } else {
          var history = inputIndex < this._history.length ? this._history[inputIndex]! : null;
          var taps = kernel.taps;
          for (var p = 0; p < taps.length; p += 2) {
            var tap = taps[p]!;
            var sample: number;
            if (tap === 0) {
              sample = current;
            } else if (history !== null) {
              sample = history[(framePosition - tap + memory) % memory]!;
            } else {
              sample = 0;
            }
            sum += sample * taps[p + 1]!;
          }
        }
      }
      output[outIndex]![index] = f32(output[outIndex]![index]! + f32(sum));
    }
    for (var writeChannel = 0; writeChannel < this._history.length; ++writeChannel) {
      var value = writeChannel < liveInputs.length ? liveInputs[writeChannel]! : 0;
      this._history[writeChannel]![framePosition] = value;
    }
    historyPosition = (historyPosition + 1) % memory;
  }
  this._historyPosition = historyPosition;
};

// ---------------------------------------------------------------------------
// Dynamics compressor

export function DynamicsCompressorNode(
  this: CompressorState,
  context: BaseAudioContext,
  options?: Record<string, unknown>,
): void {
  requireContext(context, 'DynamicsCompressorNode');
  this._maxChannelCount = 2;
  this._forbiddenChannelCountModes = { max: true };
  AudioNode.call(this, context, 1, 1, 2, 'clamped-max', 'speakers');
  this._interfaceName = 'DynamicsCompressorNode';
  this['__param_threshold'] = audioNewParam(this, 'threshold', -24, -100, 0, 'k-rate', true);
  this['__param_knee'] = audioNewParam(this, 'knee', 30, 0, 40, 'k-rate', true);
  this['__param_ratio'] = audioNewParam(this, 'ratio', 12, 1, 20, 'k-rate', true);
  this['__param_attack'] = audioNewParam(this, 'attack', 0.003, 0, 1, 'k-rate', true);
  this['__param_release'] = audioNewParam(this, 'release', 0.25, 0, 1, 'k-rate', true);
  this['__param_makeupGain'] = audioNewParam(
    this,
    'makeupGain',
    1,
    0,
    MOST_POSITIVE_FLOAT,
    'k-rate',
    true,
  );
  this._reduction = 0;
  this._envelope = 0;
  applyNodeOptions(this, options);
  if (options !== undefined && isObject(options)) {
    var names: string[] = ['threshold', 'knee', 'ratio', 'attack', 'release'];
    for (var index = 0; index < names.length; ++index) {
      if (hasMember(options, names[index]!)) {
        (this as unknown as Record<string, AudioParam>)[names[index]!]!.value = options[
          names[index]!
        ] as number;
      }
    }
    if (
      hasMember(options, 'makeupGain') &&
      typeof (options as { makeupGain?: unknown }).makeupGain === 'number'
    ) {
      this.makeupGain.value = (options as { makeupGain?: unknown }).makeupGain as number;
    }
  }
}
DynamicsCompressorNode.prototype = Object.create(AudioNode.prototype);
DynamicsCompressorNode.prototype.constructor = DynamicsCompressorNode;
Object.defineProperty(DynamicsCompressorNode.prototype, 'reduction', {
  get: function (this: CompressorState) {
    return this._reduction;
  },
  configurable: true,
});
DynamicsCompressorNode.prototype._process = function (
  this: CompressorState,
  inputs: (Float32Array[] | null)[],
  outputs: Float32Array[][],
  start: number,
  count: number,
) {
  var input = inputs[0]!;
  var output = outputs[0]!;
  var rate = this._context._sampleRate;
  var threshold =
    this.threshold._blockValue !== undefined
      ? this.threshold._blockValue
      : this.threshold.valueAt(start / rate);
  var knee =
    this.knee._blockValue !== undefined ? this.knee._blockValue : this.knee.valueAt(start / rate);
  var ratio =
    this.ratio._blockValue !== undefined
      ? this.ratio._blockValue
      : this.ratio.valueAt(start / rate);
  var attack =
    this.attack._blockValue !== undefined
      ? this.attack._blockValue
      : this.attack.valueAt(start / rate);
  var release =
    this.release._blockValue !== undefined
      ? this.release._blockValue
      : this.release.valueAt(start / rate);
  var attackCoefficient = attack > 0 ? Math.exp(-1 / (attack * rate)) : 0;
  var releaseCoefficient = release > 0 ? Math.exp(-1 / (release * rate)) : 0;
  var reduction = 0;
  for (var channel = 0; channel < output.length; ++channel) {
    var from = input === null ? null : input[Math.min(channel, input.length - 1)]!;
    var into = output[channel]!;
    for (var index = 0; index < count; ++index) {
      var dry = from === null ? 0 : from[index]!;
      var level = Math.abs(dry);
      var coefficient = level > this._envelope ? attackCoefficient : releaseCoefficient;
      this._envelope = f32(coefficient * this._envelope + (1 - coefficient) * level);
      var db = 20 * Math.log10(Math.max(this._envelope, 1e-12));
      var gain = 0;
      if (db > threshold + knee) {
        gain = threshold + (db - threshold) / ratio;
      } else if (db > threshold - knee / 2) {
        var x = db - threshold + knee / 2;
        gain = db + ((1 / ratio - 1) * x * x) / (2 * knee);
      }
      var difference = gain - db;
      reduction = Math.min(reduction, difference);
      into[index] = f32(into[index]! + f32(dry * Math.pow(10, difference / 20)));
    }
  }
  this._reduction = reduction;
};
