import {
  MAX_CHANNELS,
  __audioInternal,
  audioDomError,
  audioRangeError,
  audioTypeError,
  hasMember,
  installEventHandlerAttribute,
  isObject,
  toFiniteNumber,
  toULong,
} from './base';
import { BaseAudioContext } from './base-context';
import { AudioParam } from './param';
import type { AudioDestinationNodeState, AudioNodeConnection, AudioNodeOptions } from './types';

export interface AudioNode {
  _context: BaseAudioContext;
  _inputs: AudioNodeConnection[][];
  _numberOfInputs: number;
  _numberOfOutputs: number;
  _params: AudioParam[];
  _outputs: AudioNodeConnection[][];
  _rendered: unknown[];
  _channelCount: number;
  _channelCountMode: string;
  _channelInterpretation: string;
  channelCount: number;
  channelCountMode: string;
  channelInterpretation: string;
  _maxChannelCount?: number;
  _fixedChannelCount: boolean;
  _fixedChannelCountMode: boolean;
  _fixedChannelInterpretation: boolean;
  _interfaceName: string;
  _forbiddenChannelCountModes?: Record<string, boolean>;
  _buffer?: unknown;
  _tailRemaining?: number;
  _lastInputChannels?: number;
  _outputChannelCounts?: number[];
  _outputChannels?: number;
  _cyclePending?: boolean;
  delayTime?: AudioParam;
  _process?: (
    inputs: (Float32Array[] | null)[],
    outputs: Float32Array[][],
    start: number,
    count: number,
  ) => void;
  _commitInput?: (mixed: Float32Array[], count: number) => void;
  dispatchEvent(event: Event): boolean;
  _disconnectAll(outputIndex: number | null): void;
}
export interface AudioScheduledSourceNode extends AudioNode {
  _ended: boolean;
  _started: boolean;
  _startFrame: number;
  _stopFrame: number;
}

export function AudioNode(
  this: AudioNode,
  context: BaseAudioContext,
  numberOfInputs: number,
  numberOfOutputs: number,
  channelCount: number,
  mode: string,
  interpretation: string,
) {
  if (new.target !== undefined) {
    throw audioTypeError('Illegal constructor');
  }
  if (!(context instanceof BaseAudioContext)) {
    throw audioTypeError(
      "Failed to construct 'AudioNode': the provided value is not of type 'BaseAudioContext'",
    );
  }
  this._context = context;
  this._numberOfInputs = numberOfInputs;
  this._numberOfOutputs = numberOfOutputs;
  this._channelCount = channelCount;
  this._channelCountMode = mode;
  this._channelInterpretation = interpretation;
  this._inputs = [];
  this._outputs = [];
  this._params = [];
  for (var index = 0; index < numberOfInputs; ++index) {
    this._inputs.push([]);
  }
  for (var output = 0; output < numberOfOutputs; ++output) {
    this._outputs.push([]);
  }
  // The rendered channels of the last quantum, by output index.
  this._rendered = [];
  (context as BaseAudioContext)._nodes.push(this);
}
AudioNode.prototype = Object.create(EventTarget.prototype);
AudioNode.prototype.constructor = AudioNode;

