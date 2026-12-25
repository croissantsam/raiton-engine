import { windowState } from '../../../shared/window-state';
import { host as zipHost } from 'zip:host';
import { RECORDS, S } from './state';
import { address, navigateErrorEvent, trustEvent, uuid } from './url';
import { clearTransition, rejectTransitionCommitted } from './transitions';
import { NavigationCurrentEntryChangeEvent, createEntry } from './entry';
import type { NavigationHistoryEntry } from './entry';
import type { Navigation } from './navigation';
import type { NavigateEvent } from './navigate-event';

export function fireDispose(entry: NavigationHistoryEntry) {
  try {
    entry.dispatchEvent(new Event('dispose'));
  } catch (error) {}
}

export function truncateEntries(length: number) {
  var removed: NavigationHistoryEntry[] = [];
  for (var index = length; index < S.entries.length; index++) {
    var entry = S.entries[index]!;
    var record = RECORDS.get(entry);
    if (record !== undefined) record.index = -1;
    removed.push(entry);
  }
  S.entries.length = length;
  return removed;
}

export function disposeEntries(list: NavigationHistoryEntry[]) {
  for (var index = 0; index < list.length; index++) {
    fireDispose(list[index]!);
  }
}

export function fireBeforeUnload() {
  try {
    windowState(globalThis)['beforeUnloadFired'] = true;
    var event = new Event('beforeunload', { cancelable: true });
    (event as unknown as { returnValue: string }).returnValue = '';
    globalThis.dispatchEvent(event);
  } catch (error) {}
}

export function abortOngoing() {
  if (
    S.currentNavigateEvent !== null &&
    S.currentNavigateEvent !== undefined &&
    S.currentNavigateEvent!.__finished !== true
  ) {
    try {
      if (S.currentNavigateEvent!.cancelable === true) {
        S.currentNavigateEvent!.preventDefault();
      }
      if (S.currentNavigateEvent!.defaultPrevented !== true) {
        Object.defineProperty(S.currentNavigateEvent!, 'defaultPrevented', {
          value: true,
          configurable: true,
        });
      }
    } catch (ignored) {}
    var activeController = S.currentNavigateEvent!.__zipController;
    if (
      activeController !== null &&
      activeController !== undefined &&
      activeController.signal.aborted !== true
    ) {
      try {
        activeController.abort(abortError('The navigation was aborted'));
      } catch (ignored) {}
    }
  }
  var guard = 0;
  while (S.activeIntercept !== null && !S.activeIntercept!.done && guard++ < 1000) {
    var record = S.activeIntercept!;
    S.activeIntercept = null;
    record.done = true;
    var event = record.event;
    var addressText = address();
    if (event !== null && event !== undefined) {
      event.__finished = true;
      event.__precommitOpen = false;
      if (event.__zipAddress !== undefined) addressText = event.__zipAddress;
      clearTransition(event);
    }
    var error = abortError('The navigation was aborted');
    if (
      event !== null &&
      event !== undefined &&
      event.__zipController !== null &&
      event.__zipController !== undefined
    ) {
      try {
        event.__zipController.abort(error);
      } catch (ignored) {}
    }
    if (typeof record.rejectCommitted === 'function') {
      try {
        record.rejectCommitted(error);
      } catch (ignored) {}
    }
    if (event !== null && event !== undefined) {
      try {
        S.instance.dispatchEvent(navigateErrorEvent(error, addressText));
      } catch (ignored) {}
    }
    if (typeof record.reject === 'function') {
      try {
        record.reject(error);
      } catch (ignored) {}
    }
    if (event !== null && event !== undefined) {
      try {
        rejectTransitionCommitted(event, error);
      } catch (ignored) {}
    }
    if (event !== null && event !== undefined && typeof event.__transitionReject === 'function') {
      try {
        event.__transitionReject(error);
      } catch (ignored) {}
    }
  }
}

export function abortActiveIntercept() {
  abortOngoing();
}

export function reindex() {
  for (var index = 0; index < S.entries.length; index++) {
    var record = RECORDS.get(S.entries[index]!)!;
    record.index = index;
  }
  if (!S.enforcingHistoryLimit && S.entries.length > 50) {
    S.enforcingHistoryLimit = true;
    var removed: NavigationHistoryEntry[] = [];
    try {
      while (S.entries.length > 50) {
        var oldest = S.entries.shift()!;
        S.current = S.current > 0 ? S.current - 1 : 0;
        var oldestRecord = RECORDS.get(oldest);
        if (oldestRecord !== undefined) oldestRecord.index = -1;
        removed.push(oldest);
      }
      for (var at = 0; at < S.entries.length; at++) {
        RECORDS.get(S.entries[at]!)!.index = at;
      }
    } finally {
      S.enforcingHistoryLimit = false;
    }
    disposeEntries(removed);
  }
}

export function seed() {
  var length = 1;
  if (typeof zipHost.__zipHistoryLength === 'function') {
    length = Number(zipHost.__zipHistoryLength());
    if (!(length >= 1)) {
      length = 1;
    }
  }
  var here = address();
  for (var slot = 0; slot < length; slot++) {
    S.entries.push(createEntry(here, uuid(), uuid(), undefined, true));
  }
  S.current = S.entries.length - 1;
  reindex();
}

export function abortError(message: string) {
  return new DOMException(message, 'AbortError');
}

export function dispatchCurrentEntryChange(
  navigation: Navigation,
  type: string | null,
  from: unknown,
) {
  var event = trustEvent(
    new NavigationCurrentEntryChangeEvent('currententrychange', {
      navigationType: type,
      from: from,
    }),
  );
  navigation.dispatchEvent(event);
}

export function pendingResult(event: NavigateEvent): unknown {
  var resolveCommitted: ((value: unknown) => void) | undefined;
  var rejectCommitted: ((error: unknown) => void) | undefined;
  var resolveFinished: ((value: unknown) => void) | undefined;
  var rejectFinished: ((error: unknown) => void) | undefined;
  var committed = new Promise(function (resolve, reject) {
    resolveCommitted = resolve;
    rejectCommitted = reject;
  });
  var finished = new Promise(function (resolve, reject) {
    resolveFinished = resolve;
    rejectFinished = reject;
  });
  committed.catch(function () {});
  finished.catch(function () {});
  var record = {
    event: event,
    resolve: resolveFinished,
    reject: rejectFinished,
    rejectCommitted: rejectCommitted,
    done: false,
  };
  S.activeIntercept = record;
  return { committed: committed, finished: finished };
}

export function isCrossDocumentNonIntercept(event: NavigateEvent): boolean {
  return (
    event.__intercepted !== true &&
    event.__destination !== undefined &&
    event.__destination !== null &&
    event.__destination.sameDocument === false
  );
}

export function neverResult() {
  var never = function () {};
  return { committed: new Promise(never), finished: new Promise(never) };
}

export function initialAboutBlankDocument() {
  return windowState(globalThis)['initialAboutBlank'] === true;
}

export function rejectedResult(error: unknown): unknown {
  var committed = Promise.reject(error);
  var finished = Promise.reject(error);
  committed.catch(function () {});
  finished.catch(function () {});
  return { committed: committed, finished: finished };
}
