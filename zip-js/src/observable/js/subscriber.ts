import type { InternalObserver, SubscriberState } from './types';
import { closeSubscription, isFullyActive, report, subscriberState } from './runtime';

export interface Subscriber {
  next(value: unknown): void;
  error(thrown: unknown): void;
  complete(): void;
  addTeardown(teardown: () => void): void;
}

export function Subscriber(this: Subscriber) {
  throw new TypeError('Illegal constructor');
}

Object.defineProperty(Subscriber.prototype, Symbol.toStringTag, {
  value: 'Subscriber',
  configurable: true,
});

function namedGetter(name: string, read: (this: Subscriber) => unknown) {
  Object.defineProperty(read, 'name', { value: 'get ' + name, configurable: true });
  Object.defineProperty(Subscriber.prototype, name, {
    configurable: true,
    enumerable: true,
    get: read,
  });
}

namedGetter('active', function (this: Subscriber) {
  return subscriberState(this).active;
});

namedGetter('signal', function (this: Subscriber) {
  return subscriberState(this).controller.signal;
});

// The observer that forwards to `subscriber`, used by the operators.
export function forwarding(subscriber: Subscriber): InternalObserver {
  return {
    next: function (value: unknown) {
      Subscriber.prototype.next.call(subscriber, value);
    },
    error: function (thrown: unknown) {
      Subscriber.prototype.error.call(subscriber, thrown);
    },
    complete: function () {
      Subscriber.prototype.complete.call(subscriber);
    },
  };
}

Subscriber.prototype.next = function next(this: Subscriber, value: unknown): void {
  var state = subscriberState(this);
  if (arguments.length < 1) {
    throw new TypeError("Failed to execute 'next' on 'Subscriber': 1 argument required.");
  }
  if (!state.active) return;
  if (!isFullyActive()) return;
  var observers = state.observers.slice();
  for (var index = 0; index < observers.length; index += 1) {
    observers[index]!.next(value);
  }
};

Subscriber.prototype.error = function error(this: Subscriber, thrown: unknown): void {
  var state = subscriberState(this);
  if (arguments.length < 1) {
    throw new TypeError("Failed to execute 'error' on 'Subscriber': 1 argument required.");
  }
  // An error pushed to a closed subscriber is still reported.
  if (!state.active) {
    report(thrown);
    return;
  }
  if (!isFullyActive()) return;
  var observers = state.observers.slice();
  closeSubscription(this, thrown);
  for (var index = 0; index < observers.length; index += 1) {
    observers[index]!.error(thrown);
  }
};

Subscriber.prototype.complete = function complete(this: Subscriber): void {
  var state = subscriberState(this);
  if (!state.active) return;
  if (!isFullyActive()) return;
  var observers = state.observers.slice();
  closeSubscription(this);
  for (var index = 0; index < observers.length; index += 1) {
    observers[index]!.complete();
  }
};

Subscriber.prototype.addTeardown = function addTeardown(
  this: Subscriber,
  teardown: () => void,
): void {
  var state = subscriberState(this);
  if (typeof teardown !== 'function') {
    throw new TypeError(
      "Failed to execute 'addTeardown' on 'Subscriber': the argument is not a function.",
    );
  }
  if (!isFullyActive()) return;
  if (state.active) {
    state.teardowns.push(teardown);
  } else {
    try {
      teardown();
    } catch (thrown) {
      report(thrown);
    }
  }
};

// --- Observable -------------------------------------------------------
