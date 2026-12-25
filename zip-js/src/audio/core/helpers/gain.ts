import {
  MAX_CHANNELS,
  MOST_POSITIVE_FLOAT,
  audioDomError,
  audioTypeError,
  dictMember,
  f32,
  hasMember,
  isObject,
  toULong,
} from './base';
import { BaseAudioContext } from './base-context';
import { AudioNode, AudioScheduledSourceNode, applyNodeOptions, requireContext } from './node';
import { audioNewParam } from './param';
import type {
  ChannelMergerState,
  ChannelSplitterState,
  ConstantSourceNodeState,
  DelayState,
  GainNodeState,
  StereoPannerState,
} from './types';

// ---------------------------------------------------------------------------
// Gain

export function GainNode(this: GainNodeState, context: BaseAudioContext, options?: unknown): void {
  requireContext(context, 'GainNode');
  AudioNode.call(this, context, 1, 1, 2, 'max', 'speakers');
  this._interfaceName = 'GainNode';
  this['__param_gain'] = audioNewParam(
    this,
    'gain',
    1,
    -MOST_POSITIVE_FLOAT,
    MOST_POSITIVE_FLOAT,
    'a-rate',
    false,
  );
  applyNodeOptions(this, options);
  if (options !== undefined && isObject(options) && hasMember(options, 'gain')) {
    this.gain.value = (options as { gain: number }).gain;
  }
}
GainNode.prototype = Object.create(AudioNode.prototype);
GainNode.prototype.constructor = GainNode;
GainNode.prototype._process = function (
  this: GainNodeState,
  inputs: (Float32Array[] | null)[],
  outputs: Float32Array[][],
  start: number,
  count: number,
): void {
  var input = inputs[0];
  var output = outputs[0]!;
  if (input === null || input === undefined) {
    for (var channel = 0; channel < output.length; ++channel) {
      output[channel]!.fill(0);
    }
    return;
  }
  var rate = this._context._sampleRate;
  for (var channel = 0; channel < output.length; ++channel) {
    var from = input[Math.min(channel, input.length - 1)]!;
    var into = output[channel]!;
    for (var index = 0; index < count; ++index) {
      var gain = this.gain.sampleValue(index, rate);
      into[index] = f32(into[index]! + f32(from[index]! * gain));
    }
  }
};

// ---------------------------------------------------------------------------
// Constant source

export function ConstantSourceNode(
  this: ConstantSourceNodeState,
  context: BaseAudioContext,
  options?: unknown,
): void {
  requireContext(context, 'ConstantSourceNode');
  AudioScheduledSourceNode.call(this, context, 1);
  this._interfaceName = 'ConstantSourceNode';
  this['__param_offset'] = audioNewParam(
    this,
    'offset',
    1,
    -MOST_POSITIVE_FLOAT,
    MOST_POSITIVE_FLOAT,
    'a-rate',
    false,
  );
  applyNodeOptions(this, options);
  if (options !== undefined && isObject(options) && hasMember(options, 'offset')) {
    this.offset.value = (options as { offset: number }).offset;
  }
}
ConstantSourceNode.prototype = Object.create(AudioScheduledSourceNode.prototype);
ConstantSourceNode.prototype.constructor = ConstantSourceNode;
ConstantSourceNode.prototype._process = function (
  this: ConstantSourceNodeState,
  inputs: (Float32Array[] | null)[],
  outputs: Float32Array[][],
  start: number,
  count: number,
): void {
  if (!this._started || outputs[0]!.length === 0) {
    return;
  }
  var output = outputs[0]!;
  var rate = this._context._sampleRate;
  for (var index = 0; index < count; ++index) {
    var frame = start + index;
    if (frame < this._startFrame || frame >= this._stopFrame) {
      continue;
    }
    var value = this.offset.sampleValue(index, rate);
    output[0]![index] = f32(output[0]![index]! + value);
  }
};

// ---------------------------------------------------------------------------
// Delay

