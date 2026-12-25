// The `DOMImplementation` class and `document.implementation`.
import { host as zipHost } from 'zip:host';

(function () {
  'use strict';

  interface ImplementationHost {
    __zipCreateHTMLDocument: (this: unknown, ...args: unknown[]) => unknown;
    __zipCreateDocument: (this: unknown, ...args: unknown[]) => unknown;
    __zipCreateDocumentType: (this: unknown, ...args: unknown[]) => unknown;
    __zipImplementation?: (document: unknown) => unknown;
  }

  var host = zipHost as unknown as ImplementationHost;

  function DOMImplementation(this: unknown) {
    throw new TypeError('Illegal constructor');
  }
  Object.defineProperty(DOMImplementation.prototype, Symbol.toStringTag, {
    value: 'DOMImplementation',
    configurable: true,
  });
  DOMImplementation.prototype.hasFeature = function () {
    return true;
  };
  DOMImplementation.prototype.createHTMLDocument = function (this: unknown, title: unknown) {
    if (arguments.length === 0 || title === undefined) {
      return host.__zipCreateHTMLDocument.call(this);
    }
    return host.__zipCreateHTMLDocument.call(this, String(title));
  };
  DOMImplementation.prototype.createDocument = function (
    this: unknown,
    namespace: unknown,
    qualifiedName: unknown,
    doctype: unknown,
  ) {
    // The IDL requires the qualified name and gives it
    // `[LegacyNullToEmptyString]`: a missing name is a TypeError, a `null` name
    // is empty, and `undefined` is the text "undefined".
    if (arguments.length < 2) {
      throw new TypeError('createDocument needs 2 arguments');
    }
    var uri = namespace === undefined || namespace === null ? '' : String(namespace);
    var name = qualifiedName === null ? '' : String(qualifiedName);
    return host.__zipCreateDocument.call(this, uri, name, doctype === undefined ? null : doctype);
  };
  DOMImplementation.prototype.createDocumentType = function (
    name: unknown,
    publicId: unknown,
    systemId: unknown,
  ) {
    return host.__zipCreateDocumentType.call(
      this,
      String(name),
      publicId === undefined || publicId === null ? '' : String(publicId),
      systemId === undefined || systemId === null ? '' : String(systemId),
    );
  };

  // One object per document, so two documents of one realm do not share it.
  var instances = new WeakMap<object, object>();
  (globalThis as unknown as { DOMImplementation: unknown }).DOMImplementation = DOMImplementation;
  host.__zipImplementation = function (document: unknown) {
    var instance = instances.get(document as object);
    if (instance === undefined) {
      instance = Object.create(DOMImplementation.prototype) as object;
      instances.set(document as object, instance);
    }
    return instance;
  };
})();
