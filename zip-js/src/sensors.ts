// The Generic Sensor base interfaces (`Sensor`, `SensorErrorEvent`) and the
// `ProximitySensor` and `Accelerometer` interfaces.
//
// The page side models the spec state machine: permission checks on `start()`,
// frequency capping, one shared platform sensor per sensor type, the sensor
// event handlers and the reading attributes. Readings come from a host source
// that lives on the top window state (`virtualSensors` and
// `sensorReadingUpdated`). The WPT harness fills that source with a virtual
// sensor; the headless engine and CLI have none, so `start()` fires
// `NotReadableError`. All four interfaces are `[SecureContext]`, so the module
// installs nothing outside a secure context. What the engine lacks (a real
// sensor source, a permission prompt, worker exposure) is recorded in
// `docs/conformance/gaps.md`.
import { ensureHooks } from './sensors/readings';
import { Sensor, SensorErrorEvent } from './sensors/base';
import { Accelerometer, ProximitySensor } from './sensors/concrete';

(function () {
  'use strict';

  var globalRecord = globalThis as unknown as Record<string, unknown>;
  if (globalRecord['isSecureContext'] !== true) {
    return;
  }
  if (globalRecord['ProximitySensor'] !== undefined) {
    return;
  }

  ensureHooks();

  Object.defineProperty(globalThis, 'Accelerometer', {
    value: Accelerometer,
    writable: true,
    enumerable: false,
    configurable: true,
  });
  Object.defineProperty(globalThis, 'Sensor', {
    value: Sensor,
    writable: true,
    enumerable: false,
    configurable: true,
  });
  Object.defineProperty(globalThis, 'SensorErrorEvent', {
    value: SensorErrorEvent,
    writable: true,
    enumerable: false,
    configurable: true,
  });
  Object.defineProperty(globalThis, 'ProximitySensor', {
    value: ProximitySensor,
    writable: true,
    enumerable: false,
    configurable: true,
  });
})();