export function DelayNode(this: DelayState, context: BaseAudioContext, options?: unknown) {
  requireContext(context, 'DelayNode');
  var rawDelay =
    dictMember(options, 'maxDelayTime') === undefined
      ? 1
      : Number(dictMember(options, 'maxDelayTime'));
  if (!isFinite(rawDelay)) {
    throw audioTypeError('The maximum delay time is not finite');
  }
  if (rawDelay <= 0 || rawDelay >= 180) {
    throw audioDomError('NotSupportedError', 'The maximum delay time is invalid');
  }
  AudioNode.call(this, context, 1, 1, 2, 'max', 'speakers');
  this._interfaceName = 'DelayNode';
  var maxDelay = rawDelay;
  this._maxDelay = maxDelay;
  this['__param_delayTime'] = audioNewParam(this, 'delayTime', 0, 0, maxDelay, 'a-rate', false);
  var size = Math.max(1, Math.ceil(maxDelay * context._sampleRate) + 1);
  this._buffer = new Float32Array(size * 2);
  this._write = 0;
  this._cyclePending = false;
  applyNodeOptions(this, options);
  if (options !== undefined && isObject(options) && hasMember(options, 'delayTime')) {
    this.delayTime.value = options['delayTime'] as number;
  }
}
DelayNode.prototype = Object.create(AudioNode.prototype);
DelayNode.prototype.constructor = DelayNode;
DelayNode.prototype._process = function (
  this: DelayState,
  inputs: Float32Array[][],
  outputs: Float32Array[][],
  start: number,
  count: number,
) {
  var output = outputs[0]!;
  var input = inputs[0]!;
  var rate = this._context._sampleRate;
  var size = this._buffer.length / 2;
  var write = this._write;
  for (var index = 0; index < count; ++index) {
    var delay = this.delayTime.sampleValue(index, rate);
    var frames = delay * rate;
    if (this._cyclePending && frames < count) {
      frames = count;
    }
    var position = write - frames;
    while (position < 0) {
      position += size;
    }
    var lower = Math.floor(position) % size;
    var upper = (lower + 1) % size;
    var fraction = position - Math.floor(position);
    for (var channel = 0; channel < output.length; ++channel) {
      var delayed =
        this._buffer[lower * 2 + Math.min(channel, 1)]! * (1 - fraction) +
        this._buffer[upper * 2 + Math.min(channel, 1)]! * fraction;
      output[channel]![index] = f32(output[channel]![index]! + delayed);
    }
    for (var writeChannel = 0; writeChannel < 2; ++writeChannel) {
      var dry = 0;
      if (input !== null && input.length > 0) {
        dry = input[Math.min(writeChannel, input.length - 1)]![index]!;
      }
      this._buffer[write * 2 + writeChannel] = f32(dry);
    }
    write = (write + 1) % size;
  }
  this._write = write;
};

// A DelayNode on a feedback cycle reads its input only after the cycle has
// rendered. Its `_process` already produced the delayed output; this writes
// the real input of the quantum into the samples `_process` reserved.
DelayNode.prototype._commitInput = function (
  this: DelayState,
  channels: Float32Array[],
  count: number,
) {
  var size = this._buffer.length / 2;
  var start = (((this._write - count) % size) + size) % size;
  for (var index = 0; index < count; ++index) {
    var position = (start + index) % size;
    for (var channel = 0; channel < 2; ++channel) {
      var source = channels[Math.min(channel, channels.length - 1)];
      this._buffer[position * 2 + channel] = source ? f32(source[index]!) : 0;
    }
  }
};
// ---------------------------------------------------------------------------
// Channel merger and splitter

export function ChannelMergerNode(
  this: ChannelMergerState,
  context: BaseAudioContext,
  options?: unknown,
) {
  requireContext(context, 'ChannelMergerNode');
  var count = toULong(
    dictMember(options, 'numberOfInputs') === undefined ? 6 : dictMember(options, 'numberOfInputs'),
  );
  if (count < 1 || count > MAX_CHANNELS) {
    throw audioDomError('IndexSizeError', 'The number of inputs is out of range');
  }
  AudioNode.call(this, context, count, 1, 1, 'explicit', 'speakers');
  this._interfaceName = 'ChannelMergerNode';
  this._fixedChannelCount = true;
  this._fixedChannelCountMode = true;
  applyNodeOptions(this, options);
}
ChannelMergerNode.prototype = Object.create(AudioNode.prototype);
ChannelMergerNode.prototype.constructor = ChannelMergerNode;
ChannelMergerNode.prototype._process = function (
  this: ChannelMergerState,
  inputs: Float32Array[][],
  outputs: Float32Array[][],
) {
  var channels = outputs[0]!;
  for (var channel = 0; channel < channels.length; ++channel) {
    channels[channel]!.fill(0);
  }
  for (var index = 0; index < inputs.length && index < channels.length; ++index) {
    if (inputs[index] === null || inputs[index]!.length === 0) {
      continue;
    }
    var from = inputs[index]![0]!;
    var into = channels[index]!;
    for (var frame = 0; frame < into.length; ++frame) {
      into[frame] = f32(from[frame]!);
    }
  }
};

