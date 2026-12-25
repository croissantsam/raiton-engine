// The ProximitySensor and Accelerometer interfaces built on Sensor.
import { domException, infos, label, lockInterface } from './state';
import { policyAllows } from './platform';
import { infoOf, Sensor, sensorProto } from './base';

function optionsFrequency(options: unknown, name: string): number | null {
  if (options === undefined || options === null) return null;
  if (typeof options !== 'object' && typeof options !== 'function') {
    throw new TypeError(
      "Failed to construct '" + name + "': The provided value is not of type 'SensorOptions'.",
    );
  }
  var frequency = (options as Record<string, unknown>)['frequency'];
  if (frequency === undefined) return null;
  var value = Number(frequency);
  if (!isFinite(value)) {
    throw new TypeError(
      "Failed to construct '" + name + "': The provided frequency is not a finite number.",
    );
  }
  return value;
}

function defineReadingAttribute(
  proto: object,
  attribute: string,
  require: (self: unknown) => void,
): void {
  var getter = function (this: unknown): unknown {
    require(this);
    var info = infoOf(this, Sensor);
    if (!info.hasReading || info.reading === null) return null;
    var value = info.reading[attribute];
    return value === undefined ? null : value;
  };
  label(getter, 'get ' + attribute, 0);
  Object.defineProperty(proto, attribute, {
    get: getter,
    enumerable: true,
    configurable: true,
  });
}

// ---- ProximitySensor --------------------------------------------------

export function ProximitySensor(this: object, sensorOptions?: unknown) {
  if (!(this instanceof ProximitySensor)) {
    throw new TypeError("Failed to construct 'ProximitySensor': Please use the 'new' operator.");
  }
  var frequency = optionsFrequency(sensorOptions, 'ProximitySensor');
  if (!policyAllows('proximity')) {
    throw domException(
      "Failed to construct 'ProximitySensor': disabled by permissions policy.",
      'SecurityError',
    );
  }
  infos.set(this, {
    typeName: 'ProximitySensor',
    virtualType: 'proximity',
    permissionName: 'proximity',
    attributes: ['distance', 'max', 'near'],
    spatial: false,
    frequency: frequency,
    referenceFrame: 'device',
    activated: false,
    starting: false,
    hasReading: false,
    timestamp: null,
    reading: null,
    stashed: null,
  });
}
label(ProximitySensor, 'ProximitySensor', 0);
var proximityProto = Object.create(sensorProto) as object;
lockInterface(ProximitySensor, proximityProto, 'ProximitySensor', Sensor);

function requireProximity(self: unknown): void {
  if (!(self instanceof ProximitySensor)) {
    throw new TypeError('Illegal invocation');
  }
}
['distance', 'max', 'near'].forEach(function (attribute) {
  defineReadingAttribute(proximityProto, attribute, requireProximity);
});

// ---- Accelerometer ----------------------------------------------------

export function Accelerometer(this: object, options?: unknown) {
  if (!(this instanceof Accelerometer)) {
    throw new TypeError("Failed to construct 'Accelerometer': Please use the 'new' operator.");
  }
  var frequency = optionsFrequency(options, 'Accelerometer');
  var referenceFrame = 'device';
  if (options !== undefined && options !== null && typeof options === 'object') {
    var rawFrame = (options as Record<string, unknown>)['referenceFrame'];
    if (rawFrame !== undefined) {
      referenceFrame = String(rawFrame);
      if (referenceFrame !== 'device' && referenceFrame !== 'screen') {
        throw new TypeError(
          "Failed to construct 'Accelerometer': The provided referenceFrame is not a valid enum value.",
        );
      }
    }
  }
  if (!policyAllows('accelerometer')) {
    throw domException(
      "Failed to construct 'Accelerometer': disabled by permissions policy.",
      'SecurityError',
    );
  }
  infos.set(this, {
    typeName: 'Accelerometer',
    virtualType: 'accelerometer',
    permissionName: 'accelerometer',
    attributes: ['x', 'y', 'z'],
    spatial: true,
    frequency: frequency,
    referenceFrame: referenceFrame,
    activated: false,
    starting: false,
    hasReading: false,
    timestamp: null,
    reading: null,
    stashed: null,
  });
}
label(Accelerometer, 'Accelerometer', 0);
var accelerometerProto = Object.create(sensorProto) as object;
lockInterface(Accelerometer, accelerometerProto, 'Accelerometer', Sensor);

function requireAccelerometer(self: unknown): void {
  if (!(self instanceof Accelerometer)) {
    throw new TypeError('Illegal invocation');
  }
}
['x', 'y', 'z'].forEach(function (attribute) {
  defineReadingAttribute(accelerometerProto, attribute, requireAccelerometer);
});
