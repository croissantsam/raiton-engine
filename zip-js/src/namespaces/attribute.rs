//! The namespaced attribute methods and attribute lookup.

use super::name::{namespace_argument, parse_attribute_qualified_name};
use crate::attrs;
use crate::bindings::{node_from_object, string, throw_dom_error, throw_dom_exception};
use crate::mutation;
use crate::{with_session, with_session_mut};
use v8::{Array, FunctionCallbackArguments, Local, PinScope, ReturnValue, Value};
use zip_dom::{Attribute, Document, NodeId};

/// Reads the element of the first argument.
fn element_argument(scope: &mut PinScope<'_, '_>, value: Local<'_, Value>) -> Option<NodeId> {
    let object = value.to_object(scope)?;
    node_from_object(scope, object)
}

/// Splits a qualified name for `document.createAttributeNS`, and checks it.
///
/// The result is `[localName, prefix or null, namespace or null]`, so the
/// JavaScript side stores the same parts that an attribute in the tree holds.
pub(super) fn qualified_name_parts(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let namespace = namespace_argument(scope, arguments.get(0));
    let qualified = arguments.get(1).to_rust_string_lossy(scope);
    let (prefix, local) = match parse_attribute_qualified_name(&namespace, &qualified) {
        Ok(parts) => parts,
        Err(name) => {
            throw_dom_exception(scope, name, "the name or the namespace is not valid");
            return;
        }
    };
    let result = Array::new(scope, 3);
    let Some(local) = string(scope, &local) else {
        return;
    };
    result.set_index(scope, 0, local.into());
    let prefix = match prefix {
        Some(prefix) => match string(scope, &prefix) {
            Some(prefix) => prefix.into(),
            None => return,
        },
        None => v8::null(scope).into(),
    };
    result.set_index(scope, 1, prefix);
    let namespace = if namespace.is_empty() {
        v8::null(scope).into()
    } else {
        match string(scope, &namespace) {
            Some(namespace) => namespace.into(),
            None => return,
        }
    };
    result.set_index(scope, 2, namespace);
    return_value.set(result.into());
}

pub(super) fn set_attribute_ns(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = element_argument(scope, arguments.get(0)) else {
        return;
    };
    let namespace = namespace_argument(scope, arguments.get(1));
    let qualified = arguments.get(2).to_rust_string_lossy(scope);
    let value = arguments.get(3).to_rust_string_lossy(scope);
    let (prefix, local) = match parse_attribute_qualified_name(&namespace, &qualified) {
        Ok(parts) => parts,
        Err(name) => {
            throw_dom_exception(scope, name, "the name or the namespace is not valid");
            return;
        }
    };
    // A write that finds the attribute already there changes its value only,
    // so the prefix it was stored with stays what it was.
    let stored = with_session(|session| {
        find_ns(&session.document, node, &namespace, &local)
            .map(|attribute| attribute.prefix().map(str::to_owned))
    })
    .flatten();
    let prefix = match &stored {
        Some(existing) => existing.as_deref(),
        None => prefix.as_deref(),
    };
    let observing = mutation::observing(scope);
    let old = if observing || crate::custom_elements::active() {
        with_session(|session| {
            find_ns(&session.document, node, &namespace, &local)
                .map(|attribute| attribute.value().to_owned())
        })
        .flatten()
    } else {
        None
    };
    let legacy_prefix = with_session(|session| {
        find_ns(&session.document, node, &namespace, &local)
            .filter(|attribute| attribute.namespace().is_none())
            .map(|attribute| attribute.prefix().map(str::to_owned))
    })
    .flatten();
    let result = with_session_mut(|session| {
        if let Some(legacy_prefix) = legacy_prefix {
            if let Some(prefix) = legacy_prefix {
                session
                    .document
                    .set_attribute_with_prefix(node, &prefix, &local, &value)
            } else {
                session
                    .document
                    .set_attribute_preserving_case(node, &local, &value)
            }
        } else {
            session
                .document
                .set_attribute_ns(node, &namespace, prefix, &local, &value)
        }
    });
    match result {
        Some(Ok(())) => {
            if local.eq_ignore_ascii_case("href") {
                crate::connection::script_attribute_changed(scope, node, &local);
                crate::connection::image_attribute_changed(scope, node, &local);
            }
            crate::custom_elements::attribute_changed(
                scope,
                node,
                &local,
                old.as_deref(),
                Some(&value),
                (!namespace.is_empty()).then_some(namespace.as_str()),
            );
            if observing {
                mutation::announce_attribute_ns(scope, node, &local, &namespace, old.as_deref());
            }
        }
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    }
}

pub(super) fn get_attribute_ns(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = element_argument(scope, arguments.get(0)) else {
        return;
    };
    let namespace = namespace_argument(scope, arguments.get(1));
    let local = arguments.get(2).to_rust_string_lossy(scope);
    let value = with_session(|session| {
        find_ns(&session.document, node, &namespace, &local)
            .map(|attribute| attribute.value().to_owned())
    })
    .flatten();
    match value.and_then(|value| string(scope, &value)) {
        Some(value) => return_value.set(value.into()),
        None => return_value.set(v8::null(scope).into()),
    }
}

pub(super) fn remove_attribute_ns(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = element_argument(scope, arguments.get(0)) else {
        return;
    };
    let namespace = namespace_argument(scope, arguments.get(1));
    let local = arguments.get(2).to_rust_string_lossy(scope);
    // The removal goes by namespace and local name, not by name alone: a plain
    // attribute of the same local name may come first in the list, and it must
    // stay.
    let observing = mutation::observing(scope);
    let old = if observing || crate::custom_elements::active() {
        with_session(|session| {
            find_ns(&session.document, node, &namespace, &local)
                .map(|attribute| attribute.value().to_owned())
        })
        .flatten()
    } else {
        None
    };
    let result = with_session_mut(|session| {
        session
            .document
            .remove_attribute_ns(node, &namespace, &local)
    });
    match result {
        Some(Ok(())) => {
            crate::custom_elements::attribute_changed(
                scope,
                node,
                &local,
                old.as_deref(),
                None,
                (!namespace.is_empty()).then_some(namespace.as_str()),
            );
            if observing && old.is_some() {
                mutation::announce_attribute_ns(scope, node, &local, &namespace, old.as_deref());
            }
        }
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    }
}

pub(super) fn has_attribute_ns(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = element_argument(scope, arguments.get(0)) else {
        return;
    };
    let namespace = namespace_argument(scope, arguments.get(1));
    let local = arguments.get(2).to_rust_string_lossy(scope);
    let found =
        with_session(|session| find_ns(&session.document, node, &namespace, &local).is_some())
            .unwrap_or(false);
    return_value.set(v8::Boolean::new(scope, found).into());
}

/// Finds one attribute of an element by namespace and local name.
///
/// The namespace is the one the page sees, so `xmlns`, `xmlns:*`, `xlink:*`
/// and `xml:*` match on a foreign element even though the parser stores them
/// without a namespace.
fn find_ns<'a>(
    document: &'a Document,
    node: NodeId,
    namespace: &str,
    local: &str,
) -> Option<&'a Attribute> {
    let element = document.node(node)?.as_element()?;
    element.attributes().iter().find(|attribute| {
        attribute.name() == local
            && attrs::namespace_of_attribute(document, node, attribute)
                .as_deref()
                .unwrap_or_default()
                == namespace
    })
}
