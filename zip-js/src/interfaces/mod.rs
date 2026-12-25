//! The HTML element interface objects: `HTMLElement`, `HTMLSpanElement` and
//! the rest.
//!
//! The feature-module contract is in [`super`]. The classes inherit from
//! `Element.prototype`, and the `document` creators give a created element the
//! prototype of its interface.
//!
//! The interface of an element follows its namespace and its local name, not
//! its case: `createElementNS(HTML, "SPAN")` keeps the local name `SPAN` and
//! gets `HTMLUnknownElement`, while `createElement("SPAN")` lowers the name
//! first and gets `HTMLSpanElement`. An element outside the XHTML namespace
//! keeps `Element.prototype`.
//!
//! The parser builds its elements before any script runs, so a parsed element
//! keeps `Element.prototype`. Only the two creators give an interface.

use super::bindings::{node_object, set_getter, string};
use crate::ScriptError;
use v8::{Function, Local, Name, Object, PinScope, PropertyCallbackArguments, ReturnValue, Value};
use zip_dom::NodeId;

mod inner_text;
mod reflect;

/// Installs the interface classes into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/interfaces/js/helpers.js")?;
    reflect::install(scope)?;
    inner_text::install(scope)?;
    Ok(())
}

/// Reads `document.activeElement`.
///
/// The focus lives in the JavaScript of the module, so this getter asks
/// `__zipActiveElement` for the element of the document it was read from.
fn document_get_active_element(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let holder = arguments.holder();
    let global = scope.get_current_context().global(scope);
    // The focus state belongs to the realm of the document's window, not to
    // the realm of the script that reads the property. A cross-realm read of
    // `frame.contentDocument.activeElement` must see the frame's focus.
    let mut target = global;
    if let Some(view_key) = string(scope, "defaultView") {
        if let Some(view) = holder.get(scope, view_key.into()) {
            if let Some(view) = view.to_object(scope) {
                target = view;
            }
        }
    }
    let Some(key) = string(scope, "__zipActiveElement") else {
        return;
    };
    let Some(function) = target.get(scope, key.into()) else {
        return;
    };
    if !function.is_function() {
        return;
    }
    let function = function.cast::<Function>();
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    if let Some(value) = function.call(&try_catch, target.into(), &[holder.into()]) {
        return_value.set(value);
    }
}

/// Gives the two `document` creators the interface of the element they make.
pub(crate) fn install_document(scope: &mut PinScope<'_, '_>, document: Local<'_, Object>) {
    set_getter(
        scope,
        document,
        "activeElement",
        document_get_active_element,
    );
    reflect::install_document(scope, document);
    let Some(host) = crate::js_modules::host(scope) else {
        return;
    };
    let Some(value) = crate::js_modules::lookup(scope, "__zipAdoptInterfaces") else {
        return;
    };
    if !value.is_function() {
        return;
    }
    let function = value.cast::<v8::Function>();
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    function.call(&try_catch, host.into(), &[document.into()]);
}

/// Calls one JavaScript hook with two node arguments.
fn call_clone_hook(scope: &mut PinScope<'_, '_>, name: &str, source: NodeId, copy: NodeId) {
    let Some(host) = crate::js_modules::host(scope) else {
        return;
    };
    let Some(hook) = crate::js_modules::lookup(scope, name)
        .and_then(|value| Local::<Function>::try_from(value).ok())
    else {
        return;
    };
    let source = node_object(scope, source);
    let copy = node_object(scope, copy);
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let _ = hook.call(&try_catch, host.into(), &[source.into(), copy.into()]);
}

/// Copies form-control state from a node to its clone.
pub(crate) fn copy_clone_state(scope: &mut PinScope<'_, '_>, source: NodeId, copy: NodeId) {
    call_clone_hook(scope, "__zipCopyCloneState", source, copy);
    call_clone_hook(scope, "__zipCopyNonce", source, copy);
}

