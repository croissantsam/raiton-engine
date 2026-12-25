// The page-side Worker and SharedWorker classes and message port plumbing.
import { host as zipHost } from 'zip:host';
import {
  checkTransferPort,
  cloneNeedsFileList,
  commitTransferPorts,
  isTransferablePlatformObject,
  prepareCloneMessage,
} from './transfer';
import type { SharedWorkerPortRecord, WorkerRecord } from './page-types';
import { sharedClients, workers } from './page-state';
import { createWorker } from './page-create';
import { dispatchWorkerErrorEvent } from './page-delivery';

export function installWorkerClasses(): void {
  function portPeersOf(): WeakMap<object, unknown> | null {
    var peers = (zipHost as unknown as Record<string, unknown>)['__zipMessagePortPeers'];
    if (peers !== undefined && peers !== null) return peers as WeakMap<object, unknown>;
    var globalPeers = (globalThis as unknown as Record<string, unknown>)['__zipMessagePortPeers'];
    if (globalPeers !== undefined && globalPeers !== null)
      return globalPeers as WeakMap<object, unknown>;
    return null;
  }
  function transferPorts(transfer: unknown): unknown[] {
    if (transfer === undefined || transfer === null) return [];
    if (typeof transfer !== 'object') {
      throw new TypeError('The transfer list is not a sequence.');
    }
    var options = transfer as { transfer?: unknown; length?: unknown };
    if (typeof options.length !== 'number' && options.transfer !== undefined) {
      transfer = options.transfer;
      if (transfer === undefined || transfer === null) return [];
      if (typeof transfer !== 'object') {
        throw new TypeError('The transfer list is not a sequence.');
      }
    }
    var list = transfer as { length?: unknown; [index: number]: unknown };
    var length = typeof list.length === 'number' ? list.length : NaN;
    if (!isFinite(length) || length < 0) {
      throw new TypeError('The transfer list is not a sequence.');
    }
    var peers = portPeersOf();
    var ports: unknown[] = [];
    for (var index = 0; index < length; index += 1) {
      var item = list[index];
      if (item === null || item === undefined) {
        throw new TypeError('The transfer list has a null entry.');
      }
      if (isTransferablePlatformObject(item)) {
        checkTransferPort(item);
        ports.push(item);
        continue;
      }
      if (
        (typeof globalThis.ArrayBuffer === 'function' && item instanceof globalThis.ArrayBuffer) ||
        (typeof globalThis.ArrayBuffer === 'function' &&
          typeof globalThis.ArrayBuffer.isView === 'function' &&
          globalThis.ArrayBuffer.isView(item))
      ) {
        continue;
      }
      if (typeof globalThis.DOMException === 'function') {
        throw new globalThis.DOMException('The object cannot be transferred.', 'DataCloneError');
      }
      throw new TypeError('The object cannot be transferred.');
    }
    return ports;
  }

  function transferPortsForThread(transfer: unknown): unknown[] {
    if (transfer === undefined || transfer === null) return [];
    if (typeof transfer !== 'object') {
      throw new TypeError('The transfer list is not a sequence.');
    }
    var options = transfer as { transfer?: unknown; length?: unknown };
    if (typeof options.length !== 'number' && options.transfer !== undefined) {
      transfer = options.transfer;
      if (transfer === undefined || transfer === null) return [];
      if (typeof transfer !== 'object') {
        throw new TypeError('The transfer list is not a sequence.');
      }
    }
    var list = transfer as { length?: unknown; [index: number]: unknown };
    var length = typeof list.length === 'number' ? list.length : NaN;
    if (!isFinite(length) || length < 0) {
      throw new TypeError('The transfer list is not a sequence.');
    }
    var ports: unknown[] = [];
    for (var index = 0; index < length; index += 1) {
      var item = list[index];
      if (item === null || item === undefined) {
        throw new TypeError('The transfer list has a null entry.');
      }
      if (isTransferablePlatformObject(item)) {
        checkTransferPort(item);
        ports.push(item);
        continue;
      }
      if (
        (typeof globalThis.ArrayBuffer === 'function' && item instanceof globalThis.ArrayBuffer) ||
        (typeof globalThis.ArrayBuffer === 'function' &&
          typeof globalThis.ArrayBuffer.isView === 'function' &&
          globalThis.ArrayBuffer.isView(item))
      ) {
        continue;
      }
      if (typeof globalThis.DOMException === 'function') {
        throw new globalThis.DOMException('The object cannot be transferred.', 'DataCloneError');
      }
      throw new TypeError('The object cannot be transferred.');
    }
    return ports;
  }
  function exportPortMarkers(ports: unknown[]): unknown[] {
    var exportPort = (zipHost as unknown as Record<string, unknown>)['__zipPortExport'] as
      | ((port: unknown) => unknown)
      | undefined;
    var markers: unknown[] = [];
    for (var index = 0; index < ports.length; index += 1) {
      var port = ports[index];
      var isPort =
        port !== null &&
        typeof port === 'object' &&
        typeof (zipHost as unknown as Record<string, unknown>)['__zipPortExport'] === 'function' &&
        Object.prototype.toString.call(port) === '[object MessagePort]';
      if (isPort && typeof exportPort === 'function') {
        markers.push(exportPort(port));
      } else {
        markers.push(port);
      }
    }
    return markers;
  }

  function Worker(this: WorkerRecord, url: unknown, options: unknown) {
    var created = createWorker(
      'Worker',
      new.target !== undefined,
      arguments.length,
      url,
      false,
      options,
    );
    var id = created.id;
    this.__zipWorkerId = id;
    this.__zipOnMessage = null;
    this.__zipOnError = null;
    this.__zipShared = false;
    workers.set(id, this);
  }

  if (typeof globalThis.EventTarget === 'function') {
    Object.setPrototypeOf(Worker.prototype, globalThis.EventTarget.prototype);
  }
  Object.defineProperty(Worker.prototype, 'constructor', {
    value: Worker,
    writable: true,
    configurable: true,
  });
  Worker.prototype.postMessage = function postMessage(
    this: WorkerRecord,
    message: unknown,
    transfer: unknown,
  ) {
    if (arguments.length < 1) {
      throw new TypeError(
        "Failed to execute 'postMessage': 1 argument required, but only 0 present.",
      );
    }
    var threadedFn = (zipHost as unknown as Record<string, unknown>)['__zipWorkerThreaded'] as
      | ((id: unknown) => unknown)
      | undefined;
    var threaded =
      typeof threadedFn === 'function' && threadedFn(this.__zipWorkerId) === true;
    var ports = threaded
      ? transferPortsForThread(arguments.length > 1 ? transfer : undefined)
      : transferPorts(arguments.length > 1 ? transfer : undefined);
    var outgoing = ports.length > 0 ? prepareCloneMessage(message, ports) : message;
    var posted = threaded && ports.length > 0 ? exportPortMarkers(ports) : ports;
    try {
      zipHost.__zipWorkerPostToWorker(this.__zipWorkerId, outgoing, transfer, posted);
      commitTransferPorts(ports);
    } catch (error) {
      if (cloneNeedsFileList(error)) {
        try {
          zipHost.__zipWorkerPostToWorker(
            this.__zipWorkerId,
            prepareCloneMessage(message, ports),
            transfer,
            posted,
          );
          commitTransferPorts(ports);
          return;
        } catch (retryError) {
          throw cloneError(retryError);
        }
      }
      throw cloneError(error);
    }
  };
  function isCloneFailure(text: string): boolean {
    return (
      text.indexOf('DataCloneError') >= 0 ||
      text.indexOf('could not be cloned') >= 0 ||
      text.indexOf('cannot be transferred') >= 0 ||
      text.indexOf('could not be serialized') >= 0
    );
  }
  function cloneError(error: unknown): unknown {
    if (typeof globalThis.DOMException === 'function' && error instanceof globalThis.DOMException) {
      return error;
    }
    var text =
      error && (error as { message?: unknown }).message !== undefined
        ? String((error as { message?: unknown }).message)
        : 'The object could not be cloned.';
    if (!isCloneFailure(text)) return error;
    return new globalThis.DOMException(text.replace(/^DataCloneError: /, ''), 'DataCloneError');
  }
  Worker.prototype.terminate = function terminate(this: WorkerRecord) {
    zipHost.__zipWorkerTerminate(this.__zipWorkerId);
  };
  Object.defineProperty(Worker.prototype, 'onmessage', {
    get: function (this: WorkerRecord) {
      return this.__zipOnMessage;
    },
    set: function (this: WorkerRecord, value: unknown) {
      this.__zipOnMessage =
        typeof value === 'function' ? (value as (event: MessageEvent) => unknown) : null;
    },
    configurable: true,
  });
  Object.defineProperty(Worker.prototype, 'onerror', {
    get: function (this: WorkerRecord) {
      return this.__zipOnError;
    },
    set: function (this: WorkerRecord, value: unknown) {
      this.__zipOnError =
        typeof value === 'function'
          ? (value as (
              message: string,
              source: string,
              lineno: number,
              colno: number,
              error: unknown,
            ) => unknown)
          : null;
    },
    configurable: true,
  });
  Object.defineProperty(Worker.prototype, Symbol.toStringTag, {
    value: 'Worker',
    configurable: true,
  });
  (globalThis as unknown as Record<string, unknown>)['Worker'] = Worker;

  function SharedWorkerPort(this: SharedWorkerPortRecord, id: number) {
    this.__zipWorkerId = id;
    this.__zipOnMessage = null;
  }
  if (typeof globalThis.EventTarget === 'function') {
    Object.setPrototypeOf(SharedWorkerPort.prototype, globalThis.EventTarget.prototype);
  }
  Object.defineProperty(SharedWorkerPort.prototype, 'constructor', {
    value: SharedWorkerPort,
    writable: true,
    configurable: true,
  });
  SharedWorkerPort.prototype.postMessage = function postMessage(
    this: SharedWorkerPortRecord,
    message: unknown,
    transfer: unknown,
  ) {
    if (arguments.length < 1) {
      throw new TypeError(
        "Failed to execute 'postMessage': 1 argument required, but only 0 present.",
      );
    }
    var ports = transferPorts(arguments.length > 1 ? transfer : undefined);
    var outgoing = ports.length > 0 ? prepareCloneMessage(message, ports) : message;
    var clientId = this.__zipClientId || 0;
    try {
      zipHost.__zipWorkerPostToWorker(this.__zipWorkerId, outgoing, transfer, ports, clientId);
      commitTransferPorts(ports);
    } catch (error) {
      if (cloneNeedsFileList(error)) {
        try {
          zipHost.__zipWorkerPostToWorker(
            this.__zipWorkerId,
            prepareCloneMessage(message, ports),
            transfer,
            ports,
            clientId,
          );
          commitTransferPorts(ports);
          return;
        } catch (retryError) {
          throw cloneError(retryError);
        }
      }
      throw cloneError(error);
    }
  };
  SharedWorkerPort.prototype.start = function start(this: SharedWorkerPortRecord) {};
  SharedWorkerPort.prototype.close = function close(this: SharedWorkerPortRecord) {};
  Object.defineProperty(SharedWorkerPort.prototype, 'onmessage', {
    get: function (this: SharedWorkerPortRecord) {
      return this.__zipOnMessage;
    },
    set: function (this: SharedWorkerPortRecord, value: unknown) {
      if (typeof value === 'function') {
        this.__zipOnMessage = value as (event: MessageEvent) => unknown;
      } else if (
        value !== null &&
        typeof value === 'object' &&
        typeof (value as { handleEvent?: unknown }).handleEvent === 'function'
      ) {
        this.__zipOnMessage = value as unknown as (event: MessageEvent) => unknown;
      } else {
        this.__zipOnMessage = null;
      }
    },
    configurable: true,
  });
  Object.defineProperty(SharedWorkerPort.prototype, Symbol.toStringTag, {
    value: 'MessagePort',
    configurable: true,
  });

  function SharedWorker(this: WorkerRecord, url: unknown, options: unknown) {
    var created = createWorker(
      'SharedWorker',
      new.target !== undefined,
      arguments.length,
      url,
      true,
      options,
    );
    var id = created.id;
    this.__zipWorkerId = id;
    this.__zipShared = true;
    var port = new (SharedWorkerPort as unknown as new (id: number) => SharedWorkerPortRecord)(id);
    port.__zipClientId = created.clientId;
    this.__zipPort = port;
    workers.set(id, this);
    if (created.mismatch) {
      var self = this;
      if (typeof globalThis.setTimeout === 'function') {
        globalThis.setTimeout(function () {
          dispatchWorkerErrorEvent(self, new globalThis.Event('error'));
        }, 0);
      }
      return;
    }
    if (created.clientId > 0) sharedClients.set(created.clientId, port);
  }
  Object.defineProperty(SharedWorker.prototype, 'port', {
    get: function (this: WorkerRecord) {
      return this.__zipPort;
    },
    enumerable: true,
    configurable: true,
  });
  if (typeof globalThis.EventTarget === 'function') {
    Object.setPrototypeOf(SharedWorker.prototype, globalThis.EventTarget.prototype);
  }
  Object.defineProperty(SharedWorker.prototype, 'constructor', {
    value: SharedWorker,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(SharedWorker.prototype, 'onerror', {
    get: function (this: WorkerRecord) {
      return this.__zipOnError;
    },
    set: function (this: WorkerRecord, value: unknown) {
      this.__zipOnError =
        typeof value === 'function' ? (value as unknown as WorkerRecord['__zipOnError']) : null;
    },
    configurable: true,
  });
  Object.defineProperty(SharedWorker.prototype, Symbol.toStringTag, {
    value: 'SharedWorker',
    configurable: true,
  });
  Object.defineProperty(globalThis, 'SharedWorker', {
    value: SharedWorker,
    writable: true,
    configurable: true,
  });
}
