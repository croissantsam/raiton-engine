//! `AbortController` and `AbortSignal`.
//!
//! The feature-module contract is in [`super`]. A signal is an `EventTarget`
//! over the classes that `events` installs, so this module runs after it in
//! every realm. The abort of a signal marks it, then marks every dependent
//! signal of `AbortSignal.any`, and only then dispatches the `abort` events in
//! that order, as the DOM standard has it: a listener reads every aborted
//! signal before any event fires.
//!
//! `onabort` is an accessor of this module, not of `events`, because the event
//! module installs its handler attributes on the element prototypes and the
//! window. The accessor adds and removes an `abort` listener, so the handler
//! keeps its place among the listeners of the signal.

use super::bindings::error;
use crate::ScriptError;
use v8::PinScope;

/// The classes, their state and the abort algorithm.
const ABORT: &str = r#"
(function (zipHost) {
  'use strict';

  if (zipHost.__zipAbortInstalled === true) {
    return;
  }
  zipHost.__zipAbortInstalled = true;

  var EVENT_TARGET = globalThis.EventTarget;
  if (typeof EVENT_TARGET !== 'function') {
    return;
  }

  // One state per signal: whether it is aborted, its reason, and the signals a
  // composite signal of this one aborts with it.
  var STATES = new WeakMap();
  // One handler per signal and name, so a second `onabort` replaces the first.
  var HANDLERS = new WeakMap();

  function stateOf(signal) {
    var state = STATES.get(signal);
    if (state === undefined) {
      throw new TypeError('Illegal invocation');
    }
    return state;
  }

  function abortError() {
    return new globalThis.DOMException(
      'signal is aborted without reason', 'AbortError');
  }

  function timeoutError() {
    return new globalThis.DOMException('signal timed out', 'TimeoutError');
  }

  function makeSignal() {
    var signal = Object.create(AbortSignal.prototype);
    STATES.set(signal, {
      aborted: false,
      reason: undefined,
      dependents: [],
      algorithms: []
    });
    return signal;
  }

  // An abort algorithm runs before the abort event of the signal, as the DOM
  // standard has it. Modules that add one, such as `observable`, use this
  // helper, because the page must not see the algorithm in the listener list
  // of the signal. It returns the function that removes the algorithm again.
  zipHost.__zipAddAbortAlgorithm = function (signal, algorithm) {
    var state = stateOf(signal);
    if (state.aborted) return function () {};
    var entry = { run: algorithm, removed: false };
    state.algorithms.push(entry);
    return function () { entry.removed = true; };
  };

  // Marks `signal` aborted, then every signal it controls, and returns them in
  // the order their events fire. A signal already marked stops the walk, so a
  // reentrant abort marks nothing twice.
  function markAborted(signal, reason) {
    // The walk is breadth first: the signal, then every signal that waits on
    // it in the order they were made, then their own dependents. A depth-first
    // walk would fire a grandchild before a sibling, which the suite checks.
    var order = [];
    var queue = [signal];
    var head = 0;
    while (head < queue.length) {
      var current = queue[head];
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

  function fireAbort(signals) {
    // An abort can start another abort from an algorithm or from an event
    // listener. The event dispatch layer reads this depth and skips its
    // microtask checkpoint while an abort runs inside another abort: the
    // stack is not empty, so no checkpoint may run before the teardowns of
    // the outer subscription.
    zipHost.__zipAbortDepth = (zipHost.__zipAbortDepth || 0) + 1;
    try {
      for (var index = 0; index < signals.length; index += 1) {
        var signal = signals[index];
        var state = stateOf(signal);
        // The algorithms of the signal run first, then its abort event.
        var algorithms = state.algorithms;
        state.algorithms = [];
        for (var step = 0; step < algorithms.length; step += 1) {
          if (algorithms[step].removed) continue;
          // An exception thrown by an abort algorithm reaches the caller of
          // `abort()`; the suite checks that an iterator whose `return()` fails.
          algorithms[step].run();
        }
        if (state.aborted === false) continue;
        var event = new (zipHost.__zipEventClass || globalThis.Event)('abort');
        // The agent aborts a signal, so its event is trusted.
        var window_state = globalThis[Symbol.for('zip.window.state')];
        if (window_state !== undefined && window_state !== null && typeof window_state.trustEvent === 'function') {
          window_state.trustEvent(event);
        }
        signal.dispatchEvent(event);
      }
    } finally {
      zipHost.__zipAbortDepth = (zipHost.__zipAbortDepth || 1) - 1;
    }
  }

  function abortSignal(signal, reason) {
    fireAbort(markAborted(signal, reason));
  }

  function AbortSignal() {
    throw new TypeError('Illegal constructor');
  }
  AbortSignal.prototype = Object.create(EVENT_TARGET.prototype);
  Object.defineProperty(AbortSignal.prototype, 'constructor', {
    value: AbortSignal, writable: true, configurable: true
  });

  function getter(name, read) {
    Object.defineProperty(AbortSignal.prototype, name, {
      get: read, configurable: true
    });
  }

  getter('aborted', function () {
    return stateOf(this).aborted;
  });
  getter('reason', function () {
    return stateOf(this).reason;
  });

  AbortSignal.prototype.throwIfAborted = function () {
    var state = stateOf(this);
    if (state.aborted) throw state.reason;
  };

  // `onabort` adds one listener. A second assignment replaces the first, and
  // `null` removes it, so the handler keeps its place in the listener list.
  Object.defineProperty(AbortSignal.prototype, 'onabort', {
    configurable: true,
    enumerable: true,
    get: function () {
      var known = HANDLERS.get(this);
      var entry = known === undefined ? undefined : known.get('onabort');
      return entry === undefined ? null : entry.fn;
    },
    set: function (value) {
      var known = HANDLERS.get(this);
      if (known === undefined) {
        known = new Map();
        HANDLERS.set(this, known);
      }
      var previous = known.get('onabort');
      if (previous !== undefined && previous.fn !== null) {
        this.removeEventListener('abort', previous.fn);
      }
      var fn = typeof value === 'function' ? value : null;
      known.set('onabort', { fn: fn });
      if (fn !== null) this.addEventListener('abort', fn);
    }
  });

  // A signal that is already aborted fires no event: nothing was aborted by
  // the call, so no listener hears of it.
  function preAborted(reason) {
    var signal = makeSignal();
    stateOf(signal).aborted = true;
    stateOf(signal).reason = reason;
    return signal;
  }

  AbortSignal.abort = function (reason) {
    return preAborted(reason === undefined ? abortError() : reason);
  };

  AbortSignal.timeout = function (milliseconds) {
    var delay = Number(milliseconds);
    if (!isFinite(delay) || delay < 0) {
      throw new TypeError('The delay of AbortSignal.timeout is not a valid number');
    }
    var signal = makeSignal();
    globalThis.setTimeout(function () {
      abortSignal(signal, timeoutError());
    }, delay);
    return signal;
  };

  AbortSignal.any = function (signals) {
    var list = [];
    var index;
    if (signals !== null && signals !== undefined && typeof signals !== 'string') {
      for (index = 0; index < signals.length; index += 1) {
        list.push(signals[index]);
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
    var seen = new Set();
    for (index = 0; index < list.length; index += 1) {
      var source = list[index];
      if (seen.has(source)) {
        continue;
      }
      seen.add(source);
      stateOf(source).dependents.push(composite);
    }
    return composite;
  };

  function AbortController() {
    if (!(this instanceof AbortController)) {
      throw new TypeError("Failed to construct 'AbortController': constructor requires 'new'.");
    }
    var signal = makeSignal();
    Object.defineProperty(this, '__signal', {
      value: signal, writable: false, configurable: false
    });
  }

  Object.defineProperty(AbortController.prototype, 'signal', {
    configurable: true,
    enumerable: true,
    get: function () {
      if (!(this instanceof AbortController)) {
        throw new TypeError('Illegal invocation');
      }
      return this.__signal;
    }
  });

  AbortController.prototype.abort = function (reason) {
    if (!(this instanceof AbortController)) {
      throw new TypeError('Illegal invocation');
    }
    abortSignal(this.__signal, reason === undefined ? abortError() : reason);
  };

  Object.defineProperty(AbortSignal, 'prototype', {
    writable: false, configurable: false
  });
  Object.defineProperty(AbortController, 'prototype', {
    writable: false, configurable: false
  });

  globalThis.AbortSignal = AbortSignal;
  globalThis.AbortController = AbortController;
})
"#;

/// Installs `AbortController` and `AbortSignal` in the realm.
///
/// The caller runs this after [`super::events`], because a signal is an
/// `EventTarget` and the source reads `globalThis.EventTarget`.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run_with_host(scope, ABORT)
        .ok_or_else(|| error("cannot install the abort classes"))
}
