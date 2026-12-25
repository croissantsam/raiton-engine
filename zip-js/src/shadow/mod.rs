//! Shadow trees: `Element.attachShadow`, `Element.shadowRoot` and the slots.
//!
//! The feature-module contract is in [`super`]. This file is the home of the
//! area: the classes, the `Element` methods and the host functions live here.
//!
//! The shadow tree is a `DocumentFragment` of the same document, held in a
//! `WeakMap` by its host. `zip-dom` has no shadow attachment, so the tree stays
//! out of the node tree on purpose: the light children of the host are the only
//! children its `childNodes` reports, which is what the WPT range cases read.

use crate::ScriptError;
use std::cell::Cell;
use v8::{FunctionCallbackArguments, PinScope, ReturnValue, Value};
use zip_dom::NodeId;

/// Whether the realm attached a shadow root. A page with no shadow root
/// skips the slot notification on every tree write.
static ACTIVE: crate::realm_local::RealmLocal<Cell<bool>> =
    crate::realm_local::RealmLocal::new(Default::default);

/// Reports whether any shadow root is in use on this thread.
pub(crate) fn active() -> bool {
    ACTIVE.with(|cell| cell.get())
}

/// Clears the flag with the realms of the page.
pub(crate) fn clear() {
    ACTIVE.clear_active();
}

/// Installs the shadow classes and the `Element` methods.
///
/// Installs the JavaScript of the module. Called once per realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/shadow/js/core.js")?;
    crate::js_modules::set_function(scope, "__zipMarkShadowRoot", mark_active);
    Ok(())
}

/// Marks the shadow hooks active for this page.
fn mark_active(
    _scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    ACTIVE.with(|cell| cell.set(true));
}

/// Copies the clonable shadow root of `original` onto its clone `copy`.
///
/// The JavaScript helper does the work, because only it knows the shadow roots
/// of the realm; a host without a clonable shadow root does nothing.
pub(crate) fn clone_shadow(scope: &mut PinScope<'_, '_>, original: NodeId, copy: NodeId) {
    let Some(value) = crate::js_modules::lookup(scope, "__zipCloneShadow") else {
        return;
    };
    let Some(hook) = v8::Local::<v8::Function>::try_from(value).ok() else {
        return;
    };
    let first = crate::bindings::node_object(scope, original);
    let second = crate::bindings::node_object(scope, copy);
    let undefined = v8::undefined(scope);
    let _ = hook.call(scope, undefined.into(), &[first.into(), second.into()]);
}

/// Attaches the declarative shadow roots of an initial document.
///
/// The HTML parser leaves `<template shadowrootmode>` elements in the tree,
/// so the shadow classes walk the document once the global `document` exists.
pub(crate) fn attach_initial_roots(
    scope: &mut PinScope<'_, '_>,
    document: v8::Local<'_, v8::Object>,
) {
    let global = scope.get_current_context().global(scope);
    let Some(function) = crate::js_modules::lookup(scope, "__zipAttachDeclarativeShadowRoots")
        .and_then(|value| v8::Local::<v8::Function>::try_from(value).ok())
    else {
        return;
    };
    let array = v8::Array::new(scope, 1);
    array.set_index(scope, 0, document.into());
    let _ = function.call(scope, global.into(), &[array.into()]);
}

/// Tells the shadow trees of the realm that a tree write happened.
///
/// Called after a successful tree write, so a slot assignment can run and a
/// `slotchange` can fire. A realm with no shadow root does nothing.
pub(crate) fn notify(scope: &mut PinScope<'_, '_>, _node: NodeId) {
    if !active() {
        return;
    }
    let Some(value) = crate::js_modules::lookup(scope, "__zipSlotMutation") else {
        return;
    };
    let Some(hook) = v8::Local::<v8::Function>::try_from(value).ok() else {
        return;
    };
    let undefined = v8::undefined(scope);
    let _ = hook.call(scope, undefined.into(), &[]);
}
