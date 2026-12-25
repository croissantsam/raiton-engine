use super::super::support::*;
use super::super::wrapper::*;
use super::*;
use crate::dom;
use crate::with_session;
use crate::with_session_mut;
use v8::{Local, Name, Object, PinScope, PropertyCallbackArguments, ReturnValue, Value};
use zip_dom::{Namespace, NodeId};

/// Reports whether one document object is an XML document.
pub(crate) fn document_is_xml(scope: &mut PinScope<'_, '_>, holder: Local<'_, Object>) -> bool {
    document_content_type(scope, holder) != "text/html"
}

/// Reads `document.contentType`.
pub(crate) fn document_get_content_type(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let content_type = document_content_type(scope, arguments.holder());
    if let Some(content_type) = string(scope, &content_type) {
        return_value.set(content_type.into());
    }
}

/// Reads `document.title`.
pub(crate) fn document_get_title(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let root = root_of_receiver(scope, arguments.holder());
    let title = with_session(|session| {
        root.map(|root| dom::title_of(&session.document, root))
            .unwrap_or_default()
    })
    .unwrap_or_default();
    if let Some(title) = string(scope, &title) {
        return_value.set(title.into());
    }
}

/// Writes `document.title`.
pub(crate) fn document_set_title(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    value: Local<'_, Value>,
    arguments: PropertyCallbackArguments<'_>,
    _return_value: ReturnValue<'_, ()>,
) {
    let title = value.to_rust_string_lossy(scope);
    let Some(root) = root_of_receiver(scope, arguments.holder()) else {
        return;
    };
    let result = with_session_mut(|session| dom::set_title(&mut session.document, root, &title));
    if let Some(Err(error)) = result {
        throw_dom_error(scope, error);
    }
}

/// The document root element that `root` stands for, as `documentElement`.
pub(crate) fn document_element_for(
    document: &zip_dom::Document,
    root: Option<NodeId>,
) -> Option<NodeId> {
    match root {
        Some(root) if root != document.root() => document.document_element_of(root),
        _ => dom::document_element(document),
    }
}

/// Returns `true` when `node` is an HTML element with one of `names`.
pub(crate) fn is_html_element(document: &zip_dom::Document, node: NodeId, names: &[&str]) -> bool {
    document.element_namespace_uri(node) == Some(Namespace::Html.uri())
        && document
            .element_name(node)
            .is_some_and(|local| names.iter().any(|name| local.eq_ignore_ascii_case(name)))
}

/// Returns the first direct child of `parent` that is an HTML element in `names`.
pub(crate) fn first_html_child(
    document: &zip_dom::Document,
    parent: NodeId,
    names: &[&str],
) -> Option<NodeId> {
    document
        .node(parent)?
        .children()
        .iter()
        .copied()
        .find(|child| is_html_element(document, *child, names))
}

/// Returns the body or frameset element of a document, by the `body` getter.
pub(crate) fn body_element_for(
    document: &zip_dom::Document,
    root: Option<NodeId>,
) -> Option<NodeId> {
    let document_element = document_element_for(document, root)?;
    if !is_html_element(document, document_element, &["html"]) {
        return None;
    }
    first_html_child(document, document_element, &["body", "frameset"])
}

/// Reads `document.body`.
pub(crate) fn document_get_body(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let root = root_of_receiver(scope, arguments.holder());
    let node = with_session(|session| body_element_for(&session.document, root)).flatten();
    match node {
        Some(node) => return_value.set(node_object(scope, node).into()),
        None => return_value.set(v8::null(scope).into()),
    }
}

/// Writes `document.body`.
pub(crate) fn document_set_body(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    value: Local<'_, Value>,
    arguments: PropertyCallbackArguments<'_>,
    _return_value: ReturnValue<'_, ()>,
) {
    enum BodyError {
        Type,
        Hierarchy,
    }
    let receiver = arguments.holder();
    let root = node_from_object(scope, receiver).filter(|node| {
        with_session(|session| session.document.is_document_root(*node)).unwrap_or(false)
    });
    let Some(root) = root else {
        throw_type_error(scope, "Illegal invocation");
        return;
    };
    let node = if value.is_null() || value.is_undefined() {
        None
    } else {
        let Some(converted) = value
            .to_object(scope)
            .and_then(|object| node_from_object(scope, object))
        else {
            throw_type_error(scope, "document.body needs a body or frameset element");
            return;
        };
        Some(converted)
    };
    let result = with_session_mut(|session| {
        let document = &mut session.document;
        if let Some(node) = node {
            if document.element_namespace_uri(node) != Some(Namespace::Html.uri()) {
                return Err(BodyError::Type);
            }
            if !is_html_element(document, node, &["body", "frameset"]) {
                return Err(BodyError::Hierarchy);
            }
        }
        let Some(document_element) = document_element_for(document, Some(root)) else {
            return Err(BodyError::Hierarchy);
        };
        let old = if is_html_element(document, document_element, &["html"]) {
            first_html_child(document, document_element, &["body", "frameset"])
        } else {
            None
        };
        match (old, node) {
            (Some(old), Some(node)) if old == node => Ok(()),
            (Some(old), Some(node)) => dom::replace_child(document, document_element, node, old),
            (None, Some(node)) => dom::insert_before(document, document_element, node, None),
            (Some(old), None) => document.remove_child(document_element, old),
            (None, None) => Ok(()),
        }
        .map_err(|_| BodyError::Hierarchy)
    });
    match result {
        Some(Err(BodyError::Type)) => {
            throw_type_error(scope, "document.body needs a body or frameset element");
        }
        Some(Err(BodyError::Hierarchy)) => {
            throw_dom_exception(
                scope,
                "HierarchyRequestError",
                "the body cannot be inserted there",
            );
        }
        _ => {}
    }
}

/// Reads `document.head`.
pub(crate) fn document_get_head(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let root = root_of_receiver(scope, arguments.holder());
    let node = with_session(|session| {
        let document = &session.document;
        let document_element = document_element_for(document, root)?;
        if !is_html_element(document, document_element, &["html"]) {
            return None;
        }
        first_html_child(document, document_element, &["head"])
    })
    .flatten();
    match node {
        Some(node) => return_value.set(node_object(scope, node).into()),
        None => return_value.set(v8::null(scope).into()),
    }
}

/// Reads `document.doctype`.
pub(crate) fn document_get_doctype(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let root = root_of_receiver(scope, arguments.holder());
    let node = with_session(|session| match root {
        Some(root) if root != session.page => session.document.doctype_of(root),
        _ => dom::doctype(&session.document),
    })
    .flatten();
    match node {
        Some(node) => return_value.set(doctype_object(scope, node).into()),
        None => return_value.set(v8::null(scope).into()),
    }
}

/// Reads `document.documentElement`.
pub(crate) fn document_get_document_element(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let root = root_of_receiver(scope, arguments.holder());
    let node = with_session(|session| match root {
        Some(root) if root != session.page => session.document.document_element_of(root),
        _ => dom::document_element(&session.document),
    })
    .flatten();
    match node {
        Some(node) => return_value.set(node_object(scope, node).into()),
        None => return_value.set(v8::null(scope).into()),
    }
}
