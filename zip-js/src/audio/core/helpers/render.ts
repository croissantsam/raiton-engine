import { windowState } from '../../../shared/window-state';
import { f32 } from './base';
import { BaseAudioContext } from './base-context';
import { computeNumberOfChannels, mixInto } from './buffer';
import { AudioNode, AudioScheduledSourceNode, advanceSources, sourceIsActive } from './node';
import { AudioParam } from './param';
import type { AudioBufferInstance, AudioRealmWindow, FrameLike } from './types';

// ---------------------------------------------------------------------------
// The render loop

export function allocate(channels: number, count: number): Float32Array[] {
  var result: Float32Array[] = [];
  for (var index = 0; index < channels; ++index) {
    result.push(new Float32Array(count));
  }
  return result;
}

export function asBuffer(channels: Float32Array[]): AudioBufferInstance {
  return {
    numberOfChannels: channels.length,
    length: channels.length === 0 ? 0 : channels[0]!.length,
    getChannelData: function (index: number) {
      return channels[index]!;
    },
  } as unknown as AudioBufferInstance;
}

export function outputChannelCount(
  context: BaseAudioContext,
  node: AudioNode,
  inputs: (Float32Array[] | null)[],
  index: number,
): number {
  var name = node._interfaceName;
  if (name === 'AudioDestinationNode') {
    return context._channels;
  }
  if (name === 'ChannelMergerNode') {
    for (var slot = 0; slot < inputs.length; ++slot) {
      if (inputs[slot] !== null && inputs[slot] !== undefined && inputs[slot]!.length > 0) {
        return node._numberOfInputs;
      }
    }
    return 0;
  }
  if (name === 'ChannelSplitterNode') {
    return 1;
  }
  if (name === 'OscillatorNode' || name === 'ConstantSourceNode') {
    return sourceIsActive(node as AudioScheduledSourceNode, context) ? 1 : 0;
  }
  if (name === 'AudioBufferSourceNode') {
    var buffer = node._buffer as { numberOfChannels: number } | null | undefined;
    if (
      buffer === null ||
      buffer === undefined ||
      !sourceIsActive(node as AudioScheduledSourceNode, context)
    ) {
      return 0;
    }
    return buffer.numberOfChannels;
  }
  if (name === 'StereoPannerNode' || name === 'PannerNode') {
    return 2;
  }
  if (name === 'DelayNode') {
    var delayTime = node.delayTime!.valueAt(context._quantumStart / context._sampleRate);
    var delayFrames = delayTime * context._sampleRate;
    if (delayFrames > context._quantumStart && delayFrames > context._quantum) {
      return 1;
    }
  }
  if (name === 'ConvolverNode') {
    var inputChannels = inputs[0] === null || inputs[0] === undefined ? 0 : inputs[0]!.length;
    if (inputChannels === 0) {
      if (!((node._tailRemaining || 0) > 0)) {
        return 0;
      }
      inputChannels = node._lastInputChannels || 1;
    }
    var impulse = node._buffer as { numberOfChannels: number } | null | undefined;
    var impulseChannels = impulse === null || impulse === undefined ? 1 : impulse.numberOfChannels;
    if (impulseChannels >= 2) {
      return 2;
    }
    return inputChannels;
  }
  if (name === 'MediaElementAudioSourceNode') {
    return node._outputChannels || 1;
  }
  if (name === 'AudioWorkletNode') {
    if (node._outputChannelCounts !== undefined) {
      return node._outputChannelCounts[index] || 1;
    }
    if (node._numberOfInputs === 1 && node._numberOfOutputs === 1) {
      var inputCounts = [];
      for (var slotIndex = 0; slotIndex < inputs.length; ++slotIndex) {
        if (inputs[slotIndex] !== null) {
          inputCounts.push(inputs[slotIndex]!.length);
        }
      }
      return computeNumberOfChannels(inputCounts, node._channelCount, node._channelCountMode);
    }
    return 1;
  }
  var counts = [];
  for (var slot = 0; slot < inputs.length; ++slot) {
    if (inputs[slot] !== null) {
      counts.push(inputs[slot]!.length);
    }
  }
  return computeNumberOfChannels(counts, node._channelCount, node._channelCountMode);
}

