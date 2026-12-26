// Service worker interfaces of a window or worker realm, and the shared
// registry of service worker registrations.
//
// One registry object is shared by every realm of the page (the page, its
// frames and its workers): it holds plain data for registrations, worker
// records, lifecycle state and the per-realm hook table. Each realm creates its
// own wrapper objects for ServiceWorker and ServiceWorkerRegistration on demand
// and pushes a hook object so state changes reach the matching wrapper in that
// realm. The lifecycle state machine is driven by the realm that started the
// registration, and every realm sees the same data.

import { host as zipHost } from 'zip:host';
import { windowState } from '../../shared/window-state';
import {
  checkTransferPort,
  commitTransferPorts,
  isTransferablePlatformObject,
  prepareCloneMessage,
  restoreFileLists,
} from '../../worker/js/transfer';
import type {
  RealmHook,
  RegistryData,
  RegistrationData,
  SwHost,
  WorkerData,
} from './container-types';
import {
  transferArrayBuffers,
  cloneClientValue,
  newEvent,
  fire,
  installInterface,
  defineGetter,
  defineMethod,
  defineHandler,
  baseHref,
  withoutFragment,
  originOf,
  inScope,
  collectPorts,
  installServiceWorkerNavigator,
} from './container-helpers';
import { createRegistrationClasses } from './container-registration';
import { createLifecycle } from './container-lifecycle';
import { installWorkerBridge } from './container-clients';
import { installServiceWorkerClasses } from './10-container-worker';
import { createServiceWorkerContainer } from './10-container-container';

