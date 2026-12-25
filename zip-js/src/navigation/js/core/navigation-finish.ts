import { S } from './state';
import { applyScrollForURL } from './scroll';
import {
  clearTransition,
  prepareTransition,
  rejectTransitionCommitted,
  resetFocusForEvent,
  resolveTransitionCommitted,
} from './transitions';
import { navigateErrorEvent, trustEvent } from './url';
import { runHandlers } from './precommit';
import { isCrossDocumentNonIntercept, pendingResult } from './history';
import type { Navigation } from './navigation';
import type { NavigateEvent } from './navigate-event';
import type { NavigationHistoryEntry } from './entry';
import type { FinishPre, NavActiveIntercept } from './types';

export function startFinish(
  self: Navigation,
  event: NavigateEvent,
  entry: NavigationHistoryEntry,
  record: NavActiveIntercept,
  resolveFinished: (value: unknown) => void,
  rejectFinished: (error: unknown) => void,
) {
  function success() {
    if (record.done) return;
    record.done = true;
    if (S.activeIntercept === record) S.activeIntercept = null;
    if (
      event.__scrollMode === 'after-transition' &&
      event.__scrollDone !== true &&
      event.__scrollGeneration === S.scrollGeneration
    ) {
      event.__scrollDone = true;
      applyScrollForURL(event.__destination.url, event.__scrollRestore);
    }
    resetFocusForEvent(event);
    event.__finished = true;
    self.dispatchEvent(trustEvent(new Event('navigatesuccess')));
    clearTransition(event);
    if (typeof event.__resolveCommitted === 'function') {
      event.__resolveCommitted(entry);
    }
    resolveFinished(entry);
    if (typeof event.__transitionResolve === 'function') {
      event.__transitionResolve(undefined);
    }
  }
  function failure(error: unknown) {
    if (record.done) return;
    record.done = true;
    if (S.activeIntercept === record) S.activeIntercept = null;
    event.__finished = true;
    if (
      event.__zipController !== null &&
      event.__zipController !== undefined &&
      event.__zipController.signal.aborted !== true
    ) {
      try {
        event.__zipController.abort(error);
      } catch (ignored) {}
    }
    resetFocusForEvent(event);
    self.dispatchEvent(navigateErrorEvent(error, event.__zipAddress));
    clearTransition(event);
    if (typeof event.__rejectCommitted === 'function') {
      event.__rejectCommitted(error);
    }
    rejectFinished(error);
    if (typeof event.__transitionReject === 'function') {
      event.__transitionReject(error);
    }
  }
  var handlers = event.__handlers || [];
  if (event.__intercepted === true || event.__hasPrecommit === true) {
    if (handlers.length > 0) {
      var chain;
      try {
        chain = runHandlers(handlers);
      } catch (error) {
        chain = Promise.reject(error);
      }
      Promise.resolve(chain).then(success, failure);
    } else {
      void Promise.resolve().then(success);
    }
  } else {
    void Promise.resolve().then(success);
  }
}

export function finishIntercept(
  self: Navigation,
  event: NavigateEvent,
  entry: NavigationHistoryEntry,
  pre?: FinishPre,
) {
  if (pre === undefined || pre === null) {
    if (isCrossDocumentNonIntercept(event)) {
      return pendingResult(event);
    }
  }
  var committed: Promise<unknown>;
  var finished: Promise<unknown>;
  var resolveFinished: ((value: unknown) => void) | undefined;
  var rejectFinished: ((error: unknown) => void) | undefined;
  var record: NavActiveIntercept;
  if (pre !== undefined && pre !== null) {
    committed = pre.committed;
    finished = pre.finished;
    resolveFinished = pre.resolveFinished;
    rejectFinished = pre.rejectFinished;
    record = pre.record;
    record.event = event;
    if (record.done) return { committed: committed, finished: finished };
    S.activeIntercept = record;
    record.pending = false;
    prepareTransition(event);
    pre.resolveCommitted!(entry);
    resolveTransitionCommitted(event, entry);
  } else {
    finished = new Promise(function (resolve, reject) {
      resolveFinished = resolve;
      rejectFinished = reject;
    });
    finished.catch(function () {});
    var rejectCommitted: ((error: unknown) => void) | undefined;
    if (event.__intercepted === true) {
      committed = Promise.resolve(entry);
    } else {
      var resolveCommitted: ((value: unknown) => void) | undefined;
      committed = new Promise(function (resolve, reject) {
        resolveCommitted = resolve;
        rejectCommitted = reject;
      });
      committed.catch(function () {});
      event.__resolveCommitted = resolveCommitted;
      event.__rejectCommitted = rejectCommitted;
      if (!isCrossDocumentNonIntercept(event)) {
        resolveCommitted!(entry);
      }
    }
    prepareTransition(event);
    if (event.__intercepted === true) {
      resolveTransitionCommitted(event, entry);
    }
    record = {
      event: event,
      resolve: resolveFinished,
      reject: rejectFinished,
      rejectCommitted: rejectCommitted,
      done: false,
    };
    S.activeIntercept = record;
  }
  self.__startFinish(event, entry, record, resolveFinished!, rejectFinished!);
  return { committed: committed, finished: finished };
}

