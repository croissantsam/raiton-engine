//! `iframe`: the nested document, its window and its `load` event.
//!
//! The feature-module contract is in [`super`]. A frame with no resource to
//! read, which is a frame with no `src`, an empty one or `about:blank`, has its
//! document at once. A frame with a `src` gets one when its load runs, and
//! `contentDocument` stays `null` until then, as a browser reports it. So
//! `document` and the element bindings stay unchanged. A frame document gets a
//! realm of its own in the isolate of the page, so its window is a real window
//! of a real realm, as a browser gives one realm per window.
//!
//! A `srcdoc` is parsed directly. A `src` asks the host for its source through
//! [`super::load_frame_source`], because the engine reads no file and opens no
//! socket itself. A source the host does not have gives no document at all: the
//! `load` event still fires, because a browser reports a failed load with one,
//! but the frame stays empty. Removing a frame from the document fires
//! `pagehide` and `unload` on its window before it disconnects.
//!
//! A form submission with a frame target reaches the frame classes through
//! `__zipNavigateFrame`: the frame whose `name` matches gets the address as its
//! `src`, so it loads and fires `load` as a navigation does. The window of a
//! frame reads its own address from its `location` object.

use super::bindings::{node_object, string};
use crate::ScriptError;
use v8::{FunctionCallbackArguments, PinScope, ReturnValue, Value};
use zip_dom::NodeId;

mod loader;

use loader::*;

/// Installs the `iframe` methods and the source attributes of a frame.
///
/// Runs the JavaScript of the module. Called once per realm, before the global
/// `document` exists. The classes are installed before the global `document`
/// exists, so nothing here reads it: the element prototype comes from the
/// class table, and the `load`, `pagehide` and `unload` events follow the tree
/// writes and the source attributes.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/frame/js/helpers.js")?;
    crate::js_modules::set_function(scope, "__zipReferrerFor", referrer_for_binding);
    crate::js_modules::set_function(scope, "__zipLoadFrameSource", load_frame_source);
    crate::js_modules::set_function(scope, "__zipLoadFrameResource", load_frame_resource);
    crate::js_modules::set_function(
        scope,
        "__zipLoadFrameScriptSource",
        load_frame_script_source,
    );
    crate::js_modules::set_function(scope, "__zipHasFrameLoader", has_frame_loader);
    crate::js_modules::set_function(scope, "__zipOpenFrameRealm", open_frame_realm);
    crate::js_modules::set_function(scope, "__zipEvalInFrame", eval_in_frame);
    crate::js_modules::set_function(scope, "__zipEvalModuleInFrame", eval_module_in_frame);
    crate::js_modules::set_function(scope, "__zipFrameScriptParsed", frame_script_parsed);
    Ok(())
}

/// Runs `__zipHasFrameLoader`: whether the host loads a frame source itself.
///
/// A host that does gets the frame document as soon as the page reads it, so
/// the frame builds in place instead of waiting for a navigation.
fn has_frame_loader(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    return_value.set(v8::Boolean::new(scope, crate::has_frame_loader()).into());
}

/// Runs `__zipOpenFrameRealm`: the window of a frame document, or undefined.
///
/// A frame gets one realm per document root. The realm installs the same
/// bindings against that document, in the isolate of the page.
fn open_frame_realm(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(root) = arguments
        .get(0)
        .uint32_value(scope)
        .and_then(NodeId::from_raw)
    else {
        return;
    };
    if let Ok(global) = super::realm::open_frame_realm(scope, root) {
        return_value.set(global.into());
    }
}

/// Tells the frame module that a direct attribute write changed `node`.
///
/// `setAttribute` and its family write the store directly, so the frame module
/// sees the change through this hook and schedules the new source.
pub(crate) fn attribute_changed(scope: &mut PinScope<'_, '_>, node: NodeId, name: &str) {
    if !name.eq_ignore_ascii_case("src")
        && !name.eq_ignore_ascii_case("srcdoc")
        && !name.eq_ignore_ascii_case("data")
    {
        return;
    }
    let is_frame = super::with_session(|session| {
        session
            .document
            .node(node)
            .and_then(|node| node.data().as_element())
            .is_some_and(|element| {
                matches!(element.name(), "iframe" | "frame" | "object" | "embed")
            })
    })
    .unwrap_or(false);
    if !is_frame {
        return;
    }
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, "__zipFrameAttributeChanged") else {
        return;
    };
    let Some(hook) = global
        .get(scope, key.into())
        .and_then(|value| v8::Local::<v8::Function>::try_from(value).ok())
    else {
        return;
    };
    let Some(name_value) = string(scope, name) else {
        return;
    };
    let object = node_object(scope, node);
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    hook.call(
        &try_catch,
        global.into(),
        &[object.into(), name_value.into()],
    );
}

