//! The realm bookkeeping of attribute writes.

use crate::bindings::{node_from_object, node_object, string};
use crate::with_session;
use v8::{FunctionCallbackArguments, Local, Object, PinScope, ReturnValue, Value};
use zip_dom::NodeId;

/// Notes the realm of the node document of `node` for the attribute just
/// written, so its wrapper takes that realm even after an adoption.
pub(crate) fn note_attribute_realm(
    scope: &mut PinScope<'_, '_>,
    node: NodeId,
    namespace: &str,
    local: &str,
) {
    let Some(document) = crate::realm::node_document_of(node) else {
        return;
    };
    let Some(context) = crate::realm::context_of_node(scope, document) else {
        return;
    };
    let realm = context.global(scope);
    let global = scope.get_current_context().global(scope);
    let Some(hook) = crate::js_modules::lookup(scope, "__zipNoteAttributeRealm")
        .and_then(|value| Local::<v8::Function>::try_from(value).ok())
    else {
        return;
    };
    let element = node_object(scope, node);
    let Some(namespace) = string(scope, namespace) else {
        return;
    };
    let Some(local) = string(scope, local) else {
        return;
    };
    let _ = hook.call(
        scope,
        global.into(),
        &[element.into(), namespace.into(), local.into(), realm.into()],
    );
}

/// Returns the global object of the realm that owns the document, when it is
/// another realm than the caller.
pub(crate) fn realm_global_of_document(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(object) = Local::<Object>::try_from(arguments.get(0)).ok() else {
        return_value.set(v8::null(scope).into());
        return;
    };
    let Some(node) = node_from_object(scope, object) else {
        return_value.set(v8::null(scope).into());
        return;
    };
    let root = with_session(|session| session.document.document_of(node)).flatten();
    let Some(root) = root else {
        return_value.set(v8::null(scope).into());
        return;
    };
    let Some(context) = crate::realm::context_of_node(scope, root) else {
        return_value.set(v8::null(scope).into());
        return;
    };
    if context == scope.get_current_context() {
        return_value.set(v8::null(scope).into());
        return;
    }
    let global = context.global(scope);
    return_value.set(global.into());
}