Object.defineProperty(AudioNode.prototype, 'context', {
  get: function (this: AudioNode) {
    return this._context;
  },
  configurable: true,
});
Object.defineProperty(AudioNode.prototype, 'numberOfInputs', {
  get: function (this: AudioNode) {
    return this._numberOfInputs;
  },
  configurable: true,
});
Object.defineProperty(AudioNode.prototype, 'numberOfOutputs', {
  get: function (this: AudioNode) {
    return this._numberOfOutputs;
  },
  configurable: true,
});
Object.defineProperty(AudioNode.prototype, 'channelCount', {
  get: function (this: AudioNode) {
    return this._channelCount;
  },
  set: function (this: AudioNode, value: unknown) {
    var count = toULong(value);
    var limit = this._maxChannelCount === undefined ? MAX_CHANNELS : this._maxChannelCount;
    if (count < 1) {
      throw audioDomError('NotSupportedError', 'The channel count is out of range');
    }
    if (count > limit) {
      if (this._interfaceName === 'AudioDestinationNode') {
        throw audioDomError('IndexSizeError', 'The channel count is above the maximum');
      }
      throw audioDomError('NotSupportedError', 'The channel count is above the maximum');
    }
    if (this._fixedChannelCount && count !== this._channelCount) {
      throw audioDomError('InvalidStateError', 'The channel count is fixed');
    }
    this._channelCount = count;
  },
  configurable: true,
});
Object.defineProperty(AudioNode.prototype, 'channelCountMode', {
  get: function (this: AudioNode) {
    return this._channelCountMode;
  },
  set: function (this: AudioNode, value: unknown) {
    if (value !== 'max' && value !== 'clamped-max' && value !== 'explicit') {
      return;
    }
    if (this._fixedChannelCountMode && value !== this._channelCountMode) {
      throw audioDomError('InvalidStateError', 'The channel count mode is fixed');
    }
    if (
      this._forbiddenChannelCountModes !== undefined &&
      this._forbiddenChannelCountModes[value as string] === true
    ) {
      throw audioDomError('NotSupportedError', 'The channel count mode is not supported');
    }
    this._channelCountMode = value;
  },
  configurable: true,
});
Object.defineProperty(AudioNode.prototype, 'channelInterpretation', {
  get: function (this: AudioNode) {
    return this._channelInterpretation;
  },
  set: function (this: AudioNode, value: unknown) {
    if (value !== 'speakers' && value !== 'discrete') {
      return;
    }
    if (this._fixedChannelInterpretation && value !== this._channelInterpretation) {
      throw audioDomError('InvalidStateError', 'The channel interpretation is fixed');
    }
    this._channelInterpretation = value;
  },
  configurable: true,
});

AudioNode.prototype.connect = function (
  this: AudioNode,
  destination: AudioNode | AudioParam | number,
  output?: number,
  input?: number,
) {
  var from = output === undefined ? 0 : toULong(output);
  if (destination instanceof (AudioParam as unknown as { new (...args: unknown[]): AudioParam })) {
    if (input !== undefined) {
      throw audioTypeError('An AudioParam destination takes no input index');
    }
    var owner = destination._node;
    if (owner && owner._context && owner._context !== this._context) {
      throw audioDomError('InvalidAccessError', 'The nodes belong to different contexts');
    }
    if (from >= this._numberOfOutputs) {
      throw audioDomError('IndexSizeError', 'The output index is out of range');
    }
    destination._inputs.push({ node: this, output: from });
    return undefined;
  }
  if (!(destination instanceof (AudioNode as unknown as { new (...args: unknown[]): AudioNode }))) {
    throw audioTypeError('The destination is not an AudioNode or an AudioParam');
  }
  if (destination._context !== this._context) {
    throw audioDomError('InvalidAccessError', 'The nodes belong to different contexts');
  }
  var to = input === undefined ? 0 : toULong(input);
  if (from >= this._numberOfOutputs) {
    throw audioDomError('IndexSizeError', 'The output index is out of range');
  }
  if (to >= destination._numberOfInputs) {
    throw audioDomError('IndexSizeError', 'The input index is out of range');
  }
  destination._inputs[to]!.push({ node: this, output: from });
  return destination;
};

// Removes every connection that leaves this node, optionally limited to one
// output. The walk covers node inputs and the input lists of every
// `AudioParam` in the context.
AudioNode.prototype._disconnectAll = function (this: AudioNode, outputIndex: number | null) {
  var context = this._context;
  var self = this;
  function matches(entry: AudioNodeConnection): boolean {
    return entry.node === self && (outputIndex === null || entry.output === outputIndex);
  }
  function prune(list: AudioNodeConnection[]): void {
    for (var index = list.length - 1; index >= 0; --index) {
      if (matches(list[index]!)) {
        list.splice(index, 1);
      }
    }
  }
  for (var target = 0; target < context._nodes.length; ++target) {
    var node = context._nodes[target]!;
    for (var slot = 0; slot < node._inputs.length; ++slot) {
      prune(node._inputs[slot]!);
    }
    for (var p = 0; p < node._params.length; ++p) {
      prune(node._params[p]!._inputs);
    }
  }
  if (context.listener && context.listener._params) {
    for (var l = 0; l < context.listener._params.length; ++l) {
      prune(context.listener._params[l]!._inputs);
    }
  }
};

