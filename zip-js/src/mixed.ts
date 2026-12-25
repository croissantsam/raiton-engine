import { host as zipHost } from 'zip:host';
import { windowState } from './shared/window-state';
(function () {
  'use strict';

  interface MixedDocument {
    URL?: string;
    __zipBaseURL?: string;
    __zipSecureContext?: boolean;
    __zipUpgradeInsecureRequests?: boolean;
    defaultView?: MixedView | null;
    querySelectorAll?: (selector: string) => ArrayLike<MixedElement>;
  }
  interface MixedView {
    __zipSecureContext?: boolean;
    document?: MixedDocument | null;
  }
  interface MixedElement {
    getAttribute(name: string): string | null;
  }

  if ((zipHost.__zipMixedClasses as unknown) === true) {
    return;
  }
  (zipHost as unknown as { __zipMixedClasses: unknown }).__zipMixedClasses = true;

  function currentDocument(): MixedDocument | null {
    if (typeof document !== 'undefined' && document !== null && document !== undefined) {
      return document as unknown as MixedDocument;
    }
    return (zipHost.__zipCSPWorkerDocument as MixedDocument | null | undefined) || null;
  }

  function documentUrl(doc: MixedDocument | null | undefined): string {
    if (doc !== null && doc !== undefined) {
      if (
        typeof doc.URL === 'string' &&
        doc.URL !== '' &&
        doc.URL !== 'about:blank' &&
        doc.URL !== 'about:srcdoc'
      ) {
        return doc.URL;
      }
      if (typeof doc.__zipBaseURL === 'string' && doc.__zipBaseURL !== '') {
        return doc.__zipBaseURL;
      }
    }
    if (
      typeof globalThis.location === 'object' &&
      globalThis.location !== null &&
      typeof globalThis.location.href === 'string' &&
      globalThis.location.href !== '' &&
      globalThis.location.href !== 'about:blank' &&
      globalThis.location.href !== 'about:srcdoc'
    ) {
      return globalThis.location.href;
    }
    var realmUrl = windowState(globalThis)['realmDocumentUrl'];
    if (
      typeof realmUrl === 'string' &&
      realmUrl !== '' &&
      realmUrl !== 'about:blank' &&
      realmUrl !== 'about:srcdoc'
    ) {
      return realmUrl;
    }
    var here = globalThis.location && globalThis.location.href;
    return typeof here === 'string' && here !== '' ? here : '';
  }

  function secureFromUrl(url: unknown): boolean {
    if (typeof url !== 'string' || url === '') return false;
    if (typeof zipHost.__zipTrustworthyURL === 'function') {
      return zipHost.__zipTrustworthyURL(url) === true;
    }
    try {
      if (typeof globalThis.URL === 'function') {
        var parsed = new globalThis.URL(url);
        if (parsed.protocol === 'https:' || parsed.protocol === 'wss:') return true;
        if (parsed.protocol === 'http:' || parsed.protocol === 'ws:') {
          return (
            parsed.hostname === 'localhost' ||
            parsed.hostname === '127.0.0.1' ||
            parsed.hostname === '[::1]'
          );
        }
      }
    } catch (error) {}
    return false;
  }

  function inheritedView(): MixedView | null {
    try {
      if (globalThis.parent && (globalThis.parent as unknown) !== globalThis) {
        return globalThis.parent as unknown as MixedView;
      }
    } catch (error) {}
    try {
      if (globalThis.opener && globalThis.opener !== globalThis) {
        return globalThis.opener as unknown as MixedView;
      }
    } catch (error) {}
    return null;
  }

  function secureContextOf(
    doc: MixedDocument | null | undefined,
    view?: MixedView | Window | null,
  ): boolean | null {
    if (doc === undefined) doc = null;
    if (doc !== null && typeof doc.__zipSecureContext === 'boolean') {
      return doc.__zipSecureContext;
    }
    if (view === undefined) view = globalThis as unknown as MixedView;
    if (view && typeof (view as MixedView).__zipSecureContext === 'boolean') {
      return (view as MixedView).__zipSecureContext as boolean;
    }
    var url = documentUrl(doc);
    if (
      url !== '' &&
      url !== 'about:blank' &&
      url !== 'about:srcdoc' &&
      url.indexOf('data:') !== 0 &&
      url.indexOf('blob:') !== 0 &&
      url.indexOf('javascript:') !== 0
    ) {
      return secureFromUrl(url);
    }
    // A local-scheme document, a data: document and a blob: document inherit
    // the secure-context bit of their creator.
    if (doc !== null && doc.defaultView && doc.defaultView !== view) {
      var fromView = secureContextOf(null, doc.defaultView);
      if (fromView !== null) return fromView;
    }
    var parent = inheritedView();
    try {
      if (parent !== null) {
        var parentDoc = parent.document || null;
        var parentSecure = secureContextOf(parentDoc, parent);
        return parentSecure;
      }
    } catch (error) {}
    return false;
  }

  function hasUpgradeInsecure(doc: MixedDocument | null | undefined): boolean {
    if (doc !== null && doc !== undefined && doc.__zipUpgradeInsecureRequests === true) {
      return true;
    }
    var fallback = currentDocument();
    if (
      fallback !== null &&
      fallback !== doc &&
      (fallback as unknown as { __zipUpgradeInsecureRequests?: boolean })
        .__zipUpgradeInsecureRequests === true
    ) {
      return true;
    }
    var sources = [doc, fallback];
    for (var s = 0; s < sources.length; s++) {
      var source = sources[s];
      if (
        source === null ||
        source === undefined ||
        typeof source.querySelectorAll !== 'function'
      ) {
        continue;
      }
      try {
        var metas = source.querySelectorAll('meta');
        for (var index = 0; index < metas.length; index++) {
          var meta = metas[index] as MixedElement;
          var equiv = meta.getAttribute('http-equiv');
          if (equiv === null || String(equiv).trim().toLowerCase() !== 'content-security-policy') {
            continue;
          }
          var content = meta.getAttribute('content');
          if (
            content !== null &&
            /(^|;|\s)upgrade-insecure-requests(;|\s|$)/i.test(String(content))
          ) {
            return true;
          }
        }
      } catch (error) {}
    }
    return false;
  }

  function resolveTarget(url: unknown, base: string): string {
    var text = String(url);
    if (text === '') return '';
    if (typeof globalThis.URL === 'function' && base !== '') {
      try {
        return new globalThis.URL(text, base).href;
      } catch (error) {}
    }
    return text;
  }

  var state = windowState(globalThis);
  state['secureContextFromUrl'] = function (url: unknown) {
    return secureFromUrl(url);
  };
  state['secureContextOf'] = function (doc?: unknown) {
    return secureContextOf(
      doc === undefined ? currentDocument() : (doc as MixedDocument | null),
      globalThis as unknown as MixedView,
    );
  };

  // Returns the URL to request for `url` in `destination`, or null when mixed
  // content rules block it. An optionally blockable or upgrade-insecure
  // request returns the secure-scheme URL.
  (
    zipHost as unknown as {
      __zipMixedContentURL: (url: unknown, destination: unknown, doc?: unknown) => unknown;
    }
  ).__zipMixedContentURL = function (url: unknown, destination: unknown, doc?: unknown) {
    var source =
      doc === undefined || doc === null ? currentDocument() : (doc as MixedDocument | null);
    var base = documentUrl(source);
    var target = resolveTarget(url, base);
    if (target === '') return url;
    var secure = secureContextOf(source, globalThis as unknown as MixedView);
    if (secure === true && /^blob:/i.test(target)) {
      var inner = target.slice(5);
      if (inner.indexOf('null/') !== 0) {
        var innerTrustworthy =
          typeof zipHost.__zipTrustworthyURL === 'function'
            ? zipHost.__zipTrustworthyURL(inner) === true
            : /^https:/i.test(inner);
        if (!innerTrustworthy) return null;
      }
    }
    var upgradeAll = hasUpgradeInsecure(source);
    var action = 0;
    if (typeof zipHost.__zipMixedContentAction === 'function') {
      action = zipHost.__zipMixedContentAction(
        secure === true,
        target,
        String(destination || 'fetch'),
        upgradeAll === true,
      ) as number;
    } else {
      action = 0;
    }
    if (action === 2) return null;
    if (action === 1) {
      if (/^http:/i.test(target)) {
        return 'https:' + target.slice(5);
      }
      if (/^ws:/i.test(target)) {
        return 'wss:' + target.slice(3);
      }
    }
    return url;
  };

  try {
    Object.defineProperty(globalThis, 'isSecureContext', {
      get: function () {
        var secureContextOf = windowState(globalThis)['secureContextOf'] as
          | ((doc?: unknown) => boolean | null)
          | undefined;
        return typeof secureContextOf === 'function' ? secureContextOf(currentDocument()) : false;
      },
      enumerable: true,
      configurable: true,
    });
  } catch (error) {}
})();
