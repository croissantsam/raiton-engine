import { host as zipHost } from 'zip:host';
import { blockedResult, navigationBlocked } from './precommit';
import { RECORDS, S } from './state';
import {
  abortError,
  abortOngoing,
  dispatchCurrentEntryChange,
  fireBeforeUnload,
  reindex,
} from './history';
import { copyState, fragmentOf } from './url';
import { prepareScroll, prepareTransition, resolveTransitionCommitted } from './transitions';
import { dispatchHashChange, navigateFrameElement } from './environment';
import { commitLocation, currentScrollY, setTargetFragment } from './scroll';
import type { Navigation } from './navigation';
import type { NavActiveIntercept, NavigateOptions } from './types';

export function traverseNavigation(self: Navigation, index: number, init: NavigateOptions) {
  if (navigationBlocked()) return blockedResult();
  if (
    S.activeIntercept !== null &&
    !S.activeIntercept.done &&
    S.activeIntercept.traverseIndex === index &&
    S.activeIntercept.committed &&
    S.activeIntercept.finished
  ) {
    return {
      committed: S.activeIntercept.committed,
      finished: S.activeIntercept.finished,
    };
  }
  abortOngoing();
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
  var record: NavActiveIntercept = {
    event: null,
    resolve: resolveFinished,
    reject: rejectFinished,
    rejectCommitted: rejectCommitted,
    committed: committed,
    finished: finished,
    traverseIndex: index,
    done: false,
    pending: true,
    scheduled: true,
  };
  S.activeIntercept = record;
  var pre = {
    committed: committed,
    finished: finished,
    resolveCommitted: resolveCommitted,
    rejectCommitted: rejectCommitted,
    resolveFinished: resolveFinished,
    rejectFinished: rejectFinished,
    record: record,
  };
  var begin = function () {
    if (record.done) return;
    var generation = ++S.navigationGeneration;
    var destination = S.entries[index]!;
    var rec = RECORDS.get(destination)!;
    var before = S.entries[S.current]!;
    var beforeRecord = RECORDS.get(before)!;
    var frameElement = globalThis.frameElement;
    var inFrame =
      frameElement !== undefined && frameElement !== null && typeof frameElement === 'object';
    var sameDocument = rec.sameDocument !== false && beforeRecord.sameDocument !== false;
    var hashChange = sameDocument && fragmentOf(rec.url) !== fragmentOf(beforeRecord.url);
    if (!sameDocument) fireBeforeUnload();
    var traverseDestination = rec;
    if (rec.state !== undefined) {
      traverseDestination = {
        url: rec.url,
        key: '',
        id: '',
        index: -1,
        state: copyState(rec.state),
        sameDocument: rec.sameDocument,
        detached: false,
      };
    }
    var event = self.__navigateEvent('traverse', traverseDestination, {
      canIntercept: sameDocument,
      cancelable: sameDocument && !inFrame,
      userInitiated: init.userInitiated === true,
      hashChange: hashChange,
      info: init.info,
    });
    event.__fromAPI = true;
    event.__fromEntry = before;
    record.event = event;
    var outcome = self.__dispatchNavigate(event);
    if (outcome.canceled) {
      if (!record.done) {
        record.done = true;
        if (S.activeIntercept === record) S.activeIntercept = null;
        rejectCommitted!(outcome.error);
        rejectFinished!(outcome.error);
      }
      return;
    }
    if (record.done) return;
    if (generation !== S.navigationGeneration) {
      record.done = true;
      if (S.activeIntercept === record) S.activeIntercept = null;
      var aborted = abortError('The navigation was aborted');
      rejectCommitted!(aborted);
      rejectFinished!(aborted);
      return;
    }
    var intercepted = event.__intercepted === true;
    if (intercepted) prepareTransition(event);
    if (
      !sameDocument &&
      !intercepted &&
      inFrame &&
      navigateFrameElement(frameElement, rec.url, {
        mode: 'traverse',
        targetIndex: index,
      })
    ) {
      record.event = event;
      S.activeIntercept = record;
      return;
    }
    var commitTraverse = function () {
      if (!sameDocument) {
        beforeRecord.scrollY = currentScrollY();
        S.current = index;
        reindex();
        commitLocation(rec.url);
        if (intercepted) {
          prepareScroll(event, rec.url, rec.scrollY, intercepted);
          dispatchCurrentEntryChange(self, 'traverse', before);
        } else {
          setTargetFragment(rec.url);
        }
        return destination;
      }
      beforeRecord.scrollY = currentScrollY();
      S.current = index;
      reindex();
      commitLocation(rec.url);
      if (typeof zipHost.__zipHistorySetIndex === 'function') {
        zipHost.__zipHistorySetIndex(index);
      }
      if (intercepted) {
        if (typeof pre.resolveCommitted === 'function') {
          pre.resolveCommitted!(destination);
        }
        resolveTransitionCommitted(event, destination);
        dispatchCurrentEntryChange(self, 'traverse', before);
      }
      var stateText =
        typeof zipHost.__zipHistoryCurrentStateText === 'function'
          ? zipHost.__zipHistoryCurrentStateText()
          : '';
      if (typeof zipHost.__zipDispatchPopState === 'function') {
        zipHost.__zipDispatchPopState(stateText);
      }
      prepareScroll(event, rec.url, rec.scrollY, intercepted);
      if (hashChange) {
        dispatchHashChange(beforeRecord.url, rec.url);
      }
      if (!intercepted) {
        void Promise.resolve().then(function () {
          dispatchCurrentEntryChange(self, 'traverse', before);
        });
      }
      return destination;
    };
    if (event.__hasPrecommit === true) {
      self.__finishDeferred(event, commitTraverse, pre);
      return;
    }
    var entry = commitTraverse();
    self.__finishIntercept(event, entry, pre);
  };
  if (typeof setTimeout === 'function') {
    setTimeout(begin, 0);
  } else {
    void Promise.resolve().then(begin);
  }
  return { committed: committed, finished: finished };
}
