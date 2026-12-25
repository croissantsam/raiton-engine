import {
  MAX_CHANNELS,
  __audioInternal,
  audioDomError,
  audioTypeError,
  dictMember,
  f32,
  hasMember,
  installEventHandlerAttribute,
  isObject,
  toULong,
} from './base';
import { BaseAudioContext } from './base-context';
import { AudioNode, applyNodeOptions, requireContext } from './node';
import { AudioParam, audioNewParam } from './param';
import { outputChannelCount } from './render';
import type {
  WorkletNodeOptionsBag,
  WorkletNodeState,
  WorkletProcessorEntry,
  WorkletProcessorInstance,
} from './types';
import { Worklet } from './worklet-core';
import { workletPortPair } from './worklet-port';
import { AudioParamMap, __workletConstruction, setWorkletConstruction } from './worklet-processor';

export function workletOptionsHaveBlob(value: unknown, seen: Set<unknown>): boolean {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  if (seen.has(value)) {
    return false;
  }
  seen.add(value);
  if (typeof Blob === 'function' && value instanceof Blob) {
    return true;
  }
  var keys = Object.keys(value);
  for (var index = 0; index < keys.length; ++index) {
    if (workletOptionsHaveBlob((value as Record<string, unknown>)[keys[index]!], seen)) {
      return true;
    }
  }
  return false;
}

export function workletCheckOptionsClone(value: unknown, isolated: boolean): void {
  if (value === null || typeof value !== 'object') {
    return;
  }
  if (typeof SharedArrayBuffer === 'function' && value instanceof SharedArrayBuffer) {
    if (!isolated) {
      throw audioDomError('DataCloneError', 'A SharedArrayBuffer needs cross-origin isolation');
    }
    return;
  }
  if (
    typeof WebAssembly === 'object' &&
    WebAssembly !== null &&
    value instanceof WebAssembly.Memory
  ) {
    throw audioDomError('DataCloneError', 'A WebAssembly.Memory cannot be cloned');
  }
  var keys = Object.keys(value);
  for (var index = 0; index < keys.length; ++index) {
    workletCheckOptionsClone((value as Record<string, unknown>)[keys[index]!], isolated);
  }
}

