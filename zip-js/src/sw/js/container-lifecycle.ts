// Lifecycle state machine of service worker registrations.

import type {
  RealmHook,
  RegistryData,
  RegistrationData,
  SwHost,
  WorkerData,
} from './container-types';

export interface LifecycleDeps {
  host: SwHost;
  registry: RegistryData;
  isServiceWorker: boolean;
  baseHref(): string;
  realmTopLevel(): boolean;
  currentRealmId(): number;
  workerByRealm(realmId: number): WorkerData | null;
  setWorkerState(data: WorkerData, state: string): void;
  dispatchLifecycle(id: number, kind: string): boolean;
  pendingCount(id: number): number;
  waitPending(id: number, done: () => void, failed?: () => void): void;
  forEachRealm(call: (hook: RealmHook) => void): void;
  removeRecord(record: RegistrationData): void;
}

export function createLifecycle(deps: LifecycleDeps): {
  createWorkerData(record: RegistrationData, scriptHref: string, scopeHref: string): WorkerData;
  beginUpdate(
    registration: object,
    record: RegistrationData,
    resolve: (value: object) => void,
    reject: (reason: unknown) => void,
  ): void;
  startInstall(record: RegistrationData, data: WorkerData): void;
  unregisterRecord(record: RegistrationData): boolean;
  skipWaitingFor(data: WorkerData): Promise<undefined>;
  clientsClaim(): Promise<undefined>;
  currentWorkerData(): WorkerData | null;
} {
  var host = deps.host;
  var registry = deps.registry;
  var isServiceWorker = deps.isServiceWorker;
  var baseHref = deps.baseHref;
  var realmTopLevel = deps.realmTopLevel;
  var currentRealmId = deps.currentRealmId;
  var workerByRealm = deps.workerByRealm;
  var setWorkerState = deps.setWorkerState;
  var dispatchLifecycle = deps.dispatchLifecycle;
  var pendingCount = deps.pendingCount;
  var waitPending = deps.waitPending;
  var forEachRealm = deps.forEachRealm;
  var removeRecord = deps.removeRecord;

  var activationPolls = new WeakMap<RegistrationData, number>();

  function resolveSkipWaiters(data: WorkerData): void {
    var waiters = data.skipWaiters || [];
    data.skipWaiters = [];
    for (var index = 0; index < waiters.length; index++) {
      try {
        waiters[index]!();
      } catch (error) {}
    }
  }

  function activateWorker(record: RegistrationData, data: WorkerData): void {
    if (record.active === data) return;
    var previous = record.active;
    record.installing = null;
    if (record.waiting === data) record.waiting = null;
    record.active = data;
    record.hadActive = true;
    setWorkerState(data, 'activating');
    dispatchLifecycle(data.realmId, 'activate');
    resolveSkipWaiters(data);
    if (previous !== null && previous !== data) {
      forEachRealm(function (hook) {
        hook.controllerSwap(record, previous!, data);
      });
    }
    waitPending(data.realmId, function () {
      if (record.active !== data) return;
      if (previous !== null && previous !== data) {
        setWorkerState(previous, 'redundant');
      }
      setWorkerState(data, 'activated');
      forEachRealm(function (hook) {
        hook.registrationActivated(record, data);
        hook.readyActive(record, data);
      });
    });
  }

  function activeHasPending(record: RegistrationData): boolean {
    var active = record.active;
    if (active === null) return false;
    if (active.realmId <= 0) return false;
    return pendingCount(active.realmId) > 0;
  }

  function scheduleActivationPoll(record: RegistrationData): void {
    if (activationPolls.has(record)) return;
    var deadline = Date.now() + 15000;
    function step(): void {
      activationPolls.delete(record);
      if (record.unregistered) return;
      var waiting = record.waiting;
      if (waiting === null || record.active === waiting) return;
      if (waiting.state !== 'installed') return;
      if (record.active === null) {
        activateWorker(record, waiting);
        return;
      }
      var blocked = false;
      forEachRealm(function (hook) {
        if (hook.isDocument && hook.hasControllee !== undefined) {
          if (hook.hasControllee(record.scope)) {
            blocked = true;
          }
        }
      });
      if (!activeHasPending(record) && (waiting.skipWaiting || !blocked)) {
        activateWorker(record, waiting);
        return;
      }
      if (Date.now() > deadline) return;
      activationPolls.set(record, setTimeout(step, 10) as unknown as number);
    }
    activationPolls.set(record, setTimeout(step, 10) as unknown as number);
  }

  function finishInstall(record: RegistrationData, data: WorkerData): void {
    if (record.installing !== data || record.unregistered) {
      setWorkerState(data, 'redundant');
      return;
    }
    record.installing = null;
    if (record.active === null) {
      setWorkerState(data, 'installed');
      activateWorker(record, data);
      return;
    }
    if (record.waiting !== null && record.waiting !== data) {
      setWorkerState(record.waiting, 'redundant');
    }
    record.waiting = data;
    setWorkerState(data, 'installed');
    scheduleActivationPoll(record);
  }

  function startInstall(record: RegistrationData, data: WorkerData): void {
    setTimeout(function () {
      if (record.unregistered || record.installing !== data) {
        if (data.state !== 'redundant') setWorkerState(data, 'redundant');
        return;
      }
      forEachRealm(function (hook) {
        hook.updateFound(record);
      });
      dispatchLifecycle(data.realmId, 'install');
      waitPending(
        data.realmId,
        function () {
          finishInstall(record, data);
        },
        function () {
          if (record.installing === data) record.installing = null;
          if (record.active === null && record.waiting === null) removeRecord(record);
          setWorkerState(data, 'redundant');
        },
      );
    }, 0);
  }

  function createWorkerData(
    record: RegistrationData,
    scriptHref: string,
    scopeHref: string,
  ): WorkerData {
    var key = registry!.nextKey++;
    var data: WorkerData = {
      key: key,
      realmId: 0,
      scriptURL: scriptHref,
      state: 'installing',
      scope: scopeHref,
      skipWaiting: false,
      record: record,
      skipWaiters: [],
    };
    registry!.workers[String(key)] = data;
    return data;
  }

  function beginUpdate(
    registration: object,
    record: RegistrationData,
    resolve: (value: object) => void,
    reject: (reason: unknown) => void,
  ): void {
    if (typeof host.__zipSwCreate !== 'function') {
      reject(new TypeError('Failed to update a ServiceWorker: service workers unavailable'));
      return;
    }
    var data = createWorkerData(record, record.scriptURL, record.scope);
    if (record.installing !== null && record.installing !== data) {
      setWorkerState(record.installing, 'redundant');
    }
    record.installing = data;
    var pageHref = baseHref();
    var workerId = host.__zipSwCreate(
      record.scriptURL,
      pageHref,
      record.scope,
      data.key,
      realmTopLevel(),
    );
    if (typeof workerId !== 'number' || workerId <= 0) {
      if (record.installing === data) record.installing = null;
      Reflect.deleteProperty(registry!.workers, String(data.key));
      if (workerId === -2) {
        reject(
          new DOMException(
            'Failed to update a ServiceWorker for scope ' + record.scope + ': bad MIME type',
            'SecurityError',
          ),
        );
      } else {
        reject(new TypeError('Failed to update a ServiceWorker for scope ' + record.scope));
      }
      return;
    }
    data.realmId = workerId;
    registry!.realmKeys[String(workerId)] = data.key;
    startInstall(record, data);
    resolve(registration);
  }

  function hasControllee(scope: string): boolean {
    var found = false;
    forEachRealm(function (hook) {
      if (
        hook.isDocument &&
        typeof hook.hasControllee === 'function' &&
        hook.hasControllee(scope)
      ) {
        found = true;
      }
    });
    return found;
  }

  function unregisterRecord(record: RegistrationData): boolean {
    if (record.unregistered) return false;
    if (registry!.records[record.scope] !== record) return false;
    record.unregistered = true;
    removeRecord(record);
    var installing = record.installing;
    var waiting = record.waiting;
    var active = record.active;
    var finish = function (): void {
      record.installing = null;
      record.waiting = null;
      if (waiting !== null && waiting !== active) {
        setWorkerState(waiting, 'redundant');
      }
      if (installing !== null && installing !== active) {
        setWorkerState(installing, 'redundant');
      }
      if (active !== null && !hasControllee(record.scope)) {
        record.active = null;
        setWorkerState(active, 'redundant');
      }
    };
    if (active !== null && active.realmId > 0 && pendingCount(active.realmId) > 0) {
      waitPending(active.realmId, finish);
    } else {
      setTimeout(finish, 0);
    }
    return true;
  }

  function skipWaitingFor(data: WorkerData): Promise<undefined> {
    data.skipWaiting = true;
    var record = data.record;
    if (
      record !== undefined &&
      record !== null &&
      !record.unregistered &&
      record.waiting === data &&
      record.active !== null &&
      record.active !== data &&
      data.state === 'installed'
    ) {
      return new Promise(function (resolve) {
        if (data.skipWaiters === undefined) data.skipWaiters = [];
        data.skipWaiters.push(function () {
          resolve(undefined);
        });
        scheduleActivationPoll(record);
      });
    }
    return Promise.resolve(undefined);
  }

  function clientsClaim(): Promise<undefined> {
    var data = currentWorkerData();
    if (data === null) return Promise.resolve(undefined);
    var record = data.record;
    if (record === undefined || record === null)
      return Promise.reject(new DOMException('The worker is not active', 'InvalidStateError'));
    if (record.active !== data) {
      return Promise.reject(new DOMException('The worker is not active', 'InvalidStateError'));
    }
    forEachRealm(function (hook) {
      hook.claim(data!, record);
    });
    return Promise.resolve(undefined);
  }

  function currentWorkerData(): WorkerData | null {
    if (!isServiceWorker) return null;
    var key = Number(host.__zipSwWorkerKey) || 0;
    if (key > 0) {
      var found = registry!.workers[String(key)];
      if (found !== undefined) return found;
    }
    return workerByRealm(currentRealmId());
  }

  return {
    createWorkerData,
    beginUpdate,
    startInstall,
    unregisterRecord,
    skipWaitingFor,
    clientsClaim,
    currentWorkerData,
  };
}
