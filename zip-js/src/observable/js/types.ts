import type { Observable } from './observable';
import type { Subscriber } from './subscriber';

export interface ObserverHandlers {
  next: ((value: unknown) => void) | null;
  error: ((thrown: unknown) => void) | null;
  complete: (() => void) | null;
}
export interface InternalObserver {
  next(value: unknown): void;
  error(thrown: unknown): void;
  complete(): void;
}
export interface SubscriberState {
  observers: InternalObserver[];
  teardowns: (() => void)[];
  controller: AbortController;
  active: boolean;
}
export interface ObservableState {
  initializer: (subscriber: Subscriber) => void;
  weak: Subscriber | null;
}
export interface ObservableConstructor {
  new (callback: (subscriber: Subscriber) => void): Observable;
}
export interface ObservableStatic {
  from(value: unknown): Observable;
}
export interface AbortAdd {
  (signal: AbortSignal, algorithm: () => void): (() => void) | null;
}
export interface OptionsRecord {
  signal?: unknown;
}
export interface IteratorLike {
  next(): unknown;
  return?(value?: unknown): unknown;
}

export type WhenFunction = (this: unknown, type: string, options?: unknown) => unknown;
export type WhenOwner = { when?: WhenFunction };
