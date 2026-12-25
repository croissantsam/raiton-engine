//! Processing instruction attributes.
//!
//! The feature-module contract is in [`super`]. A processing instruction keeps
//! no attribute store: the pseudo-attributes are a view of its `data`, parsed
//! with the XML `PseudoAtts` production of the xml-stylesheet rule. A write
//! rewrites the data, so a clone copies the attributes through the data and the
//! mutation observer sees one `characterData` record. The write goes through the
//! `data` accessor of `CharacterData.prototype` and not through the own accessor
//! of the wrapper, so a live range inside the data collapses to offset 0.
//!
//! The methods live on the `ProcessingInstruction` prototype. An element has
//! its own attribute methods, so it keeps the `Element` behaviour, and other
//! nodes do not expose the processing instruction syntax.

use crate::ScriptError;
use v8::{Local, Object, PinScope};

/// Installs the processing instruction attribute methods into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/processing/classes.js")
}

/// Adds the processing instruction hooks to the `document` object.
///
/// The attributes are a view of the data, so the creator needs one hook only:
/// the target and the data are validated before the node is made.
pub(crate) fn install_document(scope: &mut PinScope<'_, '_>, document: Local<'_, Object>) {
    let Some(name) = super::bindings::string(scope, "createProcessingInstruction") else {
        return;
    };
    let Some(create) = document.get(scope, name.into()) else {
        return;
    };
    let Some(document_key) = super::bindings::string(scope, "__zipProcessingDocument") else {
        return;
    };
    let Some(create_key) = super::bindings::string(scope, "__zipProcessingCreate") else {
        return;
    };
    let Some(host) = crate::js_modules::host(scope) else {
        return;
    };
    host.set(scope, document_key.into(), document.into());
    host.set(scope, create_key.into(), create);
    let _ = crate::js_modules::run(scope, "src/processing/wrapper.js");
    host.delete(scope, document_key.into());
    host.delete(scope, create_key.into());
}