// Renders the input signals of every `AudioParam` of one node and prepares
// the value each param returns for this quantum. A k-rate param computes one
// value for the whole quantum; an a-rate param computes one value per frame.
export function prepareParams(
  context: BaseAudioContext,
  node: { _params: AudioParam[] },
  memo: Map<AudioNode, Float32Array[][] | null>,
  start: number,
  count: number,
): void {
  var params = node._params;
  if (!params || params.length === 0) {
    return;
  }
  var time = start / context._sampleRate;
  for (var position = 0; position < params.length; ++position) {
    var param = params[position]!;
    var signal = null;
    if (param._inputs.length > 0) {
      var mono = allocate(1, count);
      for (var input = 0; input < param._inputs.length; ++input) {
        var connection = param._inputs[input]!;
        var rendered = renderNodeBus(
          context,
          connection.node,
          memo,
          start,
          count,
          connection.output,
        );
        if (rendered !== null && rendered !== undefined) {
          mixInto(asBuffer(rendered), asBuffer(mono), 'speakers');
        }
      }
      signal = mono[0]!;
    }
    param._inputSignal = signal;
    if (param._rate === 'k-rate') {
      var block = param.valueAt(time);
      if (signal !== null) {
        block += signal[0]!;
      }
      param._blockValue = param._clamp(f32(block));
      param._samples = null;
    } else {
      param._blockValue = undefined;
      if (signal !== null || param._events.length > 0) {
        var samples = new Float32Array(count);
        for (var frame = 0; frame < count; ++frame) {
          var value = param.valueAt((start + frame) / context._sampleRate);
          if (signal !== null) {
            value += signal[frame]!;
          }
          samples[frame] = param._clamp(f32(value));
        }
        param._samples = samples;
      } else {
        param._samples = null;
      }
    }
  }
}

export function renderNode(
  context: BaseAudioContext,
  node: AudioNode,
  memo: Map<AudioNode, Float32Array[][] | null>,
  start: number,
  count: number,
): Float32Array[][] | null {
  if (context._visiting.has(node)) {
    var begin = context._stack.indexOf(node);
    var hasDelay = false;
    for (var at = begin; at < context._stack.length; ++at) {
      if ((context._stack[at] as AudioNode)._interfaceName === 'DelayNode') {
        hasDelay = true;
      }
    }
    if (!hasDelay) {
      for (var muted = begin; muted < context._stack.length; ++muted) {
        context._cycleMuted.add(context._stack[muted]!);
      }
      context._cycleMuted.add(node);
    }
    return null;
  }
  if (memo.has(node)) {
    return memo.get(node)!;
  }
  // A cycle renders silence for the branch that closes it; a delay in the
  // loop carries the previous quantum in its own buffer, so feedback works.
  memo.set(node, null);
  context._visiting.add(node);
  context._stack.push(node);
  function leave(): void {
    context._visiting.delete(node);
    context._stack.pop();
  }
  var inputs: (Float32Array[] | null)[] = [];
  for (var slot = 0; slot < node._numberOfInputs; ++slot) {
    var connections = node._inputs[slot]!;
    if (connections.length === 0) {
      inputs.push(null);
      continue;
    }
    var counts: number[] = [];
    var rendered: (Float32Array[] | null)[] = [];
    for (var index = 0; index < connections.length; ++index) {
      var connection = connections[index]!;
      if (
        node._interfaceName === 'DelayNode' &&
        memo.has(connection.node) &&
        memo.get(connection.node) === null
      ) {
        node._cyclePending = true;
      }
      var channels = renderNodeBus(context, connection.node, memo, start, count, connection.output);
      rendered.push(channels);
      if (channels !== null && channels !== undefined && channels.length > 0) {
        counts.push(channels.length);
      }
    }
    if (counts.length === 0) {
      inputs.push(null);
      continue;
    }
    var computed = computeNumberOfChannels(counts, node._channelCount, node._channelCountMode);
    var mixed = allocate(computed, count);
    for (var index = 0; index < rendered.length; ++index) {
      if (rendered[index] !== null && rendered[index] !== undefined) {
        mixInto(asBuffer(rendered[index]!), asBuffer(mixed), node._channelInterpretation);
      }
    }
    inputs.push(mixed);
  }
  if (node._interfaceName === 'AudioDestinationNode') {
    var target = context._destinationView!(start, count);
    if (inputs[0] !== null && target !== null && target !== undefined) {
      mixInto(asBuffer(inputs[0]!), asBuffer(target), node._channelInterpretation);
    }
    leave();
    memo.set(node, null);
    return null;
  }
  var outputs = [];
  for (var output = 0; output < node._numberOfOutputs; ++output) {
    outputs.push(allocate(outputChannelCount(context, node, inputs, output), count));
  }
  prepareParams(context, node, memo, start, count);
  if (!context._cycleMuted.has(node) && typeof node._process === 'function') {
    node._process(inputs, outputs, start, count);
  }
  leave();
  node._rendered = outputs;
  memo.set(node, outputs);
  return outputs;
}

