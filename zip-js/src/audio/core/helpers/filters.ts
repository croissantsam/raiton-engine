import {
  MOST_POSITIVE_FLOAT,
  audioDomError,
  audioTypeError,
  f32,
  hasMember,
  isObject,
  toCurveValues,
} from './base';
import { BaseAudioContext } from './base-context';
import { AudioNode, applyNodeOptions, checkEnum, requireContext } from './node';
import { audioNewParam } from './param';
import type { BiquadFilterState, IIRFilterState, WaveShaperState } from './types';

// ---------------------------------------------------------------------------
// Biquad filter

export var BIQUAD_TYPES: Record<string, boolean> = {
  lowpass: true,
  highpass: true,
  bandpass: true,
  lowshelf: true,
  highshelf: true,
  peaking: true,
  notch: true,
  allpass: true,
};

export function BiquadFilterNode(
  this: BiquadFilterState,
  context: BaseAudioContext,
  options?: Record<string, unknown>,
) {
  requireContext(context, 'BiquadFilterNode');
  AudioNode.call(this, context, 1, 1, 2, 'max', 'speakers');
  this._interfaceName = 'BiquadFilterNode';
  this._type = 'lowpass';
  var rate = context._sampleRate;
  this['__param_frequency'] = audioNewParam(this, 'frequency', 350, 0, rate / 2, 'a-rate', false);
  this['__param_detune'] = audioNewParam(
    this,
    'detune',
    0,
    -Math.fround(1200 * Math.log2(MOST_POSITIVE_FLOAT)),
    Math.fround(1200 * Math.log2(MOST_POSITIVE_FLOAT)),
    'a-rate',
    false,
  );
  this['__param_Q'] = audioNewParam(
    this,
    'Q',
    1,
    -MOST_POSITIVE_FLOAT,
    MOST_POSITIVE_FLOAT,
    'a-rate',
    false,
  );
  this['__param_gain'] = audioNewParam(
    this,
    'gain',
    0,
    -MOST_POSITIVE_FLOAT,
    Math.fround(40 * Math.fround(Math.log10(MOST_POSITIVE_FLOAT))),
    'a-rate',
    false,
  );
  this._state = [new Float64Array(4), new Float64Array(4)];
  applyNodeOptions(this, options);
  if (options !== undefined && isObject(options)) {
    if (hasMember(options, 'type')) {
      checkEnum(options['type'] as string, BIQUAD_TYPES, 'biquad filter type');
      this.type = options['type'] as string;
    }
    if (hasMember(options, 'frequency')) {
      this.frequency.value = options['frequency'] as number;
    }
    if (hasMember(options, 'detune')) {
      this.detune.value = options['detune'] as number;
    }
    if (hasMember(options, 'Q')) {
      this.Q.value = options['Q'] as number;
    }
    if (hasMember(options, 'gain')) {
      this.gain.value = options['gain'] as number;
    }
  }
}
BiquadFilterNode.prototype = Object.create(AudioNode.prototype);
BiquadFilterNode.prototype.constructor = BiquadFilterNode;

Object.defineProperty(BiquadFilterNode.prototype, 'type', {
  get: function (this: BiquadFilterState) {
    return this._type;
  },
  set: function (this: BiquadFilterState, value: string) {
    if (!BIQUAD_TYPES[value]) {
      return;
    }
    this._type = value;
  },
  configurable: true,
});

