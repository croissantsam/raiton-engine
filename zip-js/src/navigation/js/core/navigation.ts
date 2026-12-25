import { windowState } from '../../../shared/window-state';
import {
  blockedResult,
  navigationBaseURL,
  navigationBlocked,
  opaqueOriginDocument,
} from './precommit';
import { RECORDS, S } from './state';
import { NavigationActivation } from './entry';
import type { NavigationHistoryEntry } from './entry';
import {
  address,
  copyState,
  fragmentOf,
  isUnserializableState,
  resolveTarget,
  sameDocumentURL,
} from './url';
import {
  abortError,
  abortOngoing,
  dispatchCurrentEntryChange,
  initialAboutBlankDocument,
  neverResult,
  pendingResult,
  rejectedResult,
} from './history';
import { navigateFrameElement } from './environment';
import { prepareScroll, prepareTransition } from './transitions';
import { traverseNavigation } from './navigation-traverse';
import { finishDeferred, finishIntercept, startFinish } from './navigation-finish';
import { createNavigateEvent, dispatchNavigate, moveNavigation } from './navigation-move';
import { handlerProperty } from './navigate-event';
import type { NavigateEvent } from './navigate-event';
import type {
  FinishPre,
  NavActiveIntercept,
  NavigateEventFields,
  NavigateOptions,
  NavigationRecord,
  UpdateCurrentEntryOptions,
} from './types';

export class Navigation extends EventTarget {
  constructor() {
    super();
  }
  get currentEntry() {
    if (opaqueOriginDocument()) return null;
    return S.entries[S.current] || null;
  }
  get activation() {
    if (!S.activationInitialized) {
      S.activationInitialized = true;
      var frameElement = globalThis.frameElement;
      if (frameElement === undefined || frameElement === null) {
        S.activationState = new NavigationActivation(S.entries[S.current] || null, null, 'push');
      } else if (windowState(globalThis)['initialJavascriptUrl'] === true) {
        S.activationState = new NavigationActivation(S.entries[S.current] || null, null, 'replace');
      }
    }
    return S.activationState;
  }
  entries() {
    if (opaqueOriginDocument()) return [];
    return S.entries.slice();
  }
  get canGoBack() {
    return !opaqueOriginDocument() && S.current > 0;
  }
  get canGoForward() {
    return !opaqueOriginDocument() && S.current < S.entries.length - 1;
  }
  get transition() {
    return S.transitionState;
  }
  updateCurrentEntry(options: UpdateCurrentEntryOptions) {
    if (options === null || typeof options !== 'object' || !('state' in options)) {
      throw new TypeError("Failed to execute 'updateCurrentEntry': state is required");
    }
    var doc = globalThis.document;
    var frameElement = globalThis.frameElement;
    var frameDetached =
      frameElement !== undefined &&
      frameElement !== null &&
      typeof frameElement === 'object' &&
      frameElement.isConnected === false;
    var originText = typeof globalThis.origin === 'string' ? globalThis.origin : '';
    var locationOrigin =
      globalThis.location && typeof globalThis.location.origin === 'string'
        ? globalThis.location.origin
        : '';
    if (
      windowState(globalThis)['frameActive'] === false ||
      frameDetached ||
      windowState(globalThis)['opaqueOrigin'] === true ||
      opaqueOriginDocument() ||
      originText === 'null' ||
      locationOrigin === 'null' ||
      (doc && typeof doc.URL === 'string' && doc.URL === 'about:blank')
    ) {
      throw new DOMException(
        'The document cannot update its navigation entry',
        'InvalidStateError',
      );
    }
    var state = options.state;
    if (isUnserializableState(state)) {
      throw new DOMException('The state could not be cloned', 'DataCloneError');
    }
    var cloned = state;
    if (typeof structuredClone === 'function') {
      try {
        cloned = structuredClone(state);
      } catch (error) {
        throw new DOMException('The state could not be cloned', 'DataCloneError');
      }
    }
    var entry = S.entries[S.current]!;
    var before = entry;
    RECORDS.get(entry)!.state = cloned;
    dispatchCurrentEntryChange(this, null, before);
  }

