import { host as zipHost } from 'zip:host';
import type { AbortAdd, ObservableStatic } from './types';
import { Subscriber } from './subscriber';
import { Observable, operator } from './observable';
import { dependentSignal, isObject, report, subscriberState } from './runtime';

export function flatMap(
  source: Observable,
  mapper: (value: unknown, index: number) => unknown,
): Observable {
  return operator(source, function (observable: Observable, subscriber: Subscriber) {
    var signal = dependentSignal([subscriberState(subscriber).controller.signal]);
    var index = 0;
    // One inner subscription is active at a time; the rest wait in order, as
    // the proposal subscribes to them one after the other.
    var active = false;
    var outerDone = false;
    var queue: Observable[] = [];
    function subscribeInner(inner: Observable) {
      active = true;
      inner.subscribe(
        {
          next: function (item: unknown) {
            Subscriber.prototype.next.call(subscriber, item);
          },
          error: function (thrown: unknown) {
            Subscriber.prototype.error.call(subscriber, thrown);
          },
          complete: function () {
            active = false;
            if (queue.length > 0) {
              subscribeInner(queue.shift()!);
              return;
            }
            if (outerDone) Subscriber.prototype.complete.call(subscriber);
          },
        },
        { signal: signal },
      );
    }
    observable.subscribe(
      {
        next: function (value: unknown) {
          var inner: Observable;
          try {
            inner = (Observable as unknown as ObservableStatic).from(mapper(value, index));
          } catch (thrown) {
            Subscriber.prototype.error.call(subscriber, thrown);
            return;
          }
          index += 1;
          if (active) {
            queue.push(inner);
            return;
          }
          subscribeInner(inner);
        },
        error: function (thrown: unknown) {
          Subscriber.prototype.error.call(subscriber, thrown);
        },
        complete: function () {
          outerDone = true;
          if (!active) Subscriber.prototype.complete.call(subscriber);
        },
      },
      { signal: signal },
    );
  });
}

export function switchMap(
  source: Observable,
  mapper: (value: unknown, index: number) => unknown,
): Observable {
  return operator(source, function (observable: Observable, subscriber: Subscriber) {
    var signal = dependentSignal([subscriberState(subscriber).controller.signal]);
    var index = 0;
    var innerController: AbortController | null = null;
    var outerDone = false;
    observable.subscribe(
      {
        next: function (value: unknown) {
          if (innerController !== null) innerController.abort();
          innerController = new globalThis.AbortController();
          var innerSignal = dependentSignal([innerController.signal, signal]);
          var inner: Observable;
          try {
            inner = (Observable as unknown as ObservableStatic).from(mapper(value, index));
          } catch (thrown) {
            innerController = null;
            Subscriber.prototype.error.call(subscriber, thrown);
            return;
          }
          index += 1;
          var innerState = { done: false };
          inner.subscribe(
            {
              next: function (item: unknown) {
                Subscriber.prototype.next.call(subscriber, item);
              },
              error: function (thrown: unknown) {
                Subscriber.prototype.error.call(subscriber, thrown);
              },
              complete: function () {
                if (innerState.done) return;
                innerState.done = true;
                innerController = null;
                if (outerDone) Subscriber.prototype.complete.call(subscriber);
              },
            },
            { signal: innerSignal },
          );
        },
        error: function (thrown: unknown) {
          Subscriber.prototype.error.call(subscriber, thrown);
        },
        complete: function () {
          outerDone = true;
          if (innerController === null) Subscriber.prototype.complete.call(subscriber);
        },
      },
      { signal: signal },
    );
  });
}

export function inspect(source: Observable, inspector: unknown): Observable {
  return operator(source, function (observable: Observable, subscriber: Subscriber) {
    interface InspectorView {
      subscribe?: unknown;
      next?: unknown;
      error?: unknown;
      complete?: unknown;
      abort?: unknown;
    }
    var view: InspectorView =
      isObject(inspector) && typeof inspector !== 'function'
        ? (inspector as InspectorView)
        : { next: inspector };
    var subscribe = typeof view.subscribe === 'function' ? (view.subscribe as () => unknown) : null;
    var next = typeof view.next === 'function' ? (view.next as (value: unknown) => unknown) : null;
    var error =
      typeof view.error === 'function' ? (view.error as (thrown: unknown) => unknown) : null;
    var complete = typeof view.complete === 'function' ? (view.complete as () => unknown) : null;
    var abort =
      typeof view.abort === 'function' ? (view.abort as (reason: unknown) => unknown) : null;
    if (subscribe !== null) {
      try {
        subscribe();
      } catch (thrown) {
        Subscriber.prototype.error.call(subscriber, thrown);
        return;
      }
    }
    var signal = dependentSignal([subscriberState(subscriber).controller.signal]);
    // The abort handler is an abort algorithm of the subscriber signal, so it
    // runs before the abort event and only for a consumer-initiated abort.
    // The source removing it on its own error or completion keeps it silent in
    // that case.
    var removeAbort: (() => void) | null = null;
    if (abort !== null && signal !== undefined) {
      var addAbort = zipHost.__zipAddAbortAlgorithm as unknown as AbortAdd | undefined;
      if (typeof addAbort === 'function') {
        removeAbort = addAbort(signal, function () {
          try {
            abort!(signal!.reason);
          } catch (thrown) {
            report(thrown);
          }
        });
      }
    }
    function dropAbort() {
      if (removeAbort !== null) {
        removeAbort();
        removeAbort = null;
      }
    }
    observable.subscribe(
      {
        next: function (value: unknown) {
          if (next !== null) {
            try {
              next(value);
            } catch (thrown) {
              dropAbort();
              Subscriber.prototype.error.call(subscriber, thrown);
              return;
            }
          }
          Subscriber.prototype.next.call(subscriber, value);
        },
        error: function (thrown: unknown) {
          dropAbort();
          if (error !== null) {
            try {
              error(thrown);
            } catch (again) {
              Subscriber.prototype.error.call(subscriber, again);
              return;
            }
          }
          Subscriber.prototype.error.call(subscriber, thrown);
        },
        complete: function () {
          dropAbort();
          if (complete !== null) {
            try {
              complete();
            } catch (thrown) {
              Subscriber.prototype.error.call(subscriber, thrown);
              return;
            }
          }
          Subscriber.prototype.complete.call(subscriber);
        },
      },
      { signal: signal },
    );
  });
}