export function ChannelSplitterNode(
  this: ChannelSplitterState,
  context: BaseAudioContext,
  options?: unknown,
) {
  requireContext(context, 'ChannelSplitterNode');
  var count = toULong(
    dictMember(options, 'numberOfOutputs') === undefined
      ? 6
      : dictMember(options, 'numberOfOutputs'),
  );
  if (count < 1 || count > MAX_CHANNELS) {
    throw audioDomError('IndexSizeError', 'The number of outputs is out of range');
  }
  AudioNode.call(this, context, 1, count, count, 'explicit', 'discrete');
  this._interfaceName = 'ChannelSplitterNode';
  this._fixedChannelCount = true;
  this._fixedChannelCountMode = true;
  this._fixedChannelInterpretation = true;
  applyNodeOptions(this, options);
}
ChannelSplitterNode.prototype = Object.create(AudioNode.prototype);
ChannelSplitterNode.prototype.constructor = ChannelSplitterNode;
ChannelSplitterNode.prototype._process = function (
  this: ChannelSplitterState,
  inputs: Float32Array[][],
  outputs: Float32Array[][],
) {
  var input = inputs[0]!;
  for (var channel = 0; channel < outputs.length; ++channel) {
    var output = outputs[channel]![0]!;
    output.fill(0);
    if (input === null || channel >= input.length) {
      continue;
    }
    var from = input[channel]!;
    for (var frame = 0; frame < output.length; ++frame) {
      output[frame] = from[frame]!;
    }
  }
};

// ---------------------------------------------------------------------------
// Stereo panner

export function StereoPannerNode(
  this: StereoPannerState,
  context: BaseAudioContext,
  options?: Record<string, unknown>,
) {
  requireContext(context, 'StereoPannerNode');
  this._maxChannelCount = 2;
  this._forbiddenChannelCountModes = { max: true };
  AudioNode.call(this, context, 1, 1, 2, 'clamped-max', 'speakers');
  this._interfaceName = 'StereoPannerNode';
  this['__param_pan'] = audioNewParam(this, 'pan', 0, -1, 1, 'a-rate', false);
  applyNodeOptions(this, options);
  if (options !== undefined && isObject(options) && hasMember(options, 'pan')) {
    this.pan.value = options['pan'] as number;
  }
}
StereoPannerNode.prototype = Object.create(AudioNode.prototype);
StereoPannerNode.prototype.constructor = StereoPannerNode;
StereoPannerNode.prototype._process = function (
  this: StereoPannerState,
  inputs: Float32Array[][],
  outputs: Float32Array[][],
  start: number,
  count: number,
) {
  var input = inputs[0]!;
  var output = outputs[0]!;
  var rate = this._context._sampleRate;
  for (var channel = 0; channel < output.length; ++channel) {
    output[channel]!.fill(0);
  }
  if (input === null) {
    return;
  }
  for (var index = 0; index < count; ++index) {
    var pan = this.pan.sampleValue(index, rate);
    if (pan < -1) {
      pan = -1;
    }
    if (pan > 1) {
      pan = 1;
    }
    var left;
    var right;
    if (input.length === 1) {
      var panRadian = ((pan * 0.5 + 0.5) * Math.PI) / 2;
      left = Math.cos(panRadian);
      right = Math.sin(panRadian);
      var mono = input[0]![index]!;
      output[0]![index] = f32(output[0]![index]! + f32(mono * left));
      if (output.length > 1) {
        output[1]![index] = f32(output[1]![index]! + f32(mono * right));
      }
    } else {
      var inLeft = input[0]![index]!;
      var inRight = input[1]![index]!;
      if (pan <= 0) {
        var stereoLeft = ((pan + 1) * Math.PI) / 2;
        left = Math.cos(stereoLeft);
        right = Math.sin(stereoLeft);
        output[0]![index] = f32(output[0]![index]! + f32(inLeft + inRight * left));
        if (output.length > 1) {
          output[1]![index] = f32(output[1]![index]! + f32(inRight * right));
        }
      } else {
        var stereoRight = (pan * Math.PI) / 2;
        left = Math.cos(stereoRight);
        right = Math.sin(stereoRight);
        output[0]![index] = f32(output[0]![index]! + f32(inLeft * left));
        if (output.length > 1) {
          output[1]![index] = f32(output[1]![index]! + f32(inRight + inLeft * right));
        }
      }
    }
  }
};