/// Runs the `pagehide` and `unload` events of the frames a tree write removes.
///
/// Called before the write, while the frame is still connected: a listener of
/// a disconnected frame does not run in this engine.
pub(crate) fn disconnect_before(scope: &mut PinScope<'_, '_>, nodes: &[NodeId]) {
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, "__zipFrameDisconnect") else {
        return;
    };
    let Some(hook) = global
        .get(scope, key.into())
        .and_then(|value| v8::Local::<v8::Function>::try_from(value).ok())
    else {
        return;
    };
    for node in nodes {
        let object = node_object(scope, *node);
        let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
        let try_catch = try_catch.init();
        let _ = hook.call(&try_catch, global.into(), &[object.into()]);
    }
}

/// Fires the `pagehide` and `unload` events of frames that were removed.
pub(crate) fn disconnect_after(scope: &mut PinScope<'_, '_>) {
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, "__zipFrameDisconnectAfter") else {
        return;
    };
    let Some(hook) = global
        .get(scope, key.into())
        .and_then(|value| v8::Local::<v8::Function>::try_from(value).ok())
    else {
        return;
    };
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let _ = hook.call(&try_catch, global.into(), &[]);
}

/// Runs `__zipEvalInFrame`: one script of a frame document, in its realm.
///
/// A script that throws is ignored: a browser reports the error and still
/// loads the frame.
fn eval_in_frame(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(root) = arguments
        .get(0)
        .uint32_value(scope)
        .and_then(NodeId::from_raw)
    else {
        return;
    };
    let Some(script) = arguments
        .get(1)
        .to_object(scope)
        .and_then(|object| crate::bindings::node_from_object(scope, object))
    else {
        return;
    };
    let source = arguments.get(2).to_rust_string_lossy(scope);
    super::realm::eval_in_frame_realm(scope, root, script, &source);
}

/// Runs `__zipFrameScriptParsed`: announces a frame script node to the
/// mutation observers of its frame realm before the script runs.
fn frame_script_parsed(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(script) = arguments
        .get(0)
        .to_object(scope)
        .and_then(|object| crate::bindings::node_from_object(scope, object))
    else {
        return;
    };
    let allow_checkpoint = arguments.get(1).boolean_value(scope);
    let root = crate::with_session(|session| session.document.document_of(script)).flatten();
    if let Some(root) = root {
        super::realm::announce_frame_script(scope, root, script, allow_checkpoint);
    }
}

/// Runs `__zipEvalModuleInFrame`: one module script of a frame document.
fn eval_module_in_frame(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(root) = arguments
        .get(0)
        .uint32_value(scope)
        .and_then(NodeId::from_raw)
    else {
        return;
    };
    let Some(script) = arguments
        .get(1)
        .to_object(scope)
        .and_then(|object| crate::bindings::node_from_object(scope, object))
    else {
        return;
    };
    let source = arguments.get(2).to_rust_string_lossy(scope);
    let base = arguments.get(3).to_rust_string_lossy(scope);
    let page = arguments.get(4).to_rust_string_lossy(scope);
    let policy = arguments.get(5).to_rust_string_lossy(scope);
    super::realm::eval_module_in_frame_realm(scope, root, script, &source, &base, &page, &policy);
}

/// Runs `__zipReferrerFor`: the referrer a request from `page_url` to
/// `target_url` carries under `policy`, or the empty string.
fn referrer_for_binding(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let page = arguments.get(0).to_rust_string_lossy(scope);
    let policy = arguments.get(1).to_rust_string_lossy(scope);
    let target = arguments.get(2).to_rust_string_lossy(scope);
    let value = zip_net::referrer_for(&page, &policy, &target).unwrap_or_default();
    if let Some(value) = string(scope, &value) {
        return_value.set(value.into());
    }
}
