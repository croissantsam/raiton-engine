//! JavaScript callbacks that read and edit the case DOM.

use super::dom::{collect, detach, find, move_into, throw};
use super::helpers::{
    argument_node, argument_string, return_node, return_nodes, return_string, with_session,
    with_session_mut,
};
use super::selector::Selector;
use v8::{FunctionCallbackArguments, PinScope, ReturnValue, Value};

pub(super) fn write(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments,
    _return_value: ReturnValue<'_, Value>,
) {
    let mut text = String::new();
    for index in 0..arguments.length() {
        if let Some(value) = arguments.get(index).to_string(scope) {
            text.push_str(&value.to_rust_string_lossy(scope));
        }
    }
    with_session_mut(|session| session.writes.push_str(&text));
}

pub(super) fn by_id(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(id) = argument_string(scope, &arguments, 0) else {
        return;
    };
    let node = with_session(|session| {
        find(&session.document, |document, node| {
            document.element_name(node).is_some()
                && document.attribute(node, "id") == Some(id.as_str())
        })
    })
    .flatten();
    return_node(scope, &mut return_value, node);
}

pub(super) fn by_tag(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(name) = argument_string(scope, &arguments, 0) else {
        return;
    };
    let nodes = with_session(|session| {
        collect(&session.document, |document, node| {
            document
                .element_name(node)
                .is_some_and(|found| found.eq_ignore_ascii_case(&name))
        })
    })
    .unwrap_or_default();
    return_nodes(scope, &mut return_value, &nodes);
}

pub(super) fn query_selector(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(source) = argument_string(scope, &arguments, 0) else {
        return;
    };
    let node = Selector::parse(&source).and_then(|selector| {
        with_session(|session| {
            find(&session.document, |document, node| {
                selector.matches(document, node)
            })
        })
        .flatten()
    });
    return_node(scope, &mut return_value, node);
}

pub(super) fn document_element(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments,
    mut return_value: ReturnValue<'_, Value>,
) {
    let node = with_session(|session| {
        find(&session.document, |document, node| {
            document.element_name(node).is_some()
        })
    })
    .flatten();
    return_node(scope, &mut return_value, node);
}

pub(super) fn append_to_document(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(child) = argument_node(scope, &arguments, 0) else {
        throw(scope, "appendChild needs an element");
        return;
    };
    let moved = with_session_mut(|session| {
        let parent = session.document.root();
        move_into(&mut session.document, parent, child)
    });
    if moved == Some(false) {
        throw(scope, "appendChild failed");
    }
}

pub(super) fn set_attribute(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments,
    _return_value: ReturnValue<'_, Value>,
) {
    let (Some(node), Some(name), Some(value)) = (
        argument_node(scope, &arguments, 0),
        argument_string(scope, &arguments, 1),
        argument_string(scope, &arguments, 2),
    ) else {
        return;
    };
    let set =
        with_session_mut(|session| session.document.set_attribute(node, &name, &value).is_ok());
    if set == Some(false) {
        throw(scope, "setAttribute failed");
    }
}

pub(super) fn get_attribute(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments,
    mut return_value: ReturnValue<'_, Value>,
) {
    let (Some(node), Some(name)) = (
        argument_node(scope, &arguments, 0),
        argument_string(scope, &arguments, 1),
    ) else {
        return;
    };
    let value = with_session(|session| session.document.attribute(node, &name).map(str::to_owned))
        .flatten();
    return_string(scope, &mut return_value, value.as_deref());
}

pub(super) fn remove(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = argument_node(scope, &arguments, 0) else {
        return;
    };
    with_session_mut(|session| detach(&mut session.document, node));
}

pub(super) fn append_child(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments,
    _return_value: ReturnValue<'_, Value>,
) {
    let (Some(parent), Some(child)) = (
        argument_node(scope, &arguments, 0),
        argument_node(scope, &arguments, 1),
    ) else {
        throw(scope, "appendChild needs two elements");
        return;
    };
    let moved = with_session_mut(|session| move_into(&mut session.document, parent, child));
    if moved == Some(false) {
        throw(scope, "appendChild failed");
    }
}
