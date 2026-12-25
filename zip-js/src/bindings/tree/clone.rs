use super::super::support::*;
use super::super::wrapper::*;
use crate::dom;
use crate::{with_session, with_session_mut};
use v8::{FunctionCallbackArguments, PinScope, ReturnValue, Value};

/// Runs `cloneNode`.
pub(crate) fn node_clone(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.this()) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let shadow_root = arguments.this().to_object(scope).is_some_and(|object| {
        string(scope, "__zipShadowRoot").is_some_and(|key| {
            object
                .get(scope, key.into())
                .is_some_and(|value| value.is_true())
        })
    });
    if shadow_root {
        throw_dom_exception(scope, "NotSupportedError", "a shadow root cannot be cloned");
        return;
    }
    let deep = arguments.get(0).boolean_value(scope);
    let owner = crate::realm::node_document_of(node);
    match with_session_mut(|session| dom::clone_node(&mut session.document, node, deep)) {
        Some(Ok(clone)) => {
            if let Some(owner) = owner {
                crate::realm::remember_owner_document(clone, owner);
            }
            crate::shadow::clone_shadow(scope, node, clone);
            crate::interfaces::copy_clone_state(scope, node, clone);
            crate::custom_elements::upgrade_nodes(scope, &[clone]);
            let object = node_object(scope, clone);
            if let Some(owner) = owner {
                let document = crate::bindings::document_object_for(scope, owner);
                crate::bindings::document::remember_owner(scope, object, document);
            }
            return_value.set(object.into());
        }
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    }
}
/// Runs `contains`.
pub(crate) fn node_contains(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.this()) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    // The argument is required and nullable: a missing argument is a TypeError,
    // `null` and `undefined` are valid and name no node, and any other value
    // that is not a node is a TypeError too.
    if arguments.length() == 0 {
        throw_type_error(scope, "1 argument required, but only 0 present");
        return;
    }
    let argument = arguments.get(0);
    let found = match node_argument(scope, argument) {
        Some(other) => {
            with_session(|session| dom::contains(&session.document, node, other)).unwrap_or(false)
        }
        None if argument.is_null_or_undefined() => false,
        None => {
            throw_type_error(scope, "parameter 1 is not of type 'Node'");
            return;
        }
    };
    return_value.set(v8::Boolean::new(scope, found).into());
}
/// Runs `isSameNode`.
pub(crate) fn node_is_same(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.this()) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    // `otherNode` is a required, nullable `Node`, as `contains` takes: a
    // missing argument throws, a value that is not a node throws, and `null`
    // names no node.
    if arguments.length() == 0 {
        throw_type_error(scope, "1 argument required, but only 0 present");
        return;
    }
    let argument = arguments.get(0);
    let same = match node_argument(scope, argument) {
        Some(other) => other == node,
        None if argument.is_null_or_undefined() => false,
        None => {
            throw_type_error(scope, "parameter 1 is not of type 'Node'");
            return;
        }
    };
    return_value.set(v8::Boolean::new(scope, same).into());
}
