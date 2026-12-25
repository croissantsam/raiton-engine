// The ServiceWorker wrapper objects of the service worker registry.
import type { RegistryData, WorkerData } from './container-types';
import {
  collectPorts,
  defineGetter,
  defineHandler,
  defineMethod,
  installInterface,
  transferArrayBuffers,
} from './container-helpers';
import { commitTransferPorts, prepareCloneMessage } from '../../worker/js/transfer';

export interface ServiceWorkerClassDeps {
  registry: RegistryData;
  eventTargetCtor: { prototype: object };
  myClientId: number;
}

export interface ServiceWorkerClasses {
  workerWrappers: WeakMap<WorkerData, object>;
  workerByWrapper: WeakMap<object, WorkerData>;
  workerHandlers: WeakMap<object, unknown>;
  createServiceWorker: (data: WorkerData) => object;
  workerWrapperOf: (data: WorkerData | null) => object | null;
}

export function installServiceWorkerClasses(deps: ServiceWorkerClassDeps): ServiceWorkerClasses {
  var registry = deps.registry;
  var eventTargetCtor = deps.eventTargetCtor;
  var myClientId = deps.myClientId;

  var workerWrappers = new WeakMap<WorkerData, object>();
  var workerByWrapper = new WeakMap<object, WorkerData>();
  var workerHandlers = new WeakMap<object, unknown>();

  function createServiceWorker(data: WorkerData): object {
    var cached = workerWrappers.get(data);
    if (cached !== undefined) return cached;
    var worker = Object.create(ServiceWorker.prototype) as object;
    workerWrappers.set(data, worker);
    workerByWrapper.set(worker, data);
    return worker;
  }
  function workerWrapperOf(data: WorkerData | null): object | null {
    if (data === null || data === undefined) return null;
    return createServiceWorker(data);
  }
  function dataOfWorker(worker: object): WorkerData {
    var data = workerByWrapper.get(worker);
    if (data === undefined) throw new TypeError('Illegal invocation');
    return data;
  }
  function ServiceWorker() {
    throw new TypeError('Illegal constructor');
  }
  installInterface('ServiceWorker', ServiceWorker, eventTargetCtor);
  defineGetter(ServiceWorker.prototype, 'scriptURL', function (this: object) {
    return dataOfWorker(this).scriptURL;
  });
  defineGetter(ServiceWorker.prototype, 'state', function (this: object) {
    return dataOfWorker(this).state;
  });
  defineMethod(
    ServiceWorker.prototype,
    'postMessage',
    function postMessage(this: object, message: unknown, transferOptions: unknown) {
      if (arguments.length < 1) {
        throw new TypeError(
          "Failed to execute 'postMessage' on 'ServiceWorker': 1 argument required, but only 0 present.",
        );
      }
      var data = dataOfWorker(this);
      var ports = collectPorts(arguments.length > 1 ? transferOptions : undefined);
      var transferBuffers = transferArrayBuffers(transferOptions);
      if (data.state === 'redundant') {
        commitTransferPorts(ports);
        return;
      }
      var outgoing = ports.length > 0 ? prepareCloneMessage(message, ports) : message;
      if (data.realmId > 0 && registry!.postToWorker !== undefined) {
        var sendTo = registry!.postToWorker;
        if (data.state === 'installing' && registry!.scheduleTask !== undefined) {
          var targetId = data.realmId;
          var targetTransfer = transferBuffers;
          var targetPorts = ports;
          var sendDelay = data.pendingSend === undefined ? 0 : data.pendingSend;
          data.pendingSend = sendDelay + 1;
          registry!.scheduleTask(function () {
            sendTo(targetId, outgoing, targetTransfer, targetPorts, myClientId);
          }, sendDelay);
        } else {
          sendTo(data.realmId, outgoing, transferBuffers, ports, myClientId);
        }
      }
      commitTransferPorts(ports);
    },
    1,
  );
  defineHandler(
    ServiceWorker.prototype,
    workerHandlers,
    'onstatechange',
    function (target: object) {
      return workerByWrapper.has(target);
    },
  );

  return {
    workerWrappers: workerWrappers,
    workerByWrapper: workerByWrapper,
    workerHandlers: workerHandlers,
    createServiceWorker: createServiceWorker,
    workerWrapperOf: workerWrapperOf,
  };
}
