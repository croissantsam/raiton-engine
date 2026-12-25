import { windowState } from '../../../shared/window-state';
import {
  address,
  copyState,
  fragmentOf,
  isUnserializableState,
  navigateErrorEvent,
  sameDocumentURL,
  sameOrigin,
  trustEvent,
  uuid,
} from './url';
import {
  abortError,
  abortOngoing,
  dispatchCurrentEntryChange,
  disposeEntries,
  reindex,
  rejectedResult,
  truncateEntries,
} from './history';
import {
  applyPrecommitHandlers,
  blockedResult,
  detachedNavigationWindow,
  navigationBlocked,
} from './precommit';
import { RECORDS, S } from './state';
import { NavigationDestination, createEntry } from './entry';
import type { NavigationHistoryEntry } from './entry';
import { focusGenerationNow, prepareScroll, prepareTransition } from './transitions';
import { navigateFrameElement, syncHistoryEntry } from './environment';
import { commitLocation, currentScrollY } from './scroll';
import { NavigateEvent } from './navigate-event';
import type { Navigation } from './navigation';
import type { NavigateEventFields, NavigateOptions, NavigationRecord } from './types';

export function moveNavigation(self: Navigation, type: string, url: string, init: NavigateOptions) {
  if (isUnserializableState(init.state)) {
    return rejectedResult(new DOMException('The state could not be cloned', 'DataCloneError'));
  }
  if (navigationBlocked()) return blockedResult();
  abortOngoing();
  var generation = ++S.navigationGeneration;
  var before = S.entries[S.current]!;
  var beforeRecord = RECORDS.get(before)!;
  var here = address();
  var sameDocument = sameDocumentURL(url, here) && !(url === here && fragmentOf(here) === '');
  var mode = init.history === 'replace' || init.history === 'push' ? init.history : 'auto';
  if (mode === 'auto') {
    mode =
      url === beforeRecord.url ||
      (sameDocument && windowState(globalThis)['documentLoaded'] !== true)
        ? 'replace'
        : 'push';
  }
  var history = mode === 'replace' ? 'replace' : 'push';
  var navigationType = history;
  var key = history === 'replace' ? beforeRecord.key : uuid();
  var id = uuid();
  var index = history === 'replace' ? S.current : S.current + 1;
  var provisional = createEntry(url, key, id, init.state, sameDocument);
  if (navigationBlocked()) return blockedResult();
  var provisionalRecord = RECORDS.get(provisional)!;
  provisionalRecord.index = index;
  var destinationRecord = {
    url: url,
    key: '',
    id: '',
    index: -1,
    state: copyState(init.state),
    sameDocument: sameDocument,
    detached: false,
  };
  var event = self.__navigateEvent(navigationType, destinationRecord, {
    canIntercept: sameDocument || sameOrigin(url, here),
    cancelable: true,
    userInitiated: init.userInitiated === true,
    hashChange: sameDocument && fragmentOf(url) !== fragmentOf(here),
    info: init.info,
    sourceElement: init.sourceElement,
    downloadRequest: init.downloadRequest,
    formData: init.formData,
    fresh: true,
  });
  event.__fromAPI = true;
  event.__fromEntry = before;
  var outcome = self.__dispatchNavigate(event);
  if (outcome.canceled) {
    return rejectedResult(outcome.error);
  }
  if (detachedNavigationWindow()) {
    var detachedError = abortError('The navigation was aborted');
    if (
      event.__zipController !== null &&
      event.__zipController !== undefined &&
      event.__zipController.signal.aborted !== true
    ) {
      try {
        event.__zipController.abort(detachedError);
      } catch (ignored) {}
    }
    self.dispatchEvent(navigateErrorEvent(detachedError, event.__zipAddress));
    return rejectedResult(detachedError);
  }
  if (generation !== S.navigationGeneration) {
    return rejectedResult(abortError('The navigation was aborted'));
  }
  var intercepted = event.__intercepted === true;
  if (intercepted) prepareTransition(event);
  var commitMove = function () {
    var finalURL = event.__destination.__record.url;
    var finalType =
      event.__redirectHistory === 'push' || event.__redirectHistory === 'replace'
        ? event.__redirectHistory
        : history;
    var finalState = event.__fromAPI === true ? event.__destination.__record.state : init.state;
    var finalKey =
      finalType === history ? key : finalType === 'replace' ? beforeRecord.key : uuid();
    var finalId = finalType === history ? id : uuid();
    if (!sameDocument) {
      var frameElement = globalThis.frameElement;
      var inFrame =
        frameElement !== undefined && frameElement !== null && typeof frameElement === 'object';
      if (
        !intercepted &&
        inFrame &&
        navigateFrameElement(frameElement, finalURL, {
          mode: finalType,
          state: finalState,
        })
      ) {
        return provisional;
      }
      beforeRecord.scrollY = currentScrollY();
      var crossEntry = createEntry(finalURL, finalKey, finalId, finalState, intercepted);
      var crossRemoved: NavigationHistoryEntry[] = [];
      if (finalType === 'replace') {
        beforeRecord.index = -1;
        S.entries[S.current] = crossEntry;
        crossRemoved.push(before);
      } else {
        crossRemoved = truncateEntries(S.current + 1);
        S.entries.push(crossEntry);
        S.current = S.entries.length - 1;
      }
      reindex();
      commitLocation(finalURL);
      syncHistoryEntry(finalURL, finalState, finalType);
      if (intercepted) {
        dispatchCurrentEntryChange(self, finalType, before);
        disposeEntries(crossRemoved);
      }
      prepareScroll(event, finalURL, undefined, intercepted);
      return S.entries[S.current]!;
    }
    beforeRecord.scrollY = currentScrollY();
    var entry = createEntry(finalURL, finalKey, finalId, finalState, true);
    var removed: NavigationHistoryEntry[] = [];
    if (finalType === 'replace') {
      beforeRecord.index = -1;
      S.entries[S.current] = entry;
      removed.push(before);
    } else {
      removed = truncateEntries(S.current + 1);
      S.entries.push(entry);
      S.current = S.entries.length - 1;
    }
    reindex();
    commitLocation(finalURL);
    syncHistoryEntry(finalURL, finalState, finalType);
    prepareScroll(event, finalURL, undefined, intercepted);
    dispatchCurrentEntryChange(self, finalType, before);
    disposeEntries(removed);
    return S.entries[S.current]!;
  };
  if (event.__hasPrecommit === true) {
    return self.__finishDeferred(event, commitMove);
  }
  var entry = commitMove();
  return self.__finishIntercept(event, entry);
}

