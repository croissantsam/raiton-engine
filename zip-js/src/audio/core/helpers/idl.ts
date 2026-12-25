import { AnalyserNode } from './analyser';
import { AudioContext } from './audio-context';
import { BaseAudioContext } from './base-context';
import { AudioBuffer } from './buffer';
import { ConvolverNode, DynamicsCompressorNode } from './convolver';
import {
  AudioListener,
  AudioProcessingEvent,
  AudioSinkInfo,
  OfflineAudioCompletionEvent,
} from './events';
import { BiquadFilterNode, IIRFilterNode, WaveShaperNode } from './filters';
import {
  ChannelMergerNode,
  ChannelSplitterNode,
  ConstantSourceNode,
  DelayNode,
  GainNode,
  StereoPannerNode,
} from './gain';
import {
  MediaElementAudioSourceNode,
  MediaStreamAudioDestinationNode,
  MediaStreamAudioSourceNode,
  MediaStreamTrackAudioSourceNode,
  ScriptProcessorNode,
} from './media-nodes';
import { AudioDestinationNode, AudioNode, AudioScheduledSourceNode } from './node';
import { OfflineAudioContext } from './offline';
import { PannerNode } from './panner';
import { AudioParam } from './param';
import { AudioBufferSourceNode, OscillatorNode, PeriodicWave } from './sources';
import { AudioPlaybackStats } from './streams';
import type { AudioIdlCtor, AudioIdlDescriptor } from './types';
import { AudioWorklet, Worklet } from './worklet-core';
import { AudioWorkletNode } from './worklet-node';
import { AudioParamMap } from './worklet-processor';

// ---------------------------------------------------------------------------
// WebIDL conformance pass
//
// The audio classes are hand-written plain constructors, so their interface
// objects, prototypes and members need the exact property attributes and brand
// checks WebIDL requires. Normalising them here keeps the rendering code free
// of boilerplate and gives idlharness the shapes it checks.

export function __idlSetNameLength<T extends object>(fn: T, name: string, length: number): T {
  Object.defineProperty(fn, 'name', { value: name, configurable: true });
  Object.defineProperty(fn, 'length', { value: length, configurable: true });
  return fn;
}

export function __idlInterface(
  ctor: AudioIdlCtor,
  parent: AudioIdlCtor | null | undefined,
  length: number,
): void {
  Object.defineProperty(ctor, 'length', {
    value: length,
    writable: false,
    enumerable: false,
    configurable: true,
  });
  if (parent !== null && parent !== undefined) {
    Object.setPrototypeOf(ctor, parent);
    if (
      Object.getPrototypeOf(
        (ctor as unknown as { prototype: Record<string, unknown> }).prototype,
      ) !== (parent as unknown as { prototype: object }).prototype
    ) {
      Object.setPrototypeOf(
        (ctor as unknown as { prototype: Record<string, unknown> }).prototype,
        (parent as unknown as { prototype: object }).prototype,
      );
    }
  }
  var descriptor = Object.getOwnPropertyDescriptor(ctor, 'prototype');
  if (descriptor !== undefined && descriptor.writable) {
    Object.defineProperty(ctor, 'prototype', { writable: false });
  }
  Object.defineProperty(
    (ctor as unknown as { prototype: Record<string, unknown> }).prototype,
    'constructor',
    {
      value: ctor,
      writable: true,
      enumerable: false,
      configurable: true,
    },
  );
  Object.defineProperty(
    (ctor as unknown as { prototype: Record<string, unknown> }).prototype,
    '__zipAudioBrand_' + ctor.name,
    {
      value: true,
      writable: false,
      enumerable: false,
      configurable: true,
    },
  );
  Object.defineProperty(
    (ctor as unknown as { prototype: Record<string, unknown> }).prototype,
    '__zipAudioPrototype',
    {
      value: true,
      writable: false,
      enumerable: false,
      configurable: true,
    },
  );
  var globalDescriptor = Object.getOwnPropertyDescriptor(globalThis, ctor.name);
  if (globalDescriptor !== undefined) {
    Object.defineProperty(globalThis, ctor.name, {
      value: ctor,
      writable: true,
      enumerable: false,
      configurable: true,
    });
  }
}

