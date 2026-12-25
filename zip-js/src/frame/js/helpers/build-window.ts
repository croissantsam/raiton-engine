// Configures the window and location of a freshly opened frame realm.
import { host as zipHost } from 'zip:host';
import { windowState } from '../../../shared/window-state';
import { popupWindowRecord } from '../../../shared/window-management';
import { installFrameViewport } from './viewport';
import { TIMERS, plainGet } from './state';
import { installLocation, timerFor } from './location';
import { parseLocation } from './history';
import type { FrameDocument, FrameWindow } from './types';

export interface FrameWindowInput {
  frame: import('./types').FrameElement;
  window_: FrameWindow;
  responseType: string | null;
  responseCharset: string | null;
  url: string;
  isSrcdoc: boolean;
  isJavascript: boolean;
  finalUrl: string;
  pageUrl: string;
}

export function configureFrameWindow(input: FrameWindowInput): void {
  var frame = input.frame;
  var window_ = input.window_;
  var responseType = input.responseType;
  var responseCharset = input.responseCharset;
  var url = input.url;
  var isSrcdoc = input.isSrcdoc;
  var isJavascript = input.isJavascript;
  var finalUrl = input.finalUrl;
  var pageUrl = input.pageUrl;
  var firstBuild = frame.__zipBuiltOnce !== true;
  try {
    frame.__zipBuiltOnce = true;
  } catch (error) {}
  if (firstBuild && !isSrcdoc && (url === '' || url === 'about:blank')) {
    windowState(window_)['initialAboutBlank'] = true;
  }
  if (responseType !== null && responseType !== 'application/xml') {
    window_.document.__zipContentType = responseType;
  }
  if (responseCharset !== null) {
    window_.document.__zipCharset = responseCharset;
  }
  var sandbox = plainGet(frame, 'sandbox');
  if (sandbox !== null) {
    var sandboxTokens = String(sandbox)
      .toLowerCase()
      .split(/[\t\n\f\r ]+/);
    if (sandboxTokens.indexOf('allow-same-origin') === -1) {
      windowState(window_)['opaqueOrigin'] = true;
    }
  }
  if (frame.__zipCspOpaqueBlocked === true) {
    windowState(window_)['opaqueOrigin'] = true;
    window_.__zipCspOpaqueBlocked = true;
  }
  var popupFrame =
    frame.__zipPopup === true ||
    (frame.__zipPopupOpener !== undefined && frame.__zipPopupOpener !== null);
  // A popup is a top-level browsing context, so its top-level site is its own
  // and not the site of the page that opened it.
  if (popupFrame) windowState(window_)['topLevelContext'] = true;
  if (popupFrame) {
    // The window record of a popup comes from its features, the opener's
    // window-management permission and the opener's permissions policy.
    var popupFeatureText = (frame as unknown as { __zipPopupFeatures?: unknown })
      .__zipPopupFeatures;
    windowState(window_)['windowRecord'] = popupWindowRecord(
      frame.__zipPopupOpener,
      typeof popupFeatureText === 'string' ? popupFeatureText : '',
    );
  }
  // A frame realm that the harness drives opens its popups as child frames;
  // the page realm provides the hook and a real host leaves it absent.
  var pageOpenPopup = windowState(globalThis)['openPopupWindow'];
  if (typeof pageOpenPopup === 'function') {
    windowState(window_)['openPopupWindow'] = pageOpenPopup;
  }
  // The embedder window is the window of the document that holds the frame
  // element. A frame navigation can start in the old frame realm, so the
  // current global may be that old frame: read the real parent from the
  // owner document instead.
  var embedderWindow: FrameWindow = globalThis as unknown as FrameWindow;
  try {
    var ownerDocument = frame.ownerDocument as
      | (FrameDocument & { defaultView?: FrameWindow | null })
      | null
      | undefined;
    if (ownerDocument && ownerDocument.defaultView) {
      embedderWindow = ownerDocument.defaultView;
    }
  } catch (error) {}
  if (!embedderWindow || embedderWindow === window_) {
    embedderWindow = globalThis as unknown as FrameWindow;
  }
  try {
    console.log(
      'BUILDWINDOW frame=' +
        String(frame.localName) +
        ' globalIsTop=' +
        String((globalThis as unknown as { top?: unknown }).top === globalThis) +
        ' embedderIsTop=' +
        String((embedderWindow as unknown as { top?: unknown }).top === embedderWindow) +
        ' embedderIsGlobal=' +
        String((embedderWindow as unknown) === globalThis) +
        ' ownerView=' +
        String(
          !!(
            frame.ownerDocument &&
            (frame.ownerDocument as unknown as { defaultView?: unknown }).defaultView
          ),
        ),
    );
  } catch (error) {}
  Object.defineProperty(window_, 'parent', {
    value: popupFrame ? window_ : embedderWindow,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(window_, 'top', {
    value: popupFrame
      ? window_
      : (embedderWindow as unknown as { top?: FrameWindow }).top || embedderWindow,
    writable: true,
    configurable: true,
  });
  window_.frameElement = frame;
  // A fenced frame starts its own activation tree; an ordinary frame shares
  // the tree of the document that embeds it.
  if (frame.localName === 'fencedframe') {
    windowState(window_)['activationTree'] = {
      isActive: false,
      hasBeenActive: false,
    };
  } else {
    var parentActivation = windowState(globalThis)['activationTree'] as
      | { isActive?: boolean; hasBeenActive?: boolean }
      | undefined;
    if (parentActivation === undefined || parentActivation === null) {
      parentActivation = { isActive: false, hasBeenActive: false };
      windowState(globalThis)['activationTree'] = parentActivation;
    }
    windowState(window_)['activationTree'] = parentActivation;
  }
  installFrameViewport(frame, window_);
  for (var index = 0; index < TIMERS.length; index++) {
    var name = TIMERS[index]!;
    if (
      typeof (globalThis as unknown as Record<string, unknown>)[name] === 'function' &&
      typeof (window_ as unknown as Record<string, unknown>)[name] !== 'function'
    ) {
      (window_ as unknown as Record<string, unknown>)[name] = timerFor(name, window_);
    }
  }
  if (typeof window_.requestAnimationFrame !== 'function') {
    window_.requestAnimationFrame = function (
      callback: (this: FrameWindow, time: number) => unknown,
    ) {
      var frameWindow = window_ as FrameWindow;
      var run = function (time: number) {
        try {
          if (typeof zipHost.__zipProcessAutofocus === 'function') {
            zipHost.__zipProcessAutofocus(frameWindow.document);
          }
        } catch (error) {}
        if (typeof callback === 'function') callback.call(frameWindow, time);
      };
      if (typeof globalThis.requestAnimationFrame === 'function') {
        return globalThis.requestAnimationFrame(run);
      }
      if (typeof setTimeout === 'function') {
        return setTimeout(function () {
          run(Date.now());
        }, 0);
      }
      run(Date.now());
      return 0;
    };
    window_.cancelAnimationFrame = function (id: unknown) {
      if (typeof globalThis.cancelAnimationFrame === 'function') {
        globalThis.cancelAnimationFrame(id as number);
      }
    };
  }
  // A frame document has a URL of its own, and the cookie jar reads that
  // path, not the path of the page that holds the frame.
  if (url !== '' && !isJavascript) {
    try {
      var here = globalThis.location && globalThis.location.href;
      var target = finalUrl !== '' ? finalUrl : url;
      var hashAt = url.indexOf('#');
      var resolved =
        typeof here === 'string' && here !== ''
          ? new globalThis.URL(target, here)
          : new globalThis.URL(target);
      if (resolved.hash === '' && hashAt >= 0) {
        resolved.hash = url.slice(hashAt);
      }
      windowState(window_)['realmDocumentUrl'] = resolved.href;
      // A frame window reads the address of its own document, so a form
      // submission that navigates the frame shows its query there.
      installLocation(window_, frame, resolved, resolved.href);
    } catch (error) {}
  } else if (isSrcdoc) {
    windowState(window_)['realmDocumentUrl'] = 'about:srcdoc';
    installLocation(window_, frame, parseLocation('about:srcdoc', 'about:srcdoc'), 'about:srcdoc');
    // A srcdoc document inherits the origin of the page that holds it.
    if (windowState(window_)['opaqueOrigin'] !== true) {
      try {
        var srcdocBase = pageUrl !== '' ? pageUrl : String(globalThis.location.href);
        var srcdocOrigin = new globalThis.URL(srcdocBase).origin;
        if (srcdocOrigin !== 'null') {
          (window_ as unknown as { origin?: string }).origin = srcdocOrigin;
        }
      } catch (error) {}
    }
  } else {
    if (isJavascript) windowState(window_)['initialJavascriptUrl'] = true;
    // A frame with no source has the initial empty document, whose address
    // is `about:blank`, not the address of the page that holds it. The
    // window of the empty frame keeps the location of its page, because a
    // case that waits for a load skips `about:blank` and would never see the
    // load of its form submission.
    windowState(window_)['realmDocumentUrl'] = 'about:blank';
    var pageHref = globalThis.location && globalThis.location.href;
    if (frame.__zipPopup === true) {
      installLocation(window_, frame, parseLocation('about:blank', 'about:blank'), 'about:blank');
    } else if (typeof pageHref === 'string' && pageHref !== '') {
      installLocation(window_, frame, parseLocation(pageHref, pageHref), pageHref);
    } else {
      installLocation(window_, frame, parseLocation('about:blank', 'about:blank'), 'about:blank');
    }
  }
}
