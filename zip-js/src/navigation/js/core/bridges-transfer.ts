import { windowState } from '../../../shared/window-state';
import { host as zipHost } from 'zip:host';
import { address, copyState, navigateErrorEvent, originOf, uuid } from './url';
import { RECORDS, S } from './state';
import { NavigationActivation, createEntry, currentDocumentPolicy } from './entry';
import { abortError, reindex } from './history';
import type { TransferLike } from './types';

export function installBridgeTransfer(): void {
  windowState(globalThis)['navigationImport'] = function (
    transfer: TransferLike | null | undefined,
    url: string,
    mode: string,
    targetIndex: unknown,
  ) {
    if (
      transfer === null ||
      transfer === undefined ||
      transfer.entries === null ||
      transfer.entries === undefined ||
      typeof transfer.entries.length !== 'number' ||
      transfer.entries.length === 0
    ) {
      return;
    }
    var oldActivation = transfer.activation === undefined ? null : transfer.activation;
    var oldCurrentItem = transfer.entries[transfer.current as number] || null;
    if (oldActivation === null && mode === 'push') mode = 'replace';
    var newOrigin = originOf(url);
    var parentOrigin = '';
    try {
      if (
        (globalThis as unknown as { parent?: typeof globalThis }).parent &&
        (globalThis as unknown as { parent?: typeof globalThis }).parent !== globalThis &&
        globalThis.parent.location &&
        typeof globalThis.parent.location.href === 'string'
      ) {
        parentOrigin = originOf(globalThis.parent.location.href);
      }
    } catch (error) {}
    if (mode === 'javascript' && oldCurrentItem !== null) {
      newOrigin = originOf(oldCurrentItem.url);
    }
    if (url === 'about:blank' || url === 'about:srcdoc') {
      if (parentOrigin !== '') newOrigin = parentOrigin;
      else if (oldCurrentItem !== null) newOrigin = originOf(oldCurrentItem.url);
    } else if (url.slice(0, 5) === 'blob:' && oldCurrentItem !== null) {
      newOrigin = originOf(oldCurrentItem.url);
    }
    var kept = [];
    for (var index = 0; index < transfer.entries.length; index++) {
      var item = transfer.entries[index]!;
      var itemOrigin = originOf(item.url);
      if (item.url === 'about:blank' || item.url === 'about:srcdoc') {
        itemOrigin = parentOrigin;
      }
      if (mode === 'javascript' || itemOrigin === newOrigin) {
        kept.push(item);
      }
    }
    if (kept.length === 0 && (mode === 'reload' || mode === 'traverse')) {
      kept.push({
        url: url,
        key: uuid(),
        id: uuid(),
        state: undefined,
        sameDocument: false,
        scrollY: undefined,
      });
    }
    S.entries.length = 0;
    S.current = 0;
    for (var keptIndex = 0; keptIndex < kept.length; keptIndex++) {
      var keptItem = kept[keptIndex]!;
      var entry = createEntry(keptItem.url, keptItem.key, keptItem.id, keptItem.state, false);
      var record = RECORDS.get(entry)!;
      record.scrollY = keptItem.scrollY;
      if (typeof keptItem.documentId === 'string') {
        record.documentId = keptItem.documentId;
      }
      if (typeof keptItem.referrerPolicy === 'string') {
        record.referrerPolicy = keptItem.referrerPolicy;
      }
      if (typeof keptItem.srcdoc === 'string') {
        record.srcdoc = keptItem.srcdoc;
      }
      S.entries.push(entry);
    }
    var at = Number(transfer.current);
    if (!(at >= 0 && at < S.entries.length)) at = S.entries.length - 1;
    if (S.entries.length === 0) at = 0;
    S.current = at;
    if (mode === 'reload') {
      var sameOriginReload = oldCurrentItem !== null && originOf(oldCurrentItem.url) === newOrigin;
      if (S.entries.length > 0) {
        var reloadRecord = RECORDS.get(S.entries[S.current]!)!;
        reloadRecord.sameDocument = true;
        reloadRecord.documentId = S.currentDocumentId;
        reloadRecord.referrerPolicy = currentDocumentPolicy();
      }
      if (sameOriginReload && transfer.hasReloadState === true && S.entries.length > 0) {
        RECORDS.get(S.entries[S.current]!)!.state = copyState(transfer.reloadState);
      }
    } else if (mode === 'traverse') {
      var target = Number(targetIndex);
      if (target >= 0 && target < transfer.entries.length) {
        var wantedKey = transfer.entries[target]!.key;
        for (var findIndex = 0; findIndex < S.entries.length; findIndex++) {
          if (RECORDS.get(S.entries[findIndex]!)!.key === wantedKey) {
            S.current = findIndex;
            break;
          }
        }
      }
      if (S.entries.length > 0) {
        var traverseRecord = RECORDS.get(S.entries[S.current]!)!;
        traverseRecord.sameDocument = true;
        if (typeof traverseRecord.documentId === 'string') {
          S.currentDocumentId = traverseRecord.documentId;
        }
        for (var sameIndex = 0; sameIndex < S.entries.length; sameIndex++) {
          var sameRecord = RECORDS.get(S.entries[sameIndex]!)!;
          sameRecord.sameDocument = sameRecord.documentId === S.currentDocumentId;
        }
      }
    } else if (mode === 'replace') {
      var sameOriginReplace = oldCurrentItem !== null && originOf(oldCurrentItem.url) === newOrigin;
      var replacedKey = sameOriginReplace ? oldCurrentItem!.key : uuid();
      var replaced = createEntry(
        url,
        replacedKey,
        uuid(),
        sameOriginReplace ? oldCurrentItem!.state : undefined,
        true,
      );
      var replacedRecord = RECORDS.get(replaced)!;
      if (
        sameOriginReplace &&
        oldCurrentItem !== null &&
        typeof oldCurrentItem.documentId === 'string'
      ) {
        replacedRecord.documentId = oldCurrentItem.documentId;
        replacedRecord.referrerPolicy = oldCurrentItem.referrerPolicy as string;
      }
      S.entries[S.current]! = replaced;
    } else if (mode === 'javascript') {
      if (S.entries.length > 0) {
        var jsRecord = RECORDS.get(S.entries[S.current]!)!;
        S.entries[S.current]! = createEntry(
          jsRecord.url,
          jsRecord.key,
          uuid(),
          jsRecord.state,
          true,
        );
      }
    } else {
      var added = createEntry(url, uuid(), uuid(), undefined, true);
      if (S.entries.length === 0) {
        S.entries.push(added);
        S.current = 0;
      } else {
        S.entries.length = S.current + 1;
        S.entries.push(added);
        S.current = S.entries.length - 1;
      }
    }
    reindex();
    var activationFrom = null;
    if (oldActivation === null) {
      S.activationState = new NavigationActivation(S.entries[S.current]! || null, null, 'replace');
    } else if (mode === 'reload') {
      S.activationState = new NavigationActivation(
        S.entries[S.current]! || null,
        S.entries[S.current]! || null,
        'reload',
      );
    } else if (mode === 'traverse') {
      if (oldCurrentItem !== null) {
        for (var fromIndex = 0; fromIndex < S.entries.length; fromIndex++) {
          if (RECORDS.get(S.entries[fromIndex]!)!.key === oldCurrentItem.key) {
            activationFrom = S.entries[fromIndex]!;
            break;
          }
        }
      }
      S.activationState = new NavigationActivation(
        S.entries[S.current]! || null,
        activationFrom,
        'traverse',
      );
    } else if (mode === 'replace' || mode === 'javascript') {
      if (oldCurrentItem !== null && originOf(oldCurrentItem.url) === newOrigin) {
        activationFrom = createEntry(
          oldCurrentItem.url,
          oldCurrentItem.key,
          oldCurrentItem.id,
          oldCurrentItem.state,
          false,
        );
        var fromRecord = RECORDS.get(activationFrom)!;
        fromRecord.index = -1;
        if (typeof oldCurrentItem.documentId === 'string') {
          fromRecord.documentId = oldCurrentItem.documentId;
        }
        if (typeof oldCurrentItem.referrerPolicy === 'string') {
          fromRecord.referrerPolicy = oldCurrentItem.referrerPolicy;
        }
      }
      S.activationState = new NavigationActivation(
        S.entries[S.current]! || null,
        activationFrom,
        'replace',
      );
    } else {
      if (oldCurrentItem !== null) {
        for (var fromIndex = 0; fromIndex < S.entries.length; fromIndex++) {
          if (RECORDS.get(S.entries[fromIndex]!)!.key === oldCurrentItem.key) {
            activationFrom = S.entries[fromIndex]!;
            break;
          }
        }
      }
      S.activationState = new NavigationActivation(
        S.entries[S.current]! || null,
        activationFrom,
        'push',
      );
    }
    S.activationInitialized = true;
    if (typeof zipHost.__zipHistoryRestore === 'function') {
      var urls = [];
      var states = [];
      for (var slot = 0; slot < S.entries.length; slot++) {
        var rec = RECORDS.get(S.entries[slot]!)!;
        urls.push(rec.url);
        states.push(rec.state === undefined ? null : rec.state);
      }
      try {
        zipHost.__zipHistoryRestore(urls, states, S.current);
      } catch (error) {}
    }
  };

  windowState(globalThis)['navigationReset'] = function (length: unknown) {
    var count = Number(length);
    if (!(count >= 1)) count = 1;
    S.entries.length = 0;
    S.current = 0;
    var here = address();
    for (var slot = 0; slot < count; slot++) {
      S.entries.push(createEntry(here, uuid(), uuid(), undefined, true));
    }
    S.current = S.entries.length - 1;
    reindex();
  };

  windowState(globalThis)['navigationReuse'] = function (key: unknown, id: unknown) {
    var record = RECORDS.get(S.entries[S.current]!)!;
    if (record === undefined) return;
    if (typeof key === 'string' && key !== '') record.key = key;
    if (typeof id === 'string' && id !== '') record.id = id;
  };

  windowState(globalThis)['navigationAbort'] = function () {
    if (S.currentNavigateEvent !== null && S.currentNavigateEvent !== undefined) {
      try {
        if (S.currentNavigateEvent.cancelable === true) {
          S.currentNavigateEvent.preventDefault();
        }
        if (S.currentNavigateEvent.defaultPrevented !== true) {
          Object.defineProperty(S.currentNavigateEvent, 'defaultPrevented', {
            value: true,
            configurable: true,
          });
        }
      } catch (ignored) {}
      var controller = S.currentNavigateEvent.__zipController;
      if (controller !== null && controller !== undefined && controller.signal.aborted !== true) {
        try {
          controller.abort(abortError('The navigation was aborted'));
        } catch (ignored) {}
      }
    }
    var pending =
      (S.instance as unknown as { __zipPending?: Array<{ reject: (error: unknown) => void }> })
        .__zipPending || [];
    (S.instance as unknown as { __zipPending: unknown[] }).__zipPending = [];
    for (var index = 0; index < pending.length; index++) {
      var error = abortError('The navigation was aborted');
      S.instance.dispatchEvent(navigateErrorEvent(error));
      pending[index]!.reject(error);
    }
  };
}
