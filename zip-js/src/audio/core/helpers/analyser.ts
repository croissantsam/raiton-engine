import { audioDomError, audioTypeError, hasMember, isObject, toULong } from './base';
import { BaseAudioContext } from './base-context';
import { AudioNode, applyNodeOptions, requireContext } from './node';
import type { AnalyserState } from './types';

// ---------------------------------------------------------------------------
// Analyser

export function AnalyserNode(
  this: AnalyserState,
  context: BaseAudioContext,
  options?: Record<string, unknown>,
): void {
  requireContext(context, 'AnalyserNode');
  AudioNode.call(this, context, 1, 1, 2, 'max', 'speakers');
  this._interfaceName = 'AnalyserNode';
  this._fftSize = 2048;
  this._minDecibels = -100;
  this._maxDecibels = -30;
  this._smoothing = 0.8;
  this._ring = new Float32Array(32768);
  this._write = 0;
  this._magnitudes = new Float32Array(1024);
  applyNodeOptions(this, options);
  if (options !== undefined && isObject(options)) {
    var minDecibels = hasMember(options, 'minDecibels')
      ? Number(options['minDecibels'])
      : this._minDecibels;
    var maxDecibels = hasMember(options, 'maxDecibels')
      ? Number(options['maxDecibels'])
      : this._maxDecibels;
    if (!isFinite(minDecibels) || !isFinite(maxDecibels)) {
      throw audioTypeError('The provided value is not finite');
    }
    if (maxDecibels <= minDecibels) {
      throw audioDomError('IndexSizeError', 'maxDecibels must be greater than minDecibels');
    }
    if (hasMember(options, 'fftSize')) {
      this.fftSize = options['fftSize'] as number;
    }
    this._minDecibels = minDecibels;
    this._maxDecibels = maxDecibels;
    if (hasMember(options, 'smoothingTimeConstant')) {
      this.smoothingTimeConstant = options['smoothingTimeConstant'] as number;
    }
  }
}
AnalyserNode.prototype = Object.create(AudioNode.prototype);
AnalyserNode.prototype.constructor = AnalyserNode;
Object.defineProperty(AnalyserNode.prototype, 'fftSize', {
  get: function (this: AnalyserState) {
    return this._fftSize;
  },
  set: function (this: AnalyserState, value: unknown) {
    var size = toULong(value);
    if (size < 32 || size > 32768 || (size & (size - 1)) !== 0) {
      throw audioDomError('IndexSizeError', 'The FFT size is not a power of two in range');
    }
    this._fftSize = size;
    this._magnitudes = new Float32Array(size / 2);
  },
  configurable: true,
});
Object.defineProperty(AnalyserNode.prototype, 'frequencyBinCount', {
  get: function (this: AnalyserState) {
    return this._fftSize / 2;
  },
  configurable: true,
});
Object.defineProperty(AnalyserNode.prototype, 'minDecibels', {
  get: function (this: AnalyserState) {
    return this._minDecibels;
  },
  set: function (this: AnalyserState, value: unknown) {
    var number = Number(value);
    if (!isFinite(number)) {
      throw audioTypeError('The provided value is not finite');
    }
    if (number >= this._maxDecibels) {
      throw audioDomError('IndexSizeError', 'minDecibels must be less than maxDecibels');
    }
    this._minDecibels = number;
  },
  configurable: true,
});
Object.defineProperty(AnalyserNode.prototype, 'maxDecibels', {
  get: function (this: AnalyserState) {
    return this._maxDecibels;
  },
  set: function (this: AnalyserState, value: unknown) {
    var number = Number(value);
    if (!isFinite(number)) {
      throw audioTypeError('The provided value is not finite');
    }
    if (number <= this._minDecibels) {
      throw audioDomError('IndexSizeError', 'maxDecibels must be greater than minDecibels');
    }
    this._maxDecibels = number;
  },
  configurable: true,
});
Object.defineProperty(AnalyserNode.prototype, 'smoothingTimeConstant', {
  get: function (this: AnalyserState) {
    return this._smoothing;
  },
  set: function (this: AnalyserState, value: unknown) {
    var number = Number(value);
    if (!isFinite(number)) {
      throw audioTypeError('The provided value is not finite');
    }
    if (number < 0 || number > 1) {
      throw audioDomError('IndexSizeError', 'The smoothing time constant is out of range');
    }
    this._smoothing = number;
  },
  configurable: true,
});

