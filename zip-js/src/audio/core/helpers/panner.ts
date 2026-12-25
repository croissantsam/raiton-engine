import {
  MOST_POSITIVE_FLOAT,
  audioDomError,
  audioRangeError,
  f32,
  hasMember,
  isObject,
  toFloat,
} from './base';
import { BaseAudioContext } from './base-context';
import { AudioNode, applyNodeOptions, checkEnum, requireContext } from './node';
import { AudioParam, audioNewParam } from './param';
import type { ListenerParams, PannerState } from './types';

// ---------------------------------------------------------------------------
// Panner

export function PannerNode(
  this: PannerState,
  context: BaseAudioContext,
  options?: Record<string, unknown>,
) {
  requireContext(context, 'PannerNode');
  this._maxChannelCount = 2;
  this._forbiddenChannelCountModes = { max: true };
  AudioNode.call(this, context, 1, 1, 2, 'clamped-max', 'speakers');
  this._interfaceName = 'PannerNode';
  this._panningModel = 'equalpower';
  this._distanceModel = 'inverse';
  this._refDistance = 1;
  this._maxDistance = 10000;
  this._rolloff = 1;
  this._coneInner = 360;
  this._coneOuter = 360;
  this._coneOuterGain = 0;
  this['__param_positionX'] = audioNewParam(
    this,
    'positionX',
    0,
    -MOST_POSITIVE_FLOAT,
    MOST_POSITIVE_FLOAT,
    'a-rate',
    false,
  );
  this['__param_positionY'] = audioNewParam(
    this,
    'positionY',
    0,
    -MOST_POSITIVE_FLOAT,
    MOST_POSITIVE_FLOAT,
    'a-rate',
    false,
  );
  this['__param_positionZ'] = audioNewParam(
    this,
    'positionZ',
    0,
    -MOST_POSITIVE_FLOAT,
    MOST_POSITIVE_FLOAT,
    'a-rate',
    false,
  );
  this['__param_orientationX'] = audioNewParam(
    this,
    'orientationX',
    1,
    -MOST_POSITIVE_FLOAT,
    MOST_POSITIVE_FLOAT,
    'a-rate',
    false,
  );
  this['__param_orientationY'] = audioNewParam(
    this,
    'orientationY',
    0,
    -MOST_POSITIVE_FLOAT,
    MOST_POSITIVE_FLOAT,
    'a-rate',
    false,
  );
  this['__param_orientationZ'] = audioNewParam(
    this,
    'orientationZ',
    0,
    -MOST_POSITIVE_FLOAT,
    MOST_POSITIVE_FLOAT,
    'a-rate',
    false,
  );
  applyNodeOptions(this, options);
  if (options !== undefined && isObject(options)) {
    if (hasMember(options, 'panningModel')) {
      checkEnum(
        (options as { panningModel?: string }).panningModel!,
        { equalpower: true, HRTF: true },
        'panning model',
      );
      this.panningModel = (options as { panningModel?: string }).panningModel!;
    }
    if (hasMember(options, 'distanceModel')) {
      checkEnum(
        (options as { distanceModel?: string }).distanceModel!,
        { linear: true, inverse: true, exponential: true },
        'distance model',
      );
      this.distanceModel = (options as { distanceModel?: string }).distanceModel!;
    }
    var names: string[] = [
      'positionX',
      'positionY',
      'positionZ',
      'orientationX',
      'orientationY',
      'orientationZ',
    ];
    for (var index = 0; index < names.length; ++index) {
      if (hasMember(options, names[index]!)) {
        (this as unknown as Record<string, AudioParam>)[names[index]!]!.value = options[
          names[index]!
        ] as number;
      }
    }
    if (hasMember(options, 'refDistance')) {
      this.refDistance = options['refDistance'] as number;
    }
    if (hasMember(options, 'maxDistance')) {
      this.maxDistance = options['maxDistance'] as number;
    }
    if (hasMember(options, 'rolloffFactor')) {
      this.rolloffFactor = options['rolloffFactor'] as number;
    }
    if (hasMember(options, 'coneInnerAngle')) {
      this.coneInnerAngle = options['coneInnerAngle'] as number;
    }
    if (hasMember(options, 'coneOuterAngle')) {
      this.coneOuterAngle = options['coneOuterAngle'] as number;
    }
    if (hasMember(options, 'coneOuterGain')) {
      this.coneOuterGain = options['coneOuterGain'] as number;
    }
  }
}
PannerNode.prototype = Object.create(AudioNode.prototype);
PannerNode.prototype.constructor = PannerNode;
Object.defineProperty(PannerNode.prototype, 'panningModel', {
  get: function (this: PannerState) {
    return this._panningModel;
  },
  set: function (this: PannerState, value: string) {
    if (value !== 'equalpower' && value !== 'HRTF') {
      return;
    }
    this._panningModel = value;
  },
  configurable: true,
});
Object.defineProperty(PannerNode.prototype, 'distanceModel', {
  get: function (this: PannerState) {
    return this._distanceModel;
  },
  set: function (this: PannerState, value: string) {
    if (value !== 'linear' && value !== 'inverse' && value !== 'exponential') {
      return;
    }
    this._distanceModel = value;
  },
  configurable: true,
});
Object.defineProperty(PannerNode.prototype, 'refDistance', {
  get: function (this: PannerState) {
    return this._refDistance;
  },
  set: function (this: PannerState, value: unknown) {
    var number = Number(value);
    if (!isFinite(number) || number < 0) {
      throw audioRangeError('The reference distance is invalid');
    }
    this._refDistance = number;
  },
  configurable: true,
});
Object.defineProperty(PannerNode.prototype, 'maxDistance', {
  get: function (this: PannerState) {
    return this._maxDistance;
  },
  set: function (this: PannerState, value: unknown) {
    var number = Number(value);
    if (!isFinite(number) || number <= 0) {
      throw audioRangeError('The maximum distance is invalid');
    }
    this._maxDistance = number;
  },
  configurable: true,
});
Object.defineProperty(PannerNode.prototype, 'rolloffFactor', {
  get: function (this: PannerState) {
    return this._rolloff;
  },
  set: function (this: PannerState, value: unknown) {
    var number = Number(value);
    if (!isFinite(number) || number < 0) {
      throw audioRangeError('The rolloff factor is invalid');
    }
    this._rolloff = number;
  },
  configurable: true,
});
Object.defineProperty(PannerNode.prototype, 'coneInnerAngle', {
  get: function (this: PannerState) {
    return this._coneInner;
  },
  set: function (this: PannerState, value: unknown) {
    this._coneInner = Number(value);
  },
  configurable: true,
});
Object.defineProperty(PannerNode.prototype, 'coneOuterAngle', {
  get: function (this: PannerState) {
    return this._coneOuter;
  },
  set: function (this: PannerState, value: unknown) {
    this._coneOuter = Number(value);
  },
  configurable: true,
});
Object.defineProperty(PannerNode.prototype, 'coneOuterGain', {
  get: function (this: PannerState) {
    return this._coneOuterGain;
  },
  set: function (this: PannerState, value: unknown) {
    var number = Number(value);
    if (!isFinite(number) || number < 0 || number > 1) {
      throw audioDomError('InvalidStateError', 'The cone outer gain is out of range');
    }
    this._coneOuterGain = number;
  },
  configurable: true,
});

