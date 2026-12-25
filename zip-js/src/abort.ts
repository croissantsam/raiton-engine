// `AbortController` and `AbortSignal`.
//
// A signal is an `EventTarget` over the classes that `events` installs, so
// this module runs after it in every realm. The abort of a signal marks it,
// then marks every dependent signal of `AbortSignal.any`, and only then
// dispatches the `abort` events in that order, as the DOM standard has it: a
// listener reads every aborted signal before any event fires.
//
// `onabort` is an accessor of this module, not of `events`, because the event
// module installs its handler attributes on the element prototypes and the
// window. The accessor adds and removes an `abort` listener, so the handler
// keeps its place among the listeners of the signal.
import { host as zipHost } from 'zip:host';

(function () {
  'use strict';

  interface AbortHost {
    __zipAbortInstalled?: boolean;
    __zipAddAbortAlgorithm?: (signal: unknown, algorithm: () => void) => () => void;
    __zipAbortDepth?: number;
    __zipEventClass?: new (type: string) => Event;
  }

  interface AlgorithmEntry {
    run: () => void;
    removed: boolean;
  }

  interface SignalState {
    aborted: boolean;
    reason: unknown;
    dependents: object[];
    algorithms: AlgorithmEntry[];
  }

  interface HandlerEntry {
    fn: ((event: unknown) => void) | null;
  }

  interface EventTargetLike {
    prototype: object;
  }

  interface AbortSignalLike {
    dispatchEvent(event: Event): boolean;
    addEventListener(type: string, listener: unknown): void;
    removeEventListener(type: string, listener: unknown): void;
  }

  var host = zipHost as unknown as AbortHost;

  if (host.__zipAbortInstalled === true) {
    return;
  }
  host.__zipAbortInstalled = true;

  var EVENT_TARGET = (globalThis as unknown as { EventTarget?: unknown }).EventTarget;
  if (typeof EVENT_TARGET !== 'function') {
    return;
  }
  var eventTargetPrototype = (EVENT_TARGET as EventTargetLike).prototype;

  // One state per signal: whether it is aborted, its reason, and the signals a
  // composite signal of this one aborts with it.
  var STATES = new WeakMap<object, SignalState>();
  // One handler per signal and name, so a second `onabort` replaces the first.
  var HANDLERS = new WeakMap<object, Map<string, HandlerEntry>>();

  function stateOf(signal: unknown): SignalState {
    var state = STATES.get(signal as object);
    if (state === undefined) {
      throw new TypeError('Illegal invocation');
    }
    return state;
  }

  function abortError(): Error {
    return new globalThis.DOMException('signal is aborted without reason', 'AbortError');
  }

  function timeoutError(): Error {
    return new globalThis.DOMException('signal timed out', 'TimeoutError');
  }

  function makeSignal(): object {
    var signal = Object.create(AbortSignal.prototype) as object;
    STATES.set(signal, {
      aborted: false,
      reason: undefined,
      dependents: [],
      algorithms: [],
    });
    return signal;
  }

  // An abort algorithm runs before the abort event of the signal, as the DOM
  // standard has it. Modules that add one, such as `observable`, use this
  // helper, because the page must not see the algorithm in the listener list
  // of the signal. It returns the function that removes the algorithm again.
  host.__zipAddAbortAlgorithm = function (signal: unknown, algorithm: () => void) {
    var state = stateOf(signal);
    if (state.aborted) return function () {};
    var entry: AlgorithmEntry = { run: algorithm, removed: false };
    state.algorithms.push(entry);
    return function () {
      entry.removed = true;
    };
  };

  // Marks `signal` aborted, then every signal it controls, and returns them in
  // the order their events fire. A signal already marked stops the walk, so a
  // reentrant abort marks nothing twice.
  function markAborted(signal: unknown, reason: unknown): object[] {
    // The walk is breadth first: the signal, then every signal that waits on
    // it in the order they were made, then their own dependents. A depth-first
    // walk would fire a grandchild before a sibling, which the suite checks.
    var order: object[] = [];
    var queue: unknown[] = [signal];
    var head = 0;
    while (head < queue.length) {
      var current = queue[head] as object;
      head += 1;
      var state = stateOf(current);
      if (state.aborted) continue;
      state.aborted = true;
      state.reason = reason;
      order.push(current);
      var dependents = state.dependents;
      state.dependents = [];
      for (var index = 0; index < dependents.length; index += 1) {
        queue.push(dependents[index]);
      }
    }
    return order;
  }

  function fireAbort(signals: object[]): void {
    // An abort can start another abort from an algorithm or from an event
    // listener. The event dispatch layer reads this depth and skips its
    // microtask checkpoint while an abort runs inside another abort: the
    // stack is not empty, so no checkpoint may run before the teardowns of
    // the outer subscription.
    host.__zipAbortDepth = (host.__zipAbortDepth || 0) + 1;
    try {
      for (var index = 0; index < signals.length; index += 1) {
        var signal = signals[index] as AbortSignalLike;
        var state = stateOf(signal);
        // The algorithms of the signal run first, then its abort event.
        var algorithms = state.algorithms;
        state.algorithms = [];
        for (var step = 0; step < algorithms.length; step += 1) {
          if (algorithms[step]!.removed) continue;
          // An exception thrown by an abort algorithm reaches the caller of
          // `abort()`; the suite checks that an iterator whose `return()` fails.
          algorithms[step]!.run();
        }
        if (state.aborted === false) continue;
        var EventClass = host.__zipEventClass || globalThis.Event;
        var event = new EventClass('abort');
        // The agent aborts a signal, so its event is trusted.
        var windowState = (globalThis as unknown as Record<PropertyKey, unknown>)[
          Symbol.for('zip.window.state')
        ] as { trustEvent?: (event: unknown) => void } | null | undefined;
        if (
          windowState !== undefined &&
          windowState !== null &&
          typeof windowState.trustEvent === 'function'
        ) {
          windowState.trustEvent(event);
        }
        signal.dispatchEvent(event);
      }
    } finally {
      host.__zipAbortDepth = (host.__zipAbortDepth || 1) - 1;
    }
  }

  function abortSignal(signal: unknown, reason: unknown): void {
    fireAbort(markAborted(signal, reason));
  }

  function AbortSignal(this: unknown): never {
    throw new TypeError('Illegal constructor');
  }
  AbortSignal.prototype = Object.create(eventTargetPrototype) as object;
  Object.defineProperty(AbortSignal.prototype, 'constructor', {
    value: AbortSignal,
    writable: true,
    configurable: true,
  });

  function getter(name: string, read: (this: unknown) => unknown): void {
    Object.defineProperty(AbortSignal.prototype, name, {
      get: read,
      configurable: true,
    });
  }

  getter('aborted', function (this: unknown) {
    return stateOf(this).aborted;
  });
  getter('reason', function (this: unknown) {
    return stateOf(this).reason;
  });

  Object.defineProperty(AbortSignal.prototype, 'throwIfAborted', {
    value: function (this: unknown) {
      var state = stateOf(this);
      if (state.aborted) throw state.reason;
    },
    writable: true,
    configurable: true,
    enumerable: true,
  });

  // `onabort` adds one listener. A second assignment replaces the first, and
  // `null` removes it, so the handler keeps its place in the listener list.
  Object.defineProperty(AbortSignal.prototype, 'onabort', {
    configurable: true,
    enumerable: true,
    get: function (this: unknown) {
      var known = HANDLERS.get(this as object);
      var entry = known === undefined ? undefined : known.get('onabort');
      return entry === undefined ? null : entry.fn;
    },
    set: function (this: unknown, value: unknown) {
      var known = HANDLERS.get(this as object);
      if (known === undefined) {
        known = new Map<string, HandlerEntry>();
        HANDLERS.set(this as object, known);
      }
      var previous = known.get('onabort');
      var signal = this as AbortSignalLike;
      if (previous !== undefined && previous.fn !== null) {
        signal.removeEventListener('abort', previous.fn);
      }
      var fn = typeof value === 'function' ? (value as (event: unknown) => void) : null;
      known.set('onabort', { fn: fn });
      if (fn !== null) signal.addEventListener('abort', fn);
    },
  });

  // A signal that is already aborted fires no event: nothing was aborted by
  // the call, so no listener hears of it.
  function preAborted(reason: unknown): object {
    var signal = makeSignal();
    stateOf(signal).aborted = true;
    stateOf(signal).reason = reason;
    return signal;
  }

  Object.defineProperty(AbortSignal, 'abort', {
    value: function (reason: unknown) {
      return preAborted(reason === undefined ? abortError() : reason);
    },
    writable: true,
    configurable: true,
  });

  Object.defineProperty(AbortSignal, 'timeout', {
    value: function (milliseconds: unknown) {
      var delay = Number(milliseconds);
      if (!isFinite(delay) || delay < 0) {
        throw new TypeError('The delay of AbortSignal.timeout is not a valid number');
      }
      var signal = makeSignal();
      globalThis.setTimeout(function () {
        abortSignal(signal, timeoutError());
      }, delay);
      return signal;
    },
    writable: true,
    configurable: true,
  });

  Object.defineProperty(AbortSignal, 'any', {
    value: function (signals: unknown) {
      var list: unknown[] = [];
      var index: number;
      if (signals !== null && signals !== undefined && typeof signals !== 'string') {
        var iterable = signals as ArrayLike<unknown>;
        for (index = 0; index < iterable.length; index += 1) {
          list.push(iterable[index]);
        }
      }
      // A source that is already aborted decides the composite signal at once,
      // and the first such source gives the reason.
      for (index = 0; index < list.length; index += 1) {
        var source = list[index];
        var state = stateOf(source);
        if (state.aborted) return preAborted(state.reason);
      }
      // A composite signal depends on each source, not on one root of them, so
      // that a source which is itself a composite still reaches it. A repeated
      // source counts once: the first instance decides, as the standard says.
      var composite = makeSignal();
      var seen = new Set<unknown>();
      for (index = 0; index < list.length; index += 1) {
        var source = list[index];
        if (seen.has(source)) {
          continue;
        }
        seen.add(source);
        stateOf(source).dependents.push(composite);
      }
      return composite;
    },
    writable: true,
    configurable: true,
  });

  function AbortController(this: unknown): void {
    if (!(this instanceof AbortController)) {
      throw new TypeError("Failed to construct 'AbortController': constructor requires 'new'.");
    }
    var signal = makeSignal();
    Object.defineProperty(this, '__signal', {
      value: signal,
      writable: false,
      configurable: false,
    });
  }

  Object.defineProperty(AbortController.prototype, 'signal', {
    configurable: true,
    enumerable: true,
    get: function (this: unknown) {
      if (!(this instanceof AbortController)) {
        throw new TypeError('Illegal invocation');
      }
      return (this as { __signal?: unknown }).__signal;
    },
  });

  Object.defineProperty(AbortController.prototype, 'abort', {
    value: function (this: unknown, reason: unknown) {
      if (!(this instanceof AbortController)) {
        throw new TypeError('Illegal invocation');
      }
      abortSignal(
        (this as { __signal?: unknown }).__signal,
        reason === undefined ? abortError() : reason,
      );
    },
    writable: true,
    configurable: true,
    enumerable: true,
  });

  Object.defineProperty(AbortSignal, 'prototype', {
    writable: false,
    configurable: false,
  });
  Object.defineProperty(AbortController, 'prototype', {
    writable: false,
    configurable: false,
  });

  var globalRecord = globalThis as unknown as Record<string, unknown>;
  globalRecord['AbortSignal'] = AbortSignal;
  globalRecord['AbortController'] = AbortController;
})();