// An in-place iterative radix-2 FFT.
export function fft(real: Float64Array, imag: Float64Array) {
  var size = real.length;
  for (var index = 1, reverse = 0; index < size; ++index) {
    var bit = size >> 1;
    for (; reverse & bit; bit >>= 1) {
      reverse ^= bit;
    }
    reverse ^= bit;
    if (index < reverse) {
      var swap = real[index]!;
      real[index] = real[reverse]!;
      real[reverse] = swap;
      swap = imag[index]!;
      imag[index] = imag[reverse]!;
      imag[reverse] = swap;
    }
  }
  for (var length = 2; length <= size; length <<= 1) {
    var angle = (-2 * Math.PI) / length;
    var wReal = Math.cos(angle);
    var wImag = Math.sin(angle);
    for (var start = 0; start < size; start += length) {
      var currentReal = 1;
      var currentImag = 0;
      for (var offset = 0; offset < length / 2; ++offset) {
        var upper = start + offset;
        var lower = upper + length / 2;
        var realPart = real[lower]! * currentReal - imag[lower]! * currentImag;
        var imagPart = real[lower]! * currentImag + imag[lower]! * currentReal;
        real[lower] = real[upper]! - realPart;
        imag[lower] = imag[upper]! - imagPart;
        real[upper]! += realPart;
        imag[upper]! += imagPart;
        var nextReal = currentReal * wReal - currentImag * wImag;
        currentImag = currentReal * wImag + currentImag * wReal;
        currentReal = nextReal;
      }
    }
  }
}

AnalyserNode.prototype._process = function (
  this: AnalyserState,
  inputs: (Float32Array[] | null)[],
  outputs: Float32Array[][],
  start: number,
  count: number,
) {
  var input = inputs[0];
  var output = outputs[0]!;
  var activeInput = input !== null && input !== undefined && input.length > 0 ? input : null;
  var active = activeInput !== null;
  var first = activeInput !== null ? activeInput[0] : undefined;
  var length = count === undefined ? (first !== undefined ? first.length : 128) : count;
  if (activeInput !== null) {
    for (var channel = 0; channel < output.length; ++channel) {
      var into = output[channel]!;
      var source = activeInput[Math.min(channel, activeInput.length - 1)]!;
      for (var index = 0; index < length; ++index) {
        into[index] = source[index]!;
      }
    }
  } else {
    for (var silentChannel = 0; silentChannel < output.length; ++silentChannel) {
      output[silentChannel]!.fill(0);
    }
  }
  var from = active ? activeInput![0] : null;
  for (var sample = 0; sample < length; ++sample) {
    this._ring[this._write] = from === null || from === undefined ? 0 : from[sample]!;
    this._write = (this._write + 1) % this._ring.length;
  }
  var size = this._fftSize;
  var real = new Float64Array(size);
  var imag = new Float64Array(size);
  for (var index = 0; index < size; ++index) {
    var position = (this._write - size + index + this._ring.length) % this._ring.length;
    var window = 0.5 * (1 - Math.cos((2 * Math.PI * index) / (size - 1)));
    real[index] = this._ring[position]! * window;
  }
  fft(real, imag);
  var bins = this._magnitudes;
  var smoothing = this._smoothing;
  for (var index = 0; index < bins.length; ++index) {
    var magnitude = Math.sqrt(real[index]! * real[index]! + imag[index]! * imag[index]!);
    bins[index] = bins[index]! * smoothing + magnitude * (1 - smoothing);
  }
};

AnalyserNode.prototype.getFloatFrequencyData = function (this: AnalyserState, array: Float32Array) {
  if (this._context && typeof this._context._advanceRealtimeForRead === 'function') {
    this._context._advanceRealtimeForRead();
  }
  var bins = this._magnitudes;
  for (var index = 0; index < array.length; ++index) {
    var magnitude = index < bins.length ? bins[index]! : 0;
    if (!(magnitude > 0)) {
      array[index] = -Infinity;
      continue;
    }
    var db = 20 * Math.log10(magnitude);
    array[index] = db < this._minDecibels ? this._minDecibels : db;
  }
};
AnalyserNode.prototype.getByteFrequencyData = function (this: AnalyserState, array: Uint8Array) {
  if (this._context && typeof this._context._advanceRealtimeForRead === 'function') {
    this._context._advanceRealtimeForRead();
  }
  var bins = this._magnitudes;
  var range = this._maxDecibels - this._minDecibels;
  for (var index = 0; index < array.length; ++index) {
    var magnitude = index < bins.length ? bins[index]! : 0;
    var db = 20 * Math.log10(Math.max(magnitude, 1e-12));
    var normalized = (db - this._minDecibels) / range;
    if (normalized < 0) {
      normalized = 0;
    }
    if (normalized > 1) {
      normalized = 1;
    }
    array[index] = Math.round(normalized * 255);
  }
};
AnalyserNode.prototype.getFloatTimeDomainData = function (
  this: AnalyserState,
  array: Float32Array,
) {
  if (this._context && typeof this._context._advanceRealtimeForRead === 'function') {
    this._context._advanceRealtimeForRead();
  }
  for (var index = 0; index < array.length; ++index) {
    var position = (this._write - array.length + index + this._ring.length) % this._ring.length;
    array[index] = this._ring[position]!;
  }
};
AnalyserNode.prototype.getByteTimeDomainData = function (this: AnalyserState, array: Uint8Array) {
  for (var index = 0; index < array.length; ++index) {
    var position = (this._write - array.length + index + this._ring.length) % this._ring.length;
    var value = this._ring[position]!;
    if (value < -1) {
      value = -1;
    }
    if (value > 1) {
      value = 1;
    }
    array[index] = Math.round((value + 1) * 127.5);
  }
};
