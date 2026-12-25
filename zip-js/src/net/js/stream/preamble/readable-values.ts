// Async iteration of a `ReadableStream`: `values()`, and the
// `Symbol.asyncIterator` method that `for await` looks up.

import { ReadableStream } from './readable';

interface ReaderLike {
  read(): Promise<{ value?: unknown; done: boolean }>;
  cancel(reason?: unknown): Promise<void>;
  releaseLock(): void;
}

interface StreamLike {
  getReader(): ReaderLike;
  cancel(reason?: unknown): Promise<unknown>;
}

interface IteratorOptions {
  preventCancel?: unknown;
}

var proto = ReadableStream.prototype as unknown as Record<PropertyKey, unknown>;

proto['values'] = function values(this: unknown, options?: unknown) {
  var stream = this as StreamLike;
  var preventCancel =
    options !== undefined &&
    options !== null &&
    typeof options === 'object' &&
    Boolean((options as IteratorOptions).preventCancel);
  var reader: ReaderLike | null = null;
  var done = false;
  function release() {
    if (reader !== null) {
      try {
        reader.releaseLock();
      } catch (error) {}
    }
  }
  var iterator = {
    next: function () {
      if (done) return Promise.resolve({ value: undefined, done: true });
      if (reader === null) reader = stream.getReader();
      return reader.read().then(function (result) {
        if (result.done) {
          done = true;
          release();
        }
        return { value: result.value, done: result.done };
      });
    },
    return: function (value: unknown) {
      if (done) return Promise.resolve({ value: value, done: true });
      done = true;
      if (preventCancel) {
        release();
        return Promise.resolve({ value: value, done: true });
      }
      var cancelled = reader !== null ? reader.cancel(value) : stream.cancel(value);
      return cancelled.then(
        function () {
          release();
          return { value: value, done: true };
        },
        function (error) {
          release();
          throw error;
        },
      );
    },
    throw: function (error: unknown) {
      done = true;
      release();
      return Promise.reject(error);
    },
    [Symbol.asyncIterator]: function () {
      return iterator;
    },
  };
  return iterator;
};
proto[Symbol.asyncIterator] = proto['values'];