PannerNode.prototype.setPosition = function (
  this: PannerState,
  x: unknown,
  y: unknown,
  z: unknown,
) {
  var px = toFloat(x, 'The position is not a valid float');
  var py = toFloat(y, 'The position is not a valid float');
  var pz = toFloat(z, 'The position is not a valid float');
  this.positionX.value = px;
  this.positionY.value = py;
  this.positionZ.value = pz;
};
PannerNode.prototype.setOrientation = function (
  this: PannerState,
  x: unknown,
  y: unknown,
  z: unknown,
) {
  var ox = toFloat(x, 'The orientation is not a valid float');
  var oy = toFloat(y, 'The orientation is not a valid float');
  var oz = toFloat(z, 'The orientation is not a valid float');
  this.orientationX.value = ox;
  this.orientationY.value = oy;
  this.orientationZ.value = oz;
};

PannerNode.prototype._distanceGain = function (this: PannerState, distance: number): number {
  var ref = this._refDistance;
  var max = this._maxDistance;
  var rolloff = this._rolloff;
  if (this._distanceModel === 'linear') {
    if (max <= ref) {
      return 1;
    }
    var near = distance < ref ? ref : distance;
    var clampedDistance = near > max ? max : near;
    var clamped = rolloff > 1 ? 1 : rolloff;
    var linear = 1 - (clamped * (clampedDistance - ref)) / (max - ref);
    return linear < 0 ? 0 : linear;
  }
  if (this._distanceModel === 'exponential') {
    if (!(ref > 0)) {
      return 1;
    }
    return Math.pow(Math.max(distance, ref) / ref, -rolloff);
  }
  if (distance <= ref) {
    return 1;
  }
  return ref / (ref + rolloff * (distance - ref));
};

