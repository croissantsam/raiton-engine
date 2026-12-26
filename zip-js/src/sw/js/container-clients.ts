// Worker message delivery and the client bridge of the service worker realm.

import { restoreFileLists } from '../../worker/js/transfer';
import type {
  RealmHook,
  RegistryData,
  RegistrationData,
  SwHost,
  WorkerData,
} from './container-types';

export interface WorkerBridgeDeps {
  host: SwHost;
  registry: RegistryData;
  workerWrappers: WeakMap<WorkerData, object>;
  workerByRealm(realmId: number): WorkerData | null;
  currentWorkerData(): WorkerData | null;
  forEachRealm(call: (hook: RealmHook) => void): void;
  deliverToClient(
    hook: RealmHook,
    message: unknown,
    transferOptions: unknown,
    senderKey: number | undefined,
  ): void;
  originOf(href: string): string;
  inScope(url: string, scope: string): boolean;
  createServiceWorker(data: WorkerData): object;
  createRegistration(record: RegistrationData): object;
  skipWaitingFor(data: WorkerData): Promise<undefined>;
  clientsClaim(): Promise<undefined>;
  registrationByWrapper: WeakMap<object, RegistrationData>;
  newEvent(type: string): Event;
}

export function installWorkerBridge(deps: WorkerBridgeDeps): void {
  var host = deps.host;
  var registry = deps.registry;
  var workerWrappers = deps.workerWrappers;
  var workerByRealm = deps.workerByRealm;
  var currentWorkerData = deps.currentWorkerData;
  var forEachRealm = deps.forEachRealm;
  var deliverToClient = deps.deliverToClient;
  var originOf = deps.originOf;
  var inScope = deps.inScope;
  var createServiceWorker = deps.createServiceWorker;
  var createRegistration = deps.createRegistration;
  var skipWaitingFor = deps.skipWaitingFor;
  var clientsClaim = deps.clientsClaim;
  var registrationByWrapper = deps.registrationByWrapper;
  var newEvent = deps.newEvent;

  (globalThis as unknown as Record<string, unknown>)['__zipSwDeliver'] = function (
    realmId: unknown,
    data: unknown,
    ports: unknown,
  ) {
    var id = Number(realmId) || 0;
    var target = workerByRealm(id);
    if (target === null) return;
    var wrapper = workerWrappers.get(target);
    if (wrapper === undefined) return;
    var list = Array.isArray(ports) ? ports : [];
    var payload = restoreFileLists(data, list);
    var messageEventCtor = globalThis.MessageEvent as unknown as new (
      type: string,
      init: { data: unknown; ports: unknown[]; source?: unknown; origin?: string },
    ) => Event;
    var event = new messageEventCtor('message', {
      data: payload,
      ports: list,
      source: wrapper,
      origin: originOf(target.scope),
    });
    var targetRecord = wrapper as unknown as {
      dispatchEvent?: (event: Event) => boolean;
      onmessage?: unknown;
    };
    if (typeof targetRecord.dispatchEvent === 'function') {
      try {
        targetRecord.dispatchEvent(event);
      } catch (error) {}
    }
    var handler = targetRecord.onmessage;
    if (typeof handler === 'function') {
      try {
        (handler as (this: object, event: Event) => unknown).call(wrapper, event);
      } catch (error) {}
    }
  };

  function makeClientObject(hook: RealmHook): object {
    var cast = hook as unknown as {
      clientId: number;
      clientUrl: () => string;
      clientFrameType: () => string;
      clientControllerKey: () => number;
    };
    var client = Object.create(
      (globalThis as unknown as { WindowClient?: { prototype?: object } }).WindowClient
        ?.prototype ??
        (globalThis as unknown as { Client?: { prototype?: object } }).Client?.prototype ??
        Object.prototype,
    ) as Record<string, unknown>;
    var sender = currentWorkerData();
    Object.defineProperty(client, 'id', {
      value: String(cast.clientId),
      configurable: true,
      enumerable: true,
    });
    Object.defineProperty(client, 'url', {
      value: cast.clientUrl(),
      configurable: true,
      enumerable: true,
    });
    Object.defineProperty(client, 'frameType', {
      value: cast.clientFrameType(),
      configurable: true,
      enumerable: true,
    });
    Object.defineProperty(client, 'type', {
      value: 'window',
      configurable: true,
      enumerable: true,
    });
    Object.defineProperty(client, 'visibilityState', {
      value: 'visible',
      configurable: true,
      enumerable: true,
    });
    var focusCast = hook as unknown as { clientFocused?: () => boolean };
    Object.defineProperty(client, 'focused', {
      value: typeof focusCast.clientFocused === 'function' ? focusCast.clientFocused() : false,
      configurable: true,
      enumerable: true,
    });
    Object.defineProperty(client, 'postMessage', {
      value: function (message: unknown, transferOptions?: unknown) {
        deliverToClient(hook, message, transferOptions, sender === null ? undefined : sender.key);
      },
      writable: true,
      configurable: true,
    });
    return client;
  }
  function matchAllClients(includeUncontrolled: boolean): object[] {
    var data = currentWorkerData();
    var result: object[] = [];
    if (data === null) return result;
    var record = data.record;
    forEachRealm(function (hook) {
      if (!hook.isDocument) return;
      var cast = hook as unknown as {
        clientUrl: () => string;
        clientControllerKey: () => number;
        clientConnected: () => boolean;
      };
      if (typeof cast.clientUrl !== 'function' || !cast.clientConnected()) return;
      var url = cast.clientUrl();
      if (url === '' || originOf(url) !== originOf(record.scope)) return;
      if (!inScope(url, record.scope)) return;
      if (!includeUncontrolled) {
        var controllerKey = cast.clientControllerKey();
        var controller = controllerKey > 0 ? registry!.workers[String(controllerKey)] : undefined;
        if (controller === undefined || controller === null || controller.record !== record) return;
      }
      result.push(makeClientObject(hook));
    });
    return result;
  }
  function getClient(clientId: unknown): object | undefined {
    var id = String(clientId);
    for (var index = 0; index < registry!.realms.length; index++) {
      var hook = registry!.realms[index]!;
      if (!hook.isDocument) continue;
      var cast = hook as unknown as {
        clientId: number;
        clientConnected: () => boolean;
        clientUrl: () => string;
      };
      if (typeof cast.clientId !== 'number' || String(cast.clientId) !== id) continue;
      if (!cast.clientConnected()) return undefined;
      var data = currentWorkerData();
      if (data === null) return undefined;
      var url = cast.clientUrl();
      if (url === '' || originOf(url) !== originOf(data.record.scope)) return undefined;
      if (!inScope(url, data.record.scope)) return undefined;
      return makeClientObject(hook);
    }
    return undefined;
  }
  host.__zipSwInternal = {
    workerData: currentWorkerData,
    workerWrapper: function (data: WorkerData): object {
      return createServiceWorker(data);
    },
    registrationWrapper: function (record: RegistrationData): object {
      return createRegistration(record);
    },
    skipWaiting: skipWaitingFor,
    clientsClaim: clientsClaim,
    matchAllClients: matchAllClients,
    getClient: getClient,
    newEvent: newEvent,
    registrationRecord: function (wrapper: object): RegistrationData | null {
      return registrationByWrapper.get(wrapper) ?? null;
    },
  };
}