// The RBJ audio EQ cookbook coefficients.
export function biquadCoefficients(
  type: string,
  frequency: number,
  detune: number,
  q: number,
  gain: number,
  sampleRate: number,
): number[] {
  var f0 = frequency * Math.pow(2, detune / 1200);
  var nyquist = sampleRate / 2;
  if (f0 !== f0) {
    f0 = 0;
  }
  if (f0 < 0) {
    f0 = 0;
  }
  if (f0 > nyquist) {
    f0 = nyquist;
  }
  var freq = nyquist > 0 ? f0 / nyquist : 0;
  var A = Math.pow(10, gain / 40);
  var b0 = 0;
  var b1 = 0;
  var b2 = 0;
  var a0 = 1;
  var a1 = 0;
  var a2 = 0;
  if (type === 'lowpass') {
    if (freq == 1) {
      b0 = 1;
    } else {
      var theta = Math.PI * freq;
      var alpha = Math.sin(theta) / (2 * Math.pow(10, q / 20));
      var cosw = Math.cos(theta);
      var beta = (1 - cosw) / 2;
      b0 = beta;
      b1 = 2 * beta;
      b2 = beta;
      a0 = 1 + alpha;
      a1 = -2 * cosw;
      a2 = 1 - alpha;
    }
  } else if (type === 'highpass') {
    if (freq == 1) {
      b0 = 0;
    } else if (freq == 0) {
      b0 = 1;
    } else {
      var thetaH = Math.PI * freq;
      var alphaH = Math.sin(thetaH) / (2 * Math.pow(10, q / 20));
      var cosH = Math.cos(thetaH);
      var betaH = (1 + cosH) / 2;
      b0 = betaH;
      b1 = -2 * betaH;
      b2 = betaH;
      a0 = 1 + alphaH;
      a1 = -2 * cosH;
      a2 = 1 - alphaH;
    }
  } else if (type === 'bandpass') {
    if (freq > 0 && freq < 1) {
      if (q > 0) {
        var w0 = Math.PI * freq;
        var alphaB = Math.sin(w0) / (2 * q);
        var k = Math.cos(w0);
        b0 = alphaB;
        b1 = 0;
        b2 = -alphaB;
        a0 = 1 + alphaB;
        a1 = -2 * k;
        a2 = 1 - alphaB;
      } else {
        b0 = 1;
        b1 = 0;
        b2 = 0;
        a1 = 0;
        a2 = 0;
      }
    }
  } else if (type === 'notch') {
    if (freq > 0 && freq < 1) {
      if (q > 0) {
        var w0N = Math.PI * freq;
        var alphaN = Math.sin(w0N) / (2 * q);
        var kN = Math.cos(w0N);
        b0 = 1;
        b1 = -2 * kN;
        b2 = 1;
        a0 = 1 + alphaN;
        a1 = -2 * kN;
        a2 = 1 - alphaN;
      } else {
        b0 = 0;
        b1 = 0;
        b2 = 0;
        a1 = 0;
        a2 = 0;
      }
    } else {
      b0 = 1;
      b1 = 0;
      b2 = 0;
      a1 = 0;
      a2 = 0;
    }
  } else if (type === 'allpass') {
    if (freq > 0 && freq < 1) {
      if (q > 0) {
        var w0A = Math.PI * freq;
        var alphaA = Math.sin(w0A) / (2 * q);
        var kA = Math.cos(w0A);
        b0 = 1 - alphaA;
        b1 = -2 * kA;
        b2 = 1 + alphaA;
        a0 = 1 + alphaA;
        a1 = -2 * kA;
        a2 = 1 - alphaA;
      } else {
        b0 = -1;
        b1 = 0;
        b2 = 0;
        a1 = 0;
        a2 = 0;
      }
    } else {
      b0 = 1;
      b1 = 0;
      b2 = 0;
      a1 = 0;
      a2 = 0;
    }
  } else if (type === 'peaking') {
    if (freq > 0 && freq < 1) {
      if (q > 0) {
        var w0P = Math.PI * freq;
        var alphaP = Math.sin(w0P) / (2 * q);
        var kP = Math.cos(w0P);
        b0 = 1 + alphaP * A;
        b1 = -2 * kP;
        b2 = 1 - alphaP * A;
        a0 = 1 + alphaP / A;
        a1 = -2 * kP;
        a2 = 1 - alphaP / A;
      } else {
        b0 = A * A;
        b1 = 0;
        b2 = 0;
        a1 = 0;
        a2 = 0;
      }
    } else {
      b0 = 1;
      b1 = 0;
      b2 = 0;
      a1 = 0;
      a2 = 0;
    }
  } else if (type === 'lowshelf') {
    if (freq == 1) {
      b0 = A * A;
      b1 = 0;
      b2 = 0;
      a1 = 0;
      a2 = 0;
    } else if (freq == 0) {
      b0 = 1;
      b1 = 0;
      b2 = 0;
      a1 = 0;
      a2 = 0;
    } else {
      var w0L = Math.PI * freq;
      var S = 1;
      var alphaL = (1 / 2) * Math.sin(w0L) * Math.sqrt((A + 1 / A) * (1 / S - 1) + 2);
      var kL = Math.cos(w0L);
      var k2L = 2 * Math.sqrt(A) * alphaL;
      var Ap1 = A + 1;
      var Am1 = A - 1;
      b0 = A * (Ap1 - Am1 * kL + k2L);
      b1 = 2 * A * (Am1 - Ap1 * kL);
      b2 = A * (Ap1 - Am1 * kL - k2L);
      a0 = Ap1 + Am1 * kL + k2L;
      a1 = -2 * (Am1 + Ap1 * kL);
      a2 = Ap1 + Am1 * kL - k2L;
    }
  } else {
    if (freq == 1) {
      b0 = 1;
      b1 = 0;
      b2 = 0;
      a1 = 0;
      a2 = 0;
    } else if (freq > 0) {
      var w0H = Math.PI * freq;
      var SH = 1;
      var alphaHS = 0.5 * Math.sin(w0H) * Math.sqrt((A + 1 / A) * (1 / SH - 1) + 2);
      var kH = Math.cos(w0H);
      var k2H = 2 * Math.sqrt(A) * alphaHS;
      var Ap1H = A + 1;
      var Am1H = A - 1;
      b0 = A * (Ap1H + Am1H * kH + k2H);
      b1 = -2 * A * (Am1H + Ap1H * kH);
      b2 = A * (Ap1H + Am1H * kH - k2H);
      a0 = Ap1H - Am1H * kH + k2H;
      a1 = 2 * (Am1H - Ap1H * kH);
      a2 = Ap1H - Am1H * kH - k2H;
    } else {
      b0 = A * A;
      b1 = 0;
      b2 = 0;
      a1 = 0;
      a2 = 0;
    }
  }
  var scale = 1 / a0;
  return [b0 * scale, b1 * scale, b2 * scale, a1 * scale, a2 * scale];
}