AudioNode.prototype.disconnect = function (
  this: AudioNode,
  destination: AudioNode | AudioParam | number | undefined,
  output?: number,
  input?: number,
) {
  if (destination === undefined) {
    this._disconnectAll(null);
    return;
  }
  if (typeof destination === 'number') {
    var only = toULong(destination);
    if (only >= this._numberOfOutputs) {
      throw audioDomError('IndexSizeError', 'The output index is out of range');
    }
    this._disconnectAll(only);
    return;
  }
  if (destination instanceof (AudioParam as unknown as { new (...args: unknown[]): AudioParam })) {
    var owner = destination._node;
    if (owner && owner._context && owner._context !== this._context) {
      throw audioDomError('InvalidAccessError', 'The nodes belong to different contexts');
    }
    var outParam = output === undefined ? null : toULong(output);
    if (outParam !== null && outParam >= this._numberOfOutputs) {
      throw audioDomError('IndexSizeError', 'The output index is out of range');
    }
    var removedParam = false;
    for (var index = destination._inputs.length - 1; index >= 0; --index) {
      var entry = destination._inputs[index]!;
      if (entry.node === this && (outParam === null || entry.output === outParam)) {
        destination._inputs.splice(index, 1);
        removedParam = true;
      }
    }
    if (!removedParam) {
      throw audioDomError('InvalidAccessError', 'The nodes are not connected');
    }
    return;
  }
  if (!(destination instanceof (AudioNode as unknown as { new (...args: unknown[]): AudioNode }))) {
    throw audioTypeError('The destination is not an AudioNode or an AudioParam');
  }
  if (destination._context !== this._context) {
    throw audioDomError('InvalidAccessError', 'The nodes belong to different contexts');
  }
  var outNode = output === undefined ? null : toULong(output);
  var inNode = input === undefined ? null : toULong(input);
  if (outNode !== null && outNode >= this._numberOfOutputs) {
    throw audioDomError('IndexSizeError', 'The output index is out of range');
  }
  if (inNode !== null && inNode >= destination._numberOfInputs) {
    throw audioDomError('IndexSizeError', 'The input index is out of range');
  }
  var removedNode = false;
  for (var slot = 0; slot < destination._inputs.length; ++slot) {
    if (inNode !== null && slot !== inNode) {
      continue;
    }
    var list = destination._inputs[slot]!;
    for (var i = list.length - 1; i >= 0; --i) {
      var item = list[i]!;
      if (item.node === this && (outNode === null || item.output === outNode)) {
        list.splice(i, 1);
        removedNode = true;
      }
    }
  }
  if (!removedNode) {
    throw audioDomError('InvalidAccessError', 'The nodes are not connected');
  }
};

Object.defineProperty(AudioNode.prototype, Symbol.toStringTag, {
  get: function (this: AudioNode) {
    return this._interfaceName || 'AudioNode';
  },
  configurable: true,
});

// A dictionary member of an enum type: the conversion throws, while an
// assignment to the attribute ignores a value the enum does not hold.
export function checkEnum(value: string, valid: Record<string, boolean>, name: string): string {
  if (valid[value] !== true) {
    throw audioTypeError("The provided value '" + value + "' is not a valid " + name);
  }
  return value;
}

export var CHANNEL_MODES = { max: true, 'clamped-max': true, explicit: true };
export var CHANNEL_INTERPRETATIONS = { speakers: true, discrete: true };

// Reads the `AudioNodeOptions` dictionary in specification order.
export function applyNodeOptions(node: AudioNode, options: unknown) {
  if (options === undefined || options === null) {
    return;
  }
  if (!isObject(options)) {
    throw audioTypeError(
      "Failed to construct the node: the provided value is not of type 'AudioNodeOptions'",
    );
  }
  if (
    hasMember(options, 'channelCount') &&
    (options as AudioNodeOptions).channelCount !== undefined
  ) {
    node.channelCount = (options as AudioNodeOptions).channelCount!;
  }
  if (
    hasMember(options, 'channelCountMode') &&
    (options as AudioNodeOptions).channelCountMode !== undefined
  ) {
    checkEnum((options as AudioNodeOptions).channelCountMode!, CHANNEL_MODES, 'channel count mode');
    node.channelCountMode = (options as AudioNodeOptions).channelCountMode!;
  }
  if (
    hasMember(options, 'channelInterpretation') &&
    (options as AudioNodeOptions).channelInterpretation !== undefined
  ) {
    checkEnum(
      (options as AudioNodeOptions).channelInterpretation!,
      CHANNEL_INTERPRETATIONS,
      'channel interpretation',
    );
    node.channelInterpretation = (options as AudioNodeOptions).channelInterpretation!;
  }
}

export function requireContext(context: unknown, name: string): void {
  if (!(context instanceof BaseAudioContext)) {
    throw audioTypeError(
      "Failed to construct '" + name + "': the provided value is not of type 'BaseAudioContext'",
    );
  }
}

