// The Sensor base interface, its state machine and SensorErrorEvent.
import {
  defineHandlerAccessor,
  domException,
  fire,
  infos,
  label,
  lockInterface,
  newEvent,
  nowMs,
  type ConstructorObject,
  type Handler,
  type SensorInfo,
} from './state';
import { permissionStateFor, register, unregister, virtualSensors } from './platform';
import { transformReading } from './readings';

var eventTarget = (globalThis as unknown as { EventTarget?: ConstructorObject }).EventTarget;
var eventCtor = (globalThis as unknown as { Event?: ConstructorObject }).Event;

function sensorErrorEvent(error: unknown): unknown {
  var Ctor = SensorErrorEvent as unknown as new (type: string, init: unknown) => unknown;
  return new Ctor('error', { error: error });
}

function startSensor(owner: object, info: SensorInfo): void {
  if (info.activated || info.starting) return;
  info.starting = true;
  void Promise.resolve().then(function () {
    info.starting = false;
    if (info.activated) return;
    var permission = permissionStateFor(info.permissionName);
    if (permission === 'denied') {
      fire(
        owner,
        sensorErrorEvent(
          domException(
            "Failed to start '" + info.typeName + "': permission denied.",
            'NotAllowedError',
          ),
        ),
      );
      return;
    }
    var store = virtualSensors();
    var record = store === null ? null : store[info.virtualType];
    if (record === null || record === undefined || record.connected === false) {
      fire(
        owner,
        sensorErrorEvent(
          domException(
            "Failed to start '" + info.typeName + "': no sensor source.",
            'NotReadableError',
          ),
        ),
      );
      return;
    }
    info.activated = true;
    register(owner, info, record);
    var hasStored =
      record.reading !== null &&
      record.reading !== undefined &&
      !(Array.isArray(record.reading) && record.reading.length === 0);
    if (hasStored) {
      // The reading is already visible when `activate` fires, then the
      // `reading` event reports the same value in a later task, after the
      // listener of `activate` has run and the test can wait for it.
      info.reading = transformReading(info, record.reading);
      info.timestamp = typeof record.timestamp === 'number' ? record.timestamp : nowMs();
      info.hasReading = true;
      var deliveredTimestamp = info.timestamp;
      fire(owner, newEvent('activate'));
      setTimeout(function () {
        if (info.activated && info.hasReading && info.timestamp === deliveredTimestamp) {
          fire(owner, newEvent('reading'));
        }
      }, 0);
    } else {
      fire(owner, newEvent('activate'));
    }
  });
}

function stopSensor(owner: object, info: SensorInfo): void {
  if (!info.activated && !info.starting) return;
  info.activated = false;
  info.starting = false;
  info.hasReading = false;
  info.timestamp = null;
  info.reading = null;
  info.stashed = null;
  unregister(owner);
}

export function infoOf(self: unknown, parent: Function): SensorInfo {
  if (!(self instanceof (parent as unknown as new () => object))) {
    throw new TypeError('Illegal invocation');
  }
  var info = infos.get(self as object);
  if (info === undefined) {
    // A base `Sensor` prototype method called on a sensor without a record.
    throw new TypeError('Illegal invocation');
  }
  return info;
}

// ---- Sensor -----------------------------------------------------------

export function Sensor(this: object) {
  void this;
  throw new TypeError('Illegal constructor');
}
export var sensorProto =
  eventTarget !== undefined && eventTarget !== null
    ? (Object.create(eventTarget.prototype) as object)
    : {};
lockInterface(Sensor, sensorProto, 'Sensor', eventTarget === undefined ? null : eventTarget);

function requireSensor(self: unknown): void {
  if (!(self instanceof Sensor)) {
    throw new TypeError('Illegal invocation');
  }
}

function sensorBool(attribute: string): (this: unknown) => boolean {
  var getter = function (this: unknown): boolean {
    var info = infoOf(this, Sensor);
    return attribute === 'activated' ? info.activated : info.hasReading;
  };
  label(getter, 'get ' + attribute, 0);
  return getter;
}
Object.defineProperty(sensorProto, 'activated', {
  get: sensorBool('activated'),
  enumerable: true,
  configurable: true,
});
Object.defineProperty(sensorProto, 'hasReading', {
  get: sensorBool('hasReading'),
  enumerable: true,
  configurable: true,
});

var getTimestamp = function (this: unknown): number | null {
  var info = infoOf(this, Sensor);
  return info.timestamp;
};
label(getTimestamp, 'get timestamp', 0);
Object.defineProperty(sensorProto, 'timestamp', {
  get: getTimestamp,
  enumerable: true,
  configurable: true,
});

var start = function (this: unknown): undefined {
  var info = infoOf(this, Sensor);
  startSensor(this as object, info);
  return undefined;
};
label(start, 'start', 0);
Object.defineProperty(sensorProto, 'start', {
  value: start,
  writable: true,
  enumerable: true,
  configurable: true,
});

var stop = function (this: unknown): undefined {
  var info = infoOf(this, Sensor);
  stopSensor(this as object, info);
  return undefined;
};
label(stop, 'stop', 0);
Object.defineProperty(sensorProto, 'stop', {
  value: stop,
  writable: true,
  enumerable: true,
  configurable: true,
});

defineHandlerAccessor(sensorProto, 'onreading', requireSensor);
defineHandlerAccessor(sensorProto, 'onactivate', requireSensor);
defineHandlerAccessor(sensorProto, 'onerror', requireSensor);

// ---- SensorErrorEvent -------------------------------------------------

var errors = new WeakMap<object, unknown>();

export function SensorErrorEvent(this: object, type: unknown, errorEventInitDict: unknown) {
  if (!(this instanceof SensorErrorEvent)) {
    throw new TypeError("Failed to construct 'SensorErrorEvent': Please use the 'new' operator.");
  }
  if (arguments.length < 2) {
    throw new TypeError(
      "Failed to construct 'SensorErrorEvent': 2 arguments required, but only " +
        String(arguments.length) +
        ' present.',
    );
  }
  if (errorEventInitDict === null || typeof errorEventInitDict !== 'object') {
    throw new TypeError(
      "Failed to construct 'SensorErrorEvent': The provided value is not of type 'SensorErrorEventInit'.",
    );
  }
  var detail = (errorEventInitDict as Record<string, unknown>)['error'];
  var domExceptionCtor = (globalThis as unknown as { DOMException?: unknown }).DOMException;
  if (
    typeof domExceptionCtor === 'function' &&
    !(detail instanceof (domExceptionCtor as new () => object))
  ) {
    throw new TypeError(
      "Failed to construct 'SensorErrorEvent': The provided value is not of type 'DOMException'.",
    );
  }
  (
    eventCtor as unknown as {
      call: (self: object, eventType: unknown, init: unknown) => void;
    }
  ).call(this, type, errorEventInitDict);
  errors.set(this, detail);
}
var eventProto =
  eventCtor !== undefined && eventCtor !== null ? eventCtor.prototype : Object.prototype;
var sensorErrorProto = Object.create(eventProto) as object;
lockInterface(
  SensorErrorEvent,
  sensorErrorProto,
  'SensorErrorEvent',
  eventCtor === undefined ? null : eventCtor,
);

var getError = function (this: unknown): unknown {
  if (!(this instanceof SensorErrorEvent)) {
    throw new TypeError('Illegal invocation');
  }
  var error = errors.get(this as object);
  return error === undefined ? null : error;
};
label(getError, 'get error', 0);
Object.defineProperty(sensorErrorProto, 'error', {
  get: getError,
  enumerable: true,
  configurable: true,
});

export type { Handler };
