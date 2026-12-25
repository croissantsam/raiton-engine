//! `DOMImplementation` and `document.implementation`.
//!
//! The feature-module contract is in [`super`]. The class stays in
//! JavaScript because it needs nothing from the document. No method of the
//! interface can fail yet, so the module adds no Rust callback of its own.
//!
//! The DOM standard makes `hasFeature` a method that always returns true: the
//! feature strings it used to test are gone. The one `document.implementation`
//! object per realm follows `[SameObject]`, so the module keeps a singleton.

use crate::ScriptError;
use v8::PinScope;

/// The `DOMImplementation` class and its one instance for a realm.
const CLASSES: &str = r#"
(function (zipHost) {
  'use strict';

  function DOMImplementation() { throw new TypeError('Illegal constructor'); }
  Object.defineProperty(DOMImplementation.prototype, Symbol.toStringTag, {
    value: 'DOMImplementation', configurable: true
  });
  DOMImplementation.prototype.hasFeature = function () { return true; };
  DOMImplementation.prototype.createHTMLDocument = function (title) {
    if (arguments.length === 0 || title === undefined) {
      return zipHost.__zipCreateHTMLDocument.call(this);
    }
    return zipHost.__zipCreateHTMLDocument.call(this, String(title));
  };
  DOMImplementation.prototype.createDocument = function (namespace, qualifiedName, doctype) {
    // The IDL requires the qualified name and gives it
    // `[LegacyNullToEmptyString]`: a missing name is a TypeError, a `null` name
    // is empty, and `undefined` is the text "undefined".
    if (arguments.length < 2) {
      throw new TypeError("createDocument needs 2 arguments");
    }
    var uri = namespace === undefined || namespace === null ? '' : String(namespace);
    var name = qualifiedName === null ? '' : String(qualifiedName);
    return zipHost.__zipCreateDocument.call(this, uri, name, doctype === undefined ? null : doctype);
  };
  DOMImplementation.prototype.createDocumentType = function (name, publicId, systemId) {
    return zipHost.__zipCreateDocumentType.call(
      this,
      String(name),
      publicId === undefined || publicId === null ? '' : String(publicId),
      systemId === undefined || systemId === null ? '' : String(systemId)
    );
  };

  // One object per document, so two documents of one realm do not share it.
  var instances = new WeakMap();
  globalThis.DOMImplementation = DOMImplementation;
  zipHost.__zipImplementation = function (document) {
    var instance = instances.get(document);
    if (instance === undefined) {
      instance = Object.create(DOMImplementation.prototype);
      instances.set(document, instance);
    }
    return instance;
  };

})
"#;

/// Installs the `DOMImplementation` class and its singleton factory.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let error = || ScriptError {
        name: "Error".to_owned(),
        message: "cannot install the DOMImplementation class".to_owned(),
    };
    crate::js_modules::run_with_host(scope, CLASSES).ok_or_else(error)
}