export function __idlBrandMatches(ctor: AudioIdlCtor, value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value !== 'object' && typeof value !== 'function') return false;
  if (Object.prototype.hasOwnProperty.call(value, '__zipAudioPrototype')) {
    return false;
  }
  if (value instanceof ctor) return true;
  try {
    return (value as Record<string, unknown>)['__zipAudioBrand_' + ctor.name] === true;
  } catch (ignored) {
    return false;
  }
}

export function __idlAttribute(ctor: AudioIdlCtor, name: string, writable: boolean): void {
  var proto = (ctor as unknown as { prototype: Record<string, unknown> }).prototype;
  var descriptor = Object.getOwnPropertyDescriptor(proto, name);
  if (descriptor === undefined || typeof descriptor.get !== 'function') {
    throw new Error('Missing WebIDL attribute ' + ctor.name + '.' + name);
  }
  var getImpl = descriptor.get!;
  var setImpl = descriptor.set;
  var get = function (this: unknown) {
    if (!__idlBrandMatches(ctor, this)) {
      throw new TypeError('Illegal invocation');
    }
    return getImpl.call(this);
  };
  __idlSetNameLength(get, 'get ' + name, 0);
  var next: AudioIdlDescriptor = {
    get: get,
    set: undefined,
    enumerable: true,
    configurable: true,
  };
  if (writable) {
    if (typeof setImpl !== 'function') {
      throw new Error('Missing WebIDL setter ' + ctor.name + '.' + name);
    }
    var set = function (this: unknown, value: unknown): void {
      if (!__idlBrandMatches(ctor, this)) {
        throw new TypeError('Illegal invocation');
      }
      return setImpl!.call(this, value);
    };
    __idlSetNameLength(set, 'set ' + name, 1);
    next.set = set;
  }
  Object.defineProperty(proto, name, next as PropertyDescriptor);
}

export function __idlOperation(
  ctor: AudioIdlCtor,
  name: string,
  required: number,
  returnsPromise: boolean,
): void {
  var proto = (ctor as unknown as { prototype: Record<string, unknown> }).prototype;
  var descriptor = Object.getOwnPropertyDescriptor(proto, name);
  if (descriptor === undefined || typeof descriptor.value !== 'function') {
    throw new Error('Missing WebIDL operation ' + ctor.name + '.' + name);
  }
  var impl = descriptor.value;
  var wrapper = function (this: unknown) {
    if (!__idlBrandMatches(ctor, this)) {
      if (returnsPromise) {
        return Promise.reject(new TypeError('Illegal invocation'));
      }
      throw new TypeError('Illegal invocation');
    }
    if (arguments.length < required) {
      var error = new TypeError(
        "Failed to execute '" +
          name +
          "': " +
          required +
          (required === 1 ? ' argument' : ' arguments') +
          ' required, but only ' +
          arguments.length +
          ' present',
      );
      if (returnsPromise) {
        return Promise.reject(error);
      }
      throw error;
    }
    return (impl as (...args: unknown[]) => unknown).apply(this, arguments as unknown as unknown[]);
  };
  __idlSetNameLength(wrapper, name, required);
  Object.defineProperty(proto, name, {
    value: wrapper,
    writable: true,
    enumerable: true,
    configurable: true,
  });
}

export function __idlDefineInterface(
  ctor: AudioIdlCtor,
  parent: AudioIdlCtor | null | undefined,
  length: number,
  attributes: (string | [string, boolean?])[],
  operations: [string, number, boolean?][],
): void {
  __idlInterface(ctor, parent, length);
  for (var attributeIndex = 0; attributeIndex < attributes.length; ++attributeIndex) {
    var attribute = attributes[attributeIndex]!;
    if (typeof attribute === 'string') {
      __idlAttribute(ctor, attribute, false);
    } else {
      __idlAttribute(ctor, attribute[0], attribute[1] === true);
    }
  }
  for (var operationIndex = 0; operationIndex < operations.length; ++operationIndex) {
    var operation = operations[operationIndex]!;
    __idlOperation(ctor, operation[0], operation[1], operation[2] === true);
  }
}

