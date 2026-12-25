import type { OptionsRecord } from './types';
import type { Observable } from './observable';
import { ABORT_SIGNAL, dependentSignal, isObject } from './runtime';

export function observablePromise(
  options: unknown,
  run: (
    resolve: (value?: unknown) => void,
    reject: (reason?: unknown) => void,
    signal: AbortSignal | undefined,
  ) => void,
): Promise<unknown> {
  var resolvePromise!: (value?: unknown) => void;
  var rejectPromise!: (reason?: unknown) => void;
  var promise = new Promise(function (resolve, reject) {
    resolvePromise = resolve;
    rejectPromise = reject;
  });
  var given = isObject(options) ? (options as OptionsRecord).signal : undefined;
  var signal = given instanceof ABORT_SIGNAL ? given : undefined;
  if (signal !== undefined && signal.aborted) {
    rejectPromise(signal.reason);
    return promise;
  }
  if (signal !== undefined) {
    signal.addEventListener('abort', function () {
      rejectPromise(signal!.reason);
    });
  }
  run(resolvePromise, rejectPromise, signal);
  return promise;
}

export function toArray(this: Observable, options?: unknown): Promise<unknown[]> {
  var source: Observable = this;
  return observablePromise(options, function (resolve, reject, signal) {
    var values: unknown[] = [];
    var settled = false;
    function settle(action: (value?: unknown) => void, value: unknown) {
      if (settled) return;
      settled = true;
      action(value);
    }
    source.subscribe(
      {
        next: function (value: unknown) {
          values.push(value);
        },
        error: function (thrown: unknown) {
          settle(reject, thrown);
        },
        complete: function () {
          settle(resolve, values);
        },
      },
      { signal: signal },
    );
  }) as Promise<unknown[]>;
}

export function forEach(
  this: Observable,
  callback: (value: unknown, index: number) => void,
  options?: unknown,
): Promise<void> {
  var source: Observable = this;
  return observablePromise(options, function (resolve, reject, signal) {
    var index = 0;
    var closed = false;
    var controller = new globalThis.AbortController();
    var inner = dependentSignal([controller.signal, signal]);
    function stop(thrown?: unknown) {
      if (closed) return;
      closed = true;
      if (thrown !== undefined) reject(thrown);
      else resolve(undefined);
      controller.abort();
    }
    source.subscribe(
      {
        next: function (value: unknown) {
          try {
            callback(value, index);
          } catch (thrown) {
            // The abort reason carries the thrown value, so the source sees
            // why its subscription ended.
            controller.abort(thrown);
            stop(thrown);
            return;
          }
          index += 1;
        },
        error: function (thrown: unknown) {
          if (!closed) {
            closed = true;
            reject(thrown);
          }
        },
        complete: function () {
          if (!closed) {
            closed = true;
            resolve(undefined);
          }
        },
      },
      { signal: inner },
    );
  }) as Promise<void>;
}

export function every(
  this: Observable,
  predicate: (value: unknown, index: number) => boolean,
  options?: unknown,
): Promise<boolean> {
  var source: Observable = this;
  return observablePromise(options, function (resolve, reject, signal) {
    var index = 0;
    var closed = false;
    var controller = new globalThis.AbortController();
    var inner = dependentSignal([controller.signal, signal]);
    source.subscribe(
      {
        next: function (value: unknown) {
          var passed;
          try {
            passed = predicate(value, index);
          } catch (thrown) {
            if (!closed) {
              closed = true;
              reject(thrown);
            }
            controller.abort();
            return;
          }
          index += 1;
          if (!passed && !closed) {
            closed = true;
            resolve(false);
            controller.abort();
          }
        },
        error: function (thrown: unknown) {
          if (!closed) {
            closed = true;
            reject(thrown);
          }
        },
        complete: function () {
          if (!closed) {
            closed = true;
            resolve(true);
          }
        },
      },
      { signal: inner },
    );
  }) as Promise<boolean>;
}