export function AudioWorkletNode(
  this: WorkletNodeState,
  context: BaseAudioContext,
  name: unknown,
  options?: unknown,
) {
  requireContext(context, 'AudioWorkletNode');
  if (typeof name !== 'string') {
    throw audioTypeError('The processor name is not a string');
  }
  var entry = (
    context as BaseAudioContext & {
      _audioWorklet: { _processors: Record<string, WorkletProcessorEntry> };
    }
  )._audioWorklet._processors[name];
  if (entry === undefined) {
    throw audioDomError('InvalidStateError', 'The processor is not registered');
  }
  if (options !== undefined && options !== null && !isObject(options)) {
    throw audioTypeError(
      "Failed to construct 'AudioWorkletNode': the provided value is not of type 'AudioWorkletNodeOptions'",
    );
  }
  var inputs = toULong(
    dictMember(options, 'numberOfInputs') === undefined ? 1 : dictMember(options, 'numberOfInputs'),
  );
  var outputs = toULong(
    dictMember(options, 'numberOfOutputs') === undefined
      ? 1
      : dictMember(options, 'numberOfOutputs'),
  );
  if (inputs === 0 && outputs === 0) {
    throw audioDomError('NotSupportedError', 'The node needs an input or an output');
  }
  var outputCounts: number[] | undefined = undefined;
  var countOption = dictMember(options, 'outputChannelCount');
  if (countOption !== undefined) {
    if (
      countOption === null ||
      typeof (countOption as { [Symbol.iterator]?: unknown })[Symbol.iterator] !== 'function'
    ) {
      throw audioTypeError('outputChannelCount must be a sequence');
    }
    outputCounts = [];
    for (var count of countOption as Iterable<unknown>) {
      var channels = toULong(count);
      if (channels < 1 || channels > MAX_CHANNELS) {
        throw audioDomError('NotSupportedError', 'The output channel count is out of range');
      }
      outputCounts.push(channels);
    }
    if (outputCounts.length !== outputs) {
      throw audioDomError('InvalidStateError', 'outputChannelCount must match numberOfOutputs');
    }
  }
  AudioNode.call(this, context, inputs, outputs, 2, 'max', 'speakers');
  this._interfaceName = 'AudioWorkletNode';
  this._outputChannelCounts = outputCounts as number[];
  this._processor = null;
  this._processorDead = false;
  this._processorFilename = entry.filename;
  this._workletActive = true;
  var pair = workletPortPair();
  pair[0]._audioContext = context;
  pair[1]._audioContext = context;
  this._port = pair[0];
  var workletPort = pair[1];
  var descriptors = entry.descriptors;
  var entries: [string, AudioParam][] = [];
  for (var index = 0; index < descriptors.length; ++index) {
    var descriptor = descriptors[index]!;
    var param = audioNewParam(
      this,
      descriptor.name,
      descriptor.defaultValue,
      descriptor.minValue,
      descriptor.maxValue,
      descriptor.automationRate,
      false,
    );
    if (
      dictMember(options, 'parameterData') !== undefined &&
      dictMember(options, 'parameterData') !== null &&
      descriptor.name in (options as WorkletNodeOptionsBag).parameterData!
    ) {
      var initial = (options as WorkletNodeOptionsBag).parameterData![descriptor.name];
      if (initial !== undefined) {
        param._intrinsic = f32(Number(initial));
      }
    }
    entries.push([descriptor.name, param]);
  }
  this._parameterMap = new (AudioParamMap as unknown as new (
    entries: Iterable<[string, AudioParam]>,
    token: unknown,
  ) => unknown)(entries, __audioInternal);
  applyNodeOptions(this, options);
  var processorOptions: {
    numberOfInputs?: number;
    numberOfOutputs?: number;
    outputChannelCount?: number[];
    channelCount?: number;
    channelCountMode?: string;
    channelInterpretation?: string;
    parameterData?: Record<string, unknown> | undefined;
    processorOptions?: unknown;
  } = {};
  processorOptions.numberOfInputs = inputs;
  processorOptions.numberOfOutputs = outputs;
  if (outputCounts !== undefined) {
    processorOptions.outputChannelCount = outputCounts.slice();
  }
  if (hasMember(options, 'channelCount')) {
    processorOptions.channelCount = this._channelCount;
  }
  if (hasMember(options, 'channelCountMode')) {
    processorOptions.channelCountMode = this._channelCountMode;
  }
  if (hasMember(options, 'channelInterpretation')) {
    processorOptions.channelInterpretation = this._channelInterpretation;
  }
  if (hasMember(options, 'parameterData')) {
    processorOptions.parameterData = (options as WorkletNodeOptionsBag).parameterData;
  }
  var rawProcessorOptions = dictMember(options, 'processorOptions');
  var isolated = globalThis.crossOriginIsolated === true;
  if (rawProcessorOptions !== undefined && rawProcessorOptions !== null) {
    workletCheckOptionsClone(rawProcessorOptions, isolated);
  }
  if (rawProcessorOptions !== undefined) {
    processorOptions.processorOptions = rawProcessorOptions;
  }
  var node = this;
  if (workletOptionsHaveBlob(rawProcessorOptions, new Set())) {
    node._processorDead = true;
    var blobError = audioDomError('DataCloneError', 'The processorOptions could not be cloned');
    setTimeout(function () {
      workletReportProcessorError(node, blobError, entry!.filename);
    }, 0);
    return;
  }
  var construction = { port: workletPort, used: false };
  var previous = __workletConstruction;
  setWorkletConstruction(construction);
  try {
    this._processor = new entry.constructor(processorOptions) as WorkletProcessorInstance;
  } catch (error) {
    this._processorDead = true;
    var filename = entry.filename;
    setTimeout(function () {
      workletReportProcessorError(node, error, filename);
    }, 0);
  } finally {
    setWorkletConstruction(previous);
  }
  if (typeof context._wakeRealtimePump === 'function') {
    context._wakeRealtimePump();
  }
}
AudioWorkletNode.prototype = Object.create(AudioNode.prototype);
AudioWorkletNode.prototype.constructor = AudioWorkletNode;
installEventHandlerAttribute(AudioWorkletNode.prototype, 'onprocessorerror', 'processorerror');
Object.defineProperty(AudioWorkletNode.prototype, 'parameters', {
  get: function (this: WorkletNodeState) {
    return this._parameterMap;
  },
  configurable: true,
});
Object.defineProperty(AudioWorkletNode.prototype, 'port', {
  get: function (this: WorkletNodeState) {
    return this._port;
  },
  configurable: true,
});
Object.defineProperty(AudioWorkletNode.prototype, Symbol.toStringTag, {
  value: 'AudioWorkletNode',
  configurable: true,
});

export function workletErrorDetails(
  error: unknown,
  filename: unknown,
): { message: string; filename: string; lineno: number; colno: number } {
  var message = '';
  try {
    if (
      error !== null &&
      error !== undefined &&
      (error as { message?: unknown }).message !== undefined
    ) {
      message = String((error as { message?: unknown }).message);
    } else {
      message = String(error);
    }
  } catch (ignored) {
    message = '';
  }
  if (message === '') {
    message = 'The audio worklet processor threw an exception.';
  }
  var line = 1;
  var column = 1;
  try {
    if (
      error !== null &&
      typeof error === 'object' &&
      typeof (error as { stack?: unknown }).stack === 'string'
    ) {
      var match = /:(\d+):(\d+)\)?\s*$/m.exec((error as { stack: string }).stack);
      if (match !== null) {
        line = Number(match[1]!);
        column = Number(match[2]!);
      } else {
        var lines = (error as { stack: string }).stack.split('\n');
        for (var index = 0; index < lines.length; ++index) {
          var found = /:(\d+):(\d+)/.exec(lines[index]!);
          if (found !== null) {
            line = Number(found[1]!);
            column = Number(found[2]!);
          }
        }
      }
    }
  } catch (ignored) {}
  if (!(line > 0)) line = 1;
  if (!(column > 0)) column = 1;
  return {
    message: message,
    filename: String(filename || ''),
    lineno: line,
    colno: column,
  };
}