export function finishDeferred(
  self: Navigation,
  event: NavigateEvent,
  commit: () => unknown,
  pre?: FinishPre,
) {
  var resolveCommitted: ((value: unknown) => void) | undefined;
  var rejectCommitted: ((error: unknown) => void) | undefined;
  var resolveFinished: ((value: unknown) => void) | undefined;
  var rejectFinished: ((error: unknown) => void) | undefined;
  var committed: Promise<unknown>;
  var finished: Promise<unknown>;
  var record: NavActiveIntercept;
  if (pre !== undefined && pre !== null) {
    committed = pre.committed;
    finished = pre.finished;
    resolveCommitted = pre.resolveCommitted;
    rejectCommitted = pre.rejectCommitted;
    resolveFinished = pre.resolveFinished;

    rejectFinished = pre.rejectFinished;
    record = pre.record;
    record.event = event;
    record.pending = true;
    if (record.done) return { committed: committed, finished: finished };
    S.activeIntercept = record;
    prepareTransition(event);
  } else {
    committed = new Promise(function (resolve, reject) {
      resolveCommitted = resolve;
      rejectCommitted = reject;
    });
    finished = new Promise(function (resolve, reject) {
      resolveFinished = resolve;
      rejectFinished = reject;
    });
    committed.catch(function () {});
    finished.catch(function () {});
    prepareTransition(event);
    record = {
      event: event,
      resolve: resolveFinished,
      reject: rejectFinished,
      rejectCommitted: rejectCommitted,
      done: false,
      pending: true,
    };
    S.activeIntercept = record;
  }
  var promises = event.__precommitPromises || [];
  var wait = promises.length === 0 ? Promise.resolve() : Promise.all(promises);
  wait.then(
    function () {
      if (record.done) return;
      var entry: NavigationHistoryEntry;
      try {
        entry = commit() as NavigationHistoryEntry;
      } catch (error) {
        record.done = true;
        if (S.activeIntercept === record) S.activeIntercept = null;
        event.__precommitOpen = false;
        event.__finished = true;
        resetFocusForEvent(event);
        self.dispatchEvent(navigateErrorEvent(error, event.__zipAddress));
        rejectCommitted!(error);
        rejectTransitionCommitted(event, error);
        rejectFinished!(error);
        return;
      }
      event.__precommitOpen = false;
      record.pending = false;
      if (record.done) return;
      resolveCommitted!(entry);
      resolveTransitionCommitted(event, entry);
      self.__startFinish(event, entry, record, resolveFinished!, rejectFinished!);
    },
    function (error) {
      if (record.done) return;
      record.done = true;
      if (S.activeIntercept === record) S.activeIntercept = null;
      event.__precommitOpen = false;
      event.__finished = true;
      if (event.__zipController !== null && event.__zipController !== undefined) {
        try {
          event.__zipController.abort(error);
        } catch (ignored) {}
      }
      resetFocusForEvent(event);
      self.dispatchEvent(navigateErrorEvent(error, event.__zipAddress));
      rejectCommitted!(error);
      rejectTransitionCommitted(event, error);
      rejectFinished!(error);
    },
  );
  return { committed: committed, finished: finished };
}