export function __zipConformAudioIDL() {
  var RW = true;
  var RO = false;
  __idlDefineInterface(
    BaseAudioContext,
    EventTarget,
    0,
    [
      'destination',
      'sampleRate',
      'currentTime',
      'listener',
      'state',
      'renderQuantumSize',
      'audioWorklet',
      ['onstatechange', RW],
    ],
    [
      ['createAnalyser', 0],
      ['createBiquadFilter', 0],
      ['createBuffer', 3],
      ['createBufferSource', 0],
      ['createChannelMerger', 0],
      ['createChannelSplitter', 0],
      ['createConstantSource', 0],
      ['createConvolver', 0],
      ['createDelay', 0],
      ['createDynamicsCompressor', 0],
      ['createGain', 0],
      ['createIIRFilter', 2],
      ['createOscillator', 0],
      ['createPanner', 0],
      ['createPeriodicWave', 2],
      ['createScriptProcessor', 0],
      ['createStereoPanner', 0],
      ['createWaveShaper', 0],
      ['decodeAudioData', 1, true],
    ],
  );
  __idlDefineInterface(
    AudioContext,
    BaseAudioContext,
    0,
    [
      'baseLatency',
      'outputLatency',
      'sinkId',
      ['onsinkchange', RW],
      ['onerror', RW],
      'playbackStats',
    ],
    [
      ['getOutputTimestamp', 0],
      ['resume', 0, true],
      ['suspend', 0, true],
      ['close', 0, true],
      ['setSinkId', 1, true],
      ['createMediaElementSource', 1],
      ['createMediaStreamSource', 1],
      ['createMediaStreamTrackSource', 1],
      ['createMediaStreamDestination', 0],
    ],
  );
  __idlDefineInterface(AudioSinkInfo, null, 0, ['type'], []);
  __idlDefineInterface(
    OfflineAudioContext,
    BaseAudioContext,
    1,
    ['length', ['oncomplete', RW]],
    [
      ['startRendering', 0, true],
      ['resume', 0, true],
      ['suspend', 1, true],
      ['close', 0, true],
    ],
  );
  __idlDefineInterface(OfflineAudioCompletionEvent, Event, 2, ['renderedBuffer'], []);
  __idlDefineInterface(
    AudioBuffer,
    null,
    1,
    ['sampleRate', 'length', 'duration', 'numberOfChannels'],
    [
      ['getChannelData', 1],
      ['copyFromChannel', 2],
      ['copyToChannel', 2],
    ],
  );
  __idlDefineInterface(
    AudioNode,
    EventTarget,
    0,
    [
      'context',
      'numberOfInputs',
      'numberOfOutputs',
      ['channelCount', RW],
      ['channelCountMode', RW],
      ['channelInterpretation', RW],
    ],
    [
      ['connect', 1],
      ['disconnect', 0],
    ],
  );
  __idlDefineInterface(
    AudioParam,
    null,
    0,
    [['value', RW], ['automationRate', RW], 'defaultValue', 'minValue', 'maxValue'],
    [
      ['setValueAtTime', 2],
      ['linearRampToValueAtTime', 2],
      ['exponentialRampToValueAtTime', 2],
      ['setTargetAtTime', 3],
      ['setValueCurveAtTime', 3],
      ['cancelScheduledValues', 1],
      ['cancelAndHoldAtTime', 1],
    ],
  );
  __idlDefineInterface(
    AudioScheduledSourceNode,
    AudioNode,
    0,
    [['onended', RW]],
    [
      ['start', 0],
      ['stop', 0],
    ],
  );
  __idlDefineInterface(
    AnalyserNode,
    AudioNode,
    1,
    [
      ['fftSize', RW],
      'frequencyBinCount',
      ['minDecibels', RW],
      ['maxDecibels', RW],
      ['smoothingTimeConstant', RW],
    ],
    [
      ['getFloatFrequencyData', 1],
      ['getByteFrequencyData', 1],
      ['getFloatTimeDomainData', 1],
      ['getByteTimeDomainData', 1],
    ],
  );
  __idlDefineInterface(
    AudioBufferSourceNode,
    AudioScheduledSourceNode,
    1,
    [['buffer', RW], 'playbackRate', 'detune', ['loop', RW], ['loopStart', RW], ['loopEnd', RW]],
    [['start', 0]],
  );
  __idlDefineInterface(AudioDestinationNode, AudioNode, 0, ['maxChannelCount'], []);
  __idlDefineInterface(
    AudioListener,
    null,
    0,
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
    ],
    [
      ['setPosition', 3],
      ['setOrientation', 6],
    ],
  );
  __idlDefineInterface(
    AudioProcessingEvent,
    Event,
    2,
    ['playbackTime', 'inputBuffer', 'outputBuffer'],
    [],
  );
  __idlDefineInterface(
    BiquadFilterNode,
    AudioNode,
    1,
    [['type', RW], 'frequency', 'detune', 'Q', 'gain'],
    [['getFrequencyResponse', 3]],
  );
  __idlDefineInterface(ChannelMergerNode, AudioNode, 1, [], []);
  __idlDefineInterface(ChannelSplitterNode, AudioNode, 1, [], []);
  __idlDefineInterface(ConstantSourceNode, AudioScheduledSourceNode, 1, ['offset'], []);
  __idlDefineInterface(
    ConvolverNode,
    AudioNode,
    1,
    [
      ['buffer', RW],
      ['normalize', RW],
    ],
    [],
  );
  __idlDefineInterface(DelayNode, AudioNode, 1, ['delayTime'], []);
  __idlDefineInterface(
    DynamicsCompressorNode,
    AudioNode,
    1,
    ['threshold', 'knee', 'ratio', 'reduction', 'attack', 'release', 'makeupGain'],
    [],
  );
  __idlDefineInterface(GainNode, AudioNode, 1, ['gain'], []);
  __idlDefineInterface(IIRFilterNode, AudioNode, 2, [], [['getFrequencyResponse', 3]]);
  __idlDefineInterface(MediaElementAudioSourceNode, AudioNode, 2, ['mediaElement'], []);
  __idlDefineInterface(MediaStreamAudioDestinationNode, AudioNode, 1, ['stream'], []);
  __idlDefineInterface(MediaStreamAudioSourceNode, AudioNode, 2, ['mediaStream'], []);
  __idlDefineInterface(MediaStreamTrackAudioSourceNode, AudioNode, 2, [], []);
  __idlDefineInterface(
    OscillatorNode,
    AudioScheduledSourceNode,
    1,
    [['type', RW], 'frequency', 'detune'],
    [['setPeriodicWave', 1]],
  );
  __idlDefineInterface(
    PannerNode,
    AudioNode,
    1,
    [
      ['panningModel', RW],
      'positionX',
      'positionY',
      'positionZ',
      'orientationX',
      'orientationY',
      'orientationZ',
      ['distanceModel', RW],
      ['refDistance', RW],
      ['maxDistance', RW],
      ['rolloffFactor', RW],
      ['coneInnerAngle', RW],
      ['coneOuterAngle', RW],
      ['coneOuterGain', RW],
    ],
    [
      ['setPosition', 3],
      ['setOrientation', 3],
    ],
  );
  __idlDefineInterface(PeriodicWave, null, 1, [], []);
  __idlDefineInterface(
    ScriptProcessorNode,
    AudioNode,
    0,
    [['onaudioprocess', RW], 'bufferSize'],
    [],
  );
  __idlDefineInterface(StereoPannerNode, AudioNode, 1, ['pan'], []);
  __idlDefineInterface(
    WaveShaperNode,
    AudioNode,
    1,
    [
      ['curve', RW],
      ['oversample', RW],
    ],
    [],
  );
  __idlDefineInterface(Worklet, null, 0, [], [['addModule', 1, true]]);
  __idlDefineInterface(AudioWorklet, Worklet, 0, ['port'], []);
  __idlDefineInterface(
    AudioParamMap,
    null,
    0,
    ['size'],
    [
      ['get', 1],
      ['has', 1],
      ['keys', 0],
      ['values', 0],
      ['entries', 0],
      ['forEach', 1],
    ],
  );
  Object.defineProperty(AudioParamMap.prototype, Symbol.iterator, {
    value: AudioParamMap.prototype.entries,
    writable: true,
    enumerable: false,
    configurable: true,
  });
  __idlDefineInterface(
    AudioWorkletNode,
    AudioNode,
    2,
    ['parameters', 'port', ['onprocessorerror', RW]],
    [],
  );
  __idlDefineInterface(
    AudioPlaybackStats,
    null,
    0,
    [
      'underrunDuration',
      'underrunEvents',
      'totalDuration',
      'averageLatency',
      'minimumLatency',
      'maximumLatency',
    ],
    [
      ['resetLatency', 0],
      ['toJSON', 0],
    ],
  );
}
