import { windowState } from '../../../shared/window-state';
import { host as zipHost } from 'zip:host';
import { fireBeforeUnload } from './lifecycle';
import { schedule } from './refresh';
import {
  DOCUMENTS,
  FIRED,
  FRAME_HISTORY,
  NAVIGATED_SOURCES,
  NAVIGATING,
  PENDING,
  ROOTS,
  SOURCES,
  SUBMISSIONS,
  WINDOWS,
  plainGet,
} from './state';
import { isFrame } from './tree';
import type {
  FrameElement,
  FrameHistory,
  NavigationTransfer,
  FrameHistoryEntry,
  FrameWindow,
  LifecycleTarget,
  NavigateFrameOptions,
  UrlLike,
} from './types';

export function parseLocation(target: unknown, fallback: unknown): UrlLike {
  try {
    return new globalThis.URL(String(target), fallback as string | URL | undefined);
  } catch (error) {}
  try {
    return new globalThis.URL(fallback as string | URL);
  } catch (error) {}
  return {
    href: String(target),
    origin: '',
    protocol: '',
    host: '',
    hostname: '',
    port: '',
    pathname: '',
    search: '',
    hash: '',
  };
}

var nextFrameHistorySeq = 1;

export function frameHistoryOf(frame: FrameElement): FrameHistory {
  var history = FRAME_HISTORY.get(frame);
  if (history === undefined || history === null) {
    history = { entries: [], index: -1 };
    FRAME_HISTORY.set(frame, history);
  }
  return history;
}

export function currentHistoryEntry(frame: FrameElement): FrameHistoryEntry | null {
  var history = frameHistoryOf(frame);
  if (history.index < 0 || history.index >= history.entries.length) {
    return null;
  }
  return history.entries[history.index]!;
}

export function recordFrameHistory(
  frame: FrameElement,
  window_: FrameWindow,
  document_: Document | null | undefined,
  root: unknown,
  source: unknown,
  mode: string,
  targetIndex: unknown,
): void {
  var history = frameHistoryOf(frame);
  var url = '';
  try {
    url =
      typeof windowState(window_)['realmDocumentUrl'] === 'string'
        ? (windowState(window_)['realmDocumentUrl'] as string)
        : '';
  } catch (error) {}
  if (url === '') {
    try {
      url = String((window_.location && window_.location.href) || '');
    } catch (error) {}
  }
  var entry = {
    url: url,
    source: source,
    window: window_,
    document: document_,
    root: root,
    seq: nextFrameHistorySeq++,
  };
  if (history.entries.length === 0) {
    history.entries.push(entry);
    history.index = 0;
    return;
  }
  if (mode === 'traverse') {
    var at = Number(targetIndex);
    if (at >= 0 && at < history.entries.length) {
      history.entries[at] = entry;
      history.index = at;
      return;
    }
  }
  if (mode === 'replace') {
    if (history.index < 0) history.index = 0;
    history.entries[history.index] = entry;
    return;
  }
  if (history.index < 0) history.index = 0;
  history.entries.length = history.index + 1;
  history.entries.push(entry);
  history.index = history.entries.length - 1;
}

