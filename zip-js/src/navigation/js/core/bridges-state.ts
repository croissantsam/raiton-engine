import { windowState } from '../../../shared/window-state';
import { RECORDS, S } from './state';
import { abortError, abortOngoing, fireDispose } from './history';
import { address, copyState } from './url';
import { NavigationActivation } from './entry';
import type { NavigationHistoryEntry } from './entry';
import { currentScrollY } from './scroll';

export function installBridgeState(): void {
  windowState(globalThis)['navigationStop'] = function () {
    if (S.currentNavigateEvent !== null && S.currentNavigateEvent !== undefined) {
      try {
        S.currentNavigateEvent.preventDefault();
      } catch (ignored) {}
      var controller = S.currentNavigateEvent.__zipController;
      if (controller !== null && controller !== undefined) {
        try {
          controller.abort(abortError('The navigation was aborted'));
        } catch (ignored) {}
      }
    }
    if (S.activeIntercept !== null && !S.activeIntercept.done) {
      abortOngoing();
    }
  };

  windowState(globalThis)['navigationPruneForward'] = function () {
    if (S.current >= S.entries.length - 1) return;
    var removed: NavigationHistoryEntry[] = [];
    var removedKeys: Record<string, boolean> = {};
    for (var index = S.current + 1; index < S.entries.length; index++) {
      var entry = S.entries[index]!;
      var record = RECORDS.get(entry)!;
      if (record !== undefined) removedKeys[record.key] = true;
      removed.push(entry);
    }
    var abort = false;
    if (
      S.activeIntercept !== null &&
      !S.activeIntercept.done &&
      S.activeIntercept.event !== null &&
      S.activeIntercept.event !== undefined &&
      S.activeIntercept.event.__destination !== undefined
    ) {
      var key = S.activeIntercept.event.__destination.key;
      if (key !== '' && removedKeys[key] === true) abort = true;
    }
    if (abort) abortOngoing();
    for (var index = 0; index < removed.length; index++) {
      var record = RECORDS.get(removed[index]!)!;
      if (record !== undefined) record.index = -1;
    }
    S.entries.length = S.current + 1;
    for (var index = 0; index < removed.length; index++) {
      fireDispose(removed[index]!);
    }
  };

  windowState(globalThis)['navigationMarkCrossDocument'] = function () {
    for (var index = 0; index < S.entries.length; index++) {
      RECORDS.get(S.entries[index]!)!.sameDocument = false;
    }
  };

  windowState(globalThis)['navigationDetach'] = function (keepPending: unknown) {
    if (keepPending !== true) abortOngoing();
    for (var index = 0; index < S.entries.length; index++) {
      var record = RECORDS.get(S.entries[index]!)!;
      record.detached = true;
      record.index = -1;
      record.sameDocument = false;
    }
    S.entries.length = 0;
    S.current = 0;
    S.activationState = null;
    S.activationInitialized = true;
  };

  windowState(globalThis)['navigationExport'] = function () {
    var currentRecord = RECORDS.get(S.entries[S.current]!)!;
    if (currentRecord !== undefined) {
      if (currentRecord.referrerPolicy === undefined) {
        var entryPolicy = '';
        try {
          if (
            globalThis.document &&
            typeof (globalThis.document as unknown as { __zipEntryReferrerPolicy?: unknown })
              .__zipEntryReferrerPolicy === 'string'
          ) {
            entryPolicy = (globalThis.document as unknown as { __zipEntryReferrerPolicy: string })
              .__zipEntryReferrerPolicy;
          }
        } catch (error) {}
        currentRecord.referrerPolicy = entryPolicy;
      }
      if (currentRecord.srcdoc === undefined) {
        try {
          var frameElement = globalThis.frameElement;
          if (frameElement && typeof frameElement.getAttribute === 'function') {
            var srcdoc = frameElement.getAttribute('srcdoc');
            if (srcdoc !== null) currentRecord.srcdoc = String(srcdoc);
          }
        } catch (error) {}
      }
    }
    var list = [];
    for (var index = 0; index < S.entries.length; index++) {
      var record = RECORDS.get(S.entries[index]!)!;
      list.push({
        url: record.url,
        key: record.key,
        id: record.id,
        state: copyState(record.state),
        sameDocument: record.sameDocument !== false,
        scrollY: record.scrollY,
        referrerPolicy: record.referrerPolicy,
        srcdoc: record.srcdoc,
        documentId: record.documentId,
      });
    }
    var oldActivation = S.activationInitialized ? S.activationState : null;
    if (!S.activationInitialized) {
      var frameElement = globalThis.frameElement;
      if (frameElement !== undefined && frameElement !== null && address() !== 'about:blank') {
        oldActivation = new NavigationActivation(S.entries[S.current]! || null, null, 'replace');
      }
    }
    return {
      entries: list,
      current: S.current,
      scrollY: currentScrollY(),
      activation: oldActivation,
    };
  };
}
