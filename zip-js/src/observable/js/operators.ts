import type { ObservableStatic } from './types';
import { Subscriber } from './subscriber';
import { Observable, operator } from './observable';
import { dependentSignal, report, subscriberState } from './runtime';

export function map(
  source: Observable,
  mapper: (value: unknown, index: number) => unknown,
): Observable {
  return operator(source, function (observable: Observable, subscriber: Subscriber) {
    var index = 0;
    observable.subscribe(
      {
        next: function (value: unknown) {
          var mapped;
          try {
            mapped = mapper(value, index);
          } catch (thrown) {
            Subscriber.prototype.error.call(subscriber, thrown);
            return;
          }
          index += 1;
          Subscriber.prototype.next.call(subscriber, mapped);
        },
        error: function (thrown: unknown) {
          Subscriber.prototype.error.call(subscriber, thrown);
        },
        complete: function () {
          Subscriber.prototype.complete.call(subscriber);
        },
      },
      { signal: dependentSignal([subscriberState(subscriber).controller.signal]) },
    );
  });
}

export function filter(
  source: Observable,
  predicate: (value: unknown, index: number) => boolean,
): Observable {
  return operator(source, function (observable: Observable, subscriber: Subscriber) {
    var index = 0;
    observable.subscribe(
      {
        next: function (value: unknown) {
          var matches;
          try {
            matches = predicate(value, index);
          } catch (thrown) {
            Subscriber.prototype.error.call(subscriber, thrown);
            return;
          }
          index += 1;
          if (matches) Subscriber.prototype.next.call(subscriber, value);
        },
        error: function (thrown: unknown) {
          Subscriber.prototype.error.call(subscriber, thrown);
        },
        complete: function () {
          Subscriber.prototype.complete.call(subscriber);
        },
      },
      { signal: dependentSignal([subscriberState(subscriber).controller.signal]) },
    );
  });
}

export function take(source: Observable, amount: unknown): Observable {
  return operator(source, function (observable: Observable, subscriber: Subscriber) {
    var remaining = Number(amount);
    if (remaining < 0) remaining += 18446744073709551616;
    if (remaining === 0) {
      Subscriber.prototype.complete.call(subscriber);
      return;
    }
    observable.subscribe(
      {
        next: function (value: unknown) {
          if (remaining === 0) return;
          Subscriber.prototype.next.call(subscriber, value);
          remaining -= 1;
          if (remaining === 0) Subscriber.prototype.complete.call(subscriber);
        },
        error: function (thrown: unknown) {
          Subscriber.prototype.error.call(subscriber, thrown);
        },
        complete: function () {
          Subscriber.prototype.complete.call(subscriber);
        },
      },
      { signal: dependentSignal([subscriberState(subscriber).controller.signal]) },
    );
  });
}

export function drop(source: Observable, amount: unknown): Observable {
  return operator(source, function (observable: Observable, subscriber: Subscriber) {
    // A negative count wraps to the maximum of an unsigned 64 bit integer,
    // so it drops nothing, as WebIDL converts it.
    var remaining = Number(amount);
    if (remaining < 0) remaining += 18446744073709551616;
    observable.subscribe(
      {
        next: function (value: unknown) {
          if (remaining > 0) {
            remaining -= 1;
            return;
          }
          Subscriber.prototype.next.call(subscriber, value);
        },
        error: function (thrown: unknown) {
          Subscriber.prototype.error.call(subscriber, thrown);
        },
        complete: function () {
          Subscriber.prototype.complete.call(subscriber);
        },
      },
      { signal: dependentSignal([subscriberState(subscriber).controller.signal]) },
    );
  });
}

export function takeUntil(source: Observable, value: unknown): Observable {
  return operator(source, function (observable: Observable, subscriber: Subscriber) {
    var signal = subscriberState(subscriber).controller.signal;
    Subscriber.prototype.addTeardown.call(subscriber, function () {
      // Closing the subscriber already stopped the notifier: it shares the
      // signal of the subscriber.
    });
    var notifier = (Observable as unknown as ObservableStatic).from(value);
    notifier.subscribe(
      {
        next: function () {
          Subscriber.prototype.complete.call(subscriber);
        },
        // The error of the notifier completes the result, and no handler of the
        // result sees it. A later error reaches the window, because the
        // notifier subscription is closed by then.
        error: function () {
          Subscriber.prototype.complete.call(subscriber);
        },
        // A notifier that completes leaves the result mirroring the source.
        complete: function () {},
      },
      { signal: dependentSignal([signal]) },
    );
    if (!subscriberState(subscriber).active) return;
    observable.subscribe(
      {
        next: function (item: unknown) {
          Subscriber.prototype.next.call(subscriber, item);
        },
        error: function (thrown: unknown) {
          Subscriber.prototype.error.call(subscriber, thrown);
        },
        complete: function () {
          Subscriber.prototype.complete.call(subscriber);
        },
      },
      { signal: dependentSignal([signal]) },
    );
  });
}

export function catchErrors(
  source: Observable,
  callback: (thrown: unknown) => unknown,
): Observable {
  return operator(source, function (observable: Observable, subscriber: Subscriber) {
    var signal = dependentSignal([subscriberState(subscriber).controller.signal]);
    observable.subscribe(
      {
        next: function (value: unknown) {
          Subscriber.prototype.next.call(subscriber, value);
        },
        error: function (thrown: unknown) {
          var replacement;
          try {
            replacement = callback(thrown);
          } catch (error) {
            Subscriber.prototype.error.call(subscriber, error);
            return;
          }
          var observableAgain: Observable;
          try {
            observableAgain = (Observable as unknown as ObservableStatic).from(replacement);
          } catch (error) {
            Subscriber.prototype.error.call(subscriber, error);
            return;
          }
          observableAgain.subscribe(
            {
              next: function (value: unknown) {
                Subscriber.prototype.next.call(subscriber, value);
              },
              error: function (next: unknown) {
                Subscriber.prototype.error.call(subscriber, next);
              },
              complete: function () {
                Subscriber.prototype.complete.call(subscriber);
              },
            },
            { signal: signal },
          );
        },
        complete: function () {
          Subscriber.prototype.complete.call(subscriber);
        },
      },
      { signal: signal },
    );
  });
}

export function finallyOperator(source: Observable, callback: () => void): Observable {
  return operator(source, function (observable: Observable, subscriber: Subscriber) {
    var finished = false;
    var signal = dependentSignal([subscriberState(subscriber).controller.signal]);
    // A throw in the handler is reported to the window, and the source
    // completion or error still goes through.
    function finish() {
      if (finished) return;
      finished = true;
      try {
        callback();
      } catch (thrown) {
        report(thrown);
      }
    }
    // A consumer that aborts the subscription still runs the callback. The
    // teardown closes the inner subscription first, so the teardown of the
    // source runs before this handler.
    Subscriber.prototype.addTeardown.call(subscriber, finish);
    observable.subscribe(
      {
        next: function (value: unknown) {
          Subscriber.prototype.next.call(subscriber, value);
        },
        error: function (thrown: unknown) {
          finish();
          Subscriber.prototype.error.call(subscriber, thrown);
        },
        complete: function () {
          finish();
          Subscriber.prototype.complete.call(subscriber);
        },
      },
      { signal: signal },
    );
  });
}
