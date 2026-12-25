import { windowState } from '../../../shared/window-state';
import { host as zipHost } from 'zip:host';
import {
  address,
  copyState,
  fragmentOf,
  navigateErrorEvent,
  originOf,
  resolveTarget,
  sameDocumentURL,
  sameOrigin,
  stripHash,
  trustEvent,
  uuid,
} from './url';
import {
  abortError,
  abortOngoing,
  dispatchCurrentEntryChange,
  disposeEntries,
  reindex,
  truncateEntries,
} from './history';
import { RECORDS, S } from './state';
import { opaqueOriginDocument } from './precommit';
import { commitLocation, currentScrollY, setTargetFragment } from './scroll';
import { createEntry } from './entry';
import type { NavigationHistoryEntry } from './entry';
import { prepareScroll, prepareTransition } from './transitions';
import type { NavFlags } from './types';

export function syncHistoryEntry(url: unknown, state: unknown, type: string) {
  if (typeof zipHost.__zipHistorySync !== 'function') return;
  try {
    zipHost.__zipHistorySync(url, state === undefined ? null : state, type);
  } catch (error) {}
}

export function dispatchHashChange(oldURL: string, newURL: string) {
  if (typeof setTimeout !== 'function') return;
  setTimeout(function () {
    var EventCtor =
      typeof globalThis.HashChangeEvent === 'function'
        ? globalThis.HashChangeEvent
        : zipHost.__zipEventClass || globalThis.Event;
    if (typeof EventCtor !== 'function') return;
    var event = trustEvent(
      new (EventCtor as unknown as new (type: string, init?: EventInit) => Event)('hashchange', {
        bubbles: false,
        cancelable: false,
      }),
    );
    try {
      Object.defineProperty(event, 'oldURL', { value: oldURL, configurable: true });
      Object.defineProperty(event, 'newURL', { value: newURL, configurable: true });
    } catch (error) {}
    globalThis.dispatchEvent(event);
  }, 0);
}

export function navigateFrameElement(
  frameElement: Element | null | undefined,
  url: string,
  options: unknown,
) {
  var parentGlobal = (globalThis as unknown as { parent?: typeof globalThis }).parent;
  if (parentGlobal !== null && parentGlobal !== undefined && parentGlobal !== globalThis) {
    var parentState = windowState(parentGlobal);
    if (typeof parentState['navigateFrameElement'] === 'function') {
      (
        parentState['navigateFrameElement'] as (
          frameElement: unknown,
          url: unknown,
          options: unknown,
        ) => void
      )(frameElement, url, options);
      return true;
    }
  }
  var ownState = windowState(globalThis);
  if (typeof ownState['navigateFrameElement'] === 'function') {
    (
      ownState['navigateFrameElement'] as (
        frameElement: unknown,
        url: unknown,
        options: unknown,
      ) => void
    )(frameElement, url, options);
    return true;
  }
  return false;
}

