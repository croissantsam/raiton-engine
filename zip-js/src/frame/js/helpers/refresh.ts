import { windowState } from '../../../shared/window-state';
import { host as zipHost } from 'zip:host';
import { fire, reset } from './frames';
import { navigateFrame } from './history';
import { lazyDeferred, sourceOf } from './lifecycle';
import {
  DOCUMENTS,
  FIRED,
  INSERTING,
  MOVED,
  NAVIGATING,
  PENDING,
  ROOTS,
  SOURCES,
  SRCDOC_BLOCKED,
  WINDOWS,
} from './state';
import { isFrame } from './tree';
import type { FrameDocument, FrameElement, FrameWindow } from './types';
import { referrerPageUrl } from './url-policy';

export function parseRefresh(text: unknown): { delay: number; target: string } | null {
  var input = String(text);
  var length = input.length;
  var index = 0;
  function skipWhitespace(): void {
    while (index < length && /[\t\n\f\r ]/.test(input.charAt(index))) index++;
  }
  skipWhitespace();
  var digitsStart = index;
  while (index < length && input.charAt(index) >= '0' && input.charAt(index) <= '9') index++;
  var integerPart = input.slice(digitsStart, index);
  var fractionPart = '';
  // A single period separates the fractional digits; any later period ends
  // the number and is ignored.
  if (index < length && input.charAt(index) === '.') {
    index++;
    var fractionStart = index;
    while (index < length && input.charAt(index) >= '0' && input.charAt(index) <= '9') index++;
    fractionPart = input.slice(fractionStart, index);
  }
  if (integerPart === '' && fractionPart === '') return null;
  var seconds = Number(integerPart === '' ? '0' : integerPart);
  if (fractionPart !== '') seconds += Number('0.' + fractionPart);
  // Skip the rest of the time clause up to the separator.
  while (index < length && input.charAt(index) !== ';' && input.charAt(index) !== ',') index++;
  var target = '';
  if (index < length) {
    index++;
    skipWhitespace();
    if (input.slice(index, index + 3).toLowerCase() === 'url') {
      index += 3;
      skipWhitespace();
      if (index < length && input.charAt(index) === '=') {
        index++;
        skipWhitespace();
        target = input.slice(index).trim();
      }
    } else {
      target = input.slice(index).trim();
    }
  }
  if (
    target.length >= 2 &&
    ((target.charAt(0) === '"' && target.charAt(target.length - 1) === '"') ||
      (target.charAt(0) === "'" && target.charAt(target.length - 1) === "'"))
  ) {
    target = target.slice(1, -1);
  }
  var delay = Math.round(seconds * 1000);
  if (!(delay >= 0)) delay = 0;
  return { delay: delay, target: target };
}

// A refresh reloads the frame at its target, or reloads it in place when the
// target is empty. The request uses the refreshing document as referrer and
// its referrer policy.
export function scheduleRefresh(
  frame: FrameElement,
  window_: FrameWindow,
  document_: FrameDocument | null | undefined,
  parsed: { delay: number; target: string } | null,
): void {
  if (parsed === null) return;
  var delay = parsed.delay;
  var target = parsed.target;
  var reloadWindow = window_;
  var refresh = function () {
    try {
      if (frame.isConnected === false) return;
      if (target === '') {
        if (reloadWindow.navigation && typeof reloadWindow.navigation.reload === 'function') {
          reloadWindow.navigation.reload();
        }
        return;
      }
      var docUrl = '';
      try {
        if (
          document_ &&
          typeof document_.URL === 'string' &&
          document_.URL !== '' &&
          document_.URL !== 'about:blank' &&
          document_.URL !== 'about:srcdoc'
        ) {
          docUrl = document_.URL;
        }
      } catch (error) {}
      if (docUrl === '') docUrl = referrerPageUrl();
      var resolved = target;
      try {
        resolved = new globalThis.URL(target, docUrl || undefined).href;
      } catch (error) {}
      var policy =
        typeof zipHost.__zipReferrerPolicyOf === 'function'
          ? zipHost.__zipReferrerPolicyOf(document_)
          : 'strict-origin-when-cross-origin';
      navigateFrame(frame, resolved, {
        mode: 'replace',
        referrerUrl: docUrl,
        referrerPolicy: policy,
      });
    } catch (error) {}
  };
  if (typeof setTimeout === 'function') {
    setTimeout(refresh, delay);
  } else {
    refresh();
  }
}

