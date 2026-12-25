import { __audioInternal, audioTypeError } from './base';
import { AudioParam } from './param';
import type { AudioParamMapState, WorkletConstruction, WorkletProcessorState } from './types';

// The AudioWorklet: its global scope, processors, ports and parameter map.
// The processor code runs in the page realm through a scope object, so no V8
// context or host bridge beyond the module loader is needed.

export var __workletConstruction: WorkletConstruction | null = null;

// Sets the construction record of the worklet node being built.
export function setWorkletConstruction(value: WorkletConstruction | null): void {
  __workletConstruction = value;
}

export function AudioWorkletProcessor(this: WorkletProcessorState) {
  if (!(this instanceof AudioWorkletProcessor)) {
    throw audioTypeError(
      "Failed to construct 'AudioWorkletProcessor': constructor requires 'new'.",
    );
  }
  var construction = __workletConstruction;
  if (construction === null || construction.used) {
    throw audioTypeError(
      "Failed to construct 'AudioWorkletProcessor': a processor was already constructed for this node.",
    );
  }
  construction.used = true;
  Object.defineProperty(this, '_port', {
    value: construction.port,
    writable: true,
    configurable: true,
  });
}
AudioWorkletProcessor.prototype = Object.create(Object.prototype);
AudioWorkletProcessor.prototype.constructor = AudioWorkletProcessor;
Object.defineProperty(AudioWorkletProcessor.prototype, 'port', {
  get: function (this: WorkletProcessorState) {
    return this._port;
  },
  configurable: true,
});
Object.defineProperty(AudioWorkletProcessor.prototype, Symbol.toStringTag, {
  value: 'AudioWorkletProcessor',
  configurable: true,
});

export function AudioParamMap(
  this: AudioParamMapState,
  entries: Iterable<[string, AudioParam]>,
  token: unknown,
) {
  if (token !== __audioInternal) {
    throw audioTypeError('Illegal constructor');
  }
  this._map = new Map(entries);
}
Object.defineProperty(AudioParamMap.prototype, 'size', {
  get: function (this: AudioParamMapState) {
    return this._map.size;
  },
  configurable: true,
});
AudioParamMap.prototype.get = function (this: AudioParamMapState, key: unknown) {
  return this._map.get(String(key));
};
AudioParamMap.prototype.has = function (this: AudioParamMapState, key: unknown) {
  return this._map.has(String(key));
};
AudioParamMap.prototype.keys = function (this: AudioParamMapState) {
  return this._map.keys();
};
AudioParamMap.prototype.values = function (this: AudioParamMapState) {
  return this._map.values();
};
AudioParamMap.prototype.entries = function (this: AudioParamMapState) {
  return this._map.entries();
};
AudioParamMap.prototype.forEach = function (
  this: AudioParamMapState,
  callback: (value: AudioParam, key: string, map: Map<string, AudioParam>) => void,
  thisArg: unknown,
): void {
  var map = this._map;
  map.forEach(function (this: Map<string, AudioParam>, value: AudioParam, key: string) {
    callback.call(thisArg, value, key, this);
  }, this);
};
AudioParamMap.prototype[Symbol.iterator] = function (this: AudioParamMapState) {
  return this._map[Symbol.iterator]();
};
Object.defineProperty(AudioParamMap.prototype, Symbol.toStringTag, {
  value: 'AudioParamMap',
  configurable: true,
});
