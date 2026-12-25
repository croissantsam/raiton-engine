// The Input Device Capabilities interface and the canonical input-source
// records shared by the events of a page.
//
// One record holds the flags of one input source and is shared by every event
// and every realm the source produces. Each realm turns a record into its own
// InputDeviceCapabilities wrapper the first time a script reads it, so the
// wrapper of an event carries the prototype of the realm that dispatches it.
import { getter, dictionary, booleanMember } from './event-helpers';
import { windowState } from '../../../shared/window-state';

var BRAND = Symbol.for('zip.inputDeviceCapabilities.brand');
var FLAGS = Symbol.for('zip.inputDeviceCapabilities.flags');
var RECORD = Symbol.for('zip.inputDeviceCapabilities.record');

export interface CapabilityFlags {
  firesTouchEvents: boolean;
  pointerMovementScrolls: boolean;
}

// The wrappers of one realm, keyed by the canonical record.
var WRAPPERS = new WeakMap<object, object>();

function flagsOf(value: unknown): CapabilityFlags | null {
  if (value === null || typeof value !== 'object') return null;
  try {
    var flags = (value as Record<PropertyKey, unknown>)[FLAGS];
    if (flags !== null && typeof flags === 'object') {
      var pair = flags as CapabilityFlags;
      return {
        firesTouchEvents: pair.firesTouchEvents === true,
        pointerMovementScrolls: pair.pointerMovementScrolls === true,
      };
    }
  } catch (error) {}
  return null;
}

// Whether `value` is an InputDeviceCapabilities of any realm.
export function isInputDeviceCapabilities(value: unknown): boolean {
  if (value === null || typeof value !== 'object') return false;
  try {
    return (value as Record<PropertyKey, unknown>)[BRAND] === true;
  } catch (error) {
    return false;
  }
}

// Whether `value` is a canonical input-source record of any realm.
export function isCapabilityRecord(value: unknown): boolean {
  if (value === null || typeof value !== 'object') return false;
  try {
    return (value as Record<PropertyKey, unknown>)[RECORD] === true;
  } catch (error) {
    return false;
  }
}

// The wrapper of the canonical record in this realm, created on first read.
export function capabilitiesWrapper(record: unknown): object {
  var key = record as object;
  var cached = WRAPPERS.get(key);
  if (cached !== undefined) return cached;
  var flags = flagsOf(record);
  if (flags === null) {
    flags = { firesTouchEvents: false, pointerMovementScrolls: false };
  }
  var wrapper = Object.create(InputDeviceCapabilities.prototype) as object;
  Object.defineProperty(wrapper, BRAND, {
    value: true,
    writable: false,
    enumerable: false,
    configurable: true,
  });
  Object.defineProperty(wrapper, FLAGS, {
    value: {
      firesTouchEvents: flags.firesTouchEvents,
      pointerMovementScrolls: flags.pointerMovementScrolls,
    },
    writable: false,
    enumerable: false,
    configurable: true,
  });
  WRAPPERS.set(key, wrapper);
  return wrapper;
}

function rootWindow(): object {
  var root: unknown = globalThis;
  try {
    var top = (globalThis as unknown as { top?: unknown }).top;
    if (top !== null && top !== undefined && typeof top === 'object') root = top;
  } catch (error) {}
  return root as object;
}

// One canonical record per pair of flags for the whole page. The records live
// in the shared state of the top window, so a parent and a child frame name
// the same input source with the same object.
export function capabilityRecord(
  firesTouchEvents: unknown,
  pointerMovementScrolls: unknown,
): object {
  var fires = firesTouchEvents === true;
  var scrolls = pointerMovementScrolls === true;
  var state = windowState(rootWindow());
  var existing = state['inputCapabilitiesRecords'];
  var records: Map<string, object>;
  if (existing instanceof Map) {
    records = existing as Map<string, object>;
  } else {
    records = new Map<string, object>();
    state['inputCapabilitiesRecords'] = records;
  }
  var key = (fires ? '1' : '0') + (scrolls ? '1' : '0');
  var record = records.get(key);
  if (record === undefined) {
    record = {};
    Object.defineProperty(record, RECORD, {
      value: true,
      writable: false,
      enumerable: false,
      configurable: true,
    });
    Object.defineProperty(record, FLAGS, {
      value: { firesTouchEvents: fires, pointerMovementScrolls: scrolls },
      writable: false,
      enumerable: false,
      configurable: true,
    });
    records.set(key, record);
  }
  return record;
}

// The current input source of the action the harness is driving, shared by
// every realm of the page. A focus change started by that action carries it.
export function currentInputCapabilities(): unknown {
  try {
    var state = windowState(rootWindow());
    var record = state['currentInputCapabilities'];
    return isCapabilityRecord(record) ? record : null;
  } catch (error) {
    return null;
  }
}

export function InputDeviceCapabilities(this: object, deviceInitDict?: unknown) {
  if (!(this instanceof InputDeviceCapabilities)) {
    throw new TypeError(
      "Failed to construct 'InputDeviceCapabilities': Please use the 'new' operator.",
    );
  }
  var init = dictionary(deviceInitDict);
  Object.defineProperty(this, BRAND, {
    value: true,
    writable: false,
    enumerable: false,
    configurable: true,
  });
  Object.defineProperty(this, FLAGS, {
    value: {
      firesTouchEvents: booleanMember(init, 'firesTouchEvents'),
      pointerMovementScrolls: booleanMember(init, 'pointerMovementScrolls'),
    },
    writable: false,
    enumerable: false,
    configurable: true,
  });
}

function flagGetter(name: 'firesTouchEvents' | 'pointerMovementScrolls') {
  return function (this: unknown) {
    var flags = flagsOf(this);
    if (flags === null) throw new TypeError('Illegal invocation');
    return flags[name];
  };
}

getter(InputDeviceCapabilities.prototype, 'firesTouchEvents', flagGetter('firesTouchEvents'));
getter(
  InputDeviceCapabilities.prototype,
  'pointerMovementScrolls',
  flagGetter('pointerMovementScrolls'),
);
Object.defineProperty(InputDeviceCapabilities.prototype, 'constructor', {
  value: InputDeviceCapabilities,
  writable: true,
  configurable: true,
});
Object.defineProperty(InputDeviceCapabilities.prototype, Symbol.toStringTag, {
  value: 'InputDeviceCapabilities',
  configurable: true,
});
Object.defineProperty(InputDeviceCapabilities, 'length', {
  value: 0,
  configurable: true,
});
Object.defineProperty(InputDeviceCapabilities, 'prototype', {
  value: InputDeviceCapabilities.prototype,
  writable: false,
  enumerable: false,
  configurable: false,
});

(globalThis as unknown as { InputDeviceCapabilities: unknown }).InputDeviceCapabilities =
  InputDeviceCapabilities;

// The hooks that the harness uses to name one input source for the events it
// builds in any realm of the page.
windowState(globalThis)['inputCapabilitiesRecord'] = capabilityRecord;
