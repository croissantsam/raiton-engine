// `BluetoothDevice`, the GATT server, service, characteristic and descriptor
// interfaces, and `BluetoothCharacteristicProperties` of the Web Bluetooth
// specification. The engine has no radio and no simulated device yet, so the
// objects carry their state and the GATT operations reject with `NotFoundError`
// or resolve with an empty list. The IDL surface and the brand checks are
// complete for the `bluetooth/bidi/idl/` cases.
import {
  defineGetter,
  defineHandler,
  defineMethod,
  eventTarget,
  installInterface,
  findState,
  requireState,
  setName,
} from './helpers';

interface DeviceState {
  id: string;
  name: string | null;
  gatt: object | null;
  watching: boolean;
}

interface ServerState {
  device: object;
  connected: boolean;
}

interface ServiceState {
  device: object;
  uuid: string;
  isPrimary: boolean;
}

interface CharacteristicState {
  service: object;
  uuid: string;
  properties: object;
  value: DataView | null;
}

interface PropertiesState {
  broadcast: boolean;
  read: boolean;
  writeWithoutResponse: boolean;
  write: boolean;
  notify: boolean;
  indicate: boolean;
  authenticatedSignedWrites: boolean;
  reliableWrite: boolean;
  writableAuxiliaries: boolean;
}

interface DescriptorState {
  characteristic: object;
  uuid: string;
  value: DataView | null;
}

var deviceStates = new WeakMap<object, DeviceState>();
var serverStates = new WeakMap<object, ServerState>();
var serviceStates = new WeakMap<object, ServiceState>();
var characteristicStates = new WeakMap<object, CharacteristicState>();
var propertiesStates = new WeakMap<object, PropertiesState>();
var descriptorStates = new WeakMap<object, DescriptorState>();

var deviceProto: object = {};
var serverProto: object = {};
var serviceProto: object = {};
var characteristicProto: object = {};
var propertiesProto: object = {};
var descriptorProto: object = {};

function brandOf<T>(states: WeakMap<object, T>) {
  return function (self: unknown): object {
    requireState(states, self);
    return self as object;
  };
}

function invalidPromise(): Promise<never> {
  return Promise.reject(new TypeError('Illegal invocation'));
}

function notFound(operation: string, what: string): Promise<never> {
  return Promise.reject(
    new DOMException(
      "Failed to execute '" + operation + "': " + what + ' was not found.',
      'NotFoundError',
    ),
  );
}

export function newDeviceObject(): object {
  var obj = Object.create(deviceProto) as object;
  deviceStates.set(obj, { id: '', name: null, gatt: null, watching: false });
  return obj;
}

function newPropertiesObject(): object {
  var obj = Object.create(propertiesProto) as object;
  propertiesStates.set(obj, {
    broadcast: false,
    read: false,
    writeWithoutResponse: false,
    write: false,
    notify: false,
    indicate: false,
    authenticatedSignedWrites: false,
    reliableWrite: false,
    writableAuxiliaries: false,
  });
  return obj;
}

