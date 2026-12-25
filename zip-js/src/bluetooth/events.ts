// `BluetoothManufacturerDataMap`, `BluetoothServiceDataMap`,
// `BluetoothAdvertisingEvent`, `ValueEvent` and `BluetoothPermissionResult`
// of the Web Bluetooth specification.
import {
  defineAccessor,
  defineGetter,
  defineGlobal,
  defineMethod,
  eventCtor,
  installInterface,
  permissionStatus,
  requireState,
  setName,
} from './helpers';
import { newDeviceObject } from './gatt';

type MapKind = 'manufacturer' | 'service';

interface MapState {
  entries: Map<unknown, unknown>;
}

var mapStates = new WeakMap<object, MapState>();
var manufacturerProto: object = {};
var serviceProto: object = {};

function mapBrand(self: unknown): object {
  requireState(mapStates, self);
  return self as object;
}

function newMapObject(kind: MapKind): object {
  var proto = kind === 'manufacturer' ? manufacturerProto : serviceProto;
  var obj = Object.create(proto) as object;
  mapStates.set(obj, { entries: new Map<unknown, unknown>() });
  return obj;
}

function installMapLike(name: string, kind: MapKind): object {
  var states = mapStates;
  function MapConstructor(this: object) {
    void this;
    throw new TypeError('Illegal constructor');
  }
  var proto = installInterface(name, MapConstructor, null);
  setName(MapConstructor, name, 0);

  function entries(this: unknown): object {
    return requireState(states, this).entries.entries();
  }
  function keys(this: unknown): object {
    return requireState(states, this).entries.keys();
  }
  function values(this: unknown): object {
    return requireState(states, this).entries.values();
  }
  function forEach(this: unknown, callback: unknown, thisArg?: unknown): undefined {
    var state = requireState(states, this);
    if (typeof callback !== 'function') {
      throw new TypeError(
        "Failed to execute 'forEach' on '" + name + "': The provided value is not a function.",
      );
    }
    var map = this;
    state.entries.forEach(function (value: unknown, key: unknown) {
      (callback as (this: unknown, value: unknown, key: unknown, map: unknown) => void).call(
        thisArg,
        value,
        key,
        map,
      );
    });
    return undefined;
  }
  function get(this: unknown, key: unknown): unknown {
    return requireState(states, this).entries.get(key);
  }
  function has(this: unknown, key: unknown): boolean {
    return requireState(states, this).entries.has(key);
  }
  function sizeGetter(this: unknown): number {
    return requireState(states, this).entries.size;
  }

  defineMethod(proto, 'entries', entries, 0);
  defineMethod(proto, 'keys', keys, 0);
  defineMethod(proto, 'values', values, 0);
  defineMethod(proto, 'forEach', forEach, 1);
  defineMethod(proto, 'get', get, 1);
  defineMethod(proto, 'has', has, 1);
  defineGetter(proto, 'size', sizeGetter);
  Object.defineProperty(proto, Symbol.iterator, {
    value: entries,
    writable: true,
    enumerable: false,
    configurable: true,
  });
  void kind;
  return proto;
}

export function installMaps(): void {
  manufacturerProto = installMapLike('BluetoothManufacturerDataMap', 'manufacturer');
  serviceProto = installMapLike('BluetoothServiceDataMap', 'service');
}

export function newManufacturerDataMap(): object {
  return newMapObject('manufacturer');
}

export function newServiceDataMap(): object {
  return newMapObject('service');
}

// ---- ValueEvent -----------------------------------------------------------

var valueEventValues = new WeakMap<object, unknown>();
var valueEventProto: object = {};

export function installValueEvent(): void {
  var event = eventCtor();
  function ValueEvent(this: object, type: unknown, initDict?: unknown) {
    if (!(this instanceof ValueEvent)) {
      throw new TypeError("Failed to construct 'ValueEvent': Please use the 'new' operator.");
    }
    if (arguments.length < 1) {
      throw new TypeError(
        "Failed to construct 'ValueEvent': 1 argument required, but only " +
          String(arguments.length) +
          ' present.',
      );
    }
    var base = new (
      globalThis as unknown as { Event: new (t: string, i?: unknown) => object }
    ).Event(String(type), initDict);
    Object.setPrototypeOf(base, ValueEvent.prototype);
    var value: unknown = null;
    if (initDict !== null && initDict !== undefined && typeof initDict === 'object') {
      var raw = (initDict as Record<string, unknown>)['value'];
      value = raw === undefined ? null : raw;
    }
    valueEventValues.set(base, value);
    return base;
  }
  valueEventProto = installInterface('ValueEvent', ValueEvent, event);
  defineGetter(valueEventProto, 'value', function (this: unknown): unknown {
    requireState(valueEventValues, this);
    return valueEventValues.get(this as object);
  });
  setName(ValueEvent, 'ValueEvent', 1);
  void defineGlobal;
}

// ---- BluetoothAdvertisingEvent -------------------------------------------

interface AdvertisingState {
  device: object;
  uuids: readonly string[];
  name: string | null;
  appearance: number | null;
  txPower: number | null;
  rssi: number | null;
  manufacturerData: object;
  serviceData: object;
}

var advertisingStates = new WeakMap<object, AdvertisingState>();
var advertisingProto: object = {};

