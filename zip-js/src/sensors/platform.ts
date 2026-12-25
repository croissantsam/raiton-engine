// Permission, policy and platform sensor registry for the Generic Sensor API.
import { windowState } from '../shared/window-state';
import {
  localState,
  topState,
  type ActiveEntry,
  type SensorInfo,
  type VirtualSensorRecord,
} from './state';

export function permissionStateFor(name: string): string {
  var local = localState();
  var get = local['permissionGet'];
  if (typeof get === 'function') {
    try {
      return String((get as (permissionName: string) => unknown)(name));
    } catch (error) {}
  }
  try {
    var top = (globalThis as unknown as { top?: unknown }).top;
    if (top !== null && top !== undefined && top !== globalThis) {
      var state = windowState(top);
      var topGet = state['permissionGet'];
      if (typeof topGet === 'function') {
        return String((topGet as (permissionName: string) => unknown)(name));
      }
    }
  } catch (error) {}
  return 'prompt';
}

// Permissions policy of the embedding iframe: the `allow` attribute lists
// features separated by `;`. The feature default allowlist of the sensors is
// 'self', so a same-origin or srcdoc frame is allowed when the feature is
// absent; an explicit `'none'` in the allowlist disallows it.
export function policyAllows(feature: string): boolean {
  var frame: unknown = null;
  try {
    frame = (globalThis as unknown as { frameElement?: unknown }).frameElement;
  } catch (error) {}
  if (frame === null || frame === undefined || typeof frame !== 'object') return true;
  var allow: string | null = null;
  try {
    var getAttribute = (frame as { getAttribute?: (name: string) => string | null }).getAttribute;
    if (typeof getAttribute === 'function') allow = getAttribute.call(frame, 'allow');
  } catch (error) {}
  if (allow === null || allow === undefined) return true;
  var entries = String(allow).split(';');
  for (var index = 0; index < entries.length; index += 1) {
    var tokens = entries[index]!.trim().split(/\s+/);
    if (tokens.length === 0 || tokens[0] === '') continue;
    if (tokens[0] !== feature) continue;
    var list = tokens.slice(1);
    if (list.length === 0) return true;
    if (list.length === 1 && list[0]!.toLowerCase() === "'none'") return false;
    if (list.indexOf("'none'") >= 0 && list.length === 1) return false;
    return true;
  }
  return true;
}

export function virtualSensors(): Record<string, VirtualSensorRecord> | null {
  var state = topState();
  var store = state.virtualSensors;
  if (store !== undefined && store !== null && typeof store === 'object') {
    return store as Record<string, VirtualSensorRecord>;
  }
  return null;
}

export function activeEntries(): ActiveEntry[] {
  var state = topState();
  var entries = state.sensorActive;
  if (Array.isArray(entries)) return entries as ActiveEntry[];
  var created: ActiveEntry[] = [];
  state.sensorActive = created;
  return created;
}

export function virtualSensorStore(): Record<string, VirtualSensorRecord> {
  var state = topState();
  var store = state.virtualSensors;
  if (store !== undefined && store !== null && typeof store === 'object') {
    return store as Record<string, VirtualSensorRecord>;
  }
  var created: Record<string, VirtualSensorRecord> = Object.create(null) as Record<
    string,
    VirtualSensorRecord
  >;
  state.virtualSensors = created;
  return created;
}

function clampFrequency(frequency: number | null, record: VirtualSensorRecord): number {
  var value = frequency === null ? 60 : frequency;
  var minimum = typeof record.minSamplingFrequency === 'number' ? record.minSamplingFrequency : 1;
  var maximum = typeof record.maxSamplingFrequency === 'number' ? record.maxSamplingFrequency : 60;
  if (value < minimum) value = minimum;
  if (value > maximum) value = maximum;
  return value;
}

export function refreshPlatformFrequency(virtualType: string): void {
  var store = virtualSensors();
  if (store === null) return;
  var record = store[virtualType];
  if (record === undefined || record === null) return;
  var entries = activeEntries();
  var highest = 0;
  for (var index = 0; index < entries.length; index += 1) {
    var entry = entries[index]!;
    if (entry.virtualType !== virtualType) continue;
    var clamped = clampFrequency(entry.info.frequency, record);
    if (clamped > highest) highest = clamped;
  }
  record.requestedSamplingFrequency = highest;
}

export function unregister(owner: object): void {
  var entries = activeEntries();
  for (var index = entries.length - 1; index >= 0; index -= 1) {
    if (entries[index]!.owner === owner) {
      var virtualType = entries[index]!.virtualType;
      entries.splice(index, 1);
      refreshPlatformFrequency(virtualType);
    }
  }
}

export function register(owner: object, info: SensorInfo, record: VirtualSensorRecord): void {
  var entries = activeEntries();
  entries.push({ virtualType: info.virtualType, info: info, owner: owner });
  refreshPlatformFrequency(info.virtualType);
  void record;
}