export function installGatt(): void {
  var target = eventTarget();

  // ---- BluetoothCharacteristicProperties --------------------------------

  function BluetoothCharacteristicProperties(this: object) {
    void this;
    throw new TypeError('Illegal constructor');
  }
  propertiesProto = installInterface(
    'BluetoothCharacteristicProperties',
    BluetoothCharacteristicProperties,
    null,
  );
  var propertyNames = [
    'broadcast',
    'read',
    'writeWithoutResponse',
    'write',
    'notify',
    'indicate',
    'authenticatedSignedWrites',
    'reliableWrite',
    'writableAuxiliaries',
  ];
  propertyNames.forEach(function (name) {
    var getter = function (this: unknown): boolean {
      var state = requireState(propertiesStates, this);
      return (state as unknown as Record<string, boolean>)[name] === true;
    };
    defineGetter(propertiesProto, name, getter);
  });

  // ---- BluetoothRemoteGATTDescriptor ------------------------------------

  function BluetoothRemoteGATTDescriptor(this: object) {
    void this;
    throw new TypeError('Illegal constructor');
  }
  descriptorProto = installInterface(
    'BluetoothRemoteGATTDescriptor',
    BluetoothRemoteGATTDescriptor,
    null,
  );

  defineGetter(descriptorProto, 'characteristic', function (this: unknown): object {
    return requireState(descriptorStates, this).characteristic;
  });
  defineGetter(descriptorProto, 'uuid', function (this: unknown): string {
    return requireState(descriptorStates, this).uuid;
  });
  defineGetter(descriptorProto, 'value', function (this: unknown): DataView | null {
    return requireState(descriptorStates, this).value;
  });
  defineMethod(
    descriptorProto,
    'readValue',
    function (this: unknown): Promise<DataView> {
      if (findState(descriptorStates, this) === undefined) return invalidPromise();
      return notFound('readValue', 'The descriptor');
    },
    0,
  );
  defineMethod(
    descriptorProto,
    'writeValue',
    function (this: unknown, value: unknown): Promise<undefined> {
      void value;
      if (findState(descriptorStates, this) === undefined) return invalidPromise();
      return notFound('writeValue', 'The descriptor');
    },
    1,
  );

  // ---- BluetoothRemoteGATTCharacteristic --------------------------------

  function BluetoothRemoteGATTCharacteristic(this: object) {
    void this;
    throw new TypeError('Illegal constructor');
  }
  characteristicProto = installInterface(
    'BluetoothRemoteGATTCharacteristic',
    BluetoothRemoteGATTCharacteristic,
    target,
  );
  var characteristicBrand = brandOf(characteristicStates);
  defineGetter(characteristicProto, 'service', function (this: unknown): object {
    return requireState(characteristicStates, this).service;
  });
  defineGetter(characteristicProto, 'uuid', function (this: unknown): string {
    return requireState(characteristicStates, this).uuid;
  });
  defineGetter(characteristicProto, 'properties', function (this: unknown): object {
    return requireState(characteristicStates, this).properties;
  });
  defineGetter(characteristicProto, 'value', function (this: unknown): DataView | null {
    return requireState(characteristicStates, this).value;
  });
  defineMethod(
    characteristicProto,
    'getDescriptor',
    function (this: unknown, descriptor: unknown): Promise<never> {
      void descriptor;
      if (findState(characteristicStates, this) === undefined) return invalidPromise();
      return notFound('getDescriptor', 'The descriptor');
    },
    1,
  );
  defineMethod(
    characteristicProto,
    'getDescriptors',
    function (this: unknown, descriptor?: unknown): Promise<object[]> {
      void descriptor;
      if (findState(characteristicStates, this) === undefined) return invalidPromise();
      return Promise.resolve([]);
    },
    0,
  );
  defineMethod(
    characteristicProto,
    'readValue',
    function (this: unknown): Promise<never> {
      if (findState(characteristicStates, this) === undefined) return invalidPromise();
      return notFound('readValue', 'The characteristic');
    },
    0,
  );
  function writeValue(this: unknown, value: unknown): Promise<never> {
    void value;
    if (findState(characteristicStates, this) === undefined) return invalidPromise();
    return notFound('writeValue', 'The characteristic');
  }
  defineMethod(characteristicProto, 'writeValue', writeValue, 1);
  defineMethod(
    characteristicProto,
    'writeValueWithResponse',
    function (this: unknown, value: unknown): Promise<never> {
      void value;
      if (findState(characteristicStates, this) === undefined) return invalidPromise();
      return notFound('writeValueWithResponse', 'The characteristic');
    },
    1,
  );
  defineMethod(
    characteristicProto,
    'writeValueWithoutResponse',
    function (this: unknown, value: unknown): Promise<never> {
      void value;
      if (findState(characteristicStates, this) === undefined) return invalidPromise();
      return notFound('writeValueWithoutResponse', 'The characteristic');
    },
    1,
  );
  defineMethod(
    characteristicProto,
    'startNotifications',
    function (this: unknown): Promise<never> {
      if (findState(characteristicStates, this) === undefined) return invalidPromise();
      return notFound('startNotifications', 'The characteristic');
    },
    0,
  );
  defineMethod(
    characteristicProto,
    'stopNotifications',
    function (this: unknown): Promise<never> {
      if (findState(characteristicStates, this) === undefined) return invalidPromise();
      return notFound('stopNotifications', 'The characteristic');
    },
    0,
  );
  defineHandler(characteristicProto, 'oncharacteristicvaluechanged', characteristicBrand);

  // ---- BluetoothRemoteGATTService ---------------------------------------

  function BluetoothRemoteGATTService(this: object) {
    void this;
    throw new TypeError('Illegal constructor');
  }
  serviceProto = installInterface('BluetoothRemoteGATTService', BluetoothRemoteGATTService, target);
  var serviceBrand = brandOf(serviceStates);
  defineGetter(serviceProto, 'device', function (this: unknown): object {
    return requireState(serviceStates, this).device;
  });
  defineGetter(serviceProto, 'uuid', function (this: unknown): string {
    return requireState(serviceStates, this).uuid;
  });
  defineGetter(serviceProto, 'isPrimary', function (this: unknown): boolean {
    return requireState(serviceStates, this).isPrimary;
  });
  defineMethod(
    serviceProto,
    'getCharacteristic',
    function (this: unknown, characteristic: unknown): Promise<never> {
      void characteristic;
      if (findState(serviceStates, this) === undefined) return invalidPromise();
      return notFound('getCharacteristic', 'The characteristic');
    },
    1,
  );
  defineMethod(
    serviceProto,
    'getCharacteristics',
    function (this: unknown, characteristic?: unknown): Promise<object[]> {
      void characteristic;
      if (findState(serviceStates, this) === undefined) return invalidPromise();
      return Promise.resolve([]);
    },
    0,
  );
  defineMethod(
    serviceProto,
    'getIncludedService',
    function (this: unknown, service: unknown): Promise<never> {
      void service;
      if (findState(serviceStates, this) === undefined) return invalidPromise();
      return notFound('getIncludedService', 'The included service');
    },
    1,
  );
  defineMethod(
    serviceProto,
    'getIncludedServices',
    function (this: unknown, service?: unknown): Promise<object[]> {
      void service;
      if (findState(serviceStates, this) === undefined) return invalidPromise();
      return Promise.resolve([]);
    },
    0,
  );
  [
    'oncharacteristicvaluechanged',
    'onserviceadded',
    'onservicechanged',
    'onserviceremoved',
  ].forEach(function (name) {
    defineHandler(serviceProto, name, serviceBrand);
  });

  // ---- BluetoothRemoteGATTServer ----------------------------------------

  function BluetoothRemoteGATTServer(this: object) {
    void this;
    throw new TypeError('Illegal constructor');
  }
  serverProto = installInterface('BluetoothRemoteGATTServer', BluetoothRemoteGATTServer, null);
  defineGetter(serverProto, 'device', function (this: unknown): object {
    return requireState(serverStates, this).device;
  });
  defineGetter(serverProto, 'connected', function (this: unknown): boolean {
    return requireState(serverStates, this).connected;
  });
  defineMethod(
    serverProto,
    'connect',
    function (this: unknown): Promise<object> {
      if (findState(serverStates, this) === undefined) return invalidPromise();
      return Promise.reject(
        new DOMException(
          "Failed to execute 'connect': There is no simulated adapter.",
          'NotFoundError',
        ),
      );
    },
    0,
  );
  defineMethod(
    serverProto,
    'disconnect',
    function (this: unknown): undefined {
      requireState(serverStates, this);
      return undefined;
    },
    0,
  );
  defineMethod(
    serverProto,
    'getPrimaryService',
    function (this: unknown, service: unknown): Promise<never> {
      void service;
      if (findState(serverStates, this) === undefined) return invalidPromise();
      return notFound('getPrimaryService', 'The service');
    },
    1,
  );
  defineMethod(
    serverProto,
    'getPrimaryServices',
    function (this: unknown, service?: unknown): Promise<object[]> {
      void service;
      if (findState(serverStates, this) === undefined) return invalidPromise();
      return Promise.resolve([]);
    },
    0,
  );

  // ---- BluetoothDevice ---------------------------------------------------

  function BluetoothDevice(this: object) {
    void this;
    throw new TypeError('Illegal constructor');
  }
  deviceProto = installInterface('BluetoothDevice', BluetoothDevice, target);
  var deviceBrand = brandOf(deviceStates);
  defineGetter(deviceProto, 'id', function (this: unknown): string {
    return requireState(deviceStates, this).id;
  });
  defineGetter(deviceProto, 'name', function (this: unknown): string | null {
    return requireState(deviceStates, this).name;
  });
  defineGetter(deviceProto, 'gatt', function (this: unknown): object | null {
    return requireState(deviceStates, this).gatt;
  });
  defineGetter(deviceProto, 'watchingAdvertisements', function (this: unknown): boolean {
    return requireState(deviceStates, this).watching;
  });
  defineMethod(
    deviceProto,
    'forget',
    function (this: unknown): Promise<undefined> {
      if (findState(deviceStates, this) === undefined) return invalidPromise();
      return Promise.resolve(undefined);
    },
    0,
  );
  defineMethod(
    deviceProto,
    'watchAdvertisements',
    function (this: unknown, options?: unknown): Promise<undefined> {
      void options;
      if (findState(deviceStates, this) === undefined) return invalidPromise();
      return Promise.reject(
        new DOMException(
          "Failed to execute 'watchAdvertisements': There is no simulated adapter.",
          'NotFoundError',
        ),
      );
    },
    0,
  );
  [
    'onadvertisementreceived',
    'ongattserverdisconnected',
    'oncharacteristicvaluechanged',
    'onserviceadded',
    'onservicechanged',
    'onserviceremoved',
  ].forEach(function (name) {
    defineHandler(deviceProto, name, deviceBrand);
  });

  setName(BluetoothDevice, 'BluetoothDevice', 0);
}

// Referenced by the event module and the IDL checks: the prototypes exist as
// soon as `installGatt` has run.
export function characteristicPrototype(): object {
  return characteristicProto;
}
