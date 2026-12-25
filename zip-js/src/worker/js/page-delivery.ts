// Message delivery, error events and timers of the page-side worker classes.
import { host as zipHost } from 'zip:host';
import { windowState } from '../../shared/window-state';
import { restoreFileLists } from './transfer';
import type { SharedWorkerPortRecord, WorkerRecord, WorkerTimer } from './page-types';
import { sharedClients, timers, workerTarget, workers } from './page-state';

export function markEventTrusted(event: Event): void {
  var trust = windowState(globalThis)['trustEvent'];
  if (typeof trust === 'function') {
    (trust as (event: unknown) => unknown)(event);
  }
}

export function dispatchWorkerErrorEvent(target: WorkerRecord, event: Event): void {
  markEventTrusted(event);
  if (typeof target.dispatchEvent === 'function') {
    try {
      target.dispatchEvent(event);
    } catch (error) {}
  }
  if (typeof target.__zipOnError === 'function') {
    try {
      var onError = target.__zipOnError as unknown as {
        call: (thisArg: unknown, event: ErrorEvent) => unknown;
      };
      if (onError.call(target, event as unknown as ErrorEvent) === true) {
        event.preventDefault();
      }
    } catch (error) {}
  }
}

export function installWorkerDelivery(): void {
  (globalThis as unknown as Record<string, unknown>)['__zipWorkerDeliver'] = function (
    id: unknown,
    data: unknown,
    ports: unknown,
    clientId: unknown,
  ) {
    if (windowState(globalThis)['frameActive'] === false) return;
    var target: WorkerRecord | SharedWorkerPortRecord | undefined;
    if (typeof clientId === 'number' && clientId > 0) {
      target = sharedClients.get(clientId);
      if (target === undefined) return;
    } else {
      var worker = workers.get(id);
      if (worker === undefined) {
        var swDeliver = (globalThis as unknown as Record<string, unknown>)['__zipSwDeliver'];
        if (typeof swDeliver === 'function') {
          (swDeliver as (id: unknown, data: unknown, ports: unknown) => void)(id, data, ports);
        }
        return;
      }
      target = workerTarget(worker);
    }
    var rawList = Array.isArray(ports) ? ports : [];
    var fromMarker = (zipHost as unknown as Record<string, unknown>)['__zipPortFromMarker'] as
      | ((marker: unknown) => unknown)
      | undefined;
    var list =
      typeof fromMarker === 'function'
        ? rawList.map(function (marker) {
            return (fromMarker as (marker: unknown) => unknown)(marker);
          })
        : rawList;
    var restoredData = restoreFileLists(data, list);
    var event = new globalThis.MessageEvent('message', {
      data: restoredData,
      ports: list,
    });
    if (typeof target.dispatchEvent === 'function') {
      try {
        target.dispatchEvent(event);
      } catch (error) {}
    }
    var handler = target.__zipOnMessage as unknown;
    if (typeof handler === 'function') {
      try {
        (handler as { call: (thisArg: unknown, event: MessageEvent) => unknown }).call(
          target,
          event,
        );
      } catch (error) {}
    } else if (
      handler !== null &&
      handler !== undefined &&
      typeof (handler as { handleEvent?: unknown }).handleEvent === 'function'
    ) {
      try {
        (handler as { handleEvent: (event: MessageEvent) => unknown }).handleEvent(event);
      } catch (error) {}
    }
  };
  (globalThis as unknown as Record<string, unknown>)['__zipWorkerDeliverError'] = function (
    id: unknown,
    message: unknown,
    filename: unknown,
    lineno: unknown,
    colno: unknown,
  ) {
    var worker = workers.get(id);
    if (worker === undefined) return;
    var event = new globalThis.ErrorEvent('error', {
      message: String(message === undefined || message === null ? '' : message),
      filename: String(filename === undefined || filename === null ? '' : filename),
      lineno: Number(lineno) || 0,
      colno: Number(colno) || 0,
      error: null,
      cancelable: true,
    });
    dispatchWorkerErrorEvent(worker, event);
    if (typeof globalThis.dispatchEvent === 'function') {
      void Promise.resolve().then(function () {
        if (event.defaultPrevented) return;
        var windowEvent = new globalThis.ErrorEvent('error', {
          message: event.message,
          filename: event.filename,
          lineno: event.lineno,
          colno: event.colno,
          error: null,
          cancelable: true,
        });
        markEventTrusted(windowEvent);
        try {
          globalThis.dispatchEvent(windowEvent);
        } catch (error) {}
      });
    }
  };
  (globalThis as unknown as Record<string, unknown>)['__zipWorkerDeliverPlainError'] = function (
    id: unknown,
  ) {
    var worker = workers.get(id);
    if (worker === undefined) return;
    var event = new globalThis.Event('error');
    dispatchWorkerErrorEvent(worker, event);
    if (worker.__zipPort !== undefined) {
      dispatchWorkerErrorEvent(
        worker.__zipPort as unknown as WorkerRecord,
        new globalThis.Event('error'),
      );
    }
  };
  (globalThis as unknown as Record<string, unknown>)['__zipWorkerPageSetTimer'] = function (
    workerId: unknown,
    token: unknown,
    delay: number,
    repeat: boolean,
  ) {
    var callback = function () {
      if (!repeat) timers.delete(token);
      if (typeof zipHost.__zipWorkerTimerFire === 'function') {
        zipHost.__zipWorkerTimerFire(token);
      }
    };
    var handle = repeat
      ? globalThis.setInterval(callback, delay)
      : globalThis.setTimeout(callback, delay);
    timers.set(token, { handle: handle, worker: workerId, repeat: repeat });
    return handle;
  };
  (globalThis as unknown as Record<string, unknown>)['__zipWorkerPageClearTimer'] = function (
    token: unknown,
  ) {
    var entry = timers.get(token);
    if (entry === undefined) return;
    timers.delete(token);
    if (entry.repeat && typeof globalThis.clearInterval === 'function') {
      globalThis.clearInterval(entry.handle);
    } else {
      globalThis.clearTimeout(entry.handle);
    }
  };
  (globalThis as unknown as Record<string, unknown>)['__zipWorkerClearTimers'] = function (
    workerId: unknown,
  ) {
    var tokens: unknown[] = [];
    timers.forEach(function (entry: WorkerTimer, token: unknown) {
      if (entry.worker === workerId) tokens.push(token);
    });
    for (var index = 0; index < tokens.length; index += 1) {
      var entry = timers.get(tokens[index]);
      timers.delete(tokens[index]);
      if (entry !== undefined) globalThis.clearTimeout(entry.handle);
    }
  };
}
