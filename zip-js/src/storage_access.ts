// The Storage Access API Document methods and the StorageAccessHandle class.
// The document environment and the permission store live in Rust
// (`zip-js/src/storage_access.rs`); this module collects the raw window and
// frame facts of a receiver document and exposes the IDL surface.
import { host as zipHost } from 'zip:host';
import { windowState } from './shared/window-state';

(function () {
  'use strict';

  interface StorageAccessHost {
    __zipStorageAccessDescribe?: (doc: object, hints: object) => object;
    __zipStorageAccessHas?: (doc: object) => string;
    __zipStorageAccessRequest?: (doc: object, types?: unknown, userGesture?: boolean) => string;
    __zipStorageAccessPermissionGet?: (topSite: string, site: string) => string;
    __zipStorageAccessPermissionSet?: (topSite: string, site: string, state: string) => boolean;
    __zipStorageAccessPolicySet?: (
      origin: string,
      embeddingOrigin: string,
      blocked: boolean,
    ) => boolean;
    __zipStorageAccessGrant?: (doc: object) => void;
  }

  interface StorageAccessWindow {
    location?: { href?: unknown };
    frameElement?: {
      ownerDocument?: object | null;
      getAttribute?: (name: string) => string | null;
      isConnected?: unknown;
    } | null;
    top?: unknown;
    document?: object | null;
  }

  interface StorageAccessDocument {
    URL?: unknown;
    defaultView?: StorageAccessWindow | null;
    __zipSecureContext?: boolean;
  }

  interface DocumentEnvironmentHints {
    href: string;
    opaque: boolean;
    secure: boolean;
    fullyActive: boolean;
    topHref: string;
    topOpaque: boolean;
    topLevel: boolean;
    ancestors: string;
    sandboxed: boolean;
    allowSameOrigin: boolean;
    allowStorageAccessByUserActivation: boolean;
  }

  var host = zipHost as unknown as StorageAccessHost;

  function stateOf(view: StorageAccessWindow | null | undefined): Record<string, unknown> {
    return view ? (windowState(view) as Record<string, unknown>) : {};
  }

  function locationHref(view: StorageAccessWindow | null | undefined): string {
    try {
      if (view && view.location && typeof view.location.href === 'string') {
        return view.location.href;
      }
    } catch (error) {}
    return '';
  }

  function isInheritedHref(href: string): boolean {
    return (
      href === '' ||
      href === 'about:blank' ||
      href === 'about:srcdoc' ||
      href.indexOf('javascript:') === 0
    );
  }

  function documentHref(doc: StorageAccessDocument, view: StorageAccessWindow | null): string {
    var href = locationHref(view);
    if (!isInheritedHref(href)) return href;
    var raw = doc && typeof doc.URL === 'string' ? doc.URL : '';
    if (raw !== '' && raw !== 'about:blank' && raw !== 'about:srcdoc') return raw;
    // A document that inherits its origin (about:blank, about:srcdoc, a
    // javascript: URL) takes the origin of its parent document.
    if (view) {
      try {
        var frame = view.frameElement;
        var parentDoc = (frame && (frame.ownerDocument as StorageAccessDocument | null)) || null;
        var parentView =
          parentDoc && ((parentDoc.defaultView as StorageAccessWindow | null) || null);
        if (parentDoc) {
          var parentHref = documentHref(parentDoc, parentView);
          if (parentHref !== '') return parentHref;
        }
      } catch (error) {}
    }
    return href;
  }

  function opaqueOf(view: StorageAccessWindow | null): boolean {
    return stateOf(view)['opaqueOrigin'] === true;
  }

  function secureOf(doc: StorageAccessDocument, view: StorageAccessWindow | null): boolean {
    if (view) {
      var secureContextOf = stateOf(view)['secureContextOf'];
      if (typeof secureContextOf === 'function') {
        try {
          return (secureContextOf as (document: object) => unknown)(doc as object) === true;
        } catch (error) {}
      }
    }
    return doc.__zipSecureContext === true;
  }

  function fullyActiveOf(view: StorageAccessWindow | null): boolean {
    if (view === null || view === undefined) return false;
    var state = stateOf(view);
    if (state['frameActive'] === false) return false;
    try {
      var frame = view.frameElement;
      if (frame && frame.isConnected === false) return false;
    } catch (error) {}
    return true;
  }

  // Collects the ancestor documents from parent to the top-level document and
  // the sandbox flags of each frame in the chain.
  function chainOf(
    doc: StorageAccessDocument,
    view: StorageAccessWindow | null,
  ): {
    entries: Array<{ href: string; opaque: boolean }>;
    sandboxed: boolean;
    allowSameOrigin: boolean;
    allowStorageAccessByUserActivation: boolean;
  } {
    var entries: Array<{ href: string; opaque: boolean }> = [];
    var sandboxed = false;
    var allowSameOrigin = true;
    var allowStorageAccess = true;
    var currentView = view;
    var guard = 0;
    while (currentView && guard < 64) {
      guard += 1;
      // A popup is top-level: its ancestor chain stops at itself.
      if (stateOf(currentView)['topLevelContext'] === true) break;
      var frame = null;
      try {
        frame = currentView.frameElement || null;
      } catch (error) {}
      if (!frame) break;
      try {
        var sandbox = frame.getAttribute ? frame.getAttribute('sandbox') : null;
        if (sandbox !== null && sandbox !== undefined) {
          sandboxed = true;
          var tokens = String(sandbox)
            .toLowerCase()
            .split(/[\t\n\f\r ]+/);
          if (tokens.indexOf('allow-same-origin') < 0) allowSameOrigin = false;
          if (tokens.indexOf('allow-storage-access-by-user-activation') < 0) {
            allowStorageAccess = false;
          }
        }
      } catch (error) {}
      var parentDoc = null as StorageAccessDocument | null;
      try {
        parentDoc = (frame.ownerDocument as StorageAccessDocument | null) || null;
      } catch (error) {}
      if (!parentDoc) break;
      var parentView = null as StorageAccessWindow | null;
      try {
        parentView = (parentDoc.defaultView as StorageAccessWindow | null) || null;
      } catch (error) {}
      entries.push({
        href: documentHref(parentDoc, parentView),
        opaque: opaqueOf(parentView),
      });
      currentView = parentView;
    }
    return {
      entries,
      sandboxed,
      allowSameOrigin,
      allowStorageAccessByUserActivation: allowStorageAccess,
    };
  }

  function describeDocument(doc: object): object | null {
    if (typeof host.__zipStorageAccessDescribe !== 'function') return null;
    if (doc === null || doc === undefined || typeof doc !== 'object') return null;
    var target = doc as StorageAccessDocument;
    var view = null as StorageAccessWindow | null;
    try {
      view = (target.defaultView as StorageAccessWindow | null) || null;
    } catch (error) {}
    var chain = chainOf(target, view);
    var href = documentHref(target, view);
    var top = chain.entries.length > 0 ? chain.entries[chain.entries.length - 1]! : null;
    var hints: DocumentEnvironmentHints = {
      href,
      opaque: opaqueOf(view),
      secure: secureOf(target, view),
      fullyActive: fullyActiveOf(view),
      topHref: top ? top.href : href,
      topOpaque: top ? top.opaque : opaqueOf(view),
      topLevel: chain.entries.length === 0,
      ancestors: chain.entries
        .map(function (entry) {
          return (entry.opaque ? '1' : '0') + '\u001f' + entry.href;
        })
        .join('\u001e'),
      sandboxed: chain.sandboxed,
      allowSameOrigin: chain.allowSameOrigin,
      allowStorageAccessByUserActivation: chain.allowStorageAccessByUserActivation,
    };
    return host.__zipStorageAccessDescribe(doc, hints) || null;
  }

  function invalidState(message: string): DOMException {
    return new DOMException(message, 'InvalidStateError');
  }

  function notAllowed(message: string): DOMException {
    return new DOMException(message, 'NotAllowedError');
  }

  function inspect(doc: object): string | null {
    describeDocument(doc);
    if (typeof host.__zipStorageAccessHas !== 'function') return null;
    return String(host.__zipStorageAccessHas(doc));
  }

  function isDocumentReceiver(value: unknown): value is object {
    if (value === null || value === undefined || typeof value !== 'object') return false;
    var DocumentClass = (globalThis as { Document?: new () => object }).Document;
    if (typeof DocumentClass !== 'function') return false;
    try {
      return value instanceof DocumentClass;
    } catch (error) {
      return false;
    }
  }

  function illegalInvocation(): Promise<never> {
    return Promise.reject(new TypeError('Illegal invocation'));
  }

  function hasStorageAccess(this: unknown): Promise<boolean> {
    if (!isDocumentReceiver(this)) return illegalInvocation();
    var doc = this;
    var result;
    try {
      result = inspect(doc);
    } catch (error) {
      return Promise.reject(error);
    }
    if (result === null) return Promise.resolve(false);
    if (result === 'invalid-state') {
      return Promise.reject(invalidState('The document is not fully active.'));
    }
    return Promise.resolve(result === 'true');
  }

  function requestStorageAccess(this: unknown): Promise<unknown> {
    if (!isDocumentReceiver(this)) return illegalInvocation();
    var doc = this;
    try {
      describeDocument(doc);
      if (typeof host.__zipStorageAccessRequest !== 'function') {
        return Promise.resolve();
      }
      var view = null as StorageAccessWindow | null;
      try {
        view = ((doc as StorageAccessDocument).defaultView as StorageAccessWindow | null) || null;
      } catch (error) {}
      var userGesture = view !== null && stateOf(view)['userActivationActive'] === true;
      var result = String(
        host.__zipStorageAccessRequest(
          doc,
          arguments.length > 0 ? arguments[0] : undefined,
          userGesture,
        ),
      );
      if (result === 'invalid-state') {
        return Promise.reject(invalidState('The document is not fully active.'));
      }
      if (result === 'not-allowed') {
        return Promise.reject(notAllowed('The document is not allowed to request storage access.'));
      }
      return Promise.resolve();
    } catch (error) {
      return Promise.reject(error);
    }
  }

  function hasUnpartitionedCookieAccess(this: unknown): Promise<boolean> {
    if (!isDocumentReceiver(this)) return illegalInvocation();
    return hasStorageAccess.call(this);
  }

  function installDocumentMethods(documentPrototype: object): void {
    Object.defineProperty(documentPrototype, 'hasStorageAccess', {
      value: hasStorageAccess,
      writable: true,
      enumerable: true,
      configurable: true,
    });
    Object.defineProperty(documentPrototype, 'requestStorageAccess', {
      value: requestStorageAccess,
      writable: true,
      enumerable: true,
      configurable: true,
    });
    Object.defineProperty(documentPrototype, 'hasUnpartitionedCookieAccess', {
      value: hasUnpartitionedCookieAccess,
      writable: true,
      enumerable: true,
      configurable: true,
    });
  }

  // A StorageAccessHandle is created by requestStorageAccess with storage
  // types; the constructor itself is illegal.
  function StorageAccessHandle() {
    throw new TypeError('Illegal constructor');
  }
  Object.defineProperty(StorageAccessHandle.prototype, Symbol.toStringTag, {
    value: 'StorageAccessHandle',
    configurable: true,
  });
  Object.defineProperty(globalThis, 'StorageAccessHandle', {
    value: StorageAccessHandle,
    writable: true,
    enumerable: false,
    configurable: true,
  });

  var documentPrototype = (globalThis as { Document?: { prototype?: object } }).Document
    ? ((globalThis as { Document: { prototype: object } }).Document.prototype as object)
    : null;
  if (documentPrototype !== null && documentPrototype !== undefined) {
    installDocumentMethods(documentPrototype);
  }

  // ---- permissions bridge ------------------------------------------------

  function currentDocumentObject(): object | null {
    var doc = (globalThis as { document?: object }).document;
    return doc !== null && doc !== undefined && typeof doc === 'object' ? doc : null;
  }

  function permissionKeyOf(doc: object): { topSite: string; site: string } | null {
    if (typeof host.__zipStorageAccessDescribe !== 'function') return null;
    var env = describeDocument(doc) as {
      topLevelSite?: unknown;
      site?: unknown;
    } | null;
    if (!env) return null;
    return {
      topSite: String(env.topLevelSite || ''),
      site: String(env.site || ''),
    };
  }

  function notifyPermissionChanged(): void {
    try {
      var top = (globalThis as { top?: unknown }).top || globalThis;
      var topState = windowState(top);
      var notify = topState['permissionChanged'];
      if (typeof notify === 'function') {
        (notify as (name: string) => void)('storage-access');
      }
    } catch (error) {}
  }

  var windowRecord = windowState(globalThis);
  // The storage access context of this realm's document: the top-level
  // origin, its own origin and whether it has access. The cookie store and the
  // requests of the document read it.
  windowRecord['storageAccessContext'] = function (): {
    topLevelOrigin: string;
    origin: string;
    hasAccess: boolean;
  } {
    var doc = currentDocumentObject();
    if (doc === null) return { topLevelOrigin: '', origin: '', hasAccess: false };
    var env = describeDocument(doc) as { topLevelOrigin?: unknown; origin?: unknown } | null;
    var result =
      typeof host.__zipStorageAccessHas === 'function'
        ? String(host.__zipStorageAccessHas(doc))
        : 'false';
    return {
      topLevelOrigin: env && typeof env.topLevelOrigin === 'string' ? env.topLevelOrigin : '',
      origin: env && typeof env.origin === 'string' ? env.origin : '',
      hasAccess: result === 'true',
    };
  };
  // Writes one storage access policy rule of the test driver.
  windowRecord['storageAccessPolicySet'] = function (
    origin: unknown,
    embeddingOrigin: unknown,
    blocked: unknown,
  ): boolean {
    if (typeof host.__zipStorageAccessPolicySet !== 'function') return false;
    return (
      host.__zipStorageAccessPolicySet(
        String(origin),
        String(embeddingOrigin),
        blocked === true,
      ) === true
    );
  };
  // Gives this realm's document storage access, when a self-initiated
  // same-origin navigation carries the grant of the document it replaces.
  windowRecord['storageAccessGrant'] = function (): void {
    var doc = currentDocumentObject();
    if (doc !== null && typeof host.__zipStorageAccessGrant === 'function') {
      host.__zipStorageAccessGrant(doc);
    }
  };
  windowRecord['storageAccessPermissionQuery'] = function (): string {
    var doc = currentDocumentObject();
    if (doc === null || typeof host.__zipStorageAccessPermissionGet !== 'function') {
      return 'prompt';
    }
    var key = permissionKeyOf(doc);
    if (key === null) return 'prompt';
    var raw = String(host.__zipStorageAccessPermissionGet(key.topSite, key.site));
    return raw === 'denied' ? 'prompt' : raw;
  };
  windowRecord['storageAccessPermissionSet'] = function (value: unknown): boolean {
    var doc = currentDocumentObject();
    if (doc === null || typeof host.__zipStorageAccessPermissionSet !== 'function') {
      return false;
    }
    var key = permissionKeyOf(doc);
    if (key === null) return false;
    var ok = host.__zipStorageAccessPermissionSet(key.topSite, key.site, String(value)) === true;
    notifyPermissionChanged();
    return ok;
  };
})();