export function normalizeVector(vector: number[]): number[] | null {
  var length = Math.sqrt(
    vector[0]! * vector[0]! + vector[1]! * vector[1]! + vector[2]! * vector[2]!,
  );
  if (!(length > 0)) {
    return null;
  }
  return [vector[0]! / length, vector[1]! / length, vector[2]! / length];
}

PannerNode.prototype._coneGain = function (
  this: PannerState,
  listenerX: number,
  listenerY: number,
  listenerZ: number,
  x: number,
  y: number,
  z: number,
  index: number,
  rate: number,
): number {
  if (this._coneInner >= 360 && this._coneOuter >= 360) {
    return 1;
  }
  var ox = this.orientationX.sampleValue(index, rate);
  var oy = this.orientationY.sampleValue(index, rate);
  var oz = this.orientationZ.sampleValue(index, rate);
  var orientation = normalizeVector([ox, oy, oz]);
  var toListener = normalizeVector([listenerX - x, listenerY - y, listenerZ - z]);
  if (orientation === null || toListener === null) {
    return 1;
  }
  var dot =
    orientation[0]! * toListener[0]! +
    orientation[1]! * toListener[1]! +
    orientation[2]! * toListener[2]!;
  if (dot > 1) {
    dot = 1;
  }
  if (dot < -1) {
    dot = -1;
  }
  var angle = (Math.acos(dot) * 180) / Math.PI;
  var innerHalf = this._coneInner / 2;
  var outerHalf = this._coneOuter / 2;
  if (angle <= innerHalf) {
    return 1;
  }
  if (angle >= outerHalf) {
    return this._coneOuterGain;
  }
  if (outerHalf <= innerHalf) {
    return this._coneOuterGain;
  }
  return 1 + ((this._coneOuterGain - 1) * (angle - innerHalf)) / (outerHalf - innerHalf);
};