export function renderNodeBus(
  context: BaseAudioContext,
  node: AudioNode,
  memo: Map<AudioNode, Float32Array[][] | null>,
  start: number,
  count: number,
  output: number | undefined,
): Float32Array[] | null {
  var outputs = renderNode(context, node, memo, start, count);
  if (outputs === null || outputs === undefined) {
    return null;
  }
  var bus = outputs[output === undefined ? 0 : output];
  return bus === undefined ? null : bus;
}

// Delivers the real input of the quantum to every DelayNode that closed a
// feedback cycle, once the whole cycle has rendered.
export function commitDelayInputs(
  context: BaseAudioContext,
  memo: Map<AudioNode, Float32Array[][] | null>,
  start: number,
  count: number,
): void {
  var nodes = context._nodes;
  for (var index = 0; index < nodes.length; ++index) {
    var node = nodes[index]!;
    if (node._interfaceName !== 'DelayNode' || !node._cyclePending) {
      continue;
    }
    node._cyclePending = false;
    var connections = node._inputs[0]!;
    var rendered: (Float32Array[] | null)[] = [];
    var counts: number[] = [];
    for (var item = 0; item < connections.length; ++item) {
      var connection = connections[item]!;
      var channels = renderNodeBus(context, connection.node, memo, start, count, connection.output);
      rendered.push(channels);
      if (channels !== null && channels !== undefined) {
        counts.push(channels.length);
      }
    }
    if (counts.length === 0) {
      continue;
    }
    var computed = computeNumberOfChannels(counts, node._channelCount, node._channelCountMode);
    var mixed = allocate(computed, count);
    for (var item = 0; item < rendered.length; ++item) {
      if (rendered[item] !== null && rendered[item] !== undefined) {
        mixInto(asBuffer(rendered[item]!), asBuffer(mixed), node._channelInterpretation);
      }
    }
    node._commitInput!(mixed, count);
  }
}

export function renderQuantum(context: BaseAudioContext, maxCount?: number): void {
  var start = context._frame;
  var count = context._quantum;
  if (maxCount !== undefined && maxCount < count) {
    count = maxCount;
  }
  context._quantumStart = start;
  context._renderTime = start / context._sampleRate;
  context._inRender = true;
  var memo = new Map<AudioNode, Float32Array[][] | null>();
  context._visiting = new Set();
  context._stack = [];
  context._cycleMuted = new Set();
  try {
    prepareParams(
      context,
      context.listener as unknown as { _params: AudioParam[] },
      memo,
      start,
      count,
    );
    var nodes = context._nodes;
    for (var index = 0; index < nodes.length; ++index) {
      renderNode(context, nodes[index]!, memo, start, count);
    }
    commitDelayInputs(context, memo, start, count);
    advanceSources(context, start, count);
    context._frame = start + count;
    context._renderTime = context._frame / context._sampleRate;
  } finally {
    context._inRender = false;
  }
}
export function audioRealmIsFullyActive(realmGlobal?: AudioRealmWindow): boolean {
  try {
    var current: AudioRealmWindow | null | undefined =
      realmGlobal !== undefined ? realmGlobal : (globalThis as unknown as AudioRealmWindow);
    for (var depth = 0; current !== null && current !== undefined && depth < 32; depth += 1) {
      if (windowState(current)['frameActive'] === false) {
        return false;
      }
      var frame = current.frameElement;
      if (
        frame !== undefined &&
        frame !== null &&
        typeof frame.isConnected === 'boolean' &&
        frame.isConnected === false
      ) {
        return false;
      }
      var parent: AudioRealmWindow | null | undefined = current.parent;
      if (parent === null || parent === undefined || parent === current) {
        break;
      }
      current = parent;
    }
  } catch (error) {}
  return true;
}

