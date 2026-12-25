import { host as zipHost } from 'zip:host';
import type {
  AbortAdd,
  InternalObserver,
  IteratorLike,
  ObservableConstructor,
  ObservableState,
  ObservableStatic,
  ObserverHandlers,
  OptionsRecord,
} from './types';
import {
  OBSERVABLES,
  bindSignal,
  isFullyActive,
  isObject,
  makeSubscriber,
  observableState,
  report,
  setReportLine,
  subscriberState,
} from './runtime';
import { Subscriber } from './subscriber';

export interface Observable {
  subscribe(observer?: unknown, options?: unknown): void;
}

export function Observable(this: Observable, callback: (subscriber: Subscriber) => void) {
  if (!(this instanceof Observable)) {
    throw new TypeError("Failed to construct 'Observable': constructor requires 'new'.");
  }
  if (typeof callback !== 'function') {
    throw new TypeError(
      "Failed to construct 'Observable': The callback provided as parameter 1 is not a function.",
    );
  }
  OBSERVABLES.set(this, { initializer: callback, weak: null });
}

Object.defineProperty(Observable.prototype, Symbol.toStringTag, {
  value: 'Observable',
  configurable: true,
});

// Reads the observer of `subscribe`: a function is the `next` handler, and an
// object may give `next`, `error` and `complete`.
export function normalizeObserver(observer: unknown): ObserverHandlers {
  var result: ObserverHandlers = { next: null, error: null, complete: null };
  if (typeof observer === 'function') {
    result.next = observer as (value: unknown) => void;
    return result;
  }
  if (!isObject(observer)) return result;
  if (typeof (observer as { next?: unknown }).next === 'function')
    result.next = (observer as { next: (value: unknown) => void }).next;
  if (typeof (observer as { error?: unknown }).error === 'function')
    result.error = (observer as { error: (thrown: unknown) => void }).error;
  if (typeof (observer as { complete?: unknown }).complete === 'function')
    result.complete = (observer as { complete: () => void }).complete;
  return result;
}

// Calls `callback` with `value`, and reports a throw. An observer callback
// that throws does not break the producer.
export function callObserver(
  callback: ((value?: unknown) => void) | null,
  value: unknown,
  hasValue: boolean,
): void {
  if (callback === null) return;
  try {
    if (hasValue) callback(value);
    else callback();
  } catch (thrown) {
    report(thrown);
  }
}

// The internal observer of one user observer.
export function observerOf(handlers: ObserverHandlers): InternalObserver {
  return {
    next: function (value: unknown) {
      callObserver(handlers.next, value, true);
    },
    // An error with no handler reaches the window, as an uncaught exception
    // of the page does.
    error: function (thrown: unknown) {
      if (handlers.error === null) {
        report(thrown);
        return;
      }
      callObserver(handlers.error, thrown, true);
    },
    complete: function () {
      callObserver(handlers.complete, undefined, false);
    },
  };
}

Observable.prototype.subscribe = function (
  this: Observable,
  observer?: unknown,
  options?: unknown,
): void {
  if (!isFullyActive()) return;
  var state = observableState(this);
  var handlers = normalizeObserver(observer);
  var internal = observerOf(handlers);
  var signal = isObject(options) ? (options as OptionsRecord).signal : undefined;
  // An Observable whose subscription is still active reuses its subscriber,
  // so a second subscription inside a next handler shares one iterator.
  var weak = state.weak;
  if (weak !== null && weak !== undefined && subscriberState(weak).active) {
    subscriberState(weak).observers.push(internal);
    bindSignal(weak, internal, signal, false);
    return;
  }
  var subscriber = makeSubscriber(Subscriber.prototype);
  subscriberState(subscriber).observers.push(internal);
  state.weak = subscriber;
  bindSignal(subscriber, internal, signal, true);
  try {
    state.initializer.call(undefined, subscriber);
  } catch (thrown) {
    Subscriber.prototype.error.call(subscriber, thrown);
  }
};

Object.defineProperty(Observable.prototype.subscribe, 'name', {
  value: 'subscribe',
  configurable: true,
});

