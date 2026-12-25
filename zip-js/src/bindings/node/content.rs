use super::*;
use crate::bindings::{document::*, support::*, wrapper::*};
use crate::connection;
use crate::dom;
use crate::mutation;
use crate::{with_session, with_session_mut};
use v8::{FunctionCallbackArguments, PinScope, ReturnValue, Value};
/// Reads one node property for a JavaScript getter on `Node.prototype`.
pub(crate) fn node_read(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_argument(scope, arguments.get(0)) else {
        return;
    };
    match arguments.get(1).to_rust_string_lossy(scope).as_str() {
        "nodeValue" => {
            let value = with_session(|session| {
                dom::character_data(&session.document, node).map(str::to_owned)
            })
            .flatten();
            match value {
                Some(value) => {
                    if let Some(value) = string(scope, &value) {
                        return_value.set(value.into());
                    }
                }
                None => return_value.set(v8::null(scope).into()),
            }
        }
        "parentElement" => {
            let parent = with_session(|session| {
                let document = &session.document;
                if document.node(node).is_some_and(|entry| {
                    matches!(entry.data(), zip_dom::NodeData::TemplateContents)
                }) {
                    return None;
                }
                dom::parent_element(document, node)
            })
            .flatten();
            match parent {
                Some(parent) => return_value.set(node_object(scope, parent).into()),
                None => return_value.set(v8::null(scope).into()),
            }
        }
        "previousSibling" | "nextSibling" => {
            let next = arguments.get(1).to_rust_string_lossy(scope) == "nextSibling";
            let sibling =
                with_session(|session| visible_sibling(&session.document, node, next)).flatten();
            match sibling {
                Some(sibling) => return_value.set(node_object(scope, sibling).into()),
                None => return_value.set(v8::null(scope).into()),
            }
        }
        "textContent" => read_text_content(scope, node, &mut return_value),
        "isConnected" => {
            let connected =
                with_session(|session| dom::is_connected(&session.document, node)).unwrap_or(false);
            return_value.set(v8::Boolean::new(scope, connected).into());
        }
        _ => {}
    }
}
/// Returns the child at `index`, or null when the index is out of range.
pub(crate) fn child_at(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_argument(scope, arguments.get(0)) else {
        return_value.set(v8::null(scope).into());
        return;
    };
    let index = arguments.get(1).number_value(scope).unwrap_or(-1.0);
    let child = if index < 0.0 {
        None
    } else {
        let index = index as usize;
        with_session(|session| {
            let document = &session.document;
            let entry = document.node(node)?;
            if !is_html_template(document, node) {
                return entry.children().get(index).copied();
            }
            entry
                .children()
                .iter()
                .copied()
                .filter(|child| !is_hidden_template_contents(document, node, *child))
                .nth(index)
        })
        .flatten()
    };
    match child {
        Some(child) => return_value.set(node_object(scope, child).into()),
        None => return_value.set(v8::null(scope).into()),
    }
}
/// Returns the number of children of a node.
pub(crate) fn child_count(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let count = node_argument(scope, arguments.get(0))
        .and_then(|node| {
            with_session(|session| {
                let document = &session.document;
                let entry = document.node(node)?;
                if !is_html_template(document, node) {
                    return Some(entry.children().len());
                }
                Some(
                    entry
                        .children()
                        .iter()
                        .filter(|child| !is_hidden_template_contents(document, node, **child))
                        .count(),
                )
            })
            .flatten()
        })
        .unwrap_or(0);
    return_value.set(v8::Integer::new(scope, i32::try_from(count).unwrap_or(i32::MAX)).into());
}
/// Returns a counter that grows with every tree or attribute write.
pub(crate) fn document_revision(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let revision = with_session(|session| session.document.revision()).unwrap_or(0);
    return_value.set(v8::Number::new(scope, revision as f64).into());
}
/// Creates a `Text`, `Comment` or `DocumentFragment` node for a constructor.
pub(crate) fn construct_node(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let kind = arguments.get(0).to_rust_string_lossy(scope);
    let data_value = arguments.get(1);
    let data = if data_value.is_undefined() {
        String::new()
    } else {
        data_value.to_rust_string_lossy(scope)
    };
    let node = with_session_mut(|session| match kind.as_str() {
        "text" => Some(session.document.create_text(&data)),
        "comment" => Some(session.document.create_comment(&data)),
        "fragment" => Some(dom::create_fragment(&mut session.document)),
        _ => None,
    });
    let Some(Some(node)) = node else {
        throw_type_error(scope, "unknown node constructor");
        return;
    };
    let object = node_object(scope, node);
    if kind == "fragment" {
        install_parent_node(scope, object);
    }
    return_value.set(object.into());
}