BiquadFilterNode.prototype._coefficients = function (
  this: BiquadFilterState,
  index: number,
  sampleRate: number,
): number[] {
  var frequency = this.frequency.sampleValue(index, sampleRate);
  var detune = this.detune.sampleValue(index, sampleRate);
  var q = this.Q.sampleValue(index, sampleRate);
  var gain = this.gain.sampleValue(index, sampleRate);
  return biquadCoefficients(this._type, frequency, detune, q, gain, sampleRate);
};

BiquadFilterNode.prototype._process = function (
  this: BiquadFilterState,
  inputs: Float32Array[][],
  outputs: Float32Array[][],
  start: number,
  count: number,
) {
  var input = inputs[0]!;
  var output = outputs[0]!;
  var rate = this._context._sampleRate;
  while (this._state.length < output.length) {
    this._state.push(new Float64Array(4));
  }
  for (var channel = 0; channel < output.length; ++channel) {
    var into = output[channel]!;
    var from = input === null ? null : input[Math.min(channel, input.length - 1)]!;
    var state = this._state[channel]!;
    var x1 = state[0]!;
    var x2 = state[1]!;
    var y1 = state[2]!;
    var y2 = state[3]!;
    for (var index = 0; index < count; ++index) {
      var coefficients = this._coefficients(index, rate);
      var b0 = coefficients[0]!;
      var b1 = coefficients[1]!;
      var b2 = coefficients[2]!;
      var a1 = coefficients[3]!;
      var a2 = coefficients[4]!;
      var dry = from === null ? 0 : from[index]!;
      var value = b0 * dry + b1 * x1 + b2 * x2;
      value -= a1 * y1 + a2 * y2;
      x2 = x1;
      x1 = dry;
      y2 = y1;
      y1 = value;
      into[index] = f32(into[index]! + value);
    }
    state[0] = x1;
    state[1] = x2;
    state[2] = y1;
    state[3] = y2;
  }
};

BiquadFilterNode.prototype.getFrequencyResponse = function (
  this: BiquadFilterState,
  frequencyHz: Float32Array,
  magResponse: Float32Array,
  phaseResponse: Float32Array,
) {
  if (
    !(frequencyHz instanceof Float32Array) ||
    !(magResponse instanceof Float32Array) ||
    !(phaseResponse instanceof Float32Array)
  ) {
    throw audioTypeError(
      "Failed to execute 'getFrequencyResponse': the provided value is not of type 'Float32Array'",
    );
  }
  if (frequencyHz.length !== magResponse.length || frequencyHz.length !== phaseResponse.length) {
    throw audioDomError('InvalidAccessError', 'The response arrays do not have the same length');
  }
  var rate = this._context._sampleRate;
  var coefficients = this._coefficients(0, rate);
  var b0 = coefficients[0]!;
  var b1 = coefficients[1]!;
  var b2 = coefficients[2]!;
  var a1 = coefficients[3]!;
  var a2 = coefficients[4]!;
  for (var index = 0; index < frequencyHz.length; ++index) {
    var frequency = frequencyHz[index]!;
    if (!(frequency >= 0 && frequency <= rate / 2)) {
      magResponse[index] = NaN;
      phaseResponse[index] = NaN;
      continue;
    }
    var w = (2 * Math.PI * frequency) / rate;
    var cos1 = Math.cos(w);
    var sin1 = Math.sin(w);
    var cos2 = Math.cos(2 * w);
    var sin2 = Math.sin(2 * w);
    var real = b0 + b1 * cos1 + b2 * cos2;
    var imag = -(b1 * sin1 + b2 * sin2);
    var aReal = 1 + a1 * cos1 + a2 * cos2;
    var aImag = -(a1 * sin1 + a2 * sin2);
    var denominator = aReal * aReal + aImag * aImag;
    var numerator = real * real + imag * imag;
    magResponse[index] = Math.sqrt(numerator / denominator);
    phaseResponse[index] = Math.atan2(imag, real) - Math.atan2(aImag, aReal);
  }
};

