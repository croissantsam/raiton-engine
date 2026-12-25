//! Native helpers that the case DOM binds to JavaScript.

use super::callbacks::{
    append_child, append_to_document, by_id, by_tag, document_element, get_attribute,
    query_selector, remove, set_attribute, write,
};
use super::{SESSION, Session};
use v8::{
    FunctionCallback, FunctionCallbackArguments, Local, MapFnTo, Object, PinScope, ReturnValue,
    Value,
};
use zip_dom::NodeId;

/// Installs the native helpers that the prelude builds the DOM on.
pub(super) fn install(scope: &mut PinScope<'_, '_>, context: Local<'_, v8::Context>) {
    let global = context.global(scope);
    set_function(scope, global, "__write", write);
    set_function(scope, global, "__byId", by_id);
    set_function(scope, global, "__byTag", by_tag);
    set_function(scope, global, "__querySelector", query_selector);
    set_function(scope, global, "__documentElement", document_element);
    set_function(scope, global, "__appendToDocument", append_to_document);
    set_function(scope, global, "__setAttribute", set_attribute);
    set_function(scope, global, "__getAttribute", get_attribute);
    set_function(scope, global, "__remove", remove);
    set_function(scope, global, "__appendChild", append_child);
}

/// Adds a function to an object.
pub(super) fn set_function(
    scope: &mut PinScope<'_, '_>,
    object: Local<Object>,
    name: &str,
    callback: impl MapFnTo<FunctionCallback>,
) {
    let Some(key) = v8::String::new(scope, name) else {
        return;
    };
    let Some(function) = v8::Function::new(scope, callback) else {
        return;
    };
    object.set(scope, key.into(), function.into());
}

/// Reads from the current session.
pub(super) fn with_session<T>(read: impl FnOnce(&Session) -> T) -> Option<T> {
    SESSION.with(|cell| cell.borrow().as_ref().map(read))
}

/// Mutates the current session.
pub(super) fn with_session_mut<T>(update: impl FnOnce(&mut Session) -> T) -> Option<T> {
    SESSION.with(|cell| cell.borrow_mut().as_mut().map(update))
}

/// Reads a string argument.
pub(super) fn argument_string(
    scope: &mut PinScope<'_, '_>,
    arguments: &FunctionCallbackArguments<'_>,
    index: i32,
) -> Option<String> {
    let value = arguments.get(index).to_string(scope)?;
    Some(value.to_rust_string_lossy(scope))
}

/// Reads the node number of an argument.
pub(super) fn argument_node(
    scope: &mut PinScope<'_, '_>,
    arguments: &FunctionCallbackArguments<'_>,
    index: i32,
) -> Option<NodeId> {
    let number = arguments.get(index).number_value(scope)?;
    NodeId::from_raw(u32::try_from(number as i64).ok()?)
}

/// Sets a return value to a node number, or to `0` for no node.
pub(super) fn return_node(
    scope: &mut PinScope<'_, '_>,
    return_value: &mut ReturnValue<'_, Value>,
    node: Option<NodeId>,
) {
    let number = node.map_or(0.0, |node| f64::from(node.get()));
    return_value.set(v8::Number::new(scope, number).into());
}

/// Sets a return value to a list of node numbers.
pub(super) fn return_nodes(
    scope: &mut PinScope<'_, '_>,
    return_value: &mut ReturnValue<'_, Value>,
    nodes: &[NodeId],
) {
    let array = v8::Array::new(scope, nodes.len() as i32);
    for (index, node) in nodes.iter().enumerate() {
        let value = v8::Number::new(scope, f64::from(node.get()));
        array.set_index(scope, index as u32, value.into());
    }
    return_value.set(array.into());
}

/// Sets a return value to a string, or to `null` for no string.
pub(super) fn return_string(
    scope: &mut PinScope<'_, '_>,
    return_value: &mut ReturnValue<'_, Value>,
    text: Option<&str>,
) {
    if let Some(value) = text.and_then(|text| v8::String::new(scope, text)) {
        return_value.set(value.into());
    } else {
        return_value.set(v8::null(scope).into());
    }
}
