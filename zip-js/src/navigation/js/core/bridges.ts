import { windowState } from '../../../shared/window-state';
import { host as zipHost } from 'zip:host';
import { dispatchHashChange, navigateFrameElement, navigateFromEnvironment } from './environment';
import { RECORDS, S } from './state';
import { abortOngoing, dispatchCurrentEntryChange, fireBeforeUnload, reindex } from './history';
import { fragmentOf, resolveTarget } from './url';
import { opaqueOriginDocument } from './precommit';
import { commitLocation, currentScrollY, setTargetFragment } from './scroll';
import { prepareScroll } from './transitions';
import type { HistoryNavigateOptions, NavFlags } from './types';

export function installBridges(): void {
  (zipHost as unknown as { __zipNavigationHistoryChange: unknown }).__zipNavigationHistoryChange =
    function (url: unknown, state: unknown, type: string) {
      return navigateFromEnvironment(url, undefined, type, false, {
        sameDocument: true,
        hashChange: false,
        skipHistorySync: true,
        historyAPI: true,
        noScroll: true,
      });
    };

  windowState(globalThis)['navigationHashChange'] = function (
    url: unknown,
    type: string,
    userInitiated: unknown,
    flags: NavFlags,
  ) {
    return navigateFromEnvironment(url, undefined, type, userInitiated === true, flags || {});
  };

  windowState(globalThis)['navigationNavigate'] = function (
    url: unknown,
    options?: HistoryNavigateOptions,
  ) {
    options = options && typeof options === 'object' ? options : {};
    return navigateFromEnvironment(
      url,
      options.state,
      (options.type as string) || 'push',
      options.userInitiated === true,
      {
        sourceElement: options.sourceElement === undefined ? null : options.sourceElement,
        downloadRequest: options.downloadRequest === undefined ? null : options.downloadRequest,
        formData: options.formData === undefined ? null : options.formData,
        formSubmission: options.formSubmission === undefined ? null : options.formSubmission,
        sameDocument: options.sameDocument,
        crossDocument: options.crossDocument === true,
        replace: options.replace === true,
        forcePush: options.forcePush === true,
        carryState: options.carryState === true,
        noHashChangeEvent: options.noHashChangeEvent === true,
        skipHistorySync: options.skipHistorySync === true,
        noScroll: options.noScroll === true,
      },
    );
  };

  zipHost.__zipNavigationHistoryReload = function () {
    return S.instance.reload();
  };

  windowState(globalThis)['navigationSrcdoc'] = function (url: unknown) {
    abortOngoing();
    var destinationRecord = {
      url: String(url),
      key: '',
      id: '',
      index: -1,
      state: undefined,
      sameDocument: false,
      detached: false,
    };
    var event = S.instance.__navigateEvent('push', destinationRecord, {
      canIntercept: false,
      cancelable: true,
      userInitiated: false,
      hashChange: false,
      info: undefined,
      sourceElement: null,
      downloadRequest: null,
      formData: null,
      fresh: true,
    });
    var outcome = S.instance.__dispatchNavigate(event);
    return !outcome.canceled;
  };

  (
    zipHost as unknown as { __zipNavigationHistoryTraverse: Function }
  ).__zipNavigationHistoryTraverse = function (index: number, url: unknown, state: unknown) {
    abortOngoing();
    if (!(index >= 0 && index < S.entries.length)) return true;
    var destination = S.entries[index]!;
    var record = RECORDS.get(destination)!;
    if (typeof url === 'string' && url !== '' && record.url !== url) {
      var resolved = resolveTarget(url, record.url);
      if (resolved !== null) record.url = resolved.href;
    }
    var before = S.entries[S.current]!;
    var beforeRecord = RECORDS.get(before)!;
    var frameElement = globalThis.frameElement;
    var inFrame =
      frameElement !== undefined && frameElement !== null && typeof frameElement === 'object';
    var sameDocument = record.sameDocument !== false && beforeRecord.sameDocument !== false;
    if (opaqueOriginDocument()) {
      if (!sameDocument) {
        if (
          inFrame &&
          navigateFrameElement(frameElement, record.url, {
            mode: 'traverse',
            targetIndex: index,
          })
        ) {
          return true;
        }
      }
      if (sameDocument && fragmentOf(record.url) !== fragmentOf(beforeRecord.url)) {
        dispatchHashChange(beforeRecord.url, record.url);
      }
      beforeRecord.scrollY = currentScrollY();
      S.current = index;
      reindex();
      commitLocation(record.url);
      setTargetFragment(record.url);
      return true;
    }
    var hashChange = sameDocument && fragmentOf(record.url) !== fragmentOf(beforeRecord.url);
    if (!sameDocument) fireBeforeUnload();
    var event = S.instance.__navigateEvent('traverse', record, {
      canIntercept: sameDocument,
      cancelable: sameDocument && !inFrame,
      userInitiated: false,
      hashChange: hashChange,
      info: undefined,
    });
    event.__fromEntry = before;
    var outcome = S.instance.__dispatchNavigate(event);
    if (outcome.canceled) {
      return false;
    }
    var intercepted = event.__intercepted === true;
    if (!sameDocument) {
      var traverseOptions: {
        mode: string;
        targetIndex: number;
        historyPolicy?: string | undefined;
        historySrcdoc?: string | undefined;
      } = {
        mode: 'traverse',
        targetIndex: index,
      };
      if (record.url === 'about:blank' || record.url === 'about:srcdoc') {
        traverseOptions.historyPolicy = record.referrerPolicy;
        if (typeof record.srcdoc === 'string') {
          traverseOptions.historySrcdoc = record.srcdoc;
        }
      }
      if (
        !intercepted &&
        inFrame &&
        navigateFrameElement(frameElement, record.url, traverseOptions)
      ) {
        return true;
      }
      beforeRecord.scrollY = currentScrollY();
      S.current = index;
      reindex();
      commitLocation(record.url);
      if (intercepted) {
        prepareScroll(event, record.url, record.scrollY, intercepted);
        dispatchCurrentEntryChange(S.instance, 'traverse', before);
      } else {
        setTargetFragment(record.url);
      }
      S.instance.__finishIntercept(event, S.entries[S.current]!);
      return true;
    }
    beforeRecord.scrollY = currentScrollY();
    S.current = index;
    reindex();
    commitLocation(record.url);
    prepareScroll(event, record.url, record.scrollY, intercepted);
    dispatchCurrentEntryChange(S.instance, 'traverse', before);
    S.instance.__finishIntercept(event, S.entries[S.current]!);
    return true;
  };
}