export function IIRFilterNode(
  this: IIRFilterState,
  context: BaseAudioContext,
  options?: unknown,
): void {
  requireContext(context, 'IIRFilterNode');
  if (!isObject(options)) {
    throw audioTypeError(
      "Failed to construct 'IIRFilterNode': the provided value is not of type 'IIRFilterOptions'",
    );
  }
  var feedforward = options['feedforward'];
  var feedback = options['feedback'];
  if (
    feedforward === undefined ||
    feedback === undefined ||
    feedforward === null ||
    feedback === null
  ) {
    throw audioTypeError("Failed to construct 'IIRFilterNode': required member is not present");
  }
  var ff = Array.from(feedforward as ArrayLike<unknown>, Number);
  var fb = Array.from(feedback as ArrayLike<unknown>, Number);
  if (ff.length < 1 || fb.length < 1) {
    throw audioDomError('NotSupportedError', 'The filter coefficients are empty');
  }
  if (ff.length > 20 || fb.length > 20) {
    throw audioDomError('NotSupportedError', 'The filter has too many coefficients');
  }
  for (var coefficient = 0; coefficient < ff.length; ++coefficient) {
    if (!isFinite(ff[coefficient]!)) {
      throw audioTypeError('The feedforward coefficients must be finite');
    }
  }
  for (var coefficient = 0; coefficient < fb.length; ++coefficient) {
    if (!isFinite(fb[coefficient]!)) {
      throw audioTypeError('The feedback coefficients must be finite');
    }
  }
  var nonZero = false;
  for (var index = 0; index < ff.length; ++index) {
    if (ff[index] !== 0) {
      nonZero = true;
    }
  }
  if (!nonZero) {
    throw audioDomError('InvalidStateError', 'The feedforward coefficients are all zero');
  }
  if (fb[0] === 0) {
    throw audioDomError('InvalidStateError', 'The first feedback coefficient is zero');
  }
  AudioNode.call(this, context, 1, 1, 2, 'max', 'speakers');
  this._interfaceName = 'IIRFilterNode';
  this._feedforward = ff;
  this._feedback = fb;
  this._states = [];
  applyNodeOptions(this, options);
}
IIRFilterNode.prototype = Object.create(AudioNode.prototype);
IIRFilterNode.prototype.constructor = IIRFilterNode;
IIRFilterNode.prototype._process = function (
  this: IIRFilterState,
  inputs: (Float32Array[] | null)[],
  outputs: Float32Array[][],
) {
  var input = inputs[0];
  var output = outputs[0]!;
  var ff = this._feedforward;
  var fb = this._feedback;
  var a0 = fb[0]!;
  while (this._states.length < output.length) {
    this._states.push({ x: new Float64Array(ff.length), y: new Float64Array(fb.length) });
  }
  for (var channel = 0; channel < output.length; ++channel) {
    var from =
      input === null || input === undefined ? null : input[Math.min(channel, input.length - 1)];
    var into = output[channel]!;
    var state = this._states[channel]!;
    var x = state.x;
    var y = state.y;
    for (var index = 0; index < into.length; ++index) {
      var dry = from === null || from === undefined ? 0 : from[index]!;
      for (var shift = x.length - 1; shift > 0; --shift) {
        x[shift] = x[shift - 1]!;
      }
      x[0] = dry;
      var value = 0;
      for (var term = 0; term < ff.length; ++term) {
        value += ff[term]! * x[term]!;
      }
      for (var feedbackTerm = 1; feedbackTerm < fb.length; ++feedbackTerm) {
        value -= fb[feedbackTerm]! * y[feedbackTerm - 1]!;
      }
      if (a0 !== 1) {
        value = value / a0;
      }
      for (var shift = y.length - 1; shift > 0; --shift) {
        y[shift] = y[shift - 1]!;
      }
      y[0] = value;
      into[index] = f32(into[index]! + value);
    }
  }
};
IIRFilterNode.prototype.getFrequencyResponse = function (
  this: IIRFilterState,
  frequencyHz: Float32Array,
  magResponse: Float32Array,
  phaseResponse: Float32Array,
) {
  if (
    !(frequencyHz instanceof Float32Array) ||
    !(magResponse instanceof Float32Array) ||
    !(phaseResponse instanceof Float32Array)
  ) {
    throw audioTypeError('The response arrays must be Float32Array');
  }
  if (magResponse.length !== frequencyHz.length || phaseResponse.length !== frequencyHz.length) {
    throw audioDomError('InvalidAccessError', 'The response arrays must have the same length');
  }
  var rate = this._context._sampleRate;
  var ff = this._feedforward;
  var fb = this._feedback;
  for (var index = 0; index < frequencyHz.length; ++index) {
    var frequency = frequencyHz[index]!;
    if (!(frequency >= 0 && frequency <= rate / 2)) {
      magResponse[index] = NaN;
      phaseResponse[index] = NaN;
      continue;
    }
    var w = (2 * Math.PI * frequency) / rate;
    var real = 0;
    var imag = 0;
    for (var term = 0; term < ff.length; ++term) {
      real += ff[term]! * Math.cos(-w * term);
      imag += ff[term]! * Math.sin(-w * term);
    }
    var aReal = 0;
    var aImag = 0;
    for (var term = 0; term < fb.length; ++term) {
      aReal += fb[term]! * Math.cos(-w * term);
      aImag += fb[term]! * Math.sin(-w * term);
    }
    var denominator = aReal * aReal + aImag * aImag;
    magResponse[index] = Math.sqrt((real * real + imag * imag) / denominator);
    phaseResponse[index] = Math.atan2(imag, real) - Math.atan2(aImag, aReal);
  }
};