/// Tells the form-control state hook that an attribute changed.
/// Tells the form-control state hook that a node was inserted or moved.
pub(crate) fn form_inserted(scope: &mut PinScope<'_, '_>, node: NodeId) {
    let Some(host) = crate::js_modules::host(scope) else {
        return;
    };
    let Some(hook) = crate::js_modules::lookup(scope, "__zipFormOwnerReset")
        .and_then(|value| Local::<Function>::try_from(value).ok())
    else {
        return;
    };
    let object = node_object(scope, node);
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let _ = hook.call(&try_catch, host.into(), &[object.into()]);
}

/// Tells the form-control state hook that a batch of nodes was inserted.
pub(crate) fn form_inserted_nodes(scope: &mut PinScope<'_, '_>, nodes: &[NodeId]) {
    let Some(host) = crate::js_modules::host(scope) else {
        return;
    };
    let Some(hook) = crate::js_modules::lookup(scope, "__zipFormInserted")
        .and_then(|value| Local::<Function>::try_from(value).ok())
    else {
        return;
    };
    let array = v8::Array::new(scope, nodes.len() as i32);
    for (index, &node) in nodes.iter().enumerate() {
        let object = node_object(scope, node);
        array.set_index(scope, index as u32, object.into());
    }
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let _ = hook.call(&try_catch, host.into(), &[array.into()]);
}

/// Tells the form hook that a node will leave its parent.
pub(crate) fn form_before_remove(scope: &mut PinScope<'_, '_>, node: NodeId) {
    let Some(host) = crate::js_modules::host(scope) else {
        return;
    };
    let Some(hook) = crate::js_modules::lookup(scope, "__zipFormBeforeRemove")
        .and_then(|value| Local::<Function>::try_from(value).ok())
    else {
        return;
    };
    let object = node_object(scope, node);
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let _ = hook.call(&try_catch, host.into(), &[object.into()]);
}

/// Tells the form-control state hook that a subtree moved or left the tree.
pub(crate) fn form_tree_changed(scope: &mut PinScope<'_, '_>, node: NodeId) {
    let Some(host) = crate::js_modules::host(scope) else {
        return;
    };
    let Some(hook) = crate::js_modules::lookup(scope, "__zipFormTreeChanged")
        .and_then(|value| Local::<Function>::try_from(value).ok())
    else {
        return;
    };
    let object = node_object(scope, node);
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let _ = hook.call(&try_catch, host.into(), &[object.into()]);
}

/// Tells the focusreset hook that a subtree left the tree.
pub(crate) fn focus_tree_removed(scope: &mut PinScope<'_, '_>, nodes: &[NodeId]) {
    let Some(host) = crate::js_modules::host(scope) else {
        return;
    };
    let Some(hook) = crate::js_modules::lookup(scope, "__zipFocusTreeRemoved")
        .and_then(|value| Local::<Function>::try_from(value).ok())
    else {
        return;
    };
    for &node in nodes {
        let object = node_object(scope, node);
        let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
        let try_catch = try_catch.init();
        let _ = hook.call(&try_catch, host.into(), &[object.into()]);
    }
}

/// Tells the form-control state hook that an attribute changed.
pub(crate) fn document_installed(scope: &mut PinScope<'_, '_>) {
    let global = scope.get_current_context().global(scope);
    let Some(host) = crate::js_modules::host(scope) else {
        return;
    };
    let Some(hook) = crate::js_modules::lookup(scope, "__zipDialogDocumentReady")
        .and_then(|value| Local::<Function>::try_from(value).ok())
    else {
        return;
    };
    let Some(document_key) = string(scope, "document") else {
        return;
    };
    let Some(document) = global.get(scope, document_key.into()) else {
        return;
    };
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let _ = hook.call(&try_catch, host.into(), &[document]);
}

/// Tells the form-control state hook that an attribute changed.
pub(crate) fn form_control_attribute_changed(
    scope: &mut PinScope<'_, '_>,
    node: NodeId,
    name: &str,
) {
    let Some(host) = crate::js_modules::host(scope) else {
        return;
    };
    let Some(hook) = crate::js_modules::lookup(scope, "__zipFormControlAttributeChanged")
        .and_then(|value| Local::<Function>::try_from(value).ok())
    else {
        return;
    };
    let Some(name) = string(scope, name) else {
        return;
    };
    let object = node_object(scope, node);
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let _ = hook.call(&try_catch, host.into(), &[object.into(), name.into()]);
}