Object.defineProperty(Observable.prototype.subscribe, 'length', {
  value: 0,
  configurable: true,
});

// Returns the Observable of a value: itself, an async iterable, an iterable, a
// promise, or a TypeError. The protocol of the value decides the conversion,
// and a promise that also implements the iterable protocol converts as an
// iterable, so the two iterable checks come before the promise check.
(Observable as unknown as ObservableStatic).from = function (value: unknown): Observable {
  if (value instanceof Observable) return value as Observable;
  // A string is iterable, but it is not an object, so it does not convert.
  if (isObject(value)) {
    var asyncIterator = (value as Record<PropertyKey, unknown>)[Symbol.asyncIterator];
    if (asyncIterator !== undefined && asyncIterator !== null) {
      if (typeof asyncIterator !== 'function') {
        throw new TypeError('The value passed to Observable.from has no async iterator');
      }
      return fromAsyncIterable(value);
    }
    var iterator = (value as Record<PropertyKey, unknown>)[Symbol.iterator];
    if (iterator !== undefined && iterator !== null) {
      if (typeof iterator !== 'function') {
        throw new TypeError('The value passed to Observable.from has no iterator');
      }
      return fromIterable(value);
    }
    if (typeof (value as { then?: unknown }).then === 'function') {
      return new (Observable as unknown as ObservableConstructor)(function (
        subscriber: Subscriber,
      ) {
        (
          value as {
            then: (
              onFulfilled: (value: unknown) => void,
              onRejected: (thrown: unknown) => void,
            ) => unknown;
          }
        ).then(
          function (result: unknown) {
            if (!subscriberState(subscriber).active) return;
            Subscriber.prototype.next.call(subscriber, result);
            Subscriber.prototype.complete.call(subscriber);
          },
          function (thrown: unknown) {
            // A rejection that no error handler takes reaches the window as a
            // promise rejection, which has no source position.
            setReportLine(0);
            try {
              Subscriber.prototype.error.call(subscriber, thrown);
            } finally {
              setReportLine(1);
            }
          },
        );
      });
    }
  }
  throw new TypeError('The value passed to Observable.from is not observable');
};

// Calls the iterator method of `value` for the given protocol, and reports a
// throw to the subscriber. The protocol is sampled again here, at the
// subscription, so a getter that changes between the two reads decides.
// Returns null when the call was made and failed, and undefined when the
// protocol is absent now.

export function iteratorOf(
  value: object,
  protocol: symbol,
  subscriber: Subscriber,
): IteratorLike | null | undefined {
  var method;
  try {
    method = (value as Record<PropertyKey, unknown>)[protocol];
  } catch (thrown) {
    Subscriber.prototype.error.call(subscriber, thrown);
    return null;
  }
  if (method === undefined || method === null) return undefined;
  var iterator;
  try {
    if (typeof method !== 'function') {
      throw new TypeError('The value is not iterable through that protocol');
    }
    iterator = (method as (this: unknown) => unknown).call(value);
    if (!isObject(iterator)) {
      throw new TypeError('The iterator is not an object');
    }
  } catch (thrown) {
    Subscriber.prototype.error.call(subscriber, thrown);
    return null;
  }
  return iterator as IteratorLike;
}