/// Reads `textContent` of any node kind.
///
/// A character data node reads its own data, a document and a doctype read
/// null, and an element or a fragment joins the text of the text nodes below
/// it. The DOM standard leaves comments and processing instructions out of
/// that join.
pub(crate) fn read_text_content(
    scope: &PinScope<'_, '_>,
    node: zip_dom::NodeId,
    return_value: &mut ReturnValue<'_, Value>,
) {
    let read = with_session(|session| {
        let document = &session.document;
        match dom::kind(document, node)? {
            dom::NodeKind::Document | dom::NodeKind::Doctype => None,
            dom::NodeKind::Text | dom::NodeKind::Comment | dom::NodeKind::ProcessingInstruction => {
                Some(dom::character_data(document, node).unwrap_or("").to_owned())
            }
            _ => Some(dom::text_content(document, node)),
        }
    })
    .flatten();
    match read.and_then(|text| string(scope, &text)) {
        Some(text) => return_value.set(text.into()),
        None => return_value.set(v8::null(scope).into()),
    }
}

/// Runs `__zipSetTextContent`: the `textContent` setter.
///
/// A character data node takes the new data. A container drops its children
/// and keeps one text node, unless the value is null or empty, which leaves no
/// child. A document and a doctype ignore the write, as the DOM standard says.
/// The write queues one mutation record: one `characterData` record for the
/// data, or one `childList` record that names both the removed children and
/// the new text node.
pub(crate) fn node_set_text_content(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = arguments
        .get(0)
        .to_object(scope)
        .and_then(|object| node_from_object(scope, object))
    else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let value = arguments.get(1);
    let text = if value.is_null() {
        None
    } else {
        Some(value.to_rust_string_lossy(scope))
    };
    let observing = mutation::observing(scope);
    let kind = with_session(|session| dom::kind(&session.document, node)).flatten();
    let old_data = if observing {
        with_session(|session| dom::character_data(&session.document, node).map(str::to_owned))
            .flatten()
    } else {
        None
    };
    let removed_all: Vec<zip_dom::NodeId> = with_session(|session| {
        session
            .document
            .node(node)
            .map(|node| node.children().to_vec())
    })
    .flatten()
    .unwrap_or_default();
    let removed = if observing {
        removed_all.clone()
    } else {
        Vec::new()
    };
    let mut added: Vec<zip_dom::NodeId> = Vec::new();
    let result = with_session_mut(|session| {
        let document = &mut session.document;
        match dom::kind(document, node) {
            Some(dom::NodeKind::Document | dom::NodeKind::Doctype) => Ok(()),
            Some(
                dom::NodeKind::Text | dom::NodeKind::Comment | dom::NodeKind::ProcessingInstruction,
            ) => dom::set_character_data(document, node, text.as_deref().unwrap_or("")),
            _ => {
                let children: Vec<zip_dom::NodeId> = document
                    .node(node)
                    .map(|node| node.children().to_vec())
                    .unwrap_or_default();
                for child in children {
                    document.remove_child(node, child)?;
                }
                match text {
                    Some(text) if !text.is_empty() => {
                        let child = document.create_text(&text);
                        dom::insert_before(document, node, child, None).map(|()| added.push(child))
                    }
                    _ => Ok(()),
                }
            }
        }
    });
    match result {
        Some(Ok(())) => {
            if observing {
                announce_text_content(scope, node, kind, old_data.as_deref(), &added, &removed);
            }
            if !removed_all.is_empty() {
                crate::interfaces::focus_tree_removed(scope, &removed_all);
            }
            // A text write into a connected script element is its children
            // changed steps, so a script that now has text runs.
            if kind == Some(dom::NodeKind::Element) {
                connection::post_connection(scope, node, &[]);
            }
        }
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    }
}

/// Queues the mutation record of a `textContent` write.
///
/// A character data write queues nothing when the data does not change, and a
/// container queues nothing when it loses no child and gains no text.
pub(crate) fn announce_text_content(
    scope: &mut PinScope<'_, '_>,
    node: zip_dom::NodeId,
    kind: Option<dom::NodeKind>,
    old_data: Option<&str>,
    added: &[zip_dom::NodeId],
    removed: &[zip_dom::NodeId],
) {
    match kind {
        Some(
            dom::NodeKind::Text | dom::NodeKind::Comment | dom::NodeKind::ProcessingInstruction,
        ) => {
            let data = with_session(|session| {
                dom::character_data(&session.document, node).map(str::to_owned)
            })
            .flatten();
            if data.as_deref() != old_data {
                mutation::announce_character_data(scope, node, old_data);
            }
        }
        Some(_) if !removed.is_empty() || !added.is_empty() => {
            mutation::announce_child_list(scope, node, added, removed, None, None);
        }
        _ => {}
    }
}
