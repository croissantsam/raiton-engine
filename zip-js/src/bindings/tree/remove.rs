use super::super::support::*;
use super::super::wrapper::*;
use crate::dom;
use crate::{with_session, with_session_mut};
use v8::{FunctionCallbackArguments, PinScope, ReturnValue, Value};

/// Runs `removeChild`.
pub(crate) fn node_remove_child(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(parent) = node_from_object(scope, arguments.this()) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let Some(child) = node_argument(scope, arguments.get(0)) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let observing = crate::mutation::observing(scope);
    let (previous, next) = if observing {
        session_siblings(child)
    } else {
        (None, None)
    };
    crate::custom_elements::disconnect_before(scope, &[child]);
    crate::frame::disconnect_before(scope, &[child]);
    crate::interfaces::form_before_remove(scope, child);
    match with_session_mut(|session| session.document.remove_child(parent, child)) {
        Some(Ok(())) => {
            crate::frame::disconnect_after(scope);
            crate::shadow::notify(scope, parent);
            if observing {
                crate::mutation::announce_child_list(scope, parent, &[], &[child], previous, next);
            }
            crate::interfaces::focus_tree_removed(scope, &[child]);
            crate::interfaces::form_tree_changed(scope, child);
            return_value.set(node_object(scope, child).into());
        }
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    }
}
/// Runs `remove`.
pub(crate) fn node_remove(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.this()) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let observing = crate::mutation::observing(scope);
    let removed = if observing {
        with_session(|session| session.document.node(node).and_then(|node| node.parent())).flatten()
    } else {
        None
    };
    let (previous, next) = if observing {
        session_siblings(node)
    } else {
        (None, None)
    };
    crate::custom_elements::disconnect_before(scope, &[node]);
    crate::frame::disconnect_before(scope, &[node]);
    crate::interfaces::form_before_remove(scope, node);
    match with_session_mut(|session| dom::remove(&mut session.document, node)) {
        Some(Ok(())) => {
            crate::frame::disconnect_after(scope);
            if let Some(parent) = removed {
                crate::shadow::notify(scope, parent);
                crate::mutation::announce_child_list(scope, parent, &[], &[node], previous, next);
            }
            crate::interfaces::focus_tree_removed(scope, &[node]);
            crate::interfaces::form_tree_changed(scope, node);
        }
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    }
}
