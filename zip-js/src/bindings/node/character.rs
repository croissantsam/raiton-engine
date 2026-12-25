use crate::bindings::{support::*, wrapper::*};
use crate::dom;
use crate::mutation;
use crate::{with_session, with_session_mut};
use v8::{
    FunctionCallbackArguments, Local, Name, PinScope, PropertyCallbackArguments, ReturnValue, Value,
};
/// Reads `data` of a character node.
pub(crate) fn character_get_data(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let data =
        with_session(|session| dom::character_data(&session.document, node).map(str::to_owned))
            .flatten()
            .unwrap_or_default();
    if let Some(data) = string(scope, &data) {
        return_value.set(data.into());
    }
}
/// Writes `data` of a character node.
pub(crate) fn character_set_data(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    value: Local<'_, Value>,
    arguments: PropertyCallbackArguments<'_>,
    _return_value: ReturnValue<'_, ()>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let text = if value.is_null() {
        String::new()
    } else {
        value.to_rust_string_lossy(scope)
    };
    let observing = mutation::observing(scope);
    let old = if observing { session_data(node) } else { None };
    match with_session_mut(|session| dom::set_character_data(&mut session.document, node, &text)) {
        Some(Ok(())) => {
            if observing {
                mutation::announce_character_data(scope, node, old.as_deref());
            }
        }
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    }
}
/// Runs the `__zipSetData` write of a character node.
pub(crate) fn node_set_data(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_argument(scope, arguments.get(0)) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let text = arguments.get(1).to_rust_string_lossy(scope);
    let observing = mutation::observing(scope);
    let old = if observing { session_data(node) } else { None };
    match with_session_mut(|session| dom::set_character_data(&mut session.document, node, &text)) {
        Some(Ok(())) => {
            if observing {
                mutation::announce_character_data(scope, node, old.as_deref());
            }
        }
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    }
}