export function createNavigateEvent(
  self: Navigation,
  navigationType: string,
  record: NavigationRecord,
  fields: NavigateEventFields,
) {
  var controller = typeof AbortController === 'function' ? new AbortController() : null;
  var destination = new NavigationDestination(record);
  var event = new NavigateEvent('navigate', {
    cancelable: fields.cancelable,
    navigationType: navigationType,
    destination: destination,
    canIntercept: fields.canIntercept,
    userInitiated: fields.userInitiated,
    hashChange: fields.hashChange,
    signal: controller === null ? undefined : controller.signal,
    info: fields.info,
    sourceElement: fields.sourceElement,
    downloadRequest: fields.downloadRequest,
    formData: fields.formData,
  });
  event.__trusted = true;
  event.__focusGeneration = focusGenerationNow();
  trustEvent(event);
  Object.defineProperty(event, '__zipController', { value: controller, configurable: true });
  Object.defineProperty(event, '__zipWindow', { value: globalThis, configurable: true });
  Object.defineProperty(event, '__zipAddress', { value: address(), configurable: true });
  return event;
}

export function dispatchNavigate(
  self: Navigation,
  event: NavigateEvent,
): { canceled: boolean; error?: unknown } {
  var controller = event.__zipController;
  S.currentNavigateEvent = event;
  try {
    self.dispatchEvent(event);
  } finally {
    S.currentNavigateEvent = null;
  }
  event.__dispatchComplete = true;
  if (event.defaultPrevented) {
    if (controller !== null) {
      controller!.abort();
    }
    var reason = abortError('The navigation was aborted');
    var addressText = event.__zipAddress;
    void Promise.resolve().then(function () {
      self.dispatchEvent(navigateErrorEvent(reason, addressText));
    });
    return { canceled: true, error: reason };
  }
  applyPrecommitHandlers(event);
  return { canceled: false };
}
