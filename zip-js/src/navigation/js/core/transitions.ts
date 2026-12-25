import { windowState } from '../../../shared/window-state';
import { host as zipHost } from 'zip:host';
import { S } from './state';
import { applyScrollForURL } from './scroll';
import type { NavigateEvent } from './navigate-event';
import type { NavigationDestination, NavigationHistoryEntry } from './entry';

export function scrollModeOf(event: NavigateEvent) {
  return event.__scrollMode === 'manual' || event.__scrollMode === 'after-transition'
    ? event.__scrollMode
    : 'auto';
}

export function prepareScroll(
  event: NavigateEvent,
  url: unknown,
  restoreY: unknown,
  intercepted: boolean,
) {
  event.__scrollRestore = restoreY;
  event.__scrollGeneration = S.scrollGeneration;
  var mode = scrollModeOf(event);
  if (intercepted && (mode === 'manual' || mode === 'after-transition')) {
    return;
  }
  applyScrollForURL(url, restoreY);
}

export class NavigationTransition {
  declare __from: NavigationHistoryEntry | null;
  declare __to: NavigationDestination | null;
  declare __navigationType: string | null;
  declare __finished: Promise<unknown>;
  declare __committed: Promise<unknown>;
  constructor(
    from: NavigationHistoryEntry | null,
    to: NavigationDestination | null,
    navigationType: string | null,
    finished: Promise<unknown>,
    committed: Promise<unknown>,
  ) {
    this.__from = from;
    this.__to = to;
    this.__navigationType = navigationType;
    this.__finished = finished;
    this.__committed = committed;
  }
  get from() {
    return this.__from;
  }
  get to() {
    return this.__to;
  }
  get navigationType() {
    return this.__navigationType;
  }
  get finished() {
    return this.__finished;
  }
  get committed() {
    return this.__committed;
  }
}

Object.defineProperty(NavigationTransition.prototype, Symbol.toStringTag, {
  value: 'NavigationTransition',
  configurable: true,
});

export function prepareTransition(event: NavigateEvent) {
  if (event.__intercepted !== true) return null;
  if ((event as unknown as { __transition?: unknown }).__transition !== undefined)
    return (event as unknown as { __transition: NavigationTransition }).__transition;
  var resolveFinished: ((value: unknown) => void) | undefined;
  var rejectFinished: ((error: unknown) => void) | undefined;
  var finished = new Promise(function (resolve, reject) {
    resolveFinished = resolve;
    rejectFinished = reject;
  });
  finished.catch(function () {});
  var resolveCommitted: ((value: unknown) => void) | undefined;
  var rejectCommitted: ((error: unknown) => void) | undefined;
  var committed = new Promise(function (resolve, reject) {
    resolveCommitted = resolve;
    rejectCommitted = reject;
  });
  committed.catch(function () {});
  var transition = new NavigationTransition(
    (event.__fromEntry as NavigationHistoryEntry | null) || null,
    event.__destination,
    event.__navigationType,
    finished,
    committed,
  );
  (event as unknown as { __transition: NavigationTransition }).__transition = transition;
  (event as unknown as { __transitionResolve: unknown }).__transitionResolve = resolveFinished;
  (event as unknown as { __transitionReject: unknown }).__transitionReject = rejectFinished;
  (event as unknown as { __transitionResolveCommitted: unknown }).__transitionResolveCommitted =
    resolveCommitted;
  (event as unknown as { __transitionRejectCommitted: unknown }).__transitionRejectCommitted =
    rejectCommitted;
  S.transitionState = transition;
  return transition;
}

export function resolveTransitionCommitted(event: unknown, entry: unknown) {
  if (
    event !== null &&
    event !== undefined &&
    typeof (event as { __transitionResolveCommitted?: unknown }).__transitionResolveCommitted ===
      'function'
  ) {
    (
      event as { __transitionResolveCommitted: (value: unknown) => void }
    ).__transitionResolveCommitted(entry);
  }
}

export function rejectTransitionCommitted(event: unknown, error: unknown) {
  if (
    event !== null &&
    event !== undefined &&
    typeof (event as { __transitionRejectCommitted?: unknown }).__transitionRejectCommitted ===
      'function'
  ) {
    (
      event as { __transitionRejectCommitted: (value: unknown) => void }
    ).__transitionRejectCommitted(error);
  }
}

export function clearTransition(event: NavigateEvent) {
  if (
    (event as unknown as { __transition?: unknown }).__transition !== undefined &&
    S.transitionState === (event as unknown as { __transition?: unknown }).__transition
  ) {
    S.transitionState = null;
  }
}

export function focusGenerationNow() {
  if (typeof zipHost.__zipFocusGeneration === 'function') {
    return Number(zipHost.__zipFocusGeneration()) || 0;
  }
  return 0;
}

export function resetFocusForEvent(event: NavigateEvent) {
  if (event.__intercepted !== true || event.__focusReset === 'manual') {
    return;
  }
  if (event.__focusGeneration !== focusGenerationNow()) {
    return;
  }
  var document_ = globalThis.document;
  if (document_ === null || document_ === undefined) return;
  var active = null;
  try {
    active = document_.activeElement;
  } catch (error) {}
  if (active === null || active === undefined || active === document_.body) {
    return;
  }
  if (typeof windowState(globalThis)['setFocus'] === 'function') {
    try {
      (windowState(globalThis)['setFocus'] as (...args: unknown[]) => unknown)(active, false);
    } catch (error) {}
  }
}
