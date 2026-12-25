import { audioDomError, audioTypeError } from './base';
import type { WorkletCloneState, WorkletPort } from './types';

// ---------------------------------------------------------------------------
// Message ports

export function workletMakePort() {
  var prototype = typeof MessagePort === 'function' ? MessagePort.prototype : EventTarget.prototype;
  var port = Object.create(prototype);
  var typedPort = port as WorkletPort;
  port.onmessage = null;
  port.onmessageerror = null;
  port._peer = null;
  port._closed = false;
  Object.defineProperty(port, 'postMessage', {
    value: function (message: unknown, transfer?: Iterable<unknown>) {
      workletPostToPort(port as WorkletPort, message, transfer);
    },
    writable: true,
    configurable: true,
  });
  Object.defineProperty(port, 'start', {
    value: function () {},
    writable: true,
    configurable: true,
  });
  Object.defineProperty(port, 'close', {
    value: function () {
      port._closed = true;
    },
    writable: true,
    configurable: true,
  });
  return port;
}

export function workletPortPair() {
  var first = workletMakePort();
  var second = workletMakePort();
  first._peer = second;
  second._peer = first;
  return [first, second];
}

export function workletPostToPort(
  port: WorkletPort,
  message: unknown,
  transfer?: Iterable<unknown>,
): void {
  var target = port._peer;
  if (port._closed || target === null || target._closed) {
    return;
  }
  if (port._audioContext && typeof port._audioContext._wakeRealtimePump === 'function') {
    port._audioContext._wakeRealtimePump();
  }
  var data = workletCloneMessage(message, transfer);
  setTimeout(function () {
    if (target!._closed) {
      return;
    }
    var event = new MessageEvent('message', { data: data });
    try {
      target!.dispatchEvent(event);
    } catch (error) {}
    var handler = target!.onmessage;
    if (typeof handler === 'function') {
      try {
        handler.call(target!, event);
      } catch (error) {
        workletReportHandlerError(error);
      }
    }
  }, 0);
}

export function workletReportHandlerError(error: unknown): void {
  // A throwing onmessage handler reports to the worklet global and does not
  // stop the processor.
}

export function workletCloneBuffer(
  buffer: ArrayBufferLike,
  state: WorkletCloneState,
): ArrayBufferLike {
  if (state.transferred.has(buffer)) {
    return state.transferred.get(buffer) as ArrayBufferLike;
  }
  if (state.seen.has(buffer)) {
    return state.seen.get(buffer) as ArrayBufferLike;
  }
  var copy;
  if (typeof SharedArrayBuffer === 'function' && buffer instanceof SharedArrayBuffer) {
    return buffer;
  }
  copy = new ArrayBuffer(buffer.byteLength);
  new Uint8Array(copy).set(new Uint8Array(buffer));
  state.seen.set(buffer, copy);
  return copy;
}

export function workletCloneValue(value: unknown, state: WorkletCloneState): unknown {
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) {
    return value;
  }
  if (typeof value === 'function') {
    throw audioDomError('DataCloneError', 'A function cannot be cloned');
  }
  if (typeof SharedArrayBuffer === 'function' && value instanceof SharedArrayBuffer) {
    return value;
  }
  if (
    typeof WebAssembly === 'object' &&
    WebAssembly !== null &&
    (value instanceof WebAssembly.Module || value instanceof WebAssembly.Memory)
  ) {
    return value;
  }
  if (value instanceof ArrayBuffer) {
    return workletCloneBuffer(value, state);
  }
  if (ArrayBuffer.isView(value)) {
    var buffer = workletCloneBuffer(value.buffer, state);
    if (typeof DataView === 'function' && value instanceof DataView) {
      return new DataView(buffer, value.byteOffset, value.byteLength);
    }
    return new (value.constructor as unknown as new (
      buffer: ArrayBufferLike,
      byteOffset: number,
      length: number,
    ) => ArrayBufferView)(
      buffer as ArrayBufferLike,
      value.byteOffset,
      (value as unknown as { length: number }).length,
    );
  }
  if (state.seen.has(value)) {
    return state.seen.get(value);
  }
  if (Array.isArray(value)) {
    var list: unknown[] = [];
    state.seen.set(value, list);
    for (var index = 0; index < value.length; ++index) {
      list.push(workletCloneValue(value[index], state));
    }
    return list;
  }
  var quotaClass = globalThis.QuotaExceededError;
  if (typeof quotaClass === 'function' && value instanceof quotaClass) {
    var quotaValue = value as {
      message?: string;
      quota?: number | null;
      requested?: number | null;
    };
    var quotaOptions: { quota?: number; requested?: number } = {};
    if (quotaValue.quota !== null && quotaValue.quota !== undefined) {
      quotaOptions.quota = quotaValue.quota;
    }
    if (quotaValue.requested !== null && quotaValue.requested !== undefined) {
      quotaOptions.requested = quotaValue.requested;
    }
    return new quotaClass(quotaValue.message, quotaOptions);
  }
  if (typeof DOMException === 'function' && value instanceof DOMException) {
    var errorValue = value as { message?: string; name?: string };
    return new DOMException(errorValue.message, errorValue.name);
  }
  if (typeof Blob === 'function' && value instanceof Blob) {
    return value;
  }
  if (value instanceof Date) {
    return new Date(value.getTime());
  }
  if (value instanceof RegExp) {
    return new RegExp(value.source, value.flags);
  }
  var object: Record<string, unknown> = {};
  state.seen.set(value, object);
  var keys = Object.keys(value);
  for (var position = 0; position < keys.length; ++position) {
    object[keys[position]!] = workletCloneValue(
      (value as Record<string, unknown>)[keys[position]!],
      state,
    );
  }
  return object;
}

export function workletCloneMessage(message: unknown, transfer?: Iterable<unknown>): unknown {
  var state: WorkletCloneState = {
    transferred: new Map(),
    seen: new Map(),
    detach: [],
  };
  if (transfer !== undefined && transfer !== null) {
    if (typeof transfer[Symbol.iterator] !== 'function') {
      throw audioTypeError('The transfer list is not iterable');
    }
    for (var item of transfer) {
      if (item instanceof ArrayBuffer) {
        if (state.transferred.has(item)) {
          continue;
        }
        var copy = new ArrayBuffer(item.byteLength);
        new Uint8Array(copy).set(new Uint8Array(item));
        state.transferred.set(item, copy);
        state.detach.push(item);
      } else if (typeof MessagePort === 'function' && item instanceof MessagePort) {
        // A transferred port keeps its identity in this realm.
      } else {
        throw audioDomError('DataCloneError', 'The transfer list contains an unsupported value');
      }
    }
  }
  var cloned = workletCloneValue(message, state);
  for (var index = 0; index < state.detach.length; ++index) {
    var buffer = state.detach[index]!;
    try {
      if (typeof (buffer as { transfer?: () => void }).transfer === 'function') {
        (buffer as { transfer: () => void }).transfer();
      } else if (typeof globalThis.structuredClone === 'function') {
        globalThis.structuredClone(buffer, { transfer: [buffer as Transferable] });
      }
    } catch (error) {}
  }
  return cloned;
}