  navigate(url: unknown, options?: NavigateOptions) {
    var init = options && typeof options === 'object' ? options : {};
    if (opaqueOriginDocument()) {
      abortOngoing();
      return neverResult();
    }
    var resolved = resolveTarget(url, navigationBaseURL());
    if (resolved === null) {
      return rejectedResult(
        new DOMException("Failed to execute 'navigate': Invalid URL", 'SyntaxError'),
      );
    }
    if (
      resolved.url.protocol === 'file:' &&
      String(address()).slice(0, 5).toLowerCase() !== 'file:'
    ) {
      return rejectedResult(abortError('The navigation to the file URL was blocked'));
    }
    if (initialAboutBlankDocument()) {
      if (init.history === 'push') {
        return rejectedResult(
          new DOMException(
            'Cannot push a navigation on the initial about:blank document',
            'NotSupportedError',
          ),
        );
      }
      abortOngoing();
      var here = address();
      var rawTarget = String(url);
      var fragmentOnly = rawTarget.length > 0 && rawTarget.charAt(0) === '#';
      var sameDoc =
        fragmentOnly ||
        (sameDocumentURL(resolved.href, here) &&
          !(resolved.href === here && fragmentOf(here) === ''));
      if (!sameDoc) {
        var blankFrame = globalThis.frameElement;
        if (blankFrame !== undefined && blankFrame !== null && typeof blankFrame === 'object') {
          navigateFrameElement(blankFrame, resolved.href, { mode: 'replace' });
        }
      }
      return neverResult();
    }
    return this.__move('push', resolved.href, init);
  }
  back(options?: NavigateOptions) {
    var init = options && typeof options === 'object' ? options : {};
    if (opaqueOriginDocument()) {
      return rejectedResult(new DOMException('Cannot go back', 'InvalidStateError'));
    }
    if (S.current === 0) {
      return rejectedResult(new DOMException('Cannot go back', 'InvalidStateError'));
    }
    return this.__traverse(S.current - 1, init);
  }
  reload(options?: unknown) {
    var init: { state?: unknown; userInitiated?: unknown; info?: unknown } =
      options && typeof options === 'object'
        ? (options as { state?: unknown; userInitiated?: unknown; info?: unknown })
        : {};
    if (opaqueOriginDocument()) {
      abortOngoing();
      return neverResult();
    }
    var hasState = 'state' in init && init.state !== undefined;
    var suppliedState;
    if (hasState) {
      if (isUnserializableState(init.state)) {
        return rejectedResult(new DOMException('The state could not be cloned', 'DataCloneError'));
      }
      try {
        suppliedState =
          typeof structuredClone === 'function'
            ? structuredClone(init.state)
            : copyState(init.state);
      } catch (error) {
        return rejectedResult(new DOMException('The state could not be cloned', 'DataCloneError'));
      }
    } else if (isUnserializableState(init.state)) {
      return rejectedResult(new DOMException('The state could not be cloned', 'DataCloneError'));
    }
    if (navigationBlocked()) return blockedResult();
    if (initialAboutBlankDocument()) {
      abortOngoing();
      return neverResult();
    }
    abortOngoing();
    var generation = ++S.navigationGeneration;
    var entry = S.entries[S.current]!;
    var record = RECORDS.get(entry)!;
    var here = address();
    var destinationRecord = {
      url: here,
      key: '',
      id: '',
      index: -1,
      state: hasState ? copyState(suppliedState) : copyState(record.state),
      sameDocument: false,
      detached: false,
    };
    var event = this.__navigateEvent('reload', destinationRecord, {
      canIntercept: true,
      cancelable: true,
      userInitiated: init.userInitiated === true,
      hashChange: false,
      info: init.info,
      fresh: true,
    });
    event.__fromAPI = true;
    event.__fromEntry = entry;
    var outcome = this.__dispatchNavigate(event);
    if (outcome.canceled) {
      return rejectedResult(outcome.error);
    }
    if (generation !== S.navigationGeneration) {
      return rejectedResult(abortError('The navigation was aborted'));
    }
    var intercepted = event.__intercepted === true;
    if (intercepted) prepareTransition(event);
    var self = this;
    if (event.__hasPrecommit === true) {
      return this.__finishDeferred(event, function () {
        if (intercepted) dispatchCurrentEntryChange(self, 'reload', entry);
        prepareScroll(event, here, undefined, intercepted);
        return entry;
      });
    }
    if (intercepted) {
      if (hasState) record.state = copyState(suppliedState);
      dispatchCurrentEntryChange(this, 'reload', entry);
    }
    var frameElement = globalThis.frameElement;
    var inFrame =
      frameElement !== undefined && frameElement !== null && typeof frameElement === 'object';
    if (
      !intercepted &&
      inFrame &&
      navigateFrameElement(frameElement, here, {
        mode: 'reload',
        hasState: hasState,
        state: hasState ? copyState(suppliedState) : undefined,
      })
    ) {
      return pendingResult(event);
    }
    prepareScroll(event, here, undefined, intercepted);
    return this.__finishIntercept(event, entry);
  }
  forward(options?: NavigateOptions) {
    var init = options && typeof options === 'object' ? options : {};
    if (opaqueOriginDocument()) {
      return rejectedResult(new DOMException('Cannot go forward', 'InvalidStateError'));
    }
    if (S.current >= S.entries.length - 1) {
      return rejectedResult(new DOMException('Cannot go forward', 'InvalidStateError'));
    }
    return this.__traverse(S.current + 1, init);
  }

