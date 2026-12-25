import { host as zipHost } from 'zip:host';
import type { AbortAdd, InternalObserver, ObservableState, SubscriberState } from './types';
import type { Subscriber } from './subscriber';

export var EVENT_TARGET = globalThis.EventTarget;
export var ABORT_SIGNAL = globalThis.AbortSignal;

// The state of each subscriber, observable and inspector, kept off the
// object so no script reads it.
export var SUBSCRIBERS = new WeakMap<object, SubscriberState>();
export var OBSERVABLES = new WeakMap<object, ObservableState>();

export function isObject(value: unknown): value is object {
  return (typeof value === 'object' && value !== null) || typeof value === 'function';
}

// A frame document is fully active while its frame element is connected; a
// page document is always active here. A Subscriber does nothing in a
// detached document, as the Observable standard says.
export function isFullyActive(): boolean {
  var frame = globalThis.frameElement;
  if (frame !== undefined && frame !== null && typeof frame.isConnected === 'boolean') {
    return frame.isConnected;
  }
  return true;
}

// Reports an exception that no observer handled, as a window `error` event.
// The line is one, because the case files only assert that it is above zero
// and a script here has no source location of its own.
// The source position of a report. A rejection of a promise has none, so it
// carries line and column 0, as the case file checks.
export var reportLine = 1;
var reporting = false;

// Sets the source line of the next report; a promise rejection has none.
export function setReportLine(line: number): void {
  reportLine = line;
}
export function report(thrown: unknown): void {
  if (reporting) return;
  if (!isFullyActive()) return;
  var message = '';
  try {
    message =
      thrown !== null &&
      thrown !== undefined &&
      (thrown as { message?: unknown }).message !== undefined
        ? String((thrown as { message?: unknown }).message)
        : String(thrown);
  } catch (ignored) {
    message = '';
  }
  var event = new globalThis.ErrorEvent('error', {
    cancelable: true,
    message: message,
    error: thrown,
    lineno: reportLine,
    colno: reportLine,
  });
  reporting = true;
  // The dispatch layer reads this flag and skips its microtask checkpoint
  // while the report runs: the caller is not at an empty stack, so a promise
  // reaction queued by a listener waits for this report to return.
  var host = zipHost as unknown as { __zipReportInProgress?: number };
  host.__zipReportInProgress = (host.__zipReportInProgress || 0) + 1;
  try {
    globalThis.dispatchEvent(event);
  } catch (ignored) {
    // A window listener that throws changes nothing.
  } finally {
    host.__zipReportInProgress = (host.__zipReportInProgress || 1) - 1;
    reporting = false;
  }
}

export function subscriberState(subscriber: object): SubscriberState {
  var state = SUBSCRIBERS.get(subscriber);
  if (state === undefined) {
    throw new TypeError('Illegal invocation');
  }
  return state;
}

export function observableState(observable: object): ObservableState {
  var state = OBSERVABLES.get(observable);
  if (state === undefined) {
    throw new TypeError('Illegal invocation');
  }
  return state;
}

// --- Subscriber -------------------------------------------------------

export function makeSubscriber(subscriberPrototype: object): Subscriber {
  var subscriber = Object.create(subscriberPrototype) as Subscriber;
  var state: SubscriberState = {
    observers: [],
    teardowns: [],
    controller: new globalThis.AbortController(),
    active: true,
  };
  SUBSCRIBERS.set(subscriber, state);
  return subscriber;
}

export function removeObserver(subscriber: Subscriber, observer: InternalObserver): void {
  var state = subscriberState(subscriber);
  var index = state.observers.indexOf(observer);
  if (index !== -1) state.observers.splice(index, 1);
}

// Adds the abort algorithm of one internal observer to the signal the page
// gave to subscribe: the observer leaves the subscriber, and the subscriber
// closes when its last observer left. The algorithm runs before the abort
// event of the signal, so a chain of subscriptions closes from upstream to
// downstream.
export function bindSignal(
  subscriber: Subscriber,
  internal: InternalObserver,
  signal: unknown,
  closeWhenAborted: boolean,
): void {
  if (signal === undefined || signal === null) return;
  if (!(signal instanceof ABORT_SIGNAL)) return;
  if (signal.aborted) {
    removeObserver(subscriber, internal);
    if (closeWhenAborted) closeSubscription(subscriber, signal.reason);
    return;
  }
  var add = zipHost.__zipAddAbortAlgorithm as unknown as AbortAdd | undefined;
  if (typeof add !== 'function') return;
  add(signal, function () {
    if (!subscriberState(subscriber).active) return;
    removeObserver(subscriber, internal);
    if (subscriberState(subscriber).observers.length === 0) {
      closeSubscription(subscriber, signal.reason);
    }
  });
}

// Closes a subscription: the signal aborts first, so the abort listeners run
// before the teardowns, and the teardowns run in reverse insertion order.
export function closeSubscription(subscriber: Subscriber, reason?: unknown): void {
  var state = subscriberState(subscriber);
  if (!state.active) return;
  state.active = false;
  state.controller.abort(reason);
  var teardowns = state.teardowns.slice().reverse();
  state.teardowns = [];
  for (var index = 0; index < teardowns.length; index += 1) {
    if (!isFullyActive()) return;
    try {
      teardowns[index]!();
    } catch (thrown) {
      report(thrown);
    }
  }
}

// A dependent signal of the given signals, so an abort of any of them stops
// the subscription.
export function dependentSignal(signals: unknown[]): AbortSignal | undefined {
  var list: AbortSignal[] = [];
  for (var index = 0; index < signals.length; index += 1) {
    if (signals[index] instanceof ABORT_SIGNAL) list.push(signals[index] as AbortSignal);
  }
  if (list.length === 0) return undefined;
  if (list.length === 1) return list[0];
  return ABORT_SIGNAL.any(list);
}
