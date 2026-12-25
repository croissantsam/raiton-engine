//! `Range` and `StaticRange`.
//!
//! The feature-module contract is in [`super`]: `install` adds the classes and
//! the globals of one realm, and `install_document` adds the `document`
//! methods. This module owns no other file.
//!
//! The algorithms stay in JavaScript and read only the `Node` surface of the
//! wrappers, as `traversal` does. A range holds two boundary points, and every
//! content algorithm cuts the tree at those points: one shallow clone or one
//! cut per partially contained branch, plus the children between them.

use crate::ScriptError;
use v8::{FunctionCallbackArguments, Local, Object, PinScope, ReturnValue, Value};

/// Wires the live range updates into the tree and data methods.
///
/// The wrappers run after the real method, so a boundary point sees the tree
/// as it is once the change happened. They chain over the wrappers that the
/// iterator module installs, because `install_document` runs after it.
/// The `OpaqueRange` of a text control, behind `element.createValueRange`.
///
/// The range lives in the value of the control, not in the tree, so its two
/// containers are undefined and its two offsets name code units of that value.
/// A `value` assignment replaces the whole text, which collapses every range of
/// the element to the start of the value, while `setRangeText` moves the offsets
/// by the rules a data change gives a `Range`: an offset after the replaced
/// segment shifts by the net delta, and an offset inside it moves to its start.
///
/// An element that leaves the document, changes its owner document or stops
/// being a text control drops its ranges on the next read, so a range never
/// outlives the control it measures.
/// Runs `Range.createContextualFragment`: the parsed nodes go into a new
/// fragment of the reference node's document.
fn contextual_fragment(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let value = arguments.get(0);
    if value.is_null_or_undefined() {
        super::bindings::throw_type_error(scope, "not a DOM node");
        return;
    }
    let Some(object) = value.to_object(scope) else {
        super::bindings::throw_type_error(scope, "not a DOM node");
        return;
    };
    let Some(reference) = super::bindings::node_from_object(scope, object) else {
        super::bindings::throw_type_error(scope, "not a DOM node");
        return;
    };
    let html = arguments.get(1).to_rust_string_lossy(scope);
    let xml = owner_is_xml(scope, object, reference);
    match super::with_session_mut(|session| {
        super::dom::contextual_fragment(&mut session.document, reference, &html, xml)
    }) {
        Some(Ok(fragment)) => {
            return_value.set(super::bindings::node_object(scope, fragment).into());
        }
        Some(Err(error)) => super::bindings::throw_dom_error(scope, error),
        None => {}
    }
}

/// Returns whether the document that made the wrapper of `object` is an XML
/// document.
///
/// A detached node has no root to ask, so the wrapper records the document it
/// came from as `__zipOwner`; without it the tree answers, and a tree nobody
/// knows keeps the HTML rule.
fn owner_is_xml(
    scope: &mut PinScope<'_, '_>,
    object: Local<'_, Object>,
    reference: zip_dom::NodeId,
) -> bool {
    let owner = v8::String::new(scope, "__zipOwner")
        .and_then(|key| object.get(scope, key.into()))
        .filter(|value| value.is_object())
        .and_then(|value| value.to_object(scope))
        .and_then(|owner| super::bindings::node_from_object(scope, owner))
        .unwrap_or(reference);
    super::with_session(|session| {
        session
            .document
            .document_of(owner)
            .is_some_and(|root| !session.document.is_html_document(root))
    })
    .unwrap_or(false)
}

/// Installs the `Range` classes and globals into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let error = || ScriptError {
        name: "Error".to_owned(),
        message: "cannot install the range classes".to_owned(),
    };
    let Some(host) = crate::js_modules::host(scope) else {
        return Err(error());
    };
    if let Some(name) = v8::String::new(scope, "__zipContextualFragment") {
        let function = v8::Function::new(scope, contextual_fragment).ok_or_else(error)?;
        host.set(scope, name.into(), function.into());
    }
    crate::js_modules::run(scope, "src/range/js/helpers.js")
}

/// Adds `document.createRange` to the `document` object.
pub(crate) fn install_document(scope: &mut PinScope<'_, '_>, document: Local<'_, Object>) {
    let _ = crate::js_modules::run(scope, "src/range/js/live.js");
    // The value range reads `Element.prototype.value` and `setRangeText`, which
    // the interface module installed before this call.
    let _ = crate::js_modules::run(scope, "src/range/js/opaque.js");
    super::traversal::install_factory(scope, document, "createRange", "__zipCreateRange");
}