export function restoreFrameHistoryEntry(
  frame: FrameElement,
  entry: FrameHistoryEntry,
  index: number,
): boolean {
  if (
    entry === null ||
    entry === undefined ||
    entry.window === undefined ||
    entry.window === null ||
    entry.document === undefined ||
    entry.document === null
  ) {
    return false;
  }
  var history = frameHistoryOf(frame);
  var previousWindow = WINDOWS.get(frame) as FrameWindow | undefined;
  if (
    previousWindow !== undefined &&
    previousWindow !== null &&
    previousWindow !== entry.window
  ) {
    try {
      windowState(previousWindow)['frameActive'] = false;
    } catch (error) {}
  }
  history.index = index;
  var source = typeof entry.source === 'string' ? entry.source : '';
  try {
    if (source.slice(0, 4) === 'src:') {
      var url = source.slice(4);
      if (frame.localName === 'object') {
        NAVIGATED_SOURCES.set(frame, source);
      } else if (frame.localName === 'fencedframe') {
        (frame as unknown as { __zipFencedSource?: string }).__zipFencedSource = url;
      } else {
        NAVIGATED_SOURCES.delete(frame);
        if (plainGet(frame, 'srcdoc') !== null) frame.removeAttribute('srcdoc');
        frame.setAttribute('src', url);
      }
    } else if (source.slice(0, 7) === 'srcdoc:') {
      NAVIGATED_SOURCES.delete(frame);
      frame.setAttribute('srcdoc', source.slice(7));
      if (frame.localName !== 'object') frame.setAttribute('src', '');
    } else {
      NAVIGATED_SOURCES.delete(frame);
    }
  } catch (error) {}
  SOURCES.set(frame, source);
  WINDOWS.set(frame, entry.window);
  DOCUMENTS.set(frame, entry.document);
  ROOTS.set(frame, entry.root);
  FIRED.set(frame, source);
  PENDING.delete(frame);
  NAVIGATING.delete(frame);
  try {
    windowState(entry.window)['frameActive'] = true;
  } catch (error) {}
  try {
    windowState(entry.window)['documentLoaded'] = true;
  } catch (error) {}
  try {
    var event = new entry.window.Event('pageshow');
    Object.defineProperty(event, 'persisted', { value: true, configurable: true });
    entry.window.dispatchEvent(event);
  } catch (error) {}
  return true;
}