// A meta refresh or a `Refresh` response header navigates the frame after
// its delay.
export function scheduleMetaRefresh(
  frame: FrameElement,
  window_: FrameWindow | null | undefined,
): void {
  if (window_ === undefined || window_ === null) return;
  var document_ = DOCUMENTS.get(frame) as FrameDocument | undefined;
  if (document_ === undefined || document_ === null) return;
  try {
    if (typeof document_.__zipRefreshHeader === 'string') {
      var headerRefresh = document_.__zipRefreshHeader;
      delete document_.__zipRefreshHeader;
      scheduleRefresh(frame, window_, document_, parseRefresh(headerRefresh));
      return;
    }
  } catch (error) {}
  if (typeof document_.querySelectorAll !== 'function') return;
  var metas: NodeListOf<Element> | null = null;
  try {
    metas = document_.querySelectorAll('meta[http-equiv]');
  } catch (error) {
    return;
  }
  for (var index = 0; index < metas.length; index++) {
    var meta = metas[index]!;
    var equiv: string | null = null;
    var content: string | null = null;
    try {
      equiv = meta.getAttribute('http-equiv');
      content = meta.getAttribute('content');
    } catch (error) {
      continue;
    }
    if (equiv === null || String(equiv).trim().toLowerCase() !== 'refresh') {
      continue;
    }
    if (content === null) continue;
    var parsed = parseRefresh(content);
    if (parsed === null) continue;
    scheduleRefresh(frame, window_, document_, parsed);
    return;
  }
}

export function schedule(frame: FrameElement): void {
  if (SRCDOC_BLOCKED.has(frame)) {
    SRCDOC_BLOCKED.delete(frame);
    return;
  }
  INSERTING.delete(frame);
  var moved = MOVED.delete(frame);
  if (moved) {
    // A frame that moved to another place in the document reloads, so its
    // old document and its old load are gone.
    var oldWindow = WINDOWS.get(frame) as FrameWindow | undefined;
    if (oldWindow !== undefined && oldWindow !== null) {
      windowState(oldWindow)['frameActive'] = false;
    }
    DOCUMENTS.delete(frame);
    WINDOWS.delete(frame);
    ROOTS.delete(frame);
    FIRED.delete(frame);
    PENDING.delete(frame);
    SOURCES.delete(frame);
  }
  var navigating = NAVIGATING.has(frame);
  var source = sourceOf(frame);
  if (frame.__zipCspBlockedSource === source && FIRED.get(frame) === source) {
    try {
      delete frame.__zipForceReload;
    } catch (error) {}
    return;
  }
  if (frame.__zipForceReload === true) {
    try {
      delete frame.__zipForceReload;
    } catch (error) {}
    SOURCES.delete(frame);
    FIRED.delete(frame);
    PENDING.delete(frame);
  }
  if (lazyDeferred(frame)) {
    return;
  }
  if (PENDING.get(frame) === source || FIRED.get(frame) === source) {
    return;
  }
  if (!frame.isConnected) {
    return;
  }
  PENDING.set(frame, source);
  var later =
    navigating && typeof setTimeout === 'function'
      ? function (callback: () => void) {
          setTimeout(callback, 0);
        }
      : function (callback: () => void) {
          void Promise.resolve().then(callback);
        };
  later(function () {
    PENDING.delete(frame);
    NAVIGATING.delete(frame);
    if (!frame.isConnected) {
      return;
    }
    if (sourceOf(frame) !== source || FIRED.get(frame) === source) {
      return;
    }
    if (SOURCES.get(frame) !== source) {
      reset(frame, source);
    }
    FIRED.set(frame, source);
    fire(frame, source);
  });
}

export function primeFrames(root: unknown): void {
  if (
    root === null ||
    root === undefined ||
    typeof (root as { querySelectorAll?: unknown }).querySelectorAll !== 'function'
  ) {
    return;
  }
  var frames = (
    root as { querySelectorAll: (selector: string) => NodeListOf<Element> }
  ).querySelectorAll('iframe,frame,object,embed,fencedframe');
  for (var index = 0; index < frames.length; index++) {
    var frame = frames[index]!;
    if (
      frame === null ||
      frame === undefined ||
      typeof frame !== 'object' ||
      frame.nodeType !== 1 ||
      !isFrame(frame)
    ) {
      continue;
    }
    schedule(frame);
  }
}
