use super::super::support::*;
use super::super::wrapper::*;
use crate::dom;
use crate::{with_session, with_session_mut};
use v8::{Local, Name, PinScope, PropertyCallbackArguments, ReturnValue, Value};
use zip_dom::NodeId;

/// Reports whether `node` is a `template` element.
pub(crate) fn is_template_node(node: NodeId) -> bool {
    with_session(|session| {
        session
            .document
            .node(node)
            .and_then(|node| node.data().as_element())
            .is_some_and(|element| element.name() == "template")
    })
    .unwrap_or(false)
}

/// Reads the content of a `template` element.
///
/// The parser stores the content of a template as a fragment child of the
/// element, so the getter hands that fragment out and creates it on demand for
/// a template that no parser built.
pub(crate) fn element_get_content(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(element) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let contents = with_session_mut(|session| {
        let existing = session.document.node(element).and_then(|node| {
            node.children().iter().copied().find(|child| {
                dom::kind(&session.document, *child) == Some(dom::NodeKind::TemplateContents)
            })
        });
        if let Some(found) = existing {
            return Some(found);
        }
        let fragment = session.document.create_template_contents();
        session.document.append_child(element, fragment).ok()?;
        Some(fragment)
    })
    .flatten();
    if let Some(fragment) = contents {
        let object = node_object(scope, fragment);
        if let Some(key) = string(scope, "__zipIsTemplateContents") {
            object.define_own_property(
                scope,
                key.into(),
                v8::Boolean::new(scope, true).into(),
                crate::bindings::support::hidden_attribute(),
            );
        }
        // The content fragment of a template belongs to the template-contents
        // owner document of the document that holds the template. An explicit
        // adoption already put an owner on the wrapper, and that one stays.
        let owner_missing = string(scope, "__zipOwner").is_some_and(|key| {
            object
                .get(scope, key.into())
                .is_none_or(|value| value.is_undefined())
        });
        if owner_missing
            && let Some(document) = crate::realm::node_document_of(element)
            && let Some(inert) = crate::realm::template_contents_owner(document)
        {
            let owner = super::super::document::document_object_for(scope, inert);
            if let Some(key) = string(scope, "__zipOwner") {
                object.define_own_property(
                    scope,
                    key.into(),
                    owner.into(),
                    crate::bindings::support::hidden_attribute(),
                );
            }
        }
        return_value.set(object.into());
    }
}
/// Reads `textContent` of an element.
pub(crate) fn element_get_text(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let text =
        with_session(|session| dom::text_content(&session.document, node)).unwrap_or_default();
    if let Some(text) = string(scope, &text) {
        return_value.set(text.into());
    }
}
/// Writes `textContent` of an element.
pub(crate) fn element_set_text(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    value: Local<'_, Value>,
    arguments: PropertyCallbackArguments<'_>,
    _return_value: ReturnValue<'_, ()>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    // `textContent` is a nullable string, so `null` and `undefined` both empty
    // the node; only another value becomes text.
    let text = if value.is_null() || value.is_undefined() {
        String::new()
    } else {
        value.to_rust_string_lossy(scope)
    };
    let empty_text = text.is_empty();
    let observing = crate::mutation::observing(scope);
    let before = session_children(node);
    match with_session_mut(|session| dom::set_text_content(&mut session.document, node, &text)) {
        Some(Ok(())) => {
            if observing {
                let after = session_children(node);
                // A node with no children keeps none when the text is empty, so
                // the write changes nothing and announces no record.
                if !(empty_text && before.is_empty()) {
                    crate::mutation::announce_child_list(scope, node, &after, &before, None, None);
                }
            }
            if !before.is_empty() {
                crate::interfaces::focus_tree_removed(scope, &before);
            }
            crate::connection::post_connection(scope, node, &[]);
        }
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    }
}
