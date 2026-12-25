// Shared state and small helpers for the Generic Sensor interfaces.
import { windowState } from '../shared/window-state';

export interface ConstructorObject {
  prototype: object;
}

export type Handler = ((event: unknown) => void) | null;

export interface Reading {
  [key: string]: unknown;
}

export interface SensorInfo {
  typeName: string;
  virtualType: string;
  permissionName: string;
  attributes: string[];
  spatial: boolean;
  frequency: number | null;
  referenceFrame: string;
  activated: boolean;
  starting: boolean;
  hasReading: boolean;
  timestamp: number | null;
  reading: Reading | null;
  stashed: { reading: Reading; timestamp: number } | null;
}

export interface VirtualSensorRecord {
  connected: boolean;
  minSamplingFrequency: number;
  maxSamplingFrequency: number;
  reading: unknown;
  timestamp: number | null;
  requestedSamplingFrequency: number;
}

export interface ActiveEntry {
  virtualType: string;
  info: SensorInfo;
  owner: object;
}

export interface TopState extends Record<string, unknown> {
  virtualSensors?: Record<string, VirtualSensorRecord>;
  sensorActive?: ActiveEntry[];
}

export var handlers = new WeakMap<object, Record<string, Handler>>();
export var infos = new WeakMap<object, SensorInfo>();

export function label(fn: object, name: string, length: number): void {
  Object.defineProperty(fn, 'name', { value: name, configurable: true });
  Object.defineProperty(fn, 'length', { value: length, configurable: true });
}

export function lockInterface(
  ctor: object,
  proto: object,
  name: string,
  parent: object | null,
): void {
  if (parent !== null) {
    Object.setPrototypeOf(ctor, parent);
  }
  Object.defineProperty(ctor, 'prototype', {
    value: proto,
    writable: false,
    enumerable: false,
    configurable: false,
  });
  Object.defineProperty(proto, 'constructor', {
    value: ctor,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(proto, Symbol.toStringTag, {
    value: name,
    configurable: true,
  });
}

export function defineHandlerAccessor(
  proto: object,
  attribute: string,
  require: (self: unknown) => void,
): void {
  var getter = function (this: unknown): unknown {
    require(this);
    var table = handlers.get(this as object);
    if (table === undefined) return null;
    var value = table[attribute];
    return value === undefined ? null : value;
  };
  label(getter, 'get ' + attribute, 0);
  var setter = function (this: unknown, value: unknown): void {
    require(this);
    var self = this as object;
    var table = handlers.get(self);
    if (table === undefined) {
      table = {};
      handlers.set(self, table);
    }
    table[attribute] = typeof value === 'function' ? (value as Handler) : null;
  };
  label(setter, 'set ' + attribute, 1);
  Object.defineProperty(proto, attribute, {
    get: getter,
    set: setter,
    enumerable: true,
    configurable: true,
  });
}

export function topWindow(): unknown {
  try {
    var top = (globalThis as unknown as { top?: unknown }).top;
    if (top !== null && top !== undefined) return top;
  } catch (error) {}
  return globalThis;
}

export function topState(): TopState {
  return windowState(topWindow()) as TopState;
}

export function localState(): Record<string, unknown> {
  return windowState(globalThis);
}

export function nowMs(): number {
  var perf = (globalThis as unknown as { performance?: { now?: () => number } }).performance;
  if (perf !== undefined && typeof perf.now === 'function') {
    return perf.now();
  }
  return Date.now();
}

export function fire(target: object, event: unknown): void {
  var dispatch = (target as { dispatchEvent?: (value: unknown) => boolean }).dispatchEvent;
  if (typeof dispatch !== 'function') return;
  try {
    dispatch.call(target, event);
  } catch (error) {}
}

export function newEvent(type: string): unknown {
  var Ctor = (globalThis as unknown as { Event: new (name: string) => unknown }).Event;
  return new Ctor(type);
}

export function domException(message: string, name: string): unknown {
  var Ctor = (
    globalThis as unknown as {
      DOMException?: new (text: string, errorName: string) => unknown;
    }
  ).DOMException;
  if (typeof Ctor === 'function') return new Ctor(message, name);
  var fallback = new Error(message);
  fallback.name = name;
  return fallback;
}