export function some(
  this: Observable,
  predicate: (value: unknown, index: number) => boolean,
  options?: unknown,
): Promise<boolean> {
  var source: Observable = this;
  return observablePromise(options, function (resolve, reject, signal) {
    var index = 0;
    var closed = false;
    var controller = new globalThis.AbortController();
    var inner = dependentSignal([controller.signal, signal]);
    source.subscribe(
      {
        next: function (value: unknown) {
          var passed;
          try {
            passed = predicate(value, index);
          } catch (thrown) {
            if (!closed) {
              closed = true;
              reject(thrown);
            }
            controller.abort();
            return;
          }
          index += 1;
          if (passed && !closed) {
            closed = true;
            resolve(true);
            controller.abort();
          }
        },
        error: function (thrown: unknown) {
          if (!closed) {
            closed = true;
            reject(thrown);
          }
        },
        complete: function () {
          if (!closed) {
            closed = true;
            resolve(false);
          }
        },
      },
      { signal: inner },
    );
  }) as Promise<boolean>;
}

export function find(
  this: Observable,
  predicate: (value: unknown, index: number) => boolean,
  options?: unknown,
): Promise<unknown> {
  var source: Observable = this;
  return observablePromise(options, function (resolve, reject, signal) {
    var index = 0;
    var closed = false;
    var controller = new globalThis.AbortController();
    var inner = dependentSignal([controller.signal, signal]);
    source.subscribe(
      {
        next: function (value: unknown) {
          var passed;
          try {
            passed = predicate(value, index);
          } catch (thrown) {
            if (!closed) {
              closed = true;
              reject(thrown);
            }
            controller.abort();
            return;
          }
          index += 1;
          if (passed && !closed) {
            closed = true;
            resolve(value);
            controller.abort();
          }
        },
        error: function (thrown: unknown) {
          if (!closed) {
            closed = true;
            reject(thrown);
          }
        },
        complete: function () {
          if (!closed) {
            closed = true;
            resolve(undefined);
          }
        },
      },
      { signal: inner },
    );
  });
}

export function first(this: Observable, options?: unknown): Promise<unknown> {
  var source: Observable = this;
  return observablePromise(options, function (resolve, reject, signal) {
    var closed = false;
    var controller = new globalThis.AbortController();
    var inner = dependentSignal([controller.signal, signal]);
    source.subscribe(
      {
        next: function (value: unknown) {
          if (closed) return;
          closed = true;
          resolve(value);
          controller.abort();
        },
        error: function (thrown: unknown) {
          if (!closed) {
            closed = true;
            reject(thrown);
          }
        },
        complete: function () {
          if (closed) return;
          closed = true;
          reject(new RangeError('No values in the source Observable'));
        },
      },
      { signal: inner },
    );
  });
}

export function last(this: Observable, options?: unknown): Promise<unknown> {
  var source: Observable = this;
  return observablePromise(options, function (resolve, reject, signal) {
    var closed = false;
    var seen = false;
    var value: unknown;
    source.subscribe(
      {
        next: function (next: unknown) {
          seen = true;
          value = next;
        },
        error: function (thrown: unknown) {
          if (!closed) {
            closed = true;
            reject(thrown);
          }
        },
        complete: function () {
          if (closed) return;
          closed = true;
          if (seen) resolve(value);
          else reject(new RangeError('No values in the source Observable'));
        },
      },
      { signal: signal },
    );
  });
}

export function reduce(
  this: Observable,
  callback: (accumulator: unknown, value: unknown, index: number) => unknown,
  initial?: unknown,
): Promise<unknown> {
  var source: Observable = this;
  var hasInitial = arguments.length >= 2;
  var options = arguments.length >= 3 ? arguments[2] : undefined;
  return observablePromise(options, function (resolve, reject, signal) {
    var accumulator = initial;
    var hasValue = hasInitial;
    var index = 0;
    var closed = false;
    var controller = new globalThis.AbortController();
    var inner = dependentSignal([controller.signal, signal]);
    source.subscribe(
      {
        next: function (value: unknown) {
          if (!hasValue) {
            accumulator = value;
            hasValue = true;
            index += 1;
            return;
          }
          try {
            accumulator = callback(accumulator, value, index);
          } catch (thrown) {
            // Closing the source runs its teardowns before its producer pushes
            // another value.
            controller.abort(thrown);
            if (!closed) {
              closed = true;
              reject(thrown);
            }
            return;
          }
          index += 1;
        },
        error: function (thrown: unknown) {
          if (!closed) {
            closed = true;
            reject(thrown);
          }
        },
        complete: function () {
          if (closed) return;
          closed = true;
          if (!hasValue) {
            reject(new TypeError('The source Observable is empty and no initial value was given'));
            return;
          }
          resolve(accumulator);
        },
      },
      { signal: inner },
    );
  });
}