PannerNode.prototype._process = function (
  this: PannerState,
  inputs: (Float32Array[] | null)[],
  outputs: Float32Array[][],
  start: number,
  count: number,
) {
  var input = inputs[0]!;
  var output = outputs[0]!;
  var rate = this._context._sampleRate;
  var listener = this._context.listener as unknown as ListenerParams;
  for (var channel = 0; channel < output.length; ++channel) {
    output[channel]!.fill(0);
  }
  if (input === null) {
    return;
  }
  for (var index = 0; index < count; ++index) {
    var listenerX = listener._positionX.sampleValue(index, rate);
    var listenerY = listener._positionY.sampleValue(index, rate);
    var listenerZ = listener._positionZ.sampleValue(index, rate);
    var forward = normalizeVector([
      listener._forwardX.sampleValue(index, rate),
      listener._forwardY.sampleValue(index, rate),
      listener._forwardZ.sampleValue(index, rate),
    ]) || [0, 0, -1];
    var up = normalizeVector([
      listener._upX.sampleValue(index, rate),
      listener._upY.sampleValue(index, rate),
      listener._upZ.sampleValue(index, rate),
    ]) || [0, 1, 0];
    var right = normalizeVector([
      forward[1]! * up[2]! - forward[2]! * up[1]!,
      forward[2]! * up[0]! - forward[0]! * up[2]!,
      forward[0]! * up[1]! - forward[1]! * up[0]!,
    ]) || [1, 0, 0];
    var upOrthogonal = normalizeVector([
      right[1]! * forward[2]! - right[2]! * forward[1]!,
      right[2]! * forward[0]! - right[0]! * forward[2]!,
      right[0]! * forward[1]! - right[1]! * forward[0]!,
    ]);
    var upVector =
      upOrthogonal === null ? up : [-upOrthogonal[0]!, -upOrthogonal[1]!, -upOrthogonal[2]!];
    var x = this.positionX.sampleValue(index, rate);
    var y = this.positionY.sampleValue(index, rate);
    var z = this.positionZ.sampleValue(index, rate);
    var rx = x - listenerX;
    var ry = y - listenerY;
    var rz = z - listenerZ;
    var distance = Math.sqrt(rx * rx + ry * ry + rz * rz);
    var azimuth = 0;
    if (distance > 0) {
      var side = rx * right[0]! + ry * right[1]! + rz * right[2]!;
      var front = -(rx * forward[0]! + ry * forward[1]! + rz * forward[2]!);
      if (side === 0 && front === 0) {
        azimuth = 0;
      } else {
        azimuth = (Math.atan2(side, front) * 180) / Math.PI;
      }
    }
    var distanceGain = f32(this._distanceGain(distance));
    var coneGain = f32(this._coneGain(listenerX, listenerY, listenerZ, x, y, z, index, rate));
    var hrtfElevation = 1;
    if (this._panningModel === 'HRTF' && distance > 0) {
      var elevation = ry / distance;
      hrtfElevation = 1 + 0.05 * elevation;
    }
    var left = 0;
    var rightGain = 0;
    if (input.length === 1) {
      var position = (azimuth + 90) / 180;
      if (position < 0) {
        position = 0;
      }
      if (position > 1) {
        position = 1;
      }
      left = f32(Math.cos((position * Math.PI) / 2));
      rightGain = f32(Math.sin((position * Math.PI) / 2));
      var mono = input[0]![index]!;
      output[0]![index] = f32(
        output[0]![index]! + f32(f32(mono * left) * f32(distanceGain * coneGain * hrtfElevation)),
      );
      if (output.length > 1) {
        output[1]![index] = f32(
          output[1]![index]! +
            f32(f32(mono * rightGain) * f32(distanceGain * coneGain * hrtfElevation)),
        );
      }
    } else {
      if (azimuth <= 0) {
        var panPosition = (azimuth + 90) / 90;
        if (panPosition < 0) {
          panPosition = 0;
        }
        if (panPosition > 1) {
          panPosition = 1;
        }
        left = f32(1 + Math.cos(0.5 * Math.PI * panPosition));
        rightGain = f32(Math.sin(0.5 * Math.PI * panPosition));
      } else {
        var panPositionRight = azimuth / 90;
        if (panPositionRight < 0) {
          panPositionRight = 0;
        }
        if (panPositionRight > 1) {
          panPositionRight = 1;
        }
        left = f32(Math.cos(0.5 * Math.PI * panPositionRight));
        rightGain = f32(1 + Math.sin(0.5 * Math.PI * panPositionRight));
      }
      output[0]![index] = f32(
        output[0]![index]! +
          f32(f32(input[0]![index]! * left) * f32(distanceGain * coneGain * hrtfElevation)),
      );
      if (output.length > 1) {
        output[1]![index] = f32(
          output[1]![index]! +
            f32(f32(input[1]![index]! * rightGain) * f32(distanceGain * coneGain * hrtfElevation)),
        );
      }
    }
  }
};