export function navigateFromEnvironment(
  url: unknown,
  state: unknown,
  type: string,
  userInitiated: boolean,
  flags: NavFlags,
) {
  abortOngoing();
  var generation = ++S.navigationGeneration;
  flags = flags || {};
  var referrerPolicy = '';
  if (
    flags.sourceElement !== undefined &&
    flags.sourceElement !== null &&
    typeof zipHost.__zipReferrerPolicyOf === 'function'
  ) {
    try {
      referrerPolicy = zipHost.__zipReferrerPolicyOf(flags.sourceElement) as string;
    } catch (error) {}
  }
  if (
    referrerPolicy === '' &&
    globalThis.frameElement &&
    typeof zipHost.__zipReferrerPolicyOf === 'function'
  ) {
    try {
      referrerPolicy = zipHost.__zipReferrerPolicyOf(globalThis.document) as string;
    } catch (error) {}
  }
  var kind = type === 'replace' ? 'replace' : 'push';
  var here = address();
  var resolved = resolveTarget(url, here);
  var target = resolved === null ? here : resolved.href;
  var sameDocument =
    flags.crossDocument === true
      ? false
      : flags.sameDocument === true || sameDocumentURL(target, here);
  if (target === here && flags.historyAPI !== true && flags.forcePush !== true) {
    sameDocument = false;
  }
  if (
    kind === 'push' &&
    sameDocument &&
    flags.historyAPI !== true &&
    flags.forcePush !== true &&
    windowState(globalThis)['documentLoaded'] !== true
  ) {
    kind = 'replace';
  }
  if (flags.replace === true || (!userInitiated && flags.historyAPI !== true && target === here)) {
    kind = 'replace';
  }
  var suppressChange = stripHash(here) === 'about:blank' && stripHash(target) === 'about:blank';
  var hashChange =
    flags.hashChange === false ? false : sameDocument && fragmentOf(target) !== fragmentOf(here);
  var before = S.entries[S.current]!;
  var beforeRecord = RECORDS.get(before)!;
  var entryState = state;
  if (entryState === undefined && flags.carryState === true && sameDocument) {
    entryState = copyState(beforeRecord.state);
  }
  var key = kind === 'replace' ? beforeRecord.key : uuid();
  var id = uuid();
  var index = kind === 'replace' ? S.current : S.current + 1;
  var destinationRecord = {
    url: target,
    key: '',
    id: '',
    index: -1,
    state: copyState(entryState),
    sameDocument: sameDocument,
    detached: false,
  };
  var frameElement = globalThis.frameElement;
  var inFrame =
    frameElement !== undefined && frameElement !== null && typeof frameElement === 'object';
  var parentHref = null;
  if (inFrame) {
    try {
      if (
        (globalThis as unknown as { parent?: typeof globalThis }).parent &&
        (globalThis as unknown as { parent?: typeof globalThis }).parent !== globalThis &&
        globalThis.parent.location &&
        typeof globalThis.parent.location.href === 'string'
      ) {
        parentHref = globalThis.parent.location.href;
      }
    } catch (error) {}
  }
  if (inFrame && parentHref !== null && !sameDocument && !sameOrigin(target, parentHref)) {
    if (
      navigateFrameElement(frameElement, target, {
        mode: kind,
        state: entryState,
        referrerPolicy: referrerPolicy,
        referrerUrl: here,
      })
    ) {
      return true;
    }
  }
  if (opaqueOriginDocument()) {
    if (!sameDocument) {
      if (
        inFrame &&
        navigateFrameElement(frameElement, target, {
          mode: kind,
          state: entryState,
          referrerPolicy: referrerPolicy,
          referrerUrl: here,
        })
      ) {
        return true;
      }
      return false;
    }
    if (flags.noScroll !== true) {
      beforeRecord.scrollY = currentScrollY();
    }
    var quietEntry = createEntry(
      target,
      kind === 'replace' ? beforeRecord.key : uuid(),
      uuid(),
      entryState,
      true,
    );
    if (kind === 'replace') {
      beforeRecord.index = -1;
      S.entries[S.current] = quietEntry;
    } else {
      truncateEntries(S.current + 1);
      S.entries.push(quietEntry);
      S.current = S.entries.length - 1;
    }
    reindex();
    commitLocation(target);
    if (flags.skipHistorySync !== true) {
      syncHistoryEntry(target, entryState, kind);
    }
    setTargetFragment(target);
    return true;
  }
  var sourceElement = flags.sourceElement === undefined ? null : flags.sourceElement;
  if (sourceElement !== null && sourceElement !== undefined && sourceElement.ownerDocument) {
    try {
      var sourceView = sourceElement.ownerDocument.defaultView;
      if (
        sourceView &&
        (windowState(sourceView)['opaqueOrigin'] === true ||
          sourceView.origin === 'null' ||
          (sourceView.location && sourceView.location.origin === 'null'))
      ) {
        sourceElement = null;
      }
      if (
        sourceElement !== null &&
        sourceView &&
        sourceView.location &&
        typeof sourceView.location.origin === 'string' &&
        sourceView.location.origin !== originOf(here) &&
        sourceView.location.origin !== 'null'
      ) {
        sourceElement = null;
      }
      if (
        sourceElement !== null &&
        sourceView &&
        sourceView.frameElement &&
        typeof sourceView.frameElement.getAttribute === 'function' &&
        (sourceView.frameElement.getAttribute('sandbox') !== null ||
          sourceView.frameElement.getAttribute('srcdoc') !== null)
      ) {
        sourceElement = null;
      }
    } catch (error) {}
  }
  var event = S.instance.__navigateEvent(kind, destinationRecord, {
    canIntercept: sameDocument || sameOrigin(target, here),
    cancelable: true,
    userInitiated: userInitiated === true,
    hashChange: hashChange,
    info: flags.info,
    sourceElement: sourceElement,
    downloadRequest: flags.downloadRequest,
    formData: flags.formData,
    fresh: true,
  });
  event.__fromEntry = before;
  var outcome = S.instance.__dispatchNavigate(event);
  if (outcome.canceled) {
    return false;
  }
  if (generation !== S.navigationGeneration) {
    return false;
  }
  var intercepted = event.__intercepted === true;
  if (!intercepted && flags.downloadRequest !== undefined && flags.downloadRequest !== null) {
    var downloadError = abortError('The navigation was aborted');
    if (
      event.__zipController !== null &&
      event.__zipController !== undefined &&
      event.__zipController.signal.aborted !== true
    ) {
      try {
        event.__zipController.abort(downloadError);
      } catch (ignored) {}
    }
    S.instance.dispatchEvent(navigateErrorEvent(downloadError, event.__zipAddress));
    return false;
  }
  if (intercepted) prepareTransition(event);
  var self = S.instance;
  var commitEnvironment = function () {
    var finalURL = event.__destination.__record.url;
    var finalType =
      event.__redirectHistory === 'push' || event.__redirectHistory === 'replace'
        ? event.__redirectHistory
        : kind;
    var finalState = event.__fromAPI === true ? event.__destination.__record.state : entryState;
    var finalKey = finalType === kind ? key : finalType === 'replace' ? beforeRecord.key : uuid();
    var finalId = finalType === kind ? id : uuid();
    var finalSuppress = stripHash(here) === 'about:blank' && stripHash(finalURL) === 'about:blank';
    if (!sameDocument) {
      if (
        !intercepted &&
        inFrame &&
        navigateFrameElement(frameElement, finalURL, {
          mode: finalType,
          state: finalState,
          referrerPolicy: referrerPolicy,
          referrerUrl: here,
          formSubmission: flags.formSubmission,
        })
      ) {
        return true;
      }
      if (flags.noScroll !== true) {
        beforeRecord.scrollY = currentScrollY();
      }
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
      if (flags.skipHistorySync !== true) {
        syncHistoryEntry(finalURL, finalState, finalType);
      }
      if (typeof zipHost.__zipRequestNavigation === 'function') {
        try {
          zipHost.__zipRequestNavigation(finalURL, finalType);
        } catch (error) {}
      }
      if (intercepted && !finalSuppress) {
        dispatchCurrentEntryChange(self, finalType, before);
        disposeEntries(crossRemoved);
      }
      prepareScroll(event, finalURL, undefined, intercepted);
      self.__finishIntercept(event, S.entries[S.current]!);
      return intercepted ? 'intercepted' : true;
    }
    if (flags.noScroll !== true) {
      beforeRecord.scrollY = currentScrollY();
    }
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
    if (flags.skipHistorySync !== true) {
      syncHistoryEntry(finalURL, finalState, finalType);
    }
    if (flags.noScroll !== true) {
      prepareScroll(event, finalURL, undefined, intercepted);
    } else {
      setTargetFragment(finalURL);
    }
    if (!finalSuppress) {
      dispatchCurrentEntryChange(self, finalType, before);
      disposeEntries(removed);
    }
    self.__finishIntercept(event, S.entries[S.current]!);
    if (hashChange && flags.noHashChangeEvent !== true) {
      dispatchHashChange(here, finalURL);
    }
    return intercepted ? 'intercepted' : true;
  };
  if (event.__hasPrecommit === true) {
    S.instance.__finishDeferred(event, commitEnvironment);
    return true;
  }
  return commitEnvironment();
}
