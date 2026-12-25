// Sensor reading pipeline and the WPT virtual sensor backend hooks.
import { windowState } from '../shared/window-state';
import { fire, newEvent, nowMs, topState, topWindow, type Reading, type SensorInfo } from './state';
import { activeEntries, virtualSensorStore, virtualSensors } from './platform';

function roundReadingValue(value: unknown): unknown {
  if (typeof value === 'number' && isFinite(value)) {
    return Math.round(value * 10) / 10;
  }
  return value;
}

function screenAngle(): number {
  try {
    var screen = (globalThis as unknown as { screen?: { orientation?: { angle?: unknown } } })
      .screen;
    if (screen !== undefined && screen.orientation !== undefined) {
      var angle = Number(screen.orientation.angle);
      if (isFinite(angle)) return angle;
    }
  } catch (error) {}
  return 0;
}

export function transformReading(info: SensorInfo, raw: unknown): Reading {
  var out: Reading = {};
  if (Array.isArray(raw)) {
    // Proximity readings arrive as [distance, max, near].
    var names = info.attributes;
    for (var at = 0; at < names.length; at += 1) {
      var item = raw[at];
      if (names[at] === 'near') {
        out['near'] = item === undefined || item === null ? null : Boolean(item);
      } else {
        out[names[at]!] = roundReadingValue(item);
      }
    }
    return out;
  }
  var source =
    raw !== null && raw !== undefined && typeof raw === 'object'
      ? (raw as Record<string, unknown>)
      : {};
  for (var index = 0; index < info.attributes.length; index += 1) {
    var attribute = info.attributes[index]!;
    out[attribute] = roundReadingValue(source[attribute]);
  }
  if (
    info.referenceFrame === 'screen' &&
    info.spatial &&
    typeof out['x'] === 'number' &&
    typeof out['y'] === 'number'
  ) {
    var x = out['x'] as number;
    var y = out['y'] as number;
    var angle = screenAngle();
    if (angle === 90) {
      out['x'] = -y;
      out['y'] = x;
    } else if (angle === 180) {
      out['x'] = -x;
      out['y'] = -y;
    } else if (angle === 270) {
      out['x'] = y;
      out['y'] = -x;
    }
  }
  return out;
}

function isHidden(): boolean {
  try {
    var local = windowState(globalThis);
    if (local['documentHidden'] === true) return true;
    var top = (globalThis as unknown as { top?: unknown }).top;
    if (top !== null && top !== undefined) {
      return windowState(top)['documentHidden'] === true;
    }
  } catch (error) {}
  return false;
}

export function deliver(info: SensorInfo, owner: object, raw: unknown, timestamp: number): void {
  if (!info.activated) return;
  if (isHidden()) {
    info.stashed = { reading: { raw: raw } as Reading, timestamp: timestamp };
    return;
  }
  info.reading = transformReading(info, raw);
  info.timestamp = timestamp;
  info.hasReading = true;
  fire(owner, newEvent('reading'));
}

export function deliverStashed(info: SensorInfo, owner: object): void {
  var stashed = info.stashed;
  if (stashed === null || !info.activated) return;
  info.stashed = null;
  info.reading = transformReading(info, stashed.reading['raw']);
  info.timestamp = stashed.timestamp;
  info.hasReading = true;
  // The reading event follows the `visibilitychange` event in a later turn,
  // so its timeStamp is strictly greater than the one of `visibilitychange`.
  var deliveredTimestamp = stashed.timestamp;
  setTimeout(function () {
    if (info.activated && info.hasReading && info.timestamp === deliveredTimestamp) {
      fire(owner, newEvent('reading'));
    }
  }, 0);
}

export function ensureHooks(): void {
  var state = topState();
  state['sensorReadingUpdated'] = function (virtualType: unknown): void {
    var name = String(virtualType);
    var store = virtualSensors();
    if (store === null) return;
    var record = store[name];
    if (record === undefined || record === null) return;
    var entries = activeEntries().slice();
    for (var index = 0; index < entries.length; index += 1) {
      var entry = entries[index]!;
      if (entry.virtualType !== name) continue;
      var timestamp = typeof record.timestamp === 'number' ? record.timestamp : nowMs();
      deliver(entry.info, entry.owner, record.reading, timestamp);
    }
  };
  var top = windowState(topWindow());
  top['sensorsVisibilityRestored'] = function (): void {
    var entries = activeEntries().slice();
    for (var index = 0; index < entries.length; index += 1) {
      var entry = entries[index]!;
      deliverStashed(entry.info, entry.owner);
    }
  };
  // The virtual sensor backend of the WPT test_driver bridge. The store
  // lives in the top window state and feeds the reading pipeline above; a
  // page cannot reach these hooks because it has no window state object.
  state['virtualSensorCreate'] = function (sensorType: unknown, sensorParams: unknown): void {
    var type = String(sensorType);
    var store = virtualSensorStore();
    if (store[type] !== undefined) {
      throw new Error('virtual sensor already exists: ' + type);
    }
    var params = (
      sensorParams !== null && typeof sensorParams === 'object' ? sensorParams : {}
    ) as Record<string, unknown>;
    store[type] = {
      connected: params['connected'] !== false,
      minSamplingFrequency:
        typeof params['minSamplingFrequency'] === 'number' ? params['minSamplingFrequency'] : 1,
      maxSamplingFrequency:
        typeof params['maxSamplingFrequency'] === 'number' ? params['maxSamplingFrequency'] : 60,
      reading: null,
      timestamp: null,
      requestedSamplingFrequency: 0,
    };
  };
  state['virtualSensorUpdate'] = function (sensorType: unknown, reading: unknown): void {
    var type = String(sensorType);
    var store = virtualSensorStore();
    var record = store[type];
    if (record === undefined || record === null) return;
    record.reading = reading;
    var clock = nowMs();
    var last = typeof record.timestamp === 'number' ? record.timestamp : -1;
    // `performance.now()` has a 1 ms resolution in the engine. Keep the
    // reading just before the clock so a timestamp taken after the update is
    // strictly greater, as a high resolution clock gives.
    var stamp = clock - 0.001;
    if (stamp <= last) stamp = last + 0.001;
    record.timestamp = stamp;
    var notify = state['sensorReadingUpdated'];
    if (typeof notify === 'function') (notify as (type: string) => void)(type);
  };
  state['virtualSensorRemove'] = function (sensorType: unknown): void {
    var type = String(sensorType);
    var store = virtualSensorStore();
    Reflect.deleteProperty(store, type);
  };
  state['virtualSensorInformation'] = function (sensorType: unknown): {
    requestedSamplingFrequency: number;
  } {
    var type = String(sensorType);
    var store = virtualSensorStore();
    var record = store[type];
    if (record === undefined || record === null) {
      throw new Error('no virtual sensor: ' + type);
    }
    return { requestedSamplingFrequency: record.requestedSamplingFrequency };
  };
}
