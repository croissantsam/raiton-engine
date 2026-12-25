// Resolves a frame source into its URL, referrer, CSP and request policy.
import { host as zipHost } from 'zip:host';
import { windowState } from '../../../shared/window-state';
import { plainGet, SUBMISSIONS } from './state';
import { frameStorageAccess } from './storage-access';
import { serviceWorkerFrameResource } from './service-worker';
import { combineRequiredCsp, validRequiredCsp } from './csp-host';
import type { FrameDocument, FrameElement, FrameResource } from './types';
import { frameRequestPolicy, referrerPageUrl, upgradesInsecureRequests } from './url-policy';

export type FrameSubmission = { contentType?: unknown; body?: unknown } | null | undefined;

export interface FrameRequestPlan {
  url: string;
  isSrcdoc: boolean;
  isJavascript: boolean;
  path: string;
  loadUrl: string;
  pageUrl: string;
  access: [string, string, boolean];
  requestPolicy: string;
  referrer: string;
  submission: FrameSubmission;
  parentCspDocument: FrameDocument;
  requiredCsp: string;
  frameCspBlocked: boolean;
  frameDirective: string;
  popupFrame: boolean;
  swIntercepted: FrameResource | null;
  content: FrameResource | null;
}

export function planFrameRequest(frame: FrameElement, source: string): FrameRequestPlan {
  var url = source.slice(0, 4) === 'src:' ? source.slice(4) : '';
  var isSrcdoc = source.slice(0, 7) === 'srcdoc:';
  var isJavascript = source.slice(0, 4) === 'src:' && /^javascript:/i.test(url);
  var path = url.split('?')[0]!.split('#')[0]!;
  var loadUrl = url;
  if (url !== '' && url !== 'about:blank' && !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(url)) {
    var embedding = globalThis.document && globalThis.document.baseURI;
    if (typeof embedding === 'string' && embedding !== '') {
      try {
        loadUrl = new globalThis.URL(url, embedding).href;
      } catch (error) {}
    }
  }
  var pageUrl = referrerPageUrl();
  var access = frameStorageAccess(frame, url, pageUrl);
  // An empty popup window inherits the origin of the page that opened it, so a
  // navigation from the popup has that page as its client.
  if (pageUrl === '' || pageUrl === 'about:blank' || pageUrl === 'about:srcdoc') {
    var inheritingOpener = frame.__zipPopupOpener as
      | { location?: { href?: unknown } }
      | null
      | undefined;
    if (inheritingOpener !== null && inheritingOpener !== undefined) {
      var openerHref = inheritingOpener.location && inheritingOpener.location.href;
      if (
        typeof openerHref === 'string' &&
        openerHref !== '' &&
        openerHref !== 'about:blank' &&
        openerHref !== 'about:srcdoc'
      ) {
        pageUrl = openerHref;
      }
    }
  }
  try {
    if (
      typeof frame.__zipNavigationReferrerUrl === 'string' &&
      frame.__zipNavigationReferrerUrl !== ''
    ) {
      if (
        frame.__zipNavigationReferrerUrl !== 'about:blank' &&
        frame.__zipNavigationReferrerUrl !== 'about:srcdoc'
      ) {
        pageUrl = frame.__zipNavigationReferrerUrl;
      }
      delete frame.__zipNavigationReferrerUrl;
    }
  } catch (error) {}
  var frameSandbox = plainGet(frame, 'sandbox');
  if (frameSandbox !== null) {
    var sandboxTokens = String(frameSandbox)
      .toLowerCase()
      .split(/[\t\n\f\r ]+/);
    if (sandboxTokens.indexOf('allow-same-origin') === -1) pageUrl = '';
  }
  var originalLoadUrl = loadUrl;
  var frameMixedBlocked = false;
  var popupNavigation = frame.__zipPopupOpener !== undefined && frame.__zipPopupOpener !== null;
  if (
    !popupNavigation &&
    typeof zipHost.__zipMixedContentURL === 'function' &&
    loadUrl !== '' &&
    loadUrl !== 'about:blank'
  ) {
    var mixedFrameUrl = zipHost.__zipMixedContentURL(
      loadUrl,
      'frame',
      frame.ownerDocument || globalThis.document,
    );
    if (mixedFrameUrl === null) {
      frameMixedBlocked = true;
    } else {
      loadUrl = mixedFrameUrl as string;
    }
  } else if (
    !popupNavigation &&
    /^http:\/\//i.test(loadUrl) &&
    upgradesInsecureRequests(globalThis.document)
  ) {
    loadUrl = 'https://' + loadUrl.slice(7);
  }
  var requestPolicy = frameRequestPolicy(frame);
  var referrer = '';
  if (
    loadUrl !== '' &&
    loadUrl !== 'about:blank' &&
    pageUrl !== '' &&
    typeof zipHost.__zipReferrerFor === 'function'
  ) {
    referrer = String(zipHost.__zipReferrerFor(pageUrl, requestPolicy, loadUrl));
  }
  var submission = SUBMISSIONS.get(frame) as FrameSubmission;
  SUBMISSIONS.delete(frame);
  var parentCspDocument = (frame.ownerDocument || globalThis.document) as FrameDocument;
  var parentRequiredCsp = '';
  if (
    parentCspDocument !== null &&
    parentCspDocument !== undefined &&
    typeof parentCspDocument.__zipRequiredCSP === 'string'
  ) {
    parentRequiredCsp = parentCspDocument.__zipRequiredCSP;
  }
  var ownRequiredCsp = '';
  try {
    var ownAttr = typeof frame.getAttribute === 'function' ? frame.getAttribute('csp') : null;
    if (ownAttr !== null && ownAttr !== undefined) {
      ownRequiredCsp = validRequiredCsp(String(ownAttr));
    }
  } catch (error) {
    ownRequiredCsp = '';
  }
  var requiredCsp = combineRequiredCsp(parentRequiredCsp, ownRequiredCsp);
  var frameCspBlocked = false;
  var frameDirective =
    frame.localName === 'object' || frame.localName === 'embed' ? 'object-src' : 'frame-src';
  if (
    source.slice(0, 4) === 'src:' &&
    url !== '' &&
    url !== 'about:blank' &&
    !isJavascript &&
    typeof zipHost.__zipCSPAllowFetch === 'function' &&
    parentCspDocument !== null &&
    parentCspDocument !== undefined
  ) {
    var blockedOriginal =
      zipHost.__zipCSPAllowFetch(parentCspDocument, frameDirective, originalLoadUrl, {
        effective: frameDirective,
        element: frame,
      }) === false;
    if (originalLoadUrl !== loadUrl) {
      frameCspBlocked =
        zipHost.__zipCSPAllowFetch(parentCspDocument, frameDirective, loadUrl, {
          effective: frameDirective,
          element: frame,
          blockedURI: originalLoadUrl,
        }) === false;
    } else {
      frameCspBlocked = blockedOriginal;
    }
    if (frameCspBlocked) {
      try {
        frame.__zipCspBlocked = true;
      } catch (error) {}
    }
  }
  if (frameMixedBlocked) {
    frameCspBlocked = true;
    try {
      frame.__zipMixedBlocked = true;
    } catch (error) {}
  }
  if (
    !frameCspBlocked &&
    !isJavascript &&
    !isSrcdoc &&
    (frame.localName === 'object' || frame.localName === 'embed') &&
    (url === '' || url === 'about:blank') &&
    typeof zipHost.__zipCSPAllowFetch === 'function' &&
    parentCspDocument !== null &&
    parentCspDocument !== undefined &&
    zipHost.__zipCSPAllowFetch(parentCspDocument, 'object-src', url, {
      effective: 'object-src',
      element: frame,
    }) === false
  ) {
    frameCspBlocked = true;
    try {
      frame.__zipCspBlocked = true;
    } catch (error) {}
  }
  // A popup window is held by a hidden `iframe`, but its request is a
  // top-level navigation of a document.
  var popupFrame =
    (frame as unknown as { __zipPopup?: boolean }).__zipPopup === true ||
    ((frame as unknown as { __zipPopupOpener?: unknown }).__zipPopupOpener !== undefined &&
      (frame as unknown as { __zipPopupOpener?: unknown }).__zipPopupOpener !== null);
  var frameDestination = popupFrame ? 'document' : frame.localName;
  var swIntercepted: FrameResource | null = null;
  if (
    !frameCspBlocked &&
    source.slice(0, 4) === 'src:' &&
    url !== '' &&
    url !== 'about:blank' &&
    (submission === undefined || submission === null)
  ) {
    swIntercepted = serviceWorkerFrameResource(loadUrl);
  }
  var content =
    swIntercepted !== null
      ? swIntercepted
      : !frameCspBlocked &&
          typeof zipHost.__zipLoadFrameResource === 'function' &&
          source.slice(0, 4) === 'src:' &&
          url !== '' &&
          url !== 'about:blank'
        ? submission !== undefined && submission !== null
          ? (zipHost.__zipLoadFrameResource(
              loadUrl,
              pageUrl,
              requestPolicy,
              'POST',
              submission.contentType,
              submission.body,
              requiredCsp,
              frameDestination,
              windowState(globalThis)['userActivationActive'] === true,
              access[0],
              access[1],
              access[2],
            ) as FrameResource)
          : (zipHost.__zipLoadFrameResource(
              loadUrl,
              pageUrl,
              requestPolicy,
              undefined,
              undefined,
              undefined,
              requiredCsp,
              frameDestination,
              windowState(globalThis)['userActivationActive'] === true,
              access[0],
              access[1],
              access[2],
            ) as FrameResource)
        : null;
  return {
    url: url,
    isSrcdoc: isSrcdoc,
    isJavascript: isJavascript,
    path: path,
    loadUrl: loadUrl,
    pageUrl: pageUrl,
    access: access,
    requestPolicy: requestPolicy,
    referrer: referrer,
    submission: submission,
    parentCspDocument: parentCspDocument as FrameDocument,
    requiredCsp: requiredCsp,
    frameCspBlocked: frameCspBlocked,
    frameDirective: frameDirective,
    popupFrame: popupFrame,
    swIntercepted: swIntercepted,
    content: content,
  };
}