// A frame whose embedder disallows media-playback-while-not-visible and that is
// not rendered (display:none, visibility:hidden, or zero size) must interrupt
// its realtime AudioContexts.
export function audioFrameDisallowsHiddenPlayback(frame: FrameLike): boolean {
  try {
    var allow: unknown = null;
    if (typeof frame.getAttribute === 'function') {
      allow = frame.getAttribute('allow');
    }
    if (allow === null || allow === undefined) {
      allow = frame.allow;
    }
    if (allow === null || allow === undefined) {
      return false;
    }
    var text = String(allow);
    var match = /media-playback-while-not-visible(?:\s+([^;]+))?/i.exec(text);
    if (match === null) {
      return false;
    }
    var value = (match[1] || '').trim();
    return /'none'|"none"|\bnone\b/i.test(value);
  } catch (error) {
    return false;
  }
}

export function audioFrameIsHidden(frame: FrameLike): boolean {
  try {
    var style: CSSStyleDeclaration | null = null;
    if (typeof globalThis.getComputedStyle === 'function') {
      style = globalThis.getComputedStyle(frame as unknown as Element);
    } else if (
      frame.ownerDocument &&
      frame.ownerDocument.defaultView &&
      typeof frame.ownerDocument.defaultView.getComputedStyle === 'function'
    ) {
      style = frame.ownerDocument.defaultView.getComputedStyle(frame as unknown as Element);
    }
    if (style === null || style === undefined) {
      return false;
    }
    var display = String(style.getPropertyValue('display') || '')
      .trim()
      .toLowerCase();
    if (display === 'none') {
      return true;
    }
    var visibility = String(style.getPropertyValue('visibility') || '')
      .trim()
      .toLowerCase();
    if (visibility === 'hidden' || visibility === 'collapse') {
      return true;
    }
    var widthText = String(style.getPropertyValue('width') || '').trim();
    if (widthText !== '') {
      var width = parseFloat(widthText);
      if (!isNaN(width) && width <= 0) {
        return true;
      }
    }
    var heightText = String(style.getPropertyValue('height') || '').trim();
    if (heightText !== '') {
      var height = parseFloat(heightText);
      if (!isNaN(height) && height <= 0) {
        return true;
      }
    }
  } catch (error) {}
  return false;
}

export function audioRealmPlaybackBlocked(): boolean {
  try {
    var current: AudioRealmWindow | null | undefined = globalThis;
    var restricted = false;
    var hidden = false;
    for (var depth = 0; current !== null && current !== undefined && depth < 32; depth += 1) {
      var frame = current.frameElement;
      if (frame !== undefined && frame !== null && typeof frame === 'object') {
        if (audioFrameDisallowsHiddenPlayback(frame)) {
          restricted = true;
        }
        if (audioFrameIsHidden(frame)) {
          hidden = true;
        }
      }
      var parent: AudioRealmWindow | null | undefined = current.parent;
      if (parent === null || parent === undefined || parent === current) {
        break;
      }
      current = parent;
    }
    return restricted && hidden;
  } catch (error) {
    return false;
  }
}

export var AUDIO_VISIBILITY_CONTEXTS: BaseAudioContext[] = [];
export function noteAudioVisibilityContext(context: BaseAudioContext): void {
  if (AUDIO_VISIBILITY_CONTEXTS.indexOf(context) < 0) {
    AUDIO_VISIBILITY_CONTEXTS.push(context);
  }
}
export var AUDIO_CONTEXTS: BaseAudioContext[] = [];
export function noteAudioContext(context: BaseAudioContext): void {
  if (AUDIO_CONTEXTS.indexOf(context) < 0) {
    AUDIO_CONTEXTS.push(context);
  }
}
export function wakeAllAudioContexts() {
  var contexts = AUDIO_CONTEXTS.slice();
  for (var index = 0; index < contexts.length; ++index) {
    var context = contexts[index]!;
    if (
      context &&
      context._state === 'running' &&
      !context._closing &&
      typeof context._startRealtimePump === 'function'
    ) {
      try {
        context._startRealtimePump!();
      } catch (error) {}
    }
  }
}
windowState(globalThis)['syncAudioVisibility'] = function () {
  var contexts = AUDIO_VISIBILITY_CONTEXTS.slice();
  for (var index = 0; index < contexts.length; ++index) {
    try {
      contexts[index]!._syncVisibilityState!();
    } catch (error) {}
  }
};