export function workletReportProcessorError(
  node: WorkletNodeState,
  error: unknown,
  filename: unknown,
): void {
  var info = workletErrorDetails(error, filename);
  var event;
  try {
    event = new ErrorEvent('processorerror', {
      message: info.message,
      filename: info.filename,
      lineno: info.lineno,
      colno: info.colno,
      error: error instanceof Error ? error : null,
    });
  } catch (ignored) {
    event = new Event('processorerror');
  }
  try {
    node.dispatchEvent(event);
  } catch (ignored) {}
}

export function workletSilence(outputs: Float32Array[][]): void {
  for (var index = 0; index < outputs.length; ++index) {
    for (var channel = 0; channel < outputs[index]!.length; ++channel) {
      outputs[index]![channel]!.fill(0);
    }
  }
}

export function workletHasSignal(inputs: (Float32Array[] | null)[]): boolean {
  for (var slot = 0; slot < inputs.length; ++slot) {
    var input = inputs[slot]!;
    if (input === null) continue;
    for (var channel = 0; channel < input.length; ++channel) {
      var data = input[channel]!;
      for (var frame = 0; frame < data.length; ++frame) {
        if (data[frame] !== 0) return true;
      }
    }
  }
  return false;
}

export function workletParameterValues(
  node: WorkletNodeState,
  count: number,
): Record<string, Float32Array> {
  var parameters: Record<string, Float32Array> = {};
  var params = node._params;
  for (var index = 0; index < params.length; ++index) {
    var param = params[index]!;
    var values: Float32Array;
    if (param._rate === 'k-rate') {
      var block =
        param._blockValue === undefined
          ? param.valueAt(node._context._renderTime)
          : param._blockValue;
      values = new Float32Array([param._clamp(f32(block))]);
    } else if (param._samples !== null && param._samples !== undefined) {
      var samples = param._samples;
      var constant = true;
      for (var frame = 1; frame < count; ++frame) {
        if (samples[frame] !== samples[0]) {
          constant = false;
          break;
        }
      }
      values = constant ? new Float32Array([samples[0]!]) : new Float32Array(samples);
    } else {
      var fallback = param.valueAt(node._context._renderTime);
      values = new Float32Array([param._clamp(f32(fallback))]);
    }
    parameters[param._name] = values;
  }
  return parameters;
}

AudioWorkletNode.prototype._process = function (
  this: WorkletNodeState,
  inputs: (Float32Array[] | null)[],
  outputs: Float32Array[][],
  start: number,
  count: number,
): void {
  if (this._processorDead || this._processor === null) {
    workletSilence(outputs);
    return;
  }
  var activeInput = workletHasSignal(inputs);
  if (!this._workletActive && !activeInput) {
    workletSilence(outputs);
    return;
  }
  var inputList: (readonly Float32Array[])[] = [];
  for (var index = 0; index < this._numberOfInputs; ++index) {
    var input = index < inputs.length ? inputs[index] : null;
    if (input === null || input === undefined) {
      inputList.push(Object.freeze([]));
      continue;
    }
    var channels: Float32Array[] = [];
    for (var channel = 0; channel < input.length; ++channel) {
      channels.push(new Float32Array(input[channel]!));
    }
    inputList.push(Object.freeze(channels));
  }
  Object.freeze(inputList);
  var outputList: (readonly Float32Array[])[] = [];
  for (var bus = 0; bus < outputs.length; ++bus) {
    var outChannels: Float32Array[] = [];
    for (var outChannel = 0; outChannel < outputs[bus]!.length; ++outChannel) {
      outChannels.push(outputs[bus]![outChannel]!);
    }
    outputList.push(Object.freeze(outChannels));
  }
  Object.freeze(outputList);
  var parameters: Record<string, Float32Array>;
  try {
    parameters = workletParameterValues(this, count);
  } catch (error) {
    this._processorDead = true;
    workletSilence(outputs);
    workletReportProcessorError(this, error, this._processorFilename || '');
    return;
  }
  var keep: boolean;
  try {
    var method = this._processor.process;
    if (typeof method !== 'function') {
      throw audioTypeError('The processor has no callable process method');
    }
    keep = Boolean(method.call(this._processor, inputList, outputList, parameters));
  } catch (error) {
    this._processorDead = true;
    workletSilence(outputs);
    workletReportProcessorError(this, error, this._processorFilename || '');
    return;
  }
  this._workletActive = keep;
};

(globalThis as unknown as { AudioParamMap: unknown }).AudioParamMap = AudioParamMap;
(globalThis as unknown as { Worklet: unknown }).Worklet = Worklet;
