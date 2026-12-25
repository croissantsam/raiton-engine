// Installs `Observable`, `Subscriber` and `EventTarget.when` in the realm.
//
// The caller runs this after `events` and `abort`, because the source reads
// `globalThis.EventTarget` and `globalThis.AbortSignal`.

import { host as zipHost } from 'zip:host';
import type { WhenFunction, WhenOwner } from './types';
import { ABORT_SIGNAL, EVENT_TARGET, isObject } from './runtime';
import { Observable } from './observable';
import { Subscriber } from './subscriber';
import { catchErrors, drop, filter, finallyOperator, map, take, takeUntil } from './operators';
import { flatMap, inspect, switchMap } from './higher-order';
import { every, find, first, forEach, last, reduce, some, toArray } from './promise-methods';

export function install(): void {
  const flag = zipHost as unknown as { __zipObservableInstalled?: boolean };
  if (flag.__zipObservableInstalled === true) {
    return;
  }
  flag.__zipObservableInstalled = true;

  if (typeof EVENT_TARGET !== 'function' || typeof ABORT_SIGNAL !== 'function') {
    return;
  }

  Observable.prototype.map = function (
    this: Observable,
    mapper: (value: unknown, index: number) => unknown,
  ): Observable {
    return map(this, mapper);
  };
  Observable.prototype.filter = function (
    this: Observable,
    predicate: (value: unknown, index: number) => boolean,
  ): Observable {
    return filter(this, predicate);
  };
  Observable.prototype.take = function (this: Observable, amount: unknown): Observable {
    return take(this, amount);
  };
  Observable.prototype.drop = function (this: Observable, amount: unknown): Observable {
    return drop(this, amount);
  };
  Observable.prototype.takeUntil = function (this: Observable, value: unknown): Observable {
    return takeUntil(this, value);
  };
  Observable.prototype.catch = function (
    this: Observable,
    callback: (thrown: unknown) => unknown,
  ): Observable {
    return catchErrors(this, callback);
  };
  Observable.prototype.finally = function (this: Observable, callback: () => void): Observable {
    return finallyOperator(this, callback);
  };
  Observable.prototype.toArray = toArray;
  Observable.prototype.forEach = forEach;
  Observable.prototype.every = every;
  Observable.prototype.some = some;
  Observable.prototype.find = find;
  Observable.prototype.first = first;
  Observable.prototype.last = last;
  Observable.prototype.reduce = reduce;
  Observable.prototype.flatMap = function (
    this: Observable,
    mapper: (value: unknown, index: number) => unknown,
  ): Observable {
    return flatMap(this, mapper);
  };
  Observable.prototype.switchMap = function (
    this: Observable,
    mapper: (value: unknown, index: number) => unknown,
  ): Observable {
    return switchMap(this, mapper);
  };
  Observable.prototype.inspect = function (this: Observable, inspector: unknown): Observable {
    return inspect(this, inspector);
  };

  // --- EventTarget.when ------------------------------------------------

  if (typeof (EVENT_TARGET.prototype as unknown as WhenOwner).when !== 'function') {
    (EVENT_TARGET.prototype as unknown as WhenOwner).when = function (type, options) {
      var target = this as unknown as {
        Observable?: unknown;
        addEventListener: (
          type: string,
          listener: (event: unknown) => void,
          options?: unknown,
        ) => void;
        removeEventListener: (
          type: string,
          listener: (event: unknown) => void,
          options?: unknown,
        ) => void;
      };
      // The result belongs to the realm of the receiver, so a Window receiver of
      // another realm builds it with that realm's class.
      type ObservableConstructor = new (
        init: (subscriber: {
          signal: { aborted: boolean };
          next: (event: unknown) => void;
          addTeardown: (fn: () => void) => void;
        }) => void,
      ) => unknown;
      var Class =
        isObject(target) && typeof target.Observable === 'function'
          ? (target.Observable as unknown as ObservableConstructor)
          : (Observable as unknown as ObservableConstructor);
      return new Class(function (subscriber: {
        signal: { aborted: boolean };
        next: (event: unknown) => void;
        addTeardown: (fn: () => void) => void;
      }) {
        if (subscriber.signal.aborted) return;
        var capture = isObject(options) && (options as { capture?: boolean }).capture === true;
        var passive = isObject(options) && (options as { passive?: boolean }).passive === true;
        var listener = function (event: unknown) {
          subscriber.next(event);
        };
        target.addEventListener(type, listener, { capture: capture, passive: passive });
        subscriber.addTeardown(function () {
          target.removeEventListener(type, listener, { capture: capture });
        });
      });
    };
  }
  // The window is an event target, so it answers `when` too. The window of
  // this realm does not inherit the EventTarget prototype yet, so the method
  // forwards to the one of the receiver's prototype.
  if (typeof (globalThis as unknown as WhenOwner).when !== 'function') {
    (globalThis as unknown as WhenOwner).when = function (type, options) {
      return (
        EVENT_TARGET.prototype as unknown as {
          when: WhenFunction & { call: (thisArg: unknown, ...args: unknown[]) => unknown };
        }
      ).when.call(globalThis, type, options);
    };
  }

  Object.defineProperty(Subscriber, 'prototype', { writable: false, configurable: false });
  Object.defineProperty(Observable, 'prototype', { writable: false, configurable: false });
  Object.defineProperty(Subscriber.prototype, 'constructor', {
    value: Subscriber,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(Observable.prototype, 'constructor', {
    value: Observable,
    writable: true,
    configurable: true,
  });

  (globalThis as unknown as { Observable: unknown }).Observable = Observable;
  (globalThis as unknown as { Subscriber: unknown }).Subscriber = Subscriber;
}
