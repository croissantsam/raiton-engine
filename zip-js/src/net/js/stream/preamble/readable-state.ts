import type { ReadableState, ReaderEntry, StreamView } from './types';

export var STREAMS = new WeakMap<object, ReadableState>();
export var READERS = new WeakMap<object, ReaderEntry>();

export function stateOf(stream: object): ReadableState {
  var state = STREAMS.get(stream);
  if (state === undefined) {
    throw new TypeError('Illegal invocation');
  }
  return state;
}

export function readerState(reader: object): ReaderEntry {
  var state = READERS.get(reader);
  if (state === undefined) {
    throw new TypeError('Illegal invocation');
  }
  return state;
}

// A read result carries an own `then` set to undefined so that a page
// setting Object.prototype.then cannot turn a result into a thenable.
export function iterResult(value: unknown, done: boolean) {
  var result = { value: value, done: done };
  Object.defineProperty(result, 'then', {
    value: undefined,
    writable: true,
    configurable: true,
  });
  return result;
}

export function domException(message: string, name: string) {
  if (typeof globalThis.DOMException === 'function') {
    return new globalThis.DOMException(message, name);
  }
  var fallback = new Error(message);
  fallback.name = name;
  return fallback;
}

// Copies the next queued chunk into a BYOB view and returns the filled part
// of that view. Bytes that do not fit stay at the front of the queue.
export function byobDeliver(state: ReadableState, view: StreamView) {
  var target = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  var chunk = state.queue.shift();
  var bytes = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk as ArrayBufferLike);
  var count = Math.min(bytes.length, target.length);
  target.set(bytes.subarray(0, count));
  if (count < bytes.length) {
    state.queue.unshift(bytes.subarray(count));
  }
  if (state.source.onRead !== undefined) {
    state.source.onRead(count);
  }
  return iterResult(new Uint8Array(view.buffer, view.byteOffset, count), false);
}

// Errors the stream when a chunk does not fit the BYOB view of a datagram
// stream, because a datagram must never be split.
function byobOverflow(state: ReadableState, view: StreamView): boolean {
  if (state.source.byobErrorOnOverflow !== true || state.queue.length === 0) {
    return false;
  }
  var chunk = state.queue[0];
  var bytes = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk as ArrayBufferLike);
  if (bytes.length <= view.byteLength) {
    return false;
  }
  state.controller.error(new RangeError('The chunk is larger than the view'));
  return true;
}

// Resolves the reader that waits for the next chunk, or rejects it when the
// stream errored.
export function settle(state: ReadableState) {
  if (state.errored) {
    var reason = state.error;
    var waiters = state.waiters;
    state.waiters = [];
    for (var index = 0; index < waiters.length; index++) {
      waiters[index]!.reject(reason);
    }
    return;
  }
  if (state.queue.length > 0) {
    while (state.waiters.length > 0 && state.queue.length > 0) {
      var waiter = state.waiters.shift()!;
      if (waiter.view === undefined) {
        var chunk = state.queue.shift();
        if (state.source.onRead !== undefined) {
          var size = chunk instanceof Uint8Array ? chunk.byteLength : 0;
          state.source.onRead(size);
        }
        waiter.resolve(iterResult(chunk, false));
      } else {
        if (byobOverflow(state, waiter.view)) {
          waiter.reject(state.error);
          return;
        }
        waiter.resolve(byobDeliver(state, waiter.view));
      }
    }
    return;
  }
  if (state.closed) {
    while (state.waiters.length > 0) {
      var done = state.waiters.shift()!;
      if (done.view === undefined) {
        done.resolve(iterResult(undefined, true));
      } else {
        done.resolve(iterResult(new Uint8Array(done.view.buffer, done.view.byteOffset, 0), true));
      }
    }
  }
}

export function pull(state: ReadableState) {
  if (state.pulling || state.closed || state.errored) {
    return;
  }
  if (typeof state.source.pull !== 'function') {
    return;
  }
  state.pulling = true;
  var result: unknown;
  try {
    result = state.source.pull(state.controller);
  } catch (error) {
    state.pulling = false;
    state.controller.error(error);
    return;
  }
  if (
    result !== null &&
    result !== undefined &&
    typeof (result as { then?: unknown }).then === 'function'
  ) {
    (result as { then: (ok: () => void, fail: (error: unknown) => void) => void }).then(
      function () {
        state.pulling = false;
        pull(state);
      },
      function (error: unknown) {
        state.pulling = false;
        state.controller.error(error);
      },
    );
  } else {
    state.pulling = false;
  }
}

export function readFrom(state: ReadableState): Promise<unknown> {
  state.disturbed = true;
  if (state.errored) {
    return Promise.reject(state.error);
  }
  if (state.queue.length > 0) {
    var next = state.queue.shift();
    if (state.source.onRead !== undefined) {
      var size = next instanceof Uint8Array ? next.byteLength : 0;
      state.source.onRead(size);
    }
    return Promise.resolve(iterResult(next, false));
  }
  if (state.closed) {
    return Promise.resolve(iterResult(undefined, true));
  }
  var promise = new Promise(function (resolve, reject) {
    state.waiters.push({ resolve: resolve, reject: reject });
  });
  pull(state);
  return promise;
}

export function byobRead(state: ReadableState, view: StreamView): Promise<unknown> {
  state.disturbed = true;
  if (!ArrayBuffer.isView(view)) {
    return Promise.reject(new TypeError('The view is not an ArrayBufferView'));
  }
  if (view.byteLength === 0) {
    return Promise.reject(new TypeError('The view has zero length'));
  }
  if (state.errored) {
    return Promise.reject(state.error);
  }
  if (state.queue.length > 0) {
    if (byobOverflow(state, view)) {
      return Promise.reject(state.error);
    }
    return Promise.resolve(byobDeliver(state, view));
  }
  if (state.closed) {
    return Promise.resolve(iterResult(new Uint8Array(view.buffer, view.byteOffset, 0), true));
  }
  var promise = new Promise(function (resolve, reject) {
    state.waiters.push({ resolve: resolve, reject: reject, view: view });
  });
  pull(state);
  return promise;
}
