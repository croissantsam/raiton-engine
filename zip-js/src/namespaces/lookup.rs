//! The namespace lookup methods of `Node`.

use super::name::namespace_argument;
use super::{XML_NAMESPACE, XMLNS_NAMESPACE};
use crate::attrs;
use crate::bindings::{node_from_object, string};
use crate::with_session;
use v8::{FunctionCallbackArguments, Local, PinScope, ReturnValue, Value};
use zip_dom::{Document, NodeData, NodeId};

/// Reads a node argument, which may be any node.
fn node_argument(scope: &mut PinScope<'_, '_>, value: Local<'_, Value>) -> Option<NodeId> {
    let object = value.to_object(scope)?;
    node_from_object(scope, object)
}

pub(super) fn lookup_namespace_uri(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_argument(scope, arguments.get(0)) else {
        // The method reports `null`, not `undefined`, for a node it cannot use.
        return_value.set(v8::null(scope).into());
        return;
    };
    let prefix = arguments.get(1);
    let prefix = if prefix.is_null_or_undefined() {
        None
    } else {
        // An empty prefix asks for the default namespace, like `null`.
        let prefix = prefix.to_rust_string_lossy(scope);
        if prefix.is_empty() {
            None
        } else {
            Some(prefix)
        }
    };
    let found = with_session(|session| {
        locate_namespace(&session.document, node, prefix.as_deref()).map(|uri| uri.to_owned())
    })
    .flatten();
    match found.and_then(|uri| string(scope, &uri)) {
        Some(uri) => return_value.set(uri.into()),
        None => return_value.set(v8::null(scope).into()),
    }
}

pub(super) fn lookup_prefix(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_argument(scope, arguments.get(0)) else {
        return;
    };
    let namespace = namespace_argument(scope, arguments.get(1));
    let found =
        with_session(|session| locate_prefix(&session.document, node, &namespace)).flatten();
    match found.and_then(|prefix| string(scope, &prefix)) {
        Some(prefix) => return_value.set(prefix.into()),
        None => return_value.set(v8::null(scope).into()),
    }
}

pub(super) fn is_default_namespace(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_argument(scope, arguments.get(0)) else {
        return;
    };
    let namespace = namespace_argument(scope, arguments.get(1));
    let matches = with_session(|session| {
        locate_namespace(&session.document, node, None).unwrap_or_default() == namespace
    })
    .unwrap_or(false);
    return_value.set(v8::Boolean::new(scope, matches).into());
}

/// Finds the namespace URI that `prefix` names, from `node` upwards.
///
/// `None` asks for the default namespace. A node that is not an element starts
/// at its parent element, as the DOM standard says. The walk only moves through
/// elements, so it always ends.
fn locate_namespace<'a>(
    document: &'a Document,
    node: NodeId,
    prefix: Option<&str>,
) -> Option<&'a str> {
    // The two built-in prefixes answer only inside a tree, so a fragment or an
    // empty document has no namespace for them.
    let first = starting_element(document, node)?;
    match prefix {
        Some("xml") => return Some(XML_NAMESPACE),
        Some("xmlns") => return Some(XMLNS_NAMESPACE),
        _ => {}
    }
    let mut current = Some(first);
    while let Some(id) = current {
        let element = document.node(id)?.data().as_element()?;
        if element.prefix() == prefix && !element.namespace_uri().is_empty() {
            return Some(element.namespace_uri());
        }
        let name = prefix.unwrap_or("xmlns");
        // A parser stores `xmlns:foo` without a namespace, so the namespace of
        // the attribute comes from its name, not from the stored one.
        if let Some(attribute) = element.attributes().iter().find(|attribute| {
            attrs::namespace_of_attribute(document, id, attribute).as_deref()
                == Some(XMLNS_NAMESPACE)
                && attribute.name() == name
        }) {
            return Some(attribute.value());
        }
        current = parent_element(document, id);
    }
    None
}

/// Finds a prefix that declares `namespace`, from `node` upwards.
fn locate_prefix(document: &Document, node: NodeId, namespace: &str) -> Option<String> {
    if namespace.is_empty() {
        return None;
    }
    let mut current = starting_element(document, node);
    while let Some(id) = current {
        let element = document.node(id)?.data().as_element()?;
        if element.namespace_uri() == namespace {
            if let Some(prefix) = element.prefix() {
                return Some(prefix.to_owned());
            }
        }
        for attribute in element.attributes() {
            if attrs::namespace_of_attribute(document, id, attribute).as_deref()
                == Some(XMLNS_NAMESPACE)
                && attribute.value() == namespace
                && attribute.prefix() == Some("xmlns")
            {
                return Some(attribute.name().to_owned());
            }
        }
        current = parent_element(document, id);
    }
    None
}

/// Returns the element a lookup starts at: the node itself when it is an
/// element, its document element when it is a document, and its parent element
/// otherwise.
fn starting_element(document: &Document, node: NodeId) -> Option<NodeId> {
    let data = document.node(node)?.data();
    match data {
        NodeData::Element(_) => Some(node),
        NodeData::Document => document_element(document, node),
        // A doctype and a fragment stand outside any tree of elements.
        NodeData::Doctype(_) => None,
        _ if data.is_document_fragment() || data.is_template_contents() => None,
        _ => {
            let parent = document.node(node)?.parent()?;
            // A parent that is a document is not an element: the node stands
            // outside the tree of elements, and the walk finds nothing.
            match document.node(parent)?.data() {
                NodeData::Element(_) => Some(parent),
                _ => None,
            }
        }
    }
}

/// Returns the first element child of a document.
fn document_element(document: &Document, document_node: NodeId) -> Option<NodeId> {
    document
        .node(document_node)?
        .children()
        .iter()
        .copied()
        .find(|child| {
            matches!(
                document.node(*child).map(|node| node.data()),
                Some(NodeData::Element(_))
            )
        })
}

/// Returns the parent of an element, when the parent is itself an element.
fn parent_element(document: &Document, node: NodeId) -> Option<NodeId> {
    let parent = document.node(node)?.parent()?;
    match document.node(parent)?.data() {
        NodeData::Element(_) => Some(parent),
        _ => None,
    }
}