// ---------------------------------------------------------------------------
// Wave shaper

export function WaveShaperNode(
  this: WaveShaperState,
  context: BaseAudioContext,
  options?: Record<string, unknown>,
): void {
  requireContext(context, 'WaveShaperNode');
  AudioNode.call(this, context, 1, 1, 2, 'max', 'speakers');
  this._interfaceName = 'WaveShaperNode';
  this._curve = null;
  this._oversample = 'none';
  applyNodeOptions(this, options);
  if (options !== undefined && isObject(options)) {
    if (hasMember(options, 'curve')) {
      this.curve = options['curve'] as Float32Array | null;
    }
    if (hasMember(options, 'oversample')) {
      checkEnum(
        options['oversample'] as string,
        { none: true, '2x': true, '4x': true },
        'oversample type',
      );
      this.oversample = options['oversample'] as string;
    }
  }
}
WaveShaperNode.prototype = Object.create(AudioNode.prototype);
WaveShaperNode.prototype.constructor = WaveShaperNode;
Object.defineProperty(WaveShaperNode.prototype, 'curve', {
  get: function (this: WaveShaperState) {
    return this._curve;
  },
  set: function (this: WaveShaperState, value: unknown) {
    if (value === null) {
      this._curve = null;
      return;
    }
    this._curve = toCurveValues(value, 'The curve is not a sequence of numbers');
  },
  configurable: true,
});
Object.defineProperty(WaveShaperNode.prototype, 'oversample', {
  get: function (this: WaveShaperState) {
    return this._oversample;
  },
  set: function (this: WaveShaperState, value: unknown) {
    if (value !== 'none' && value !== '2x' && value !== '4x') {
      return;
    }
    this._oversample = value;
  },
  configurable: true,
});
WaveShaperNode.prototype._process = function (
  this: WaveShaperState,
  inputs: (Float32Array[] | null)[],
  outputs: Float32Array[][],
) {
  var input = inputs[0];
  var output = outputs[0]!;
  var curve = this._curve;
  for (var channel = 0; channel < output.length; ++channel) {
    var into = output[channel]!;
    var from =
      input === null || input === undefined ? null : input[Math.min(channel, input.length - 1)];
    for (var index = 0; index < into.length; ++index) {
      var dry = from === null || from === undefined ? 0 : from[index]!;
      var value: number;
      if (curve === null || curve.length < 2) {
        value = dry;
      } else {
        var position = ((dry + 1) / 2) * (curve.length - 1);
        if (position < 0) {
          position = 0;
        }
        if (position > curve.length - 1) {
          position = curve.length - 1;
        }
        var lower = Math.floor(position);
        var upper = Math.min(lower + 1, curve.length - 1);
        var fraction = position - lower;
        value = curve[lower]! + (curve[upper]! - curve[lower]!) * fraction;
      }
      into[index] = f32(into[index]! + value);
    }
  }
};
