import type { WritableEntry, WritableSink, WritableState } from './types';
import {
  WRITABLE,
  WRITERS,
  failWritable,
  pumpWritable,
  writableStateOf,
  writableWriterState,
} from './writable-state';

export function WritableStream(this: object, sink?: unknown, strategy?: unknown) {
  if (!new.target) {
    throw new TypeError("Failed to construct 'WritableStream': use 'new'");
  }
  if (sink === undefined || sink === null) {
    sink = {};
  }
  if (typeof sink !== 'object') {
    throw new TypeError('The underlying sink is not an object');
  }
  var state: WritableState = {
    sink: sink as WritableSink,
    state: 'writable',
    storedError: undefined,
    queue: [],
    active: false,
    writer: null,
    closePromise: null,
    closeResolve: null,
    closeReject: null,
    closedResolved: false,
    closedRejected: false,
    readyWaiters: [],
  };
  state.closePromise = new Promise(function (resolve, reject) {
    state.closeResolve = resolve;
    state.closeReject = reject;
  });
  // A rejected closed promise that no test observes must not abort the page.
  state.closePromise.catch(function () {});
  WRITABLE.set(this as object, state);
  if (typeof state.sink.start === 'function') {
    try {
      interface ThenableLike {
        then: unknown;
        catch: (handler: (reason: unknown) => void) => unknown;
      }
      var result = state.sink.start({
        error: function (reason: unknown) {
          failWritable(state, reason);
        },
        get desiredSize(): number {
          return state.state === 'writable' ? 1 : 0;
        },
      }) as ThenableLike | null | undefined;
      if (result && typeof result.then === 'function') {
        result.catch(function (reason: unknown) {
          failWritable(state, reason);
        });
      }
    } catch (error) {
      failWritable(state, error);
    }
  }
}

export function WritableStreamDefaultWriter() {
  if (!new.target) {
    throw new TypeError("Failed to construct 'WritableStreamDefaultWriter': use 'new'");
  }
  throw new TypeError('Illegal constructor');
}

WritableStream.prototype.getWriter = function getWriter(this: object) {
  var state = writableStateOf(this);
  if (state.writer !== null) {
    throw new TypeError('The stream is locked to another writer');
  }
  var writer = Object.create(WritableStreamDefaultWriter.prototype);
  WRITERS.set(writer, { stream: this, state: state, released: false });
  state.writer = writer;
  return writer;
};

Object.defineProperty(WritableStream.prototype, 'locked', {
  get: function (this: object) {
    return writableStateOf(this).writer !== null;
  },
  configurable: true,
});

WritableStream.prototype.abort = function abort(this: object, reason?: unknown) {
  var state = writableStateOf(this);
  if (state.writer !== null) {
    return Promise.reject(new TypeError('The stream is locked'));
  }
  return new Promise(function (resolve, reject) {
    if (state.state === 'errored') {
      reject(state.storedError);
      return;
    }
    if (state.state === 'closed') {
      resolve(undefined);
      return;
    }
    state.state = 'errored';
    state.storedError = reason;
    state.queue = [];
    var finish = function (error?: unknown) {
      if (!state.closedRejected) {
        state.closedRejected = true;
        state.closeReject!(
          reason === undefined ? new DOMException('The stream was aborted', 'AbortError') : reason,
        );
      }
      if (error !== undefined) {
        reject(error);
      } else {
        resolve(undefined);
      }
    };
    if (typeof state.sink.abort === 'function') {
      try {
        var result = state.sink.abort(reason);
        if (result && typeof (result as { then?: unknown }).then === 'function') {
          (result as { then: (ok: () => void, fail: (error: unknown) => void) => void }).then(
            function () {
              finish();
            },
            finish,
          );
          return;
        }
      } catch (error) {
        finish(error);
        return;
      }
    }
    finish();
  });
};

WritableStream.prototype.close = function close(this: object) {
  var state = writableStateOf(this);
  if (state.writer !== null) {
    return Promise.reject(new TypeError('The stream is locked'));
  }
  if (state.state === 'closed') {
    return Promise.resolve(undefined);
  }
  if (state.state === 'errored' || state.state === 'closing') {
    return Promise.reject(
      state.state === 'errored' ? state.storedError : new TypeError('The stream is closing'),
    );
  }
  return new Promise(function (resolve, reject) {
    state.queue.push({ type: 'close', resolve: resolve, reject: reject });
    pumpWritable(state);
  });
};

Object.defineProperty(WritableStream.prototype, Symbol.toStringTag, {
  value: 'WritableStream',
  configurable: true,
});

export var WRITER = WritableStreamDefaultWriter.prototype;
Object.defineProperty(WRITER, Symbol.toStringTag, {
  value: 'WritableStreamDefaultWriter',
  configurable: true,
});