export function navigateFrame(frame: FrameElement, value: unknown, options?: NavigateFrameOptions) {
  if (!isFrame(frame)) return;
  options = options && typeof options === 'object' ? options : {};
  if (options.mode === 'traverse') {
    var traverseHistory = frameHistoryOf(frame);
    var targetIndex = Number(options.targetIndex);
    if (!(targetIndex >= 0 && targetIndex < traverseHistory.entries.length)) {
      var wanted = String(value);
      for (var findIndex = 0; findIndex < traverseHistory.entries.length; findIndex++) {
        if (traverseHistory.entries[findIndex]!.url === wanted) {
          targetIndex = findIndex;
          break;
        }
      }
    }
    if (
      targetIndex >= 0 &&
      targetIndex < traverseHistory.entries.length &&
      restoreFrameHistoryEntry(frame, traverseHistory.entries[targetIndex]!, targetIndex)
    ) {
      return;
    }
  }
  if (options.formSubmission !== undefined && options.formSubmission !== null) {
    SUBMISSIONS.set(frame, options.formSubmission);
  } else {
    SUBMISSIONS.delete(frame);
  }
  if (typeof options.referrerPolicy === 'string' && options.referrerPolicy !== '') {
    try {
      frame.__zipNavigationReferrerPolicy = options.referrerPolicy;
    } catch (error) {}
  }
  try {
    if (options.historyPolicy !== undefined) {
      frame.__zipNavigationEntryPolicy =
        typeof options.historyPolicy === 'string' ? options.historyPolicy : '';
    } else {
      delete frame.__zipNavigationEntryPolicy;
    }
  } catch (error) {}
  try {
    if (typeof options.referrerUrl === 'string' && options.referrerUrl !== '') {
      frame.__zipNavigationReferrerUrl = options.referrerUrl;
    } else {
      delete frame.__zipNavigationReferrerUrl;
    }
  } catch (error) {}
  var oldWindow = WINDOWS.get(frame) as FrameWindow | undefined;
  var oldDocument = DOCUMENTS.get(frame) as Document | undefined;
  // A navigation started by the document itself carries its storage access
  // context to the new document. The build reads and clears it.
  try {
    var oldState = oldWindow !== undefined && oldWindow !== null ? windowState(oldWindow) : null;
    var oldContext =
      oldState !== null && typeof oldState['storageAccessContext'] === 'function'
        ? (
            oldState['storageAccessContext'] as () => {
              topLevelOrigin?: unknown;
              origin?: unknown;
              hasAccess?: unknown;
            }
          )()
        : null;
    if (oldContext !== null && oldContext !== undefined && typeof oldContext === 'object') {
      frame.__zipStorageAccessNavigation = oldContext;
    } else {
      delete frame.__zipStorageAccessNavigation;
    }
  } catch (error) {}

  if (
    oldWindow !== undefined &&
    oldWindow !== null &&
    windowState(oldWindow)['frameActive'] !== false
  ) {
    if (typeof windowState(oldWindow)['navigationExport'] === 'function') {
      var transfer = (windowState(oldWindow)['navigationExport'] as () => NavigationTransfer)();
      transfer.mode = options.mode || 'push';
      transfer.targetIndex = options.targetIndex;
      transfer.targetUrl = String(value);
      if (options.hasState === true) {
        transfer.hasReloadState = true;
        transfer.reloadState = options.state;
      }
      try {
        frame.__zipNavigationTransfer = transfer;
      } catch (error) {}
    }
    try {
      frame.__zipPendingUnload = { window: oldWindow, document: oldDocument };
    } catch (error) {}
    zipHost.__zipSetUnloading(true);
    try {
      var alreadyPrompted = windowState(oldWindow)['beforeUnloadFired'] === true;
      if (alreadyPrompted) {
        try {
          delete windowState(oldWindow)['beforeUnloadFired'];
        } catch (error) {}
      } else {
        fireBeforeUnload(
          oldWindow as unknown as LifecycleTarget,
          oldDocument as unknown as LifecycleTarget | null | undefined,
        );
      }
    } finally {
      zipHost.__zipSetUnloading(false);
    }
  }
  if (oldWindow !== undefined && oldWindow !== null) {
    // The old document is replaced: its workers keep running for a possible
    // history restore, but their messages wait until the frame is active again.
    try {
      windowState(oldWindow)['frameActive'] = false;
    } catch (error) {}
  }
  if (typeof options.historySrcdoc === 'string') {
    NAVIGATING.add(frame);
    if (plainGet(frame, 'src') !== null) frame.removeAttribute('src');
    frame.setAttribute('srcdoc', options.historySrcdoc);
    try {
      frame.__zipForceReload = true;
    } catch (error) {}
    FIRED.delete(frame);
    PENDING.delete(frame);
    schedule(frame);
    return;
  }
  if (plainGet(frame, 'srcdoc') !== null) {
    frame.removeAttribute('srcdoc');
  }
  NAVIGATING.add(frame);
  if (typeof frame.__zipAllowSrcOrigin !== 'string') {
    var previousSrc = plainGet(frame, 'src');
    var previousSrcValue = previousSrc === null ? '' : String(previousSrc);
    var previousBase = (frame.ownerDocument || globalThis.document).baseURI;
    try {
      frame.__zipAllowSrcOrigin =
        previousSrcValue === ''
          ? ''
          : new globalThis.URL(
              previousSrcValue,
              typeof previousBase === 'string' && previousBase !== '' ? previousBase : undefined,
            ).origin;
    } catch (error) {
      frame.__zipAllowSrcOrigin = '';
    }
  }
  // An `object` has no `src` attribute: its document comes from `data`, and
  // the standard keeps `data` when the browsing context navigates. The
  // address of the new document is kept apart from the attribute.
  if (frame.localName === 'object') {
    NAVIGATED_SOURCES.set(frame, 'src:' + String(value));
  } else {
    frame.setAttribute('src', String(value));
  }
  try {
    frame.__zipForceReload = true;
  } catch (error) {}
  FIRED.delete(frame);
  PENDING.delete(frame);
  schedule(frame);
}

