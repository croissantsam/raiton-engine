import { host as zipHost } from 'zip:host';
import { Document } from './document-class';

export function installDocumentClasses(): void {
  (globalThis as unknown as { Document: unknown }).Document = Document;
  // The animation module installs its Document surface here, because it runs
  // before this class is exposed on the global.
  if (typeof zipHost.__zipInstallAnimationDocumentSurface === 'function') {
    zipHost.__zipInstallAnimationDocumentSurface(Document.prototype);
  }
  // The HTML standard keeps HTMLDocument as a legacy alias of Document.
  (globalThis as unknown as { HTMLDocument: unknown }).HTMLDocument = Document;

  // An XML document made by `createDocument` has its own interface, and it is
  // the prototype the DOM standard gives it.
  function XMLDocument() {
    throw new TypeError('Illegal constructor');
  }
  Object.setPrototypeOf(XMLDocument.prototype, Document.prototype);
  Object.defineProperty(XMLDocument.prototype, Symbol.toStringTag, {
    value: 'XMLDocument',
    configurable: true,
  });
  (globalThis as unknown as { XMLDocument: unknown }).XMLDocument = XMLDocument;

  // A doctype wrapper carries no part of its own, so the three getters read one
  // host function. `Symbol.hasInstance` follows `nodeType`, because a doctype
  // reaches the page through `firstChild` as well as through `document.doctype`.
  function DocumentType() {
    throw new TypeError('Illegal constructor');
  }
  Object.setPrototypeOf(DocumentType.prototype, Node.prototype);
  Object.defineProperty(DocumentType.prototype, Symbol.toStringTag, {
    value: 'DocumentType',
    configurable: true,
  });
  ['name', 'publicId', 'systemId'].forEach(function (part) {
    Object.defineProperty(DocumentType.prototype, part, {
      get: function () {
        return zipHost.__zipDoctypePart(this, part);
      },
      configurable: true,
    });
  });
  Object.defineProperty(DocumentType, Symbol.hasInstance, {
    value: function (value: unknown) {
      return (
        typeof value === 'object' &&
        value !== null &&
        (value as { nodeType?: unknown }).nodeType === 10
      );
    },
    configurable: true,
  });
  (globalThis as unknown as { DocumentType: unknown }).DocumentType = DocumentType;

  // The implementation object is shared, so it copies the document that handed
  // it out onto the node it makes. `document.implementation` records it.
  ['createDocumentType', 'createDocument', 'createHTMLDocument'].forEach(function (name: string) {
    var prototype = DOMImplementation.prototype as unknown as Record<
      string,
      (this: { __zipDocument?: unknown }, ...args: unknown[]) => unknown
    >;
    var original = prototype[name]!;
    prototype[name] = function (this: { __zipDocument?: unknown }) {
      var result = original.apply(this, arguments as unknown as unknown[]) as {
        nodeType?: unknown;
        __zipOwner?: unknown;
      } | null;
      var owner = this.__zipDocument;
      if (
        owner !== undefined &&
        result !== null &&
        typeof result === 'object' &&
        result.nodeType === 10
      ) {
        result.__zipOwner = owner;
      }
      return result;
    };
  });
}
