use crate::bindings::{element::*, support::*, wrapper::*};
use crate::dom;
use crate::with_session;
use v8::{
    FunctionCallbackArguments, Local, Name, Object, PinScope, PropertyCallbackArguments,
    ReturnValue, Value,
};
use zip_dom::NodeId;
/// Reads `nodeType`.
pub(crate) fn node_get_type(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let number = with_session(|session| dom::kind(&session.document, node))
        .flatten()
        .map_or(0, dom::NodeKind::number);
    return_value.set(v8::Integer::new(scope, number).into());
}
/// Reads `nodeName`.
pub(crate) fn node_get_name(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let owner = owner_is_html(scope, arguments.holder());
    let name = with_session(|session| {
        if session
            .document
            .node(node)
            .and_then(|node| node.data().as_element())
            .is_some()
        {
            // A wrapper that recorded no owner document falls back to the root
            // of the node, which is what `tagName` reads.
            match owner {
                Some(_) => dom::element_node_name(&session.document, node, owner),
                None => tag_name(&session.document, node),
            }
        } else {
            dom::node_name(&session.document, node)
        }
    })
    .unwrap_or_default();
    if let Some(name) = string(scope, &name) {
        return_value.set(name.into());
    }
}

/// Reads the kind of the document that made the wrapper.
///
/// A detached node has no root to ask, so the wrapper records the document it
/// came from. `tagName` already reads it that way; `nodeName` follows it so a
/// detached element of an XML document keeps the case of its name.
pub(crate) fn owner_is_html(
    scope: &mut PinScope<'_, '_>,
    holder: Local<'_, Object>,
) -> Option<bool> {
    let key = v8::String::new(scope, "__zipOwner")?;
    let owner = holder.get(scope, key.into())?;
    if !owner.is_object() {
        return None;
    }
    let owner = owner.to_object(scope)?;
    let node = node_from_object(scope, owner)?;
    with_session(|session| session.document.is_html_document(node))
}

/// Runs `getRootNode`.
///
/// The walk follows the parents. With `composed` true it hops from a shadow
/// root to its host and keeps walking, so a node of a shadow tree answers the
/// document that holds the host.
pub(crate) fn node_get_root_node(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.this()) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let composed = composed_option(scope, arguments.get(0));
    let mut current = node;
    loop {
        while let Some(parent) = parent_of(current) {
            current = parent;
        }
        if !composed {
            break;
        }
        match shadow_host(scope, current) {
            Some(host) => current = host,
            None => break,
        }
    }
    return_value.set(node_object(scope, current).into());
}

/// Returns the parent of `node`, or `None` when it has none.
pub(crate) fn parent_of(node: NodeId) -> Option<NodeId> {
    with_session(|session| {
        let document = &session.document;
        // A template contents fragment is a root of its own document tree.
        if document
            .node(node)
            .is_some_and(|entry| matches!(entry.data(), zip_dom::NodeData::TemplateContents))
        {
            return None;
        }
        document.node(node).and_then(|node| node.parent())
    })
    .flatten()
}

/// Returns the host of a shadow root, or `None` for any other node.
///
/// The shadow tree lives in the script realm, not in the node tree, so the
/// host comes from the `host` getter of the shadow root wrapper. A plain
/// fragment has no such getter, which is the answer for every other node.
pub(crate) fn shadow_host(scope: &mut PinScope<'_, '_>, node: NodeId) -> Option<NodeId> {
    let fragment = with_session(|session| {
        session
            .document
            .node(node)
            .map(|node| node.data().is_document_fragment())
    })
    .flatten()
    .unwrap_or(false);
    if !fragment {
        return None;
    }
    let object = node_object(scope, node);
    let key = string(scope, "host")?;
    let host = object.get(scope, key.into())?;
    if !host.is_object() {
        return None;
    }
    let host = host.to_object(scope)?;
    node_from_object(scope, host)
}

/// Reads the `composed` member of the dictionary of `getRootNode`.
///
/// A missing argument, a `null` and a non-object give false, as an absent
/// dictionary member does.
pub(crate) fn composed_option(scope: &mut PinScope<'_, '_>, value: Local<'_, Value>) -> bool {
    if !value.is_object() {
        return false;
    }
    let Some(object) = value.to_object(scope) else {
        return false;
    };
    let Some(key) = string(scope, "composed") else {
        return false;
    };
    object
        .get(scope, key.into())
        .map(|value| value.is_true())
        .unwrap_or(false)
}
/// Reads `parentNode`.
pub(crate) fn node_get_parent(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let parent = with_session(|session| {
        let document = &session.document;
        let hidden = document
            .node(node)
            .is_some_and(|node| matches!(node.data(), zip_dom::NodeData::TemplateContents));
        if hidden {
            None
        } else {
            document.node(node).and_then(|node| node.parent())
        }
    })
    .flatten();
    match parent {
        Some(parent) => return_value.set(node_object(scope, parent).into()),
        None => return_value.set(v8::null(scope).into()),
    }
}
/// Reports whether `node` is an HTML template element.
pub(crate) fn is_html_template(document: &zip_dom::Document, node: zip_dom::NodeId) -> bool {
    document
        .node(node)
        .and_then(|entry| entry.data().as_element())
        .is_some_and(|element| {
            element.namespace() == zip_dom::Namespace::Html && element.name() == "template"
        })
}
/// Reports whether `child` is the hidden contents of its template parent.
pub(crate) fn is_hidden_template_contents(
    document: &zip_dom::Document,
    parent: zip_dom::NodeId,
    child: zip_dom::NodeId,
) -> bool {
    is_html_template(document, parent)
        && document
            .node(child)
            .is_some_and(|entry| matches!(entry.data(), zip_dom::NodeData::TemplateContents))
}
/// Returns the previous or next visible sibling of `node`.
pub(crate) fn visible_sibling(
    document: &zip_dom::Document,
    node: zip_dom::NodeId,
    next: bool,
) -> Option<zip_dom::NodeId> {
    let parent = document.node(node)?.parent()?;
    if is_hidden_template_contents(document, parent, node) {
        return None;
    }
    let mut current = node;
    loop {
        current = if next {
            document.next_sibling(current)?
        } else {
            document.previous_sibling(current)?
        };
        if !is_hidden_template_contents(document, parent, current) {
            return Some(current);
        }
    }
}
/// Reads `firstChild`.
pub(crate) fn node_get_first_child(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let child = with_session(|session| {
        let document = &session.document;
        let entry = document.node(node)?;
        entry
            .children()
            .iter()
            .copied()
            .find(|child| !is_hidden_template_contents(document, node, *child))
    })
    .flatten();
    match child {
        Some(child) => return_value.set(node_object(scope, child).into()),
        None => return_value.set(v8::null(scope).into()),
    }
}
/// Reads `lastChild`.
pub(crate) fn node_get_last_child(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let child = with_session(|session| {
        let document = &session.document;
        let entry = document.node(node)?;
        entry
            .children()
            .iter()
            .rev()
            .copied()
            .find(|child| !is_hidden_template_contents(document, node, *child))
    })
    .flatten();
    match child {
        Some(child) => return_value.set(node_object(scope, child).into()),
        None => return_value.set(v8::null(scope).into()),
    }
}