  traverseTo(key: unknown, options?: NavigateOptions) {
    var init = options && typeof options === 'object' ? options : {};
    if (opaqueOriginDocument()) {
      return rejectedResult(new DOMException('No entry with that key', 'InvalidStateError'));
    }
    for (var index = 0; index < S.entries.length; index++) {
      if (RECORDS.get(S.entries[index]!)!.key === String(key)) {
        return this.__traverse(index, init);
      }
    }
    return rejectedResult(new DOMException('No entry with that key', 'InvalidStateError'));
  }
  __traverse(index: number, init: NavigateOptions) {
    return traverseNavigation(this, index, init);
  }
  __startFinish(
    event: NavigateEvent,
    entry: NavigationHistoryEntry,
    record: NavActiveIntercept,
    resolveFinished: (value: unknown) => void,
    rejectFinished: (error: unknown) => void,
  ) {
    return startFinish(this, event, entry, record, resolveFinished, rejectFinished);
  }
  __finishIntercept(event: NavigateEvent, entry: NavigationHistoryEntry, pre?: FinishPre) {
    return finishIntercept(this, event, entry, pre);
  }
  __finishDeferred(event: NavigateEvent, commit: () => unknown, pre?: FinishPre) {
    return finishDeferred(this, event, commit, pre);
  }
  __move(type: string, url: string, init: NavigateOptions) {
    return moveNavigation(this, type, url, init);
  }
  __navigateEvent(navigationType: string, record: NavigationRecord, fields: NavigateEventFields) {
    return createNavigateEvent(this, navigationType, record, fields);
  }
  __dispatchNavigate(event: NavigateEvent): { canceled: boolean; error?: unknown } {
    return dispatchNavigate(this, event);
  }
}

handlerProperty(Navigation.prototype, 'navigate');
handlerProperty(Navigation.prototype, 'navigatesuccess');
handlerProperty(Navigation.prototype, 'navigateerror');
handlerProperty(Navigation.prototype, 'currententrychange');
Object.defineProperty(Navigation.prototype, Symbol.toStringTag, {
  value: 'Navigation',
  configurable: true,
});
