// The Web Bluetooth page API (`navigator.bluetooth`, `Bluetooth`,
// `BluetoothUUID` and the `Bluetooth*` interfaces). The engine has no radio
// and no simulated adapter yet, so no device exists and no event fires; this
// module installs the IDL surface and the opaque-origin `SecurityError` the
// `bluetooth/bidi/` cases check. `Bluetooth` and the GATT interfaces are
// `[SecureContext]`; `BluetoothUUID` and `BluetoothPermissionResult` are not.
import {
  defineGetter,
  defineHandler,
  defineMethod,
  eventTarget,
  findState,
  installInterface,
  requireState,
  setName,
  topLevelOpaque,
} from './helpers';
import { installUUID } from './uuid';
import {
  installAdvertisingEvent,
  installMaps,
  installPermissionResult,
  installValueEvent,
} from './events';
import { installGatt } from './gatt';

interface BluetoothState {
  object: object;
}

var bluetoothStates = new WeakMap<object, BluetoothState>();

function xorMessage(): string {
  return (
    "Failed to execute 'requestDevice' on 'Bluetooth': Either 'filters' should be present " +
    "or 'acceptAllDevices' should be true, but not both."
  );
}

function emptyFiltersMessage(): string {
  return (
    "Failed to execute 'requestDevice' on 'Bluetooth': 'filters' member must be non-empty " +
    'to find any devices.'
  );
}

function requestDeviceResult(options: unknown): Promise<never> {
  var record: Record<string, unknown> =
    options !== null && options !== undefined && typeof options === 'object'
      ? (options as Record<string, unknown>)
      : {};
  if (options !== undefined && options !== null && typeof options !== 'object') {
    return Promise.reject(
      new TypeError(
        "Failed to execute 'requestDevice' on 'Bluetooth': The provided value is not of type 'RequestDeviceOptions'.",
      ),
    );
  }
  var acceptAll = record['acceptAllDevices'] === true;
  var filters = record['filters'];
  var hasFilters = filters !== undefined;
  if (hasFilters && acceptAll) {
    return Promise.reject(new TypeError(xorMessage()));
  }
  if (!hasFilters && !acceptAll) {
    return Promise.reject(new TypeError(xorMessage()));
  }
  if (hasFilters) {
    if (!Array.isArray(filters)) {
      return Promise.reject(
        new TypeError(
          "Failed to execute 'requestDevice' on 'Bluetooth': The provided value is not of type 'sequence<BluetoothLEScanFilterInit>'.",
        ),
      );
    }
    if (filters.length === 0) {
      return Promise.reject(new TypeError(emptyFiltersMessage()));
    }
  }
  return Promise.reject(
    new DOMException(
      "Failed to execute 'requestDevice' on 'Bluetooth': User cancelled the requestDevice() chooser.",
      'NotFoundError',
    ),
  );
}

function installBluetooth(): void {
  var parent = eventTarget();
  function Bluetooth(this: object) {
    void this;
    throw new TypeError('Illegal constructor');
  }
  var proto = installInterface('Bluetooth', Bluetooth, parent);
  var brand = function (self: unknown): object {
    requireState(bluetoothStates, self);
    return self as object;
  };

  defineGetter(proto, 'referringDevice', function (this: unknown): null {
    requireState(bluetoothStates, this);
    return null;
  });
  defineHandler(proto, 'onavailabilitychanged', brand);
  [
    'onadvertisementreceived',
    'ongattserverdisconnected',
    'oncharacteristicvaluechanged',
    'onserviceadded',
    'onservicechanged',
    'onserviceremoved',
  ].forEach(function (name) {
    defineHandler(proto, name, brand);
  });

  defineMethod(
    proto,
    'getAvailability',
    function (this: unknown): Promise<boolean> {
      if (findState(bluetoothStates, this) === undefined) {
        return Promise.reject(new TypeError('Illegal invocation'));
      }
      if (topLevelOpaque()) {
        return Promise.reject(
          new DOMException(
            "Failed to execute 'getAvailability' on 'Bluetooth': The top-level document has an opaque origin.",
            'SecurityError',
          ),
        );
      }
      return Promise.resolve(true);
    },
    0,
  );
  defineMethod(
    proto,
    'getDevices',
    function (this: unknown): Promise<object[]> {
      if (findState(bluetoothStates, this) === undefined) {
        return Promise.reject(new TypeError('Illegal invocation'));
      }
      if (topLevelOpaque()) {
        return Promise.reject(
          new DOMException(
            "Failed to execute 'getDevices' on 'Bluetooth': The top-level document has an opaque origin.",
            'SecurityError',
          ),
        );
      }
      return Promise.resolve([]);
    },
    0,
  );
  defineMethod(
    proto,
    'requestDevice',
    function (this: unknown, options?: unknown): Promise<never> {
      if (findState(bluetoothStates, this) === undefined) {
        return Promise.reject(new TypeError('Illegal invocation'));
      }
      if (topLevelOpaque()) {
        return Promise.reject(
          new DOMException(
            "Failed to execute 'requestDevice' on 'Bluetooth': The top-level document has an opaque origin.",
            'SecurityError',
          ),
        );
      }
      return requestDeviceResult(options);
    },
    0,
  );
  setName(Bluetooth, 'Bluetooth', 0);

  var navigatorObject = (globalThis as unknown as { navigator?: object }).navigator;
  if (navigatorObject !== undefined && navigatorObject !== null) {
    var navigatorPrototype = Object.getPrototypeOf(navigatorObject) as object | null;
    if (navigatorPrototype !== null && navigatorPrototype !== Object.prototype) {
      var bluetoothObject = Object.create(proto) as object;
      bluetoothStates.set(bluetoothObject, { object: bluetoothObject });
      var getBluetooth = function (this: unknown): object {
        if (this !== navigatorObject) {
          throw new TypeError('Illegal invocation');
        }
        return bluetoothObject;
      };
      defineGetter(navigatorPrototype, 'bluetooth', getBluetooth);
    }
  }
}

(function () {
  'use strict';

  var record = globalThis as unknown as Record<string, unknown>;
  if (record['BluetoothUUID'] !== undefined || record['Bluetooth'] !== undefined) {
    return;
  }
  installUUID();
  installPermissionResult();
  if (record['isSecureContext'] !== true) {
    return;
  }
  installMaps();
  installValueEvent();
  installAdvertisingEvent();
  installGatt();
  installBluetooth();
})();
