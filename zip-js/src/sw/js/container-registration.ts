// NavigationPreloadManager and ServiceWorkerRegistration wrappers.

import { installInterface, defineGetter, defineMethod, defineHandler } from './container-helpers';
import type { PreloadState, RegistrationData, SwHost, WorkerData } from './container-types';

export interface RegistrationDeps {
  host: SwHost;
  eventTargetCtor: unknown;
  workerWrapperOf(data: WorkerData | null): object | null;
  beginUpdate(
    registration: object,
    record: RegistrationData,
    resolve: (value: object) => void,
    reject: (reason: unknown) => void,
  ): void;
  unregisterRecord(record: RegistrationData): boolean;
}

export function createRegistrationClasses(deps: RegistrationDeps): {
  createRegistration(record: RegistrationData): object;
  registrationWrapperOf(record: RegistrationData | null): object | null;
  registrationWrappers: WeakMap<RegistrationData, object>;
  registrationByWrapper: WeakMap<object, RegistrationData>;
} {
  var preloadRecords = new WeakMap<object, PreloadState>();

  function createPreload(state: PreloadState): object {
    var manager = Object.create(NavigationPreloadManager.prototype) as object;
    preloadRecords.set(manager, state);
    return manager;
  }
  function NavigationPreloadManager() {
    throw new TypeError('Illegal constructor');
  }
  installInterface('NavigationPreloadManager', NavigationPreloadManager, null);
  function preloadStateOf(manager: object): PreloadState | null {
    return preloadRecords.get(manager) ?? null;
  }
  defineMethod(NavigationPreloadManager.prototype, 'enable', function enable(this: object) {
    var state = preloadStateOf(this);
    if (state === null) return Promise.reject(new TypeError('Illegal invocation'));
    state.enabled = true;
    return Promise.resolve(undefined);
  });
  defineMethod(NavigationPreloadManager.prototype, 'disable', function disable(this: object) {
    var state = preloadStateOf(this);
    if (state === null) return Promise.reject(new TypeError('Illegal invocation'));
    state.enabled = false;
    state.headerValue = '';
    return Promise.resolve(undefined);
  });
  defineMethod(
    NavigationPreloadManager.prototype,
    'setHeaderValue',
    function setHeaderValue(this: object, value: unknown) {
      var state = preloadStateOf(this);
      if (state === null) return Promise.reject(new TypeError('Illegal invocation'));
      if (arguments.length < 1) {
        return Promise.reject(
          new TypeError("Failed to execute 'setHeaderValue': 1 argument required."),
        );
      }
      state.headerValue = String(value);
      return Promise.resolve(undefined);
    },
  );
  defineMethod(NavigationPreloadManager.prototype, 'getState', function getState(this: object) {
    var state = preloadStateOf(this);
    if (state === null) return Promise.reject(new TypeError('Illegal invocation'));
    return Promise.resolve({ enabled: state.enabled, headerValue: state.headerValue });
  });

  var registrationWrappers = new WeakMap<RegistrationData, object>();
  var registrationByWrapper = new WeakMap<object, RegistrationData>();
  var registrationHandlers = new WeakMap<object, unknown>();

  var preloadByRegistration = new WeakMap<object, object>();

  function createRegistration(record: RegistrationData): object {
    var cached = registrationWrappers.get(record);
    if (cached !== undefined) return cached;
    var registration = Object.create(ServiceWorkerRegistration.prototype) as object;
    registrationWrappers.set(record, registration);
    registrationByWrapper.set(registration, record);
    Object.defineProperty(registration, '__zipRegistrationRecord', {
      value: record,
      writable: false,
      enumerable: false,
      configurable: true,
    });
    return registration;
  }
  function registrationWrapperOf(record: RegistrationData | null): object | null {
    if (record === null || record === undefined) return null;
    return createRegistration(record);
  }
  function recordOfRegistration(registration: object): RegistrationData {
    var record = registrationByWrapper.get(registration);
    if (record === undefined) throw new TypeError('Illegal invocation');
    return record;
  }
  function ServiceWorkerRegistration() {
    throw new TypeError('Illegal constructor');
  }
  installInterface('ServiceWorkerRegistration', ServiceWorkerRegistration, deps.eventTargetCtor);
  defineGetter(ServiceWorkerRegistration.prototype, 'installing', function (this: object) {
    return deps.workerWrapperOf(recordOfRegistration(this).installing);
  });
  defineGetter(ServiceWorkerRegistration.prototype, 'waiting', function (this: object) {
    return deps.workerWrapperOf(recordOfRegistration(this).waiting);
  });
  defineGetter(ServiceWorkerRegistration.prototype, 'active', function (this: object) {
    return deps.workerWrapperOf(recordOfRegistration(this).active);
  });
  defineGetter(ServiceWorkerRegistration.prototype, 'navigationPreload', function (this: object) {
    var record = recordOfRegistration(this);
    var existing = preloadByRegistration.get(this);
    if (existing !== undefined) return existing;
    var manager = createPreload(record.preloadState);
    preloadByRegistration.set(this, manager);
    return manager;
  });
  defineGetter(ServiceWorkerRegistration.prototype, 'scope', function (this: object) {
    return recordOfRegistration(this).scope;
  });
  defineGetter(ServiceWorkerRegistration.prototype, 'updateViaCache', function (this: object) {
    return recordOfRegistration(this).updateViaCache;
  });
  defineMethod(ServiceWorkerRegistration.prototype, 'update', function update(this: object) {
    var found = registrationByWrapper.get(this);
    if (found === undefined) return Promise.reject(new TypeError('Illegal invocation'));
    if (found.unregistered) {
      return Promise.reject(
        new TypeError('Failed to update a ServiceWorker: the registration is unregistered'),
      );
    }
    if (typeof deps.host.__zipSwCreate !== 'function' || found.scriptURL === '') {
      return Promise.resolve(this);
    }
    var self = this;
    return new Promise(function (resolve, reject) {
      try {
        deps.beginUpdate(self, found!, resolve, reject);
      } catch (error) {
        reject(error);
      }
    });
  });
  defineMethod(
    ServiceWorkerRegistration.prototype,
    'unregister',
    function unregister(this: object) {
      var record = registrationByWrapper.get(this);
      if (record === undefined) return Promise.reject(new TypeError('Illegal invocation'));
      return Promise.resolve(deps.unregisterRecord(record));
    },
  );
  defineHandler(
    ServiceWorkerRegistration.prototype,
    registrationHandlers,
    'onupdatefound',
    function (target: object) {
      return registrationByWrapper.has(target);
    },
  );

  return {
    createRegistration,
    registrationWrapperOf,
    registrationWrappers,
    registrationByWrapper,
  };
}
