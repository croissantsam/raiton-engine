import { host as zipHost } from 'zip:host';
import type {
  ReadableState,
  StreamController,
  StreamView,
  UnderlyingSource,
  ReadableStreamLike,
} from './types';
import {
  READERS,
  STREAMS,
  byobDeliver,
  byobRead,
  domException,
  iterResult,
  pull,
  readFrom,
  readerState,
  settle,
  stateOf,
} from './readable-state';

export function ReadableStream(this: object, source?: UnderlyingSource, strategy?: unknown) {
  if (!new.target) {
    throw new TypeError("Failed to construct 'ReadableStream': use 'new'");
  }
  if (source !== undefined && (source === null || typeof source !== 'object')) {
    throw new TypeError('The underlying source is not an object');
  }
  var state: ReadableState = {
    source: (source === undefined ? {} : source) as UnderlyingSource,
    queue: [],
    waiters: [],
    closed: false,
    errored: false,
    error: undefined,
    closeWaiters: [],
    pulling: false,
    reader: null,
    controller: null as unknown as StreamController,
    disturbed: false,
  };
  STREAMS.set(this as object, state);
  state.controller = {
    bufferedAmount: function () {
      return state.queue.length;
    },
    enqueue: function (chunk: unknown) {
      if (state.closed || state.errored) {
        throw new TypeError('The stream is closed');
      }
      state.queue.push(chunk);
      settle(state);
    },
    close: function () {
      if (state.closed || state.errored) {
        return;
      }
      state.closed = true;
      var watchers = state.closeWaiters;
      state.closeWaiters = [];
      for (var index = 0; index < watchers.length; index++) {
        watchers[index]!.resolve(undefined);
      }
      settle(state);
    },
    discard: function () {
      if (state.closed || state.errored) {
        return;
      }
      state.queue.length = 0;
      state.closed = true;
      var watchers = state.closeWaiters;
      state.closeWaiters = [];
      for (var index = 0; index < watchers.length; index++) {
        watchers[index]!.resolve(undefined);
      }
      settle(state);
    },
    error: function (reason?: unknown) {
      if (state.closed || state.errored) {
        return;
      }
      state.errored = true;
      state.error =
        reason === undefined ? domException('The stream was errored', 'AbortError') : reason;
      var watchers = state.closeWaiters;
      state.closeWaiters = [];
      for (var index = 0; index < watchers.length; index++) {
        watchers[index]!.reject(state.error);
      }
      settle(state);
    },
    get desiredSize() {
      if (state.closed || state.errored) {
        return 0;
      }
      return 1;
    },
  };
  if (typeof state.source.start === 'function') {
    try {
      state.source.start(state.controller);
    } catch (error) {
      state.controller.error(error);
    }
  }
}

export function ReadableStreamDefaultReader() {
  if (!new.target) {
    throw new TypeError("Failed to construct 'ReadableStreamDefaultReader': use 'new'");
  }
}

export function ReadableStreamBYOBReader() {
  if (!new.target) {
    throw new TypeError("Failed to construct 'ReadableStreamBYOBReader': use 'new'");
  }
}

export var READER = ReadableStreamDefaultReader.prototype;
export var BYOB_READER = ReadableStreamBYOBReader.prototype;

export function makeReader(stream: object, state: ReadableState, prototype: object) {
  if (state.reader !== null) {
    throw new TypeError('The stream is locked to another reader');
  }
  var reader = Object.create(prototype);
  var closed = new Promise(function (resolve, reject) {
    if (state.errored) {
      reject(state.error);
    } else if (state.closed) {
      resolve(undefined);
    } else {
      state.closeWaiters.push({ resolve: resolve, reject: reject });
    }
  });
  READERS.set(reader, { stream: stream, state: state, closed: closed, reader: reader });
  state.reader = reader;
  return reader;
}

ReadableStream.prototype.getReader = function getReader(
  this: ReadableStreamLike,
  options?: unknown,
) {
  var state = stateOf(this);
  var mode =
    options === undefined || options === null ? undefined : (options as { mode?: unknown }).mode;
  if (mode === undefined) {
    return makeReader(this, state, READER);
  }
  if (mode === 'byob') {
    if (state.source.byob === false) {
      throw new TypeError('The stream does not support BYOB readers');
    }
    return makeReader(this, state, BYOB_READER);
  }
  throw new TypeError("The reader mode is not 'byob' or undefined");
};

Object.defineProperty(ReadableStream.prototype, 'locked', {
  get: function (this: object) {
    return stateOf(this).reader !== null;
  },
  configurable: true,
});

export function cancelStream(state: ReadableState, reason: unknown): Promise<unknown> {
  state.disturbed = true;
  if (!state.closed && !state.errored) {
    state.closed = true;
    settle(state);
    if (typeof state.source.cancel === 'function') {
      try {
        return Promise.resolve(state.source.cancel(reason));
      } catch (error) {
        return Promise.reject(error);
      }
    }
  }
  return Promise.resolve(undefined);
}

ReadableStream.prototype.cancel = function cancel(this: ReadableStreamLike, reason?: unknown) {
  var state = stateOf(this);
  if (state.reader !== null) {
    return Promise.reject(new TypeError('The stream is locked'));
  }
  return cancelStream(state, reason);
};

export function defineReaderMethod(prototype: object, name: string, method: unknown) {
  Object.defineProperty(prototype, name, {
    value: method,
    writable: true,
    enumerable: true,
    configurable: true,
  });
}

export function defineReaderPrototype(prototype: object, tag: string, withView: boolean) {
  defineReaderMethod(
    prototype,
    'read',
    withView
      ? function read(this: object, view: StreamView) {
          var state = readerState(this);
          return byobRead(state.state, view);
        }
      : function read(this: object) {
          var state = readerState(this);
          return readFrom(state.state);
        },
  );
  defineReaderMethod(prototype, 'cancel', function cancel(this: object, reason?: unknown) {
    var entry = readerState(this);
    return cancelStream(entry.state, reason);
  });
  defineReaderMethod(prototype, 'releaseLock', function releaseLock(this: object) {
    var entry = readerState(this);
    if (entry.state.reader === entry.reader) {
      entry.state.reader = null;
    }
  });
  Object.defineProperty(prototype, 'closed', {
    get: function (this: object) {
      return readerState(this).closed;
    },
    configurable: true,
  });
  Object.defineProperty(prototype, Symbol.toStringTag, {
    value: tag,
    configurable: true,
  });
}

defineReaderPrototype(READER, 'ReadableStreamDefaultReader', false);
defineReaderPrototype(BYOB_READER, 'ReadableStreamBYOBReader', true);
Object.defineProperty(ReadableStream.prototype, Symbol.toStringTag, {
  value: 'ReadableStream',
  configurable: true,
});

(
  zipHost as unknown as {
    __zipReadableDisturbed: (stream: object) => boolean;
  }
).__zipReadableDisturbed = function (stream: object) {
  var state = STREAMS.get(stream);
  return state !== undefined && state.disturbed === true;
};