// ---------------------------------------------------------------------------
// The destination

export function AudioDestinationNode(
  this: AudioDestinationNodeState,
  context: BaseAudioContext,
  channels: number,
  token: unknown,
): void {
  if (token !== __audioInternal) {
    throw audioTypeError('Illegal constructor');
  }
  AudioNode.call(this, context, 1, 1, channels, 'explicit', 'speakers');
  this._interfaceName = 'AudioDestinationNode';
  this._fixedChannelCountMode = true;
  this._maxChannelCount = MAX_CHANNELS;
}
AudioDestinationNode.prototype = Object.create(AudioNode.prototype);
AudioDestinationNode.prototype.constructor = AudioDestinationNode;
Object.defineProperty(AudioDestinationNode.prototype, 'maxChannelCount', {
  get: function (this: AudioDestinationNodeState) {
    return this._maxChannelCount;
  },
  configurable: true,
});

// ---------------------------------------------------------------------------
// The scheduled source base

export function AudioScheduledSourceNode(
  this: AudioScheduledSourceNode,
  context: BaseAudioContext,
  numberOfOutputs: number,
): void {
  if (new.target !== undefined) {
    throw audioTypeError('Illegal constructor');
  }
  AudioNode.call(this, context, 0, numberOfOutputs, 2, 'max', 'speakers');
  this._started = false;
  this._startFrame = 0;
  this._stopFrame = Infinity;
  this._ended = false;
  this._interfaceName = 'AudioScheduledSourceNode';
}
AudioScheduledSourceNode.prototype = Object.create(AudioNode.prototype);
AudioScheduledSourceNode.prototype.constructor = AudioScheduledSourceNode;
installEventHandlerAttribute(AudioScheduledSourceNode.prototype, 'onended', 'ended');

AudioScheduledSourceNode.prototype.start = function (
  this: AudioScheduledSourceNode,
  when?: unknown,
): void {
  if (this._started) {
    throw audioDomError('InvalidStateError', 'The source has already started');
  }
  var time = when === undefined ? 0 : toFiniteNumber(when, 'The provided time is not finite');
  if (time < 0) {
    throw audioRangeError('The provided time is negative');
  }
  this._started = true;
  this._startFrame = Math.round(time * this._context._sampleRate);
  if (typeof this._context._wakeRealtimePump === 'function') {
    this._context._wakeRealtimePump();
  }
};

AudioScheduledSourceNode.prototype.stop = function (
  this: AudioScheduledSourceNode,
  when?: unknown,
): void {
  if (!this._started) {
    throw audioDomError('InvalidStateError', 'The source has not started');
  }
  var time = when === undefined ? 0 : toFiniteNumber(when, 'The provided time is not finite');
  if (time < 0) {
    throw audioRangeError('The provided time is negative');
  }
  this._stopFrame = Math.ceil(time * this._context._sampleRate);
};

export function sourceIsActive(node: AudioScheduledSourceNode, context: BaseAudioContext): boolean {
  if (!node._started || node._ended) {
    return false;
  }
  var start = context._quantumStart;
  var end = start + context._quantum;
  return node._startFrame < end && node._stopFrame > start;
}

// Fires `ended` for every source whose stop frame the quantum passed.
export function advanceSources(context: BaseAudioContext, startFrame: number, count: number): void {
  var end = startFrame + count;
  for (var index = 0; index < context._nodes.length; ++index) {
    var node = context._nodes[index]!;
    if (
      !(
        node instanceof
        (AudioScheduledSourceNode as unknown as {
          new (...args: unknown[]): AudioScheduledSourceNode;
        })
      ) ||
      (node as AudioScheduledSourceNode)._ended ||
      !(node as AudioScheduledSourceNode)._started
    ) {
      continue;
    }
    if (
      end > (node as AudioScheduledSourceNode)._stopFrame &&
      (node as AudioScheduledSourceNode)._stopFrame >= startFrame - count
    ) {
      endSource(node as AudioScheduledSourceNode);
    }
  }
}

export function queueSourceEnded(node: AudioScheduledSourceNode): void {
  void Promise.resolve().then(function () {
    var event = new Event('ended');
    node.dispatchEvent(event);
  });
}

export function endSource(node: AudioScheduledSourceNode): void {
  if (node._ended) {
    return;
  }
  node._ended = true;
  queueSourceEnded(node);
}