export function fromIterable(value: object): Observable {
  return new (Observable as unknown as ObservableConstructor)(function (subscriber: Subscriber) {
    // A subscription the signal already closed never touches the iterable.
    if (!subscriberState(subscriber).active) return;
    var iterator = iteratorOf(value, Symbol.iterator, subscriber);
    if (iterator === null) return;
    if (iterator === undefined) {
      Subscriber.prototype.error.call(
        subscriber,
        new TypeError('The value passed to Observable.from is not iterable'),
      );
      return;
    }
    // The getter above may close the subscription, so the iterator is only
    // used when the subscription is still active.
    if (!subscriberState(subscriber).active) return;
    // The close of the iterator is an abort algorithm of the subscription
    // signal, so it runs on an abort and before the abort event. A normal
    // completion removes it first, so `return()` is not called then. A
    // `return()` that throws or gives no object throws out of `abort()`.
    var removeClose: (() => void) | null = null;
    var addAbort = zipHost.__zipAddAbortAlgorithm as unknown as AbortAdd | undefined;
    if (typeof addAbort === 'function') {
      removeClose = addAbort(subscriberState(subscriber).controller.signal, function () {
        if (typeof iterator!.return !== 'function') return;
        var result = iterator!.return!(subscriberState(subscriber).controller.signal.reason);
        if (!isObject(result)) {
          throw new TypeError('Iterator#return() must return an Object');
        }
      });
    }
    function finishedClose() {
      if (removeClose !== null) {
        removeClose();
        removeClose = null;
      }
    }
    while (subscriberState(subscriber).active) {
      var result;
      try {
        result = iterator.next();
      } catch (thrown) {
        finishedClose();
        Subscriber.prototype.error.call(subscriber, thrown);
        return;
      }
      if (!isObject(result)) {
        finishedClose();
        Subscriber.prototype.error.call(
          subscriber,
          new TypeError('The iterator result is not an object'),
        );
        return;
      }
      if ((result as { done?: unknown }).done) {
        finishedClose();
        Subscriber.prototype.complete.call(subscriber);
        return;
      }
      Subscriber.prototype.next.call(subscriber, (result as { value?: unknown }).value);
    }
  });
}

export function fromAsyncIterable(value: object): Observable {
  return new (Observable as unknown as ObservableConstructor)(function (subscriber: Subscriber) {
    if (!subscriberState(subscriber).active) return;
    var iterator = iteratorOf(value, Symbol.asyncIterator, subscriber);
    if (iterator === null) return;
    if (iterator === undefined) {
      // The protocol can go away between the conversion and the subscription.
      // It then falls back to the synchronous protocol, as `GetIterator` does.
      iterator = iteratorOf(value, Symbol.iterator, subscriber);
      if (iterator === null) return;
      if (iterator === undefined) {
        Subscriber.prototype.error.call(
          subscriber,
          new TypeError('The value passed to Observable.from is not iterable'),
        );
        return;
      }
    }
    if (!subscriberState(subscriber).active) return;
    var finished = false;
    Subscriber.prototype.addTeardown.call(subscriber, function () {
      if (finished) return;
      finished = true;
      if (typeof iterator!.return === 'function') {
        try {
          iterator!.return!(subscriberState(subscriber).controller.signal.reason);
        } catch (ignored) {
          // A closing iterator that throws changes nothing here.
        }
      }
    });
    function step() {
      if (!subscriberState(subscriber).active) return;
      var next;
      // A throw while the next method is read or called becomes a rejected
      // promise, which reaches the observer in a microtask.
      try {
        next = iterator!.next();
      } catch (thrown) {
        void Promise.resolve().then(function () {
          Subscriber.prototype.error.call(subscriber, thrown);
        });
        return;
      }
      Promise.resolve(next).then(
        function (result: unknown) {
          if (!isObject(result)) {
            finished = true;
            Subscriber.prototype.error.call(
              subscriber,
              new TypeError('The iterator result is not an object'),
            );
            return;
          }
          if ((result as { done?: unknown }).done) {
            finished = true;
            Subscriber.prototype.complete.call(subscriber);
            return;
          }
          if (!subscriberState(subscriber).active) return;
          Subscriber.prototype.next.call(subscriber, (result as { value?: unknown }).value);
          step();
        },
        function (thrown: unknown) {
          finished = true;
          Subscriber.prototype.error.call(subscriber, thrown);
        },
      );
    }
    step();
  });
}

// The observer that forwards to `subscriber`, used by the operators.

export function operator(
  observable: Observable,
  initializer: (observable: Observable, subscriber: Subscriber) => void,
): Observable {
  var result = Object.create(Observable.prototype) as Observable;
  OBSERVABLES.set(result, { initializer: initializer.bind(undefined, observable), weak: null });
  return result;
}