export function installHistory(): void {
  (globalThis as unknown as Record<string, unknown>)['__zipFrameHistoryTraverse'] = function (
    frame: FrameElement,
    delta: unknown,
  ) {
    if (!isFrame(frame)) return false;
    var history = frameHistoryOf(frame);
    var target = history.index + Number(delta);
    if (!(target >= 0 && target < history.entries.length)) return false;
    return restoreFrameHistoryEntry(frame, history.entries[target]!, target);
  };

  // Walks the frame histories of the page as one joint session history.
  // Going back undoes the most recent frame entry change; going forward
  // replays the oldest pending next entry.
  (zipHost as unknown as Record<string, unknown>)['__zipFrameHistoryJointGo'] = function (
    delta: unknown,
  ) {
    var amount = Number(delta);
    if (!amount || amount !== amount) return false;
    var document_ = globalThis.document;
    if (!document_) return false;
    var frames: { frame: FrameElement; history: FrameHistory }[] = [];
    function collect(view: { document?: Document } | null | undefined, depth: number): void {
      if (depth > 8 || !view) return;
      var doc = view.document;
      if (!doc || typeof doc.querySelectorAll !== 'function') return;
      var list = doc.querySelectorAll('iframe,frame,object,embed,fencedframe');
      for (var index = 0; index < list.length; index++) {
        var frame = list[index] as unknown as FrameElement;
        if (!isFrame(frame)) continue;
        frames.push({ frame: frame, history: frameHistoryOf(frame) });
        try {
          var child = (frame as unknown as { contentWindow?: unknown }).contentWindow;
          if (child) collect(child as { document?: Document }, depth + 1);
        } catch (error) {}
      }
    }
    collect(globalThis as unknown as { document?: Document }, 0);
    if (frames.length === 0) return false;
    var chosen: { frame: FrameElement; history: FrameHistory } | null = null;
    var target = 0;
    if (amount < 0) {
      for (var index = 0; index < frames.length; index++) {
        var entry = frames[index]!;
        if (entry.history.index <= 0) continue;
        if (
          chosen === null ||
          entry.history.entries[entry.history.index]!.seq >
            chosen.history.entries[chosen.history.index]!.seq
        ) {
          chosen = entry;
        }
      }
      if (chosen === null) return false;
      target = chosen.history.index - 1;
    } else {
      for (var index = 0; index < frames.length; index++) {
        var entry = frames[index]!;
        if (entry.history.index >= entry.history.entries.length - 1) continue;
        if (
          chosen === null ||
          entry.history.entries[entry.history.index + 1]!.seq <
            chosen.history.entries[chosen.history.index + 1]!.seq
        ) {
          chosen = entry;
        }
      }
      if (chosen === null) return false;
      target = chosen.history.index + 1;
    }
    var selected = chosen;
    if (target < 0 || target >= selected.history.entries.length) return false;
    var restored = restoreFrameHistoryEntry(
      selected.frame,
      selected.history.entries[target]!,
      target,
    );
    if (restored) {
      try {
        var event = new Event('popstate');
        globalThis.dispatchEvent(event);
      } catch (error) {}
    }
    return restored;
  };

  (zipHost as unknown as Record<string, unknown>)['__zipFrameHistoryGo'] = function (
    delta: unknown,
  ) {
    var frame = globalThis.frameElement as FrameElement;
    if (
      frame !== undefined &&
      frame !== null &&
      globalThis.parent &&
      (globalThis.parent as unknown) !== globalThis &&
      typeof (globalThis.parent as unknown as { __zipFrameHistoryTraverse?: unknown })
        .__zipFrameHistoryTraverse === 'function'
    ) {
      return (
        globalThis.parent as unknown as {
          __zipFrameHistoryTraverse: (frame: unknown, delta: unknown) => unknown;
        }
      ).__zipFrameHistoryTraverse(frame, delta);
    }
    return false;
  };

  windowState(globalThis)['navigateFrameElement'] = function (
    frame: FrameElement,
    url: unknown,
    options?: NavigateFrameOptions,
  ) {
    navigateFrame(frame, url, options);
  };
}