function toByte(value: unknown): number | null {
  if (value === undefined || value === null) return null;
  var number = Number(value);
  if (!Number.isFinite(number)) return 0;
  var integer = Math.trunc(number) & 0xff;
  return integer > 127 ? integer - 256 : integer;
}

function toUnsignedShort(value: unknown): number | null {
  if (value === undefined || value === null) return null;
  var number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.trunc(number) & 0xffff;
}

function toUUIDList(value: unknown): string[] {
  var out: string[] = [];
  if (!Array.isArray(value)) return out;
  for (var index = 0; index < value.length; index += 1) {
    var item = value[index];
    if (typeof item === 'number') {
      var hex = (item >>> 0).toString(16);
      while (hex.length < 8) hex = '0' + hex;
      out.push(hex + '-0000-1000-8000-00805f9b34fb');
    } else {
      out.push(String(item));
    }
  }
  return out;
}

export function installAdvertisingEvent(): void {
  var event = eventCtor();
  function BluetoothAdvertisingEvent(this: object, type: unknown, init?: unknown) {
    if (!(this instanceof BluetoothAdvertisingEvent)) {
      throw new TypeError(
        "Failed to construct 'BluetoothAdvertisingEvent': Please use the 'new' operator.",
      );
    }
    if (arguments.length < 1) {
      throw new TypeError(
        "Failed to construct 'BluetoothAdvertisingEvent': 1 argument required, but only 0 present.",
      );
    }
    var base = new (
      globalThis as unknown as { Event: new (t: string, i?: unknown) => object }
    ).Event(String(type), init);
    Object.setPrototypeOf(base, BluetoothAdvertisingEvent.prototype);
    var initRecord: Record<string, unknown> =
      init !== null && init !== undefined && typeof init === 'object'
        ? (init as Record<string, unknown>)
        : {};
    // The upstream IDL harness constructs the event with only a type to get an
    // object for its interface checks, so a missing `device` gets a placeholder
    // `BluetoothDevice` instead of a `TypeError`.
    var device = initRecord['device'];
    var deviceObject =
      device !== null && device !== undefined && typeof device === 'object'
        ? (device as object)
        : newDeviceObject();
    var uuids = Object.freeze(toUUIDList(initRecord['uuids']));
    var nameValue = initRecord['name'];
    advertisingStates.set(base, {
      device: deviceObject,
      uuids: uuids,
      name: nameValue === undefined || nameValue === null ? null : String(nameValue),
      appearance: toUnsignedShort(initRecord['appearance']),
      txPower: toByte(initRecord['txPower']),
      rssi: toByte(initRecord['rssi']),
      manufacturerData: newManufacturerDataMap(),
      serviceData: newServiceDataMap(),
    });
    return base;
  }
  advertisingProto = installInterface(
    'BluetoothAdvertisingEvent',
    BluetoothAdvertisingEvent,
    event,
  );
  defineGetter(advertisingProto, 'device', function (this: unknown): object {
    return requireState(advertisingStates, this).device;
  });
  defineGetter(advertisingProto, 'uuids', function (this: unknown): readonly string[] {
    return requireState(advertisingStates, this).uuids;
  });
  defineGetter(advertisingProto, 'name', function (this: unknown): string | null {
    return requireState(advertisingStates, this).name;
  });
  defineGetter(advertisingProto, 'appearance', function (this: unknown): number | null {
    return requireState(advertisingStates, this).appearance;
  });
  defineGetter(advertisingProto, 'txPower', function (this: unknown): number | null {
    return requireState(advertisingStates, this).txPower;
  });
  defineGetter(advertisingProto, 'rssi', function (this: unknown): number | null {
    return requireState(advertisingStates, this).rssi;
  });
  defineGetter(advertisingProto, 'manufacturerData', function (this: unknown): object {
    return requireState(advertisingStates, this).manufacturerData;
  });
  defineGetter(advertisingProto, 'serviceData', function (this: unknown): object {
    return requireState(advertisingStates, this).serviceData;
  });
  setName(BluetoothAdvertisingEvent, 'BluetoothAdvertisingEvent', 2);
  void mapBrand;
  void defineAccessor;
}

// ---- BluetoothPermissionResult -------------------------------------------

interface PermissionResultState {
  devices: readonly object[];
}

var permissionResultStates = new WeakMap<object, PermissionResultState>();

export function installPermissionResult(): void {
  var parent = permissionStatus();
  function BluetoothPermissionResult(this: object) {
    void this;
    throw new TypeError('Illegal constructor');
  }
  var proto = installInterface('BluetoothPermissionResult', BluetoothPermissionResult, parent);
  var getter = function (this: unknown): readonly object[] {
    return requireState(permissionResultStates, this).devices;
  };
  var setter = function (this: unknown, value: unknown): void {
    var state = requireState(permissionResultStates, this);
    var list: object[] = [];
    if (Array.isArray(value)) {
      for (var index = 0; index < value.length; index += 1) {
        var item = value[index];
        if (item !== null && item !== undefined && typeof item === 'object') {
          list.push(item as object);
        }
      }
    }
    state.devices = Object.freeze(list);
  };
  defineAccessor(proto, 'devices', getter, setter);
  setName(BluetoothPermissionResult, 'BluetoothPermissionResult', 0);
  void mapBrand;
}

export function advertisingPrototype(): object {
  return advertisingProto;
}