export function writerReady(state: WritableState): Promise<unknown> {
  if (state.state === 'errored' || (state as WritableState & { released?: boolean }).released) {
    return Promise.reject(
      state.storedError !== undefined ? state.storedError : new TypeError('The writer is released'),
    );
  }
  if (state.state === 'writable' && !state.active && state.queue.length === 0) {
    return Promise.resolve(undefined);
  }
  return new Promise(function (resolve) {
    state.readyWaiters.push(function () {
      resolve(undefined);
    });
  });
}

WRITER.write = function write(this: object, chunk: unknown) {
  var entry = writableWriterState(this);
  var state = entry.state;
  if (entry.released) {
    return Promise.reject(new TypeError('The writer is released'));
  }
  if (state.state === 'errored') {
    return Promise.reject(state.storedError);
  }
  if (state.state === 'closed' || state.state === 'closing') {
    return Promise.reject(new TypeError('The stream is closed or closing'));
  }
  return new Promise(function (resolve, reject) {
    state.queue.push({ type: 'write', chunk: chunk, resolve: resolve, reject: reject });
    pumpWritable(state);
  });
};

WRITER.close = function close(this: object) {
  var entry = writableWriterState(this);
  if (entry.released) {
    return Promise.reject(new TypeError('The writer is released'));
  }
  var state = entry.state;
  if (state.state === 'closed') {
    return Promise.resolve(undefined);
  }
  if (state.state === 'errored') {
    return Promise.reject(new TypeError('The stream is errored'));
  }
  if (state.state === 'closing') {
    return Promise.reject(new TypeError('The stream is closing'));
  }
  return new Promise(function (resolve, reject) {
    state.queue.push({ type: 'close', resolve: resolve, reject: reject });
    pumpWritable(state);
  });
};

WRITER.abort = function abort(this: object, reason?: unknown) {
  var entry = writableWriterState(this);
  if (entry.released) {
    return Promise.reject(new TypeError('The writer is released'));
  }
  var state = entry.state;
  if (state.state === 'errored') {
    return Promise.reject(state.storedError);
  }
  if (state.state === 'closed') {
    return Promise.resolve(undefined);
  }
  var abortError =
    reason === undefined ? new DOMException('The stream was aborted', 'AbortError') : reason;
  if (state.state === 'closing') {
    state.state = 'errored';
    state.storedError = abortError;
    state.active = false;
    if (state.pendingClose !== undefined) {
      state.pendingClose.reject(abortError);
      state.pendingClose = undefined;
    }
    if (!state.closedRejected) {
      state.closedRejected = true;
      state.closeReject!(abortError);
    }
    if (typeof state.sink.abort === 'function') {
      try {
        state.sink.abort(reason);
      } catch (ignored) {}
    }
    return Promise.reject(abortError);
  }
  state.state = 'errored';
  state.storedError = abortError;
  var queued = state.queue;
  state.queue = [];
  state.active = false;
  for (var index = 0; index < queued.length; index++) {
    var queuedOp = queued[index]!;
    if (queuedOp.type === 'write' || queuedOp.type === 'close') {
      queuedOp.reject(abortError);
    } else {
      queuedOp.resolve(undefined);
    }
  }
  return new Promise(function (resolve, reject) {
    var finish = function (error?: unknown) {
      if (!state.closedRejected) {
        state.closedRejected = true;
        state.closeReject!(abortError);
      }
      if (error !== undefined) {
        reject(error);
      } else {
        resolve(undefined);
      }
    };
    if (typeof state.sink.abort === 'function') {
      try {
        var result = state.sink.abort(reason);
        if (result && typeof (result as { then?: unknown }).then === 'function') {
          (result as { then: (ok: () => void, fail: (error: unknown) => void) => void }).then(
            function () {
              finish();
            },
            finish,
          );
          return;
        }
      } catch (error) {
        finish(error);
        return;
      }
    }
    finish();
  });
};

WRITER.releaseLock = function releaseLock(this: object) {
  var entry = writableWriterState(this);
  if (entry.released) {
    return;
  }
  entry.released = true;
  if (entry.state.writer === this) {
    entry.state.writer = null;
  }
};

Object.defineProperty(WRITER, 'closed', {
  get: function (this: object) {
    return writableWriterState(this).state.closePromise;
  },
  configurable: true,
});
Object.defineProperty(WRITER, 'ready', {
  get: function (this: object) {
    var entry = writableWriterState(this);
    return writerReady(entry.state);
  },
  configurable: true,
});
Object.defineProperty(WRITER, 'desiredSize', {
  get: function (this: object): number | null {
    var state = writableWriterState(this).state;
    if (state.state === 'errored') return null;
    if (state.state === 'closed' || state.state === 'closing') return 0;
    return state.queue.length > 0 || state.active ? 0 : 1;
  },
  configurable: true,
});
