import type { WritableEntry, WritableState } from './types';

export var WRITABLE = new WeakMap<object, WritableState>();
export var WRITERS = new WeakMap<object, WritableEntry>();

export function writableStateOf(stream: object): WritableState {
  var state = WRITABLE.get(stream);
  if (state === undefined) {
    throw new TypeError('Illegal invocation');
  }
  return state;
}

export function writableWriterState(writer: object): WritableEntry {
  var entry = WRITERS.get(writer);
  if (entry === undefined) {
    throw new TypeError('Illegal invocation');
  }
  return entry;
}

export function failWritable(state: WritableState, error: unknown) {
  if (state.state === 'errored') {
    return;
  }
  var previous = state.state;
  state.state = 'errored';
  state.storedError = error;
  state.queue = [];
  state.active = false;
  if (!state.closedRejected) {
    state.closedRejected = true;
    state.closeReject!(error);
  }
  void previous;
}

export function flushWriterReady(state: WritableState) {
  if (state.state === 'writable' && !state.active && state.queue.length === 0) {
    var waiters = state.readyWaiters;
    state.readyWaiters = [];
    for (var index = 0; index < waiters.length; index += 1) {
      waiters[index]!();
    }
  }
}

export function finishWritable(state: WritableState) {
  if (state.closedResolved || state.closedRejected) {
    return;
  }
  state.closedResolved = true;
  state.closeResolve!(undefined);
}

export function pumpWritable(state: WritableState) {
  if (state.active || state.state !== 'writable') {
    return;
  }
  var op = state.queue.shift();
  if (op === undefined) {
    return;
  }
  state.active = true;
  var result: unknown;
  try {
    if (op.type === 'write') {
      result = state.sink.write!(op.chunk);
    } else if (op.type === 'close') {
      state.state = 'closing';
      state.pendingClose = op;
      result = typeof state.sink.close === 'function' ? state.sink.close() : undefined;
    } else {
      result = typeof state.sink.abort === 'function' ? state.sink.abort(op.reason) : undefined;
    }
  } catch (error) {
    if (op!.type === 'write') {
      // Streams settles a failed write in a microtask, so an abort() that
      // follows the write synchronously still wins.
      void Promise.resolve().then(function () {
        state.active = false;
        if (state.state === 'writable') {
          failWritable(state, error);
        }
        op!.reject(error);
      });
      return;
    }
    state.active = false;
    if (op!.type === 'close') {
      failWritable(state, error);
      op!.reject(error);
    } else {
      op!.resolve(undefined);
    }
    return;
  }
  var settled = function (ok: boolean, value: unknown) {
    state.active = false;
    if (op!.type === 'write') {
      if (!ok) {
        failWritable(state, value);
        op!.reject(value);
        return;
      }
      op!.resolve(undefined);
      pumpWritable(state);
      flushWriterReady(state);
      return;
    }
    if (op!.type === 'close') {
      state.pendingClose = undefined;
      if (state.state === 'errored') {
        return;
      }
      if (!ok) {
        state.state = 'errored';
        state.storedError = value;
        if (!state.closedRejected) {
          state.closedRejected = true;
          state.closeReject!(value);
        }
        op!.reject(value);
        return;
      }
      state.state = 'closed';
      finishWritable(state);
      op!.resolve(undefined);
      flushWriterReady(state);
      return;
    }
    op!.resolve(undefined);
    flushWriterReady(state);
  };
  if (
    result !== null &&
    result !== undefined &&
    typeof (result as { then?: unknown }).then === 'function'
  ) {
    (
      result as { then: (ok: (value: unknown) => void, fail: (reason: unknown) => void) => void }
    ).then(
      function (value) {
        settled(true, value);
      },
      function (reason: unknown) {
        settled(false, reason);
      },
    );
  } else {
    settled(true, result);
  }
}
