import { host as zipHost } from 'zip:host';
import { Document } from './document-class';
import type { DocumentHostLike } from './types';
import { documentBaseURL, setClonedBaseURL } from './document-url';

export function installDocumentView(): void {
  // The page document is the document of the window. A document a script makes
  // has no browsing context, so its view is null. A document of an `iframe`
  // gets the window of its frame from the frame module, which knows the frame
  // that built it; the hook is absent in a realm without frames.
  Object.defineProperty(Document.prototype, 'defaultView', {
    get: function (this: DocumentHostLike) {
      var stored = this.__zipDefaultView;
      if (stored !== null && stored !== undefined) {
        return stored;
      }
      if (this === globalThis.document) {
        return globalThis;
      }
      var read = zipHost.__zipDefaultViewOf;
      return typeof read === 'function' ? read(this) : null;
    },
    configurable: true,
  });

  // `document.domain` starts as the host of the URL of the document. A write
  // accepts the host or a suffix of it, as the origin relaxation does, and
  // refuses anything else with `SecurityError`.
  function documentHost(document: DocumentHostLike, depth?: number): string {
    if (typeof URL !== 'function' || (depth ?? 0) > 16) {
      return '';
    }
    var host = '';
    try {
      host = new URL(document.URL).hostname;
    } catch (error) {
      host = '';
    }
    if (host !== '') return host;
    // An about:blank or about:srcdoc document inherits the domain of its
    // parent document.
    try {
      var view = document.defaultView as {
        frameElement?: { ownerDocument?: DocumentHostLike | null } | null;
      } | null;
      var parentDoc = view && view.frameElement && view.frameElement.ownerDocument;
      if (parentDoc) return documentHost(parentDoc, (depth ?? 0) + 1);
    } catch (error) {}
    return '';
  }

  Object.defineProperty(Document.prototype, 'domain', {
    get: function (this: DocumentHostLike) {
      var stored = this.__zipDomain;
      return typeof stored === 'string' ? stored : documentHost(this);
    },
    set: function (this: DocumentHostLike, value: unknown) {
      var host = documentHost(this);
      var wanted = String(value);
      if (
        wanted !== host &&
        (host === '' ||
          host.length <= wanted.length ||
          host.slice(host.length - wanted.length - 1) !== '.' + wanted)
      ) {
        throw new DOMException('The domain is not a suffix of the host', 'SecurityError');
      }
      this.__zipDomain = wanted;
    },
    configurable: true,
  });

  // `document.referrer` is the address of the page that loaded this one. A
  // document that a host loaded with no referrer answers the empty string.
  Object.defineProperty(Document.prototype, 'referrer', {
    get: function (this: DocumentHostLike) {
      var noted = this.__zipReferrer;
      return typeof noted === 'string' ? noted : '';
    },
    configurable: true,
  });

  // A document cannot go through `Node.prototype.cloneNode`, which copies one
  // node into the tree it already belongs to. The copy of a document is a new
  // document root, so the host builds it.
  // The copy keeps the URL of the source and the base URL the source had when
  // the copy was made. That base URL is a snapshot: a later change to the
  // source leaves it alone, and a `<base>` inserted into the copy wins over it.
  Object.defineProperty(Document.prototype, 'cloneNode', {
    value: function (this: DocumentHostLike, deep: unknown) {
      var copy = zipHost.__zipCloneDocument(this, Boolean(deep)) as
        | (DocumentHostLike & {
            __zipDocumentURL?: unknown;
            __zipBaseURL?: unknown;
            __zipFallbackBaseURL?: unknown;
            __zipAllowDeclarativeShadowRoots?: unknown;
          })
        | null;
      if (copy !== null && copy !== undefined) {
        var url = this.__zipDocumentURL;
        if (typeof url === 'string') {
          copy.__zipDocumentURL = url;
        }
        var clonedBase = documentBaseURL(this);
        copy.__zipBaseURL = this.__zipBaseURL;
        setClonedBaseURL(copy, clonedBase);
        if (typeof this.__zipFallbackBaseURL === 'string') {
          copy.__zipFallbackBaseURL = this.__zipFallbackBaseURL;
        }
        // A clone keeps the declarative shadow root opt-in of its source; the
        // page document, whose parser allows them, passes it on.
        copy.__zipAllowDeclarativeShadowRoots =
          this.__zipAllowDeclarativeShadowRoots === true ||
          (globalThis.document !== undefined && this === globalThis.document);
      }
      return copy;
    },
    writable: true,
    configurable: true,
  });

  // A document has focus only when it has a browsing context. A document made
  // by `createHTMLDocument` has no view, so it reports false.
  Object.defineProperty(Document.prototype, 'hasFocus', {
    value: function (this: DocumentHostLike) {
      return this.defaultView !== null && this.defaultView !== undefined;
    },
    writable: true,
    configurable: true,
  });

  // `Document.parseHTMLUnsafe` parses a full document and lets its declarative
  // shadow roots attach, as the parser of a page does.
  if (
    typeof Document === 'function' &&
    typeof (Document as unknown as { parseHTMLUnsafe?: unknown }).parseHTMLUnsafe !== 'function'
  ) {
    Object.defineProperty(Document, 'parseHTMLUnsafe', {
      value: function (input: unknown) {
        var parsed = zipHost.__zipParseHTML(String(input));
        var doc = zipHost.__zipDocumentObject(parsed) as {
          __zipAllowDeclarativeShadowRoots?: unknown;
        };
        var url =
          globalThis.document && typeof globalThis.document.URL === 'string'
            ? globalThis.document.URL
            : '';
        Object.defineProperty(doc, '__zipDocumentURL', {
          value: url,
          configurable: true,
        });
        doc.__zipAllowDeclarativeShadowRoots = true;
        if (typeof zipHost.__zipAttachDeclarativeShadowRoots === 'function') {
          zipHost.__zipAttachDeclarativeShadowRoots([doc]);
        }
        return doc;
      },
      writable: true,
      configurable: true,
    });
  }
}