(function () {
  'use strict';

  var host = zipHost as unknown as SwHost;
  var hasDocument = typeof (globalThis as { document?: unknown }).document !== 'undefined';
  var isServiceWorker = host.__zipWorkerService === true;
  var eventTargetCtor = globalThis.EventTarget as unknown as { prototype: object };

  var hostPostToWorker =
    typeof host.__zipWorkerPostToWorker === 'function' ? host.__zipWorkerPostToWorker : undefined;
  var registry = host.__zipSwRegistry as RegistryData | undefined;
  var dbgPage = (globalThis as unknown as { __zipSwRegistry?: Record<string, unknown> })
    .__zipSwRegistry;
  if (registry === undefined || registry === null) {
    registry = {
      records: {},
      scopes: [],
      workers: {},
      realmKeys: {},
      nextKey: 1,
      nextClient: 1,
      realms: [],
      clientHooks: {},
    } as RegistryData;
    host.__zipSwRegistry = registry;
  }
  if (registry.records === undefined) registry.records = {};
  if (registry.scopes === undefined) registry.scopes = [];
  if (registry.workers === undefined) registry.workers = {};
  if (registry.realmKeys === undefined) registry.realmKeys = {};
  if (registry.realms === undefined) registry.realms = [];
  if (registry.clientHooks === undefined) registry.clientHooks = {};
  if (typeof registry.nextKey !== 'number') registry.nextKey = 1;
  if (typeof registry.nextClient !== 'number') registry.nextClient = 1;
  if (hostPostToWorker !== undefined) registry.postToWorker = hostPostToWorker;
  if (
    registry.scheduleTask === undefined &&
    hasDocument === true &&
    (globalThis as { top?: unknown }).top === globalThis &&
    typeof globalThis.setTimeout === 'function'
  ) {
    registry.scheduleTask = function (callback: () => void, delay: number): unknown {
      return globalThis.setTimeout(callback, delay);
    };
  }

  var myClientId = registry.nextClient++;
  function deliverToClient(
    hook: RealmHook,
    message: unknown,
    transferOptions: unknown,
    senderKey: number | undefined,
  ): void {
    var ports = collectPorts(transferOptions);
    var transfers = transferArrayBuffers(transferOptions);
    var detach: unknown[] = [];
    var cloned = cloneClientValue(message, new Map<object, unknown>(), transfers, detach);
    var outgoing = ports.length > 0 ? prepareCloneMessage(cloned, ports) : cloned;
    hook.clientMessage(outgoing, ports, senderKey);
    var detachBuffer = (host as unknown as { __zipDetachBuffer?: (b: unknown) => void })
      .__zipDetachBuffer;
    if (typeof detachBuffer === 'function') {
      for (var index = 0; index < detach.length; index += 1) detachBuffer(detach[index]);
    }
    commitTransferPorts(ports);
  }
  function clientSourceFor(clientId: number): object {
    var id = String(clientId);
    var sender = isServiceWorker ? currentWorkerData() : null;
    var hook = registry!.clientHooks[id];
    var cast = hook as unknown as {
      clientUrl?: () => string;
      clientFrameType?: () => string;
    };
    var url = hook !== undefined && typeof cast.clientUrl === 'function' ? cast.clientUrl() : '';
    var frameType =
      hook !== undefined && typeof cast.clientFrameType === 'function'
        ? cast.clientFrameType()
        : 'nested';
    var focusCast = hook as unknown as { clientFocused?: () => boolean } | undefined;
    var focused =
      focusCast !== undefined && typeof focusCast.clientFocused === 'function'
        ? focusCast.clientFocused()
        : frameType === 'top-level';
    return {
      id: id,
      url: url,
      type: 'window',
      frameType: frameType,
      visibilityState: 'visible',
      focused: focused,
      postMessage: function (message: unknown, transferOptions?: unknown) {
        var target = registry!.clientHooks[id];
        if (target === undefined || typeof target.clientMessage !== 'function') return;
        deliverToClient(target, message, transferOptions, sender === null ? undefined : sender.key);
      },
    };
  }
  (globalThis as unknown as Record<string, unknown>)['__zipSwClientSource'] = clientSourceFor;

  function realmTopLevel(): boolean {
    var topObject = (globalThis as { top?: unknown }).top;
    if (topObject === undefined) return host.__zipWorkerTopLevel === true;
    return topObject === globalThis;
  }
  function currentRealmId(): number {
    return Number(host.__zipSwWorkerId) || 0;
  }
  function dispatchLifecycle(id: number, kind: string): boolean {
    if (id <= 0 || typeof host.__zipSwDispatch !== 'function') return false;
    try {
      return host.__zipSwDispatch(id, kind) === true;
    } catch (error) {
      return false;
    }
  }
  function pendingCount(id: number): number {
    if (typeof host.__zipSwPending !== 'function') return 0;
    try {
      var value = Number(host.__zipSwPending(id));
      if (!Number.isFinite(value)) return 0;
      if (value < 0) return -1;
      return value > 0 ? value : 0;
    } catch (error) {
      return 0;
    }
  }
  function waitPending(id: number, done: () => void, failed?: () => void): void {
    var deadline = Date.now() + 10000;
    function step(): void {
      var pending = pendingCount(id);
      if (pending < 0) {
        if (failed !== undefined) failed();
        else done();
        return;
      }
      if (pending <= 0 || Date.now() > deadline) {
        done();
        return;
      }
      setTimeout(step, 0);
    }
    setTimeout(step, 0);
  }
  function forEachRealm(call: (hook: RealmHook) => void): void {
    var realms = registry!.realms.slice();
    for (var index = 0; index < realms.length; index++) {
      try {
        call(realms[index]!);
      } catch (error) {}
    }
  }
  function workerByRealm(realmId: number): WorkerData | null {
    var key = registry!.realmKeys[String(realmId)];
    if (key === undefined) return null;
    return registry!.workers[String(key)] ?? null;
  }
  function setWorkerState(data: WorkerData, state: string): void {
    var old = data.state;
    if (old === state) return;
    data.state = state;
    forEachRealm(function (hook) {
      hook.workerState(data, old);
    });
  }
  function removeRecord(record: RegistrationData): void {
    if (registry!.records[record.scope] === record) {
      Reflect.deleteProperty(registry!.records, record.scope);
    }
    var at = registry!.scopes.indexOf(record.scope);
    if (at >= 0) registry!.scopes.splice(at, 1);
  }

  var workerClasses = installServiceWorkerClasses({
    registry: registry!,
    eventTargetCtor: eventTargetCtor,
    myClientId: myClientId,
  });
  var workerWrappers = workerClasses.workerWrappers;
  var workerByWrapper = workerClasses.workerByWrapper;
  var workerHandlers = workerClasses.workerHandlers;
  var createServiceWorker = workerClasses.createServiceWorker;
  var workerWrapperOf = workerClasses.workerWrapperOf;

  // ---- NavigationPreloadManager and ServiceWorkerRegistration ------------
  var registrationClasses = createRegistrationClasses({
    host: host,
    eventTargetCtor: eventTargetCtor,
    workerWrapperOf: workerWrapperOf,
    beginUpdate: function (registration, record, resolve, reject) {
      lifecycle.beginUpdate(registration, record, resolve, reject);
    },
    unregisterRecord: function (record) {
      return lifecycle.unregisterRecord(record);
    },
  });
  var createRegistration = registrationClasses.createRegistration;
  var registrationWrapperOf = registrationClasses.registrationWrapperOf;
  var registrationWrappers = registrationClasses.registrationWrappers;
  var registrationByWrapper = registrationClasses.registrationByWrapper;

  // ---- lifecycle ----------------------------------------------------------
  var lifecycle = createLifecycle({
    host: host,
    registry: registry,
    isServiceWorker: isServiceWorker,
    baseHref: baseHref,
    realmTopLevel: realmTopLevel,
    currentRealmId: currentRealmId,
    workerByRealm: workerByRealm,
    setWorkerState: setWorkerState,
    dispatchLifecycle: dispatchLifecycle,
    pendingCount: pendingCount,
    waitPending: waitPending,
    forEachRealm: forEachRealm,
    removeRecord: removeRecord,
  });
  var createWorkerData = lifecycle.createWorkerData;
  var startInstall = lifecycle.startInstall;
  var skipWaitingFor = lifecycle.skipWaitingFor;
  var clientsClaim = lifecycle.clientsClaim;
  var currentWorkerData = lifecycle.currentWorkerData;

  var swContainer = createServiceWorkerContainer({
    host: host,
    hasDocument: hasDocument,
    eventTargetCtor: eventTargetCtor,
    registry: registry!,
    workerWrapperOf: workerWrapperOf,
    createRegistration: createRegistration,
    registrationWrapperOf: registrationWrapperOf,
    createWorkerData: createWorkerData,
    startInstall: startInstall,
    setWorkerState: setWorkerState,
    removeRecord: removeRecord,
    realmTopLevel: realmTopLevel,
  });
  var container = swContainer.container;
  var containerHandlers = swContainer.containerHandlers;
  var documentUrl = swContainer.documentUrl;
  var isDocumentRealm = swContainer.isDocumentRealm;
  var currentDocumentUrl = swContainer.currentDocumentUrl;
  var currentRealmHref = swContainer.currentRealmHref;
  var resolveInitialController = swContainer.resolveInitialController;
  var noteReadyActive = swContainer.noteReadyActive;
  var isReadySettled = swContainer.isReadySettled;
  var getController = swContainer.getController;
  var setController = swContainer.setController;

  // ---- realm hook ----------------------------------------------------------
  var pendingClientMessages = 0;
  var realmHook: RealmHook = {
    isDocument: isDocumentRealm,
    documentUrl: documentUrl,
    clientMessage: function (message: unknown, ports: unknown[], senderKey?: number) {
      var list = Array.isArray(ports) ? ports : [];
      var source: object | null = null;
      var origin = '';
      if (senderKey !== undefined && senderKey > 0) {
        var senderData = registry!.workers[String(senderKey)];
        if (senderData !== undefined) {
          source = workerWrapperOf(senderData);
          origin = originOf(senderData.scope);
        }
      }
      var messageEventCtor = globalThis.MessageEvent as unknown as new (
        type: string,
        init: { data: unknown; ports: unknown[]; source?: unknown; origin?: string },
      ) => Event;
      var event = new messageEventCtor('message', {
        data: message,
        ports: list,
        source: source,
        origin: origin,
      });
      var schedule = registry!.scheduleTask || setTimeout;
      var delay = pendingClientMessages;
      pendingClientMessages += 1;
      schedule(function () {
        if (pendingClientMessages > 0) pendingClientMessages -= 1;
        var targetRecord = container as unknown as {
          dispatchEvent?: (event: Event) => boolean;
          onmessage?: unknown;
        };
        if (typeof targetRecord.dispatchEvent === 'function') {
          try {
            targetRecord.dispatchEvent(event);
          } catch (error) {}
        }
        var handler = containerHandlers.get(container);
        if (typeof handler === 'function') {
          try {
            (handler as (this: object, event: Event) => unknown).call(container, event);
          } catch (error) {}
        }
      }, delay);
    },
    workerState: function (data: WorkerData, oldState: string) {
      var wrapper = workerWrappers.get(data);
      if (wrapper === undefined) return;
      void oldState;
      fire(wrapper, 'statechange');
    },
    updateFound: function (record: RegistrationData) {
      var wrapper = registrationWrappers.get(record);
      if (wrapper === undefined) return;
      fire(wrapper, 'updatefound');
    },
    registrationActivated: function (record: RegistrationData, data: WorkerData) {
      void record;
      void data;
    },
    readyActive: function (record: RegistrationData, data: WorkerData) {
      void record;
      void data;
      if (isReadySettled()) return;
      noteReadyActive();
    },
    claim: function (data: WorkerData, record: RegistrationData) {
      if (!isDocumentRealm) return;
      var href = currentDocumentUrl();
      if (href === '' || originOf(href) !== originOf(record.scope)) return;
      if (!inScope(href, record.scope)) return;
      var realmOrigin = originOf(href);
      var best: RegistrationData | null = null;
      for (var index = 0; index < registry!.scopes.length; index++) {
        var candidate = registry!.records[registry!.scopes[index]!];
        if (candidate === undefined || candidate.unregistered) continue;
        if (originOf(candidate.scope) !== realmOrigin) continue;
        if (!inScope(href, candidate.scope)) continue;
        if (best === null || candidate.scope.length > best.scope.length) best = candidate;
      }
      if (best === null || best.scope !== record.scope) return;
      if (getController() === data) return;
      setController(data);
      fire(container, 'controllerchange');
    },
    controllerSwap: function (record: RegistrationData, previous: WorkerData, next: WorkerData) {
      if (!isDocumentRealm || getController() === null) return;
      var href = currentDocumentUrl();
      if (originOf(href) !== originOf(record.scope)) return;
      if (getController() !== previous) return;
      setController(next);
      fire(container, 'controllerchange');
    },
  };
  (realmHook as unknown as { hasControllee: (scope: string) => boolean }).hasControllee = function (
    scope: string,
  ): boolean {
    var controller = getController();
    if (!isDocumentRealm || controller === null || controller.scope !== scope) {
      return false;
    }
    var frameElement = (globalThis as { frameElement?: { isConnected?: boolean } | null })
      .frameElement;
    if (frameElement !== undefined && frameElement !== null && frameElement.isConnected === false) {
      return false;
    }
    var docObject = (globalThis as { document?: { documentElement?: { isConnected?: boolean } } })
      .document;
    if (docObject === undefined || docObject === null) return false;
    var root = docObject.documentElement;
    return root === undefined || root.isConnected !== false;
  };
  (realmHook as unknown as Record<string, unknown>)['clientId'] = myClientId;
  (realmHook as unknown as Record<string, unknown>)['clientUrl'] = function (): string {
    return currentRealmHref();
  };
  (realmHook as unknown as Record<string, unknown>)['clientFrameType'] = function (): string {
    var topObject = (globalThis as { top?: unknown }).top;
    return topObject === globalThis ? 'top-level' : 'nested';
  };
  (realmHook as unknown as Record<string, unknown>)['clientFocused'] = function (): boolean {
    if (!isDocumentRealm) return false;
    var topObject = (globalThis as { top?: unknown }).top;
    if (topObject === globalThis) return true;
    var frameElement = (
      globalThis as {
        frameElement?: { ownerDocument?: { activeElement?: unknown } | null } | null;
      }
    ).frameElement;
    if (frameElement === undefined || frameElement === null) return false;
    var ownerDocument = frameElement.ownerDocument;
    if (ownerDocument === undefined || ownerDocument === null) return false;
    return ownerDocument.activeElement === frameElement;
  };
  (realmHook as unknown as Record<string, unknown>)['clientControllerKey'] = function (): number {
    if (isDocumentRealm && getController() === null) resolveInitialController(true);
    var controller = getController();
    return controller === null ? 0 : controller.key;
  };
  (realmHook as unknown as Record<string, unknown>)['clientConnected'] = function (): boolean {
    if (!isDocumentRealm) return false;
    var frameElement = (globalThis as { frameElement?: { isConnected?: boolean } | null })
      .frameElement;
    if (frameElement !== undefined && frameElement !== null && frameElement.isConnected === false) {
      return false;
    }
    var docObject = (globalThis as { document?: { documentElement?: { isConnected?: boolean } } })
      .document;
    if (docObject === undefined || docObject === null) return false;
    var root = docObject.documentElement;
    return root === undefined || root.isConnected !== false;
  };
  (realmHook as unknown as { clientInScope: (scope: string) => boolean }).clientInScope = function (
    scope: string,
  ): boolean {
    if (!isDocumentRealm) return false;
    var frameElement = (globalThis as { frameElement?: { isConnected?: boolean } | null })
      .frameElement;
    if (frameElement !== undefined && frameElement !== null && frameElement.isConnected === false) {
      return false;
    }
    var href = currentDocumentUrl();
    if (href === '' || originOf(href) !== originOf(scope)) return false;
    return inScope(href, scope);
  };
  registry.realms.push(realmHook);
  registry.clientHooks[String(myClientId)] = realmHook;
  if (isDocumentRealm) {
    setTimeout(function () {
      resolveInitialController(false);
    }, 0);
  }

  if (isServiceWorker) {
    var workerId = currentRealmId();
    var key = Number(host.__zipSwWorkerKey) || 0;
    if (workerId > 0 && key > 0) {
      registry.realmKeys[String(workerId)] = key;
    }
  }

  // ---- worker message delivery and client bridge -------------------------
  installWorkerBridge({
    host: host,
    registry: registry,
    workerWrappers: workerWrappers,
    workerByRealm: workerByRealm,
    currentWorkerData: currentWorkerData,
    forEachRealm: forEachRealm,
    deliverToClient: deliverToClient,
    originOf: originOf,
    inScope: inScope,
    createServiceWorker: createServiceWorker,
    createRegistration: createRegistration,
    skipWaitingFor: skipWaitingFor,
    clientsClaim: clientsClaim,
    registrationByWrapper: registrationByWrapper,
    newEvent: newEvent,
  });
})();
