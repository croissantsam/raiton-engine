// Finishes a frame document: metadata, policies, window accessors, history
// and scripts.
import { host as zipHost } from 'zip:host';
import { windowState } from '../../../shared/window-state';
import { DOCUMENTS, FRAMES_OF, ROOTS, WINDOWS, plainGet } from './state';
import { parseLocation, recordFrameHistory } from './history';
import { installLocation } from './location';
import { referrerPageUrl } from './url-policy';
import { runScripts } from './frames';
import { primeFrames } from './refresh';
import type {
  FrameDocument,
  FrameElement,
  FrameResource,
  FrameWindow,
  ParsedDocument,
} from './types';

export interface FrameFinishInput {
  frame: FrameElement;
  window_: FrameWindow;
  document_: FrameDocument;
  parsed: ParsedDocument;
  source: string;
  url: string;
  isSrcdoc: boolean;
  isJavascript: boolean;
  finalUrl: string;
  loadUrl: string;
  pageUrl: string;
  requestPolicy: string;
  content: FrameResource | null;
  referrer: string;
  responsePolicy: string | null;
  responsePermissionsPolicy: string | null;
  frameCspBlocked: boolean;
  text: string;
  requiredCsp: string;
  responseReportingEndpoints: string | null;
  responseReportTo: string | null;
  responseCsp: string | null;
  responseCspReportOnly: string | null;
  responseRefresh: string | null;
  access: [string, string, boolean];
}

export function finishFrameNavigation(input: FrameFinishInput): void {
  var frame = input.frame;
  var window_ = input.window_;
  var document_ = input.document_;
  var parsed = input.parsed;
  var source = input.source;
  var url = input.url;
  var isSrcdoc = input.isSrcdoc;
  var isJavascript = input.isJavascript;
  var finalUrl = input.finalUrl;
  var loadUrl = input.loadUrl;
  var pageUrl = input.pageUrl;
  var requestPolicy = input.requestPolicy;
  var content = input.content;
  var referrer = input.referrer;
  var responsePolicy = input.responsePolicy;
  var responsePermissionsPolicy = input.responsePermissionsPolicy;
  var frameCspBlocked = input.frameCspBlocked;
  var requiredCsp = input.requiredCsp;
  var responseReportingEndpoints = input.responseReportingEndpoints;
  var responseReportTo = input.responseReportTo;
  var responseCsp = input.responseCsp;
  var responseCspReportOnly = input.responseCspReportOnly;
  var responseRefresh = input.responseRefresh;
  var text = input.text;
  var access = input.access;
  var document_ = window_.document;
  var locationWindow = window_ as unknown as FrameWindow;
  try {
    Object.defineProperty(document_, 'location', {
      get: function () {
        return locationWindow.location;
      },
      set: function (value: unknown) {
        locationWindow.location = value as unknown as Location;
      },
      enumerable: false,
      configurable: true,
    });
  } catch (error) {}
  if (typeof text === 'string') {
    document_.__zipSourceHTML = text;
  }
  if (responsePermissionsPolicy !== null) {
    (document_ as unknown as Record<string, unknown>)['__zipPermissionsPolicy'] =
      responsePermissionsPolicy;
  } else if (frameCspBlocked) {
    (document_ as unknown as Record<string, unknown>)['__zipPermissionsPolicy'] = '';
  }
  if (url !== '' && url !== 'about:blank' && !isJavascript && source.slice(0, 4) === 'src:') {
    document_.__zipReferrerPolicy = responsePolicy === null ? '' : responsePolicy;
  } else {
    var parentDocument = (frame.ownerDocument || globalThis.document) as FrameDocument;
    var inheritedPolicy =
      parentDocument && typeof parentDocument.__zipReferrerPolicy === 'string'
        ? parentDocument.__zipReferrerPolicy
        : '';
    var entryPolicy = null;
    try {
      if (frame.__zipNavigationEntryPolicy !== undefined) {
        entryPolicy = String(frame.__zipNavigationEntryPolicy);
        delete frame.__zipNavigationEntryPolicy;
      }
    } catch (error) {}
    var popupPolicy =
      frame.__zipPopup === true &&
      typeof frame.__zipPopupPolicy === 'string' &&
      frame.__zipPopupPolicy !== ''
        ? frame.__zipPopupPolicy
        : null;
    document_.__zipReferrerPolicy =
      popupPolicy !== null ? popupPolicy : entryPolicy !== null ? entryPolicy : inheritedPolicy;
  }
  document_.__zipEntryReferrerPolicy = document_.__zipReferrerPolicy;
  if (typeof windowState(window_)['navigationReset'] === 'function') {
    (windowState(window_)['navigationReset'] as (...args: unknown[]) => unknown)(1);
  }
  if (typeof windowState(window_)['historyReset'] === 'function') {
    (windowState(window_)['historyReset'] as (...args: unknown[]) => unknown)(1);
  }
  var transfer = frame.__zipNavigationTransfer as
    | { mode?: string; targetIndex?: unknown }
    | null
    | undefined;
  var performanceType = 'navigate';
  if (transfer !== undefined && transfer !== null) {
    if (transfer.mode === 'reload') performanceType = 'reload';
    else if (transfer.mode === 'traverse') performanceType = 'back_forward';
  }
  if (typeof window_.performance !== 'object' || window_.performance === null) {
    Object.defineProperty(window_, 'performance', {
      value: {
        now: function () {
          return Date.now();
        },
        mark: function () {},
        measure: function () {},
        getEntries: function () {
          return [];
        },
        getEntriesByName: function () {
          return [];
        },
        getEntriesByType: function (type: unknown) {
          if (type === 'navigation') {
            return [
              {
                name: (windowState(window_)['realmDocumentUrl'] as string) || '',
                entryType: 'navigation',
                type: performanceType,
              },
            ];
          }
          return [];
        },
      },
      writable: true,
      configurable: true,
    });
  }
  if (
    transfer !== undefined &&
    transfer !== null &&
    typeof windowState(window_)['navigationImport'] === 'function'
  ) {
    var importUrl = finalUrl !== '' ? finalUrl : url;
    if (importUrl === '')
      importUrl = (windowState(window_)['realmDocumentUrl'] as string) || 'about:blank';
    (windowState(window_)['navigationImport'] as (...args: unknown[]) => unknown)(
      transfer,
      importUrl,
      transfer.mode || 'push',
      transfer.targetIndex,
    );
    try {
      delete frame.__zipNavigationTransfer;
    } catch (error) {}
  }
  // A document that a browsing context loads accepts declarative shadow roots
  // in its parser, and in `document.write` of later markup.
  document_.__zipAllowDeclarativeShadowRoots = true;
  document_.__zipRequiredCSP = requiredCsp;
  // An empty frame document and a `srcdoc` document inherit the base URL of
  // the page that holds them; their own URL is `about:blank`.
  if (url === '' || url === 'about:blank' || isSrcdoc || isJavascript) {
    var embeddingBase = globalThis.document && globalThis.document.baseURI;
    if (typeof embeddingBase === 'string') {
      document_.__zipBaseURL = embeddingBase;
      document_.__zipFallbackBaseURL = embeddingBase;
    }
  }
  // `document.referrer` is the referrer computed for the request that loaded
  // this document, with the policy of the loading document and the override
  // of the element that started the load. A frame that answers with its own
  // `Referrer-Policy` field uses it; an empty or `srcdoc` frame inherits the
  // policy of the document that holds it.
  if (url === '' || url === 'about:blank') {
    // An initial empty document and a `srcdoc` document take the address of
    // the document that embeds them as their referrer, unredacted, as the
    // standard says for a local scheme. A popup whose opener has already
    // navigated to `about:` has no URL to inherit.
    referrer = referrerPageUrl();
    if (frame.__zipPopup === true && referrer.indexOf('about:') === 0) {
      referrer = '';
    }
    if (frame.__zipPopup === true && typeof frame.__zipPopupReferrer === 'string') {
      referrer = frame.__zipPopupReferrer;
    }
  } else if (
    content !== null &&
    content !== undefined &&
    pageUrl !== '' &&
    typeof zipHost.__zipReferrerFor === 'function'
  ) {
    // Each hop of a redirect chain strips the referrer of the hop before,
    // as the network layer does, so `document.referrer` and the sent
    // `Referer` field agree.
    var hopList =
      typeof content.urlList === 'string' && content.urlList !== ''
        ? content.urlList.split('\n')
        : [finalUrl !== '' ? finalUrl : loadUrl];
    var currentReferrer = pageUrl;
    for (var hopIndex = 0; hopIndex < hopList.length; hopIndex++) {
      if (hopList[hopIndex] === '') continue;
      currentReferrer = String(
        zipHost.__zipReferrerFor(currentReferrer, requestPolicy, hopList[hopIndex]) || '',
      );
      if (currentReferrer === '') break;
    }
    referrer = currentReferrer;
  }
  document_.__zipReferrer = typeof referrer === 'string' ? referrer : '';
  if (responseReportingEndpoints !== null) {
    document_.__zipReportingEndpoints = responseReportingEndpoints;
  }
  if (responseReportTo !== null) {
    document_.__zipReportTo = responseReportTo;
  }
  var secureParentDoc = frame.ownerDocument || globalThis.document;
  var secureInherit =
    isSrcdoc ||
    url === '' ||
    url === 'about:blank' ||
    /^blob:/i.test(url) ||
    /^data:/i.test(url) ||
    isJavascript;
  if (typeof windowState(window_)['secureContextFromUrl'] === 'function') {
    if (secureInherit) {
      document_.__zipSecureContext =
        typeof windowState(window_)['secureContextOf'] === 'function'
          ? (windowState(window_)['secureContextOf'] as (...args: unknown[]) => unknown)(
              secureParentDoc,
            ) === true
          : true;
    } else {
      // A secure URL is not enough: every ancestor must be a secure context
      // too (an HTTPS iframe in an HTTP page is not a secure context).
      var ownSecure =
        (windowState(window_)['secureContextFromUrl'] as (...args: unknown[]) => unknown)(
          finalUrl !== '' ? finalUrl : url,
        ) === true;
      var ancestorsSecure = true;
      if (ownSecure && typeof windowState(window_)['secureContextOf'] === 'function') {
        ancestorsSecure =
          (windowState(window_)['secureContextOf'] as (...args: unknown[]) => unknown)(
            secureParentDoc,
          ) === true;
      }
      document_.__zipSecureContext = ownSecure && ancestorsSecure;
    }
  }
  if (typeof windowState(window_)['cspAddPolicy'] === 'function') {
    var policyParent = frame.ownerDocument || globalThis.document;
    var inherit =
      isSrcdoc ||
      url === '' ||
      url === 'about:blank' ||
      /^blob:/i.test(url) ||
      /^data:/i.test(url) ||
      isJavascript;
    if (inherit && typeof window_.__zipCSPInherit === 'function') {
      window_.__zipCSPInherit(policyParent, document_);
    }
    if (responseCsp !== null) {
      var enforceList = responseCsp.split('\n');
      for (var cspIndex = 0; cspIndex < enforceList.length; cspIndex++) {
        if (enforceList[cspIndex] !== '') {
          (windowState(window_)['cspAddPolicy'] as (...args: unknown[]) => unknown)(
            document_,
            enforceList[cspIndex],
            'enforce',
            'header',
          );
        }
      }
    }
    if (responseCspReportOnly !== null) {
      var reportList = responseCspReportOnly.split('\n');
      for (var reportIndex = 0; reportIndex < reportList.length; reportIndex++) {
        if (reportList[reportIndex] !== '') {
          (windowState(window_)['cspAddPolicy'] as (...args: unknown[]) => unknown)(
            document_,
            reportList[reportIndex],
            'report-only',
            'header',
          );
        }
      }
    }
  }
  if (typeof zipHost.__zipProcessDocumentMetas === 'function') {
    zipHost.__zipProcessDocumentMetas(document_);
  }
  document_.__zipEntryReferrerPolicy = document_.__zipReferrerPolicy;
  if (typeof windowState(window_)['processDocumentStylesheets'] === 'function') {
    (windowState(window_)['processDocumentStylesheets'] as (...args: unknown[]) => unknown)(
      document_,
    );
  }
  if (responseRefresh !== null) {
    document_.__zipRefreshHeader = responseRefresh;
  }
  if (document_.__zipCompatMode === undefined) {
    document_.__zipCompatMode = document_.doctype === null ? 'BackCompat' : 'CSS1Compat';
  }
  FRAMES_OF.set(document_, frame);
  var frameName = plainGet(frame, 'name');
  frameName = frameName === null ? '' : String(frameName);
  Object.defineProperty(window_, 'name', {
    get: function () {
      return frameName;
    },
    set: function (value) {
      frameName = String(value);
    },
    enumerable: true,
    configurable: true,
  });
  // `opener` is an own accessor on a frame window: it answers null, and the
  // first write replaces it with a data property, as a `WindowProxy` does.
  // The setter writes to the window itself, not to its `this`: a page saves
  // the accessor and calls it, as the WPT case does.
  var openerWindow = window_;
  var popupOpener = frame.__zipPopupOpener;
  var initialOpener = popupOpener === undefined ? null : popupOpener;
  Object.defineProperty(window_, 'opener', {
    get: function () {
      return initialOpener;
    },
    set: function (value) {
      Object.defineProperty(openerWindow, 'opener', {
        value: value,
        writable: true,
        enumerable: true,
        configurable: true,
      });
    },
    enumerable: true,
    configurable: true,
  });
  // Focus of a frame window focuses the frame element of the page that holds
  // it, so `document.activeElement` names that element.
  Object.defineProperty(window_, 'focus', {
    value: function focus() {
      // A fenced frame follows the fenced focus rule; this hook answers true
      // when it took the call.
      var fencedFocus = windowState(window_)['fencedWindowFocus'] as (() => unknown) | undefined;
      if (typeof fencedFocus === 'function' && fencedFocus() === true) {
        return;
      }
      var element = frame as unknown as { focus?: unknown };
      if (typeof element.focus === 'function') {
        (element.focus as () => void)();
      }
    },
    writable: true,
    configurable: true,
  });
  var guardAccessors = windowState(window_)['guardWindowAccessors'];
  if (typeof guardAccessors === 'function') {
    (guardAccessors as (names: string[]) => void)([
      'name',
      'opener',
      'parent',
      'top',
      'performance',
      'focus',
    ]);
  }
  windowState(window_)['frameActive'] = true;
  WINDOWS.set(frame, window_);
  DOCUMENTS.set(frame, document_);
  ROOTS.set(frame, parsed.__node);
  // A self-initiated same-origin navigation keeps the storage access of the
  // document it replaces. Any other navigation starts without a grant.
  try {
    if (access[2] === true && access[1] !== '') {
      var newState = windowState(window_);
      if (
        typeof newState['storageAccessContext'] === 'function' &&
        typeof newState['storageAccessGrant'] === 'function'
      ) {
        var newContext = (
          newState['storageAccessContext'] as () => {
            origin?: unknown;
            hasAccess?: unknown;
          }
        )();
        if (newContext && newContext.origin === access[1] && newContext.hasAccess !== true) {
          (newState['storageAccessGrant'] as () => void)();
        }
      }
    }
  } catch (error) {}
  if (
    typeof frame.__zipReloadKey === 'string' &&
    typeof windowState(window_)['navigationReuse'] === 'function'
  ) {
    (windowState(window_)['navigationReuse'] as (...args: unknown[]) => unknown)(
      frame.__zipReloadKey,
      frame.__zipReloadId,
    );
  }
  if (
    typeof windowState(window_)['navigationReuse'] === 'function' &&
    transfer !== undefined &&
    transfer !== null &&
    transfer.mode === 'reload'
  ) {
    var currentEntry = window_.navigation && window_.navigation.currentEntry;
    if (currentEntry) {
      (windowState(window_)['navigationReuse'] as (...args: unknown[]) => unknown)(
        currentEntry.key,
        currentEntry.id,
      );
    }
  }
  try {
    delete frame.__zipReloadKey;
    delete frame.__zipReloadId;
  } catch (error) {}
  if (
    !isSrcdoc &&
    !isJavascript &&
    (url === '' || url === 'about:blank') &&
    frame.__zipPopup !== true
  ) {
    // An empty frame owns an `about:blank` document, so its window reports
    // `about:blank`, not the address of the page that holds it.
    windowState(window_)['realmDocumentUrl'] = 'about:blank';
    installLocation(window_, frame, parseLocation('about:blank', 'about:blank'), 'about:blank');
  }
  var historyMode = 'push';
  var historyTargetIndex = -1;
  if (transfer !== undefined && transfer !== null) {
    if (typeof transfer.mode === 'string' && transfer.mode !== '') {
      historyMode = transfer.mode;
    }
    if (typeof transfer.targetIndex === 'number') {
      historyTargetIndex = transfer.targetIndex;
    }
  }
  recordFrameHistory(
    frame,
    window_,
    document_,
    parsed.__node,
    source,
    historyMode,
    historyTargetIndex,
  );
  if (frame.__zipPopupOpener !== undefined && frame.__zipPopupOpener !== null) {
    // A popup opens before its opener script returns, as a browser navigation
    // starts as a task; its scripts run when its load fires.
    (document_ as unknown as { __zipScriptsDeferred?: boolean }).__zipScriptsDeferred = true;
  } else {
    runScripts(frame);
  }
  // Child frames belong to the realm of this document, so their parent and
  // event source are this frame, not the page that built the outer frame.
  if (typeof window_.__zipPrimeFrames === 'function') {
    window_.__zipPrimeFrames(document_);
  } else {
    primeFrames(document_);
  }
  windowState(window_)['documentLoaded'] = true;
}
