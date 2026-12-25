use super::namespace::{
    FOREIGN_NAMESPACES, attribute_namespace, element_argument, find, is_present,
    is_valid_attribute_name, qualified_name,
};
use crate::bindings::string;

mod realm;

use crate::mutation;
use crate::{with_session, with_session_mut};
pub(crate) use realm::{note_attribute_realm, realm_global_of_document};
use v8::{Array, FunctionCallbackArguments, PinScope, ReturnValue, Value};
use zip_dom::Attribute;

/// Lists the attributes of one element for the realm.
pub(super) fn attribute_list(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = element_argument(scope, &arguments) else {
        return;
    };
    let rows = with_session(|session| {
        let element = session.document.node(node)?.as_element()?;
        let foreign = FOREIGN_NAMESPACES.contains(&element.namespace_uri());
        Some(
            element
                .attributes()
                .iter()
                .map(|attribute| {
                    (
                        qualified_name(attribute),
                        attribute.name().to_owned(),
                        attribute.prefix().map(str::to_owned),
                        attribute.value().to_owned(),
                        attribute_namespace(attribute, foreign),
                    )
                })
                .collect::<Vec<_>>(),
        )
    })
    .flatten();
    let Some(rows) = rows else {
        return;
    };
    let array = Array::new(scope, rows.len() as i32);
    for (index, (qualified, local, prefix, value, namespace)) in rows.into_iter().enumerate() {
        let entry = Array::new(scope, 5);
        let optional = |value: Option<String>| match value {
            Some(value) => string(scope, &value).map(Into::into),
            None => Some(v8::null(scope).into()),
        };
        let (Some(qualified), Some(local), Some(prefix), Some(value), Some(namespace)) = (
            string(scope, &qualified),
            string(scope, &local),
            optional(prefix),
            string(scope, &value),
            optional(namespace),
        ) else {
            continue;
        };
        entry.set_index(scope, 0, qualified.into());
        entry.set_index(scope, 1, local.into());
        entry.set_index(scope, 2, prefix);
        entry.set_index(scope, 3, value.into());
        entry.set_index(scope, 4, namespace);
        array.set_index(scope, index as u32, entry.into());
    }
    return_value.set(array.into());
}

/// Reads one attribute value, or null when the attribute is absent.
pub(super) fn attribute_get(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = element_argument(scope, &arguments) else {
        return;
    };
    let name = arguments.get(1).to_rust_string_lossy(scope);
    let exact = arguments.get(2).boolean_value(scope);
    let value = with_session(|session| {
        find(&session.document, node, &name, exact).map(|attribute| attribute.value().to_owned())
    })
    .flatten();
    match value.and_then(|value| string(scope, &value)) {
        Some(value) => return_value.set(value.into()),
        None => return_value.set(v8::null(scope).into()),
    }
}

/// Writes one attribute, and announces the change to the observers.
pub(super) fn attribute_set(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = element_argument(scope, &arguments) else {
        return;
    };
    let name = arguments.get(1).to_rust_string_lossy(scope);
    let value = arguments.get(2).to_rust_string_lossy(scope);
    if !is_valid_attribute_name(&name) {
        crate::bindings::throw_dom_exception(
            scope,
            "InvalidCharacterError",
            "the attribute name is not valid",
        );
        return;
    }
    let record_name = name.to_ascii_lowercase();
    let observing = mutation::observing(scope);
    let old = if observing || crate::custom_elements::active() {
        with_session(|session| {
            find(&session.document, node, &name, false)
                .map(|attribute| attribute.value().to_owned())
        })
        .flatten()
    } else {
        None
    };
    let is_html = with_session(|session| {
        session.document.element_namespace_uri(node) == Some("http://www.w3.org/1999/xhtml")
    })
    .unwrap_or(false);
    let local_name = if is_html {
        name.to_ascii_lowercase()
    } else {
        name.clone()
    };
    let written = with_session_mut(|session| match name.split_once(':') {
        Some((prefix, local)) if !prefix.is_empty() && !local.is_empty() => session
            .document
            .set_attribute_with_prefix(node, prefix, local, &value),
        _ => session
            .document
            .set_attribute_ns(node, "", None, &local_name, &value),
    });
    match written {
        Some(Ok(())) => {
            note_attribute_realm(scope, node, "", &name);
            crate::connection::script_attribute_changed(scope, node, &name);
            crate::connection::image_attribute_changed(scope, node, &name);
            crate::connection::meta_attribute_changed(scope, node, &name);
            crate::csp::handler_attribute_changed(scope, node, &name);
            crate::frame::attribute_changed(scope, node, &name);
            crate::svg::attribute_changed(scope, node, &name);
            crate::interfaces::form_control_attribute_changed(scope, node, &name);
            crate::custom_elements::attribute_changed(
                scope,
                node,
                &local_name,
                old.as_deref(),
                Some(&value),
                None,
            );
            if local_name == "slot" || local_name == "name" {
                crate::shadow::notify(scope, node);
            }
            if observing {
                mutation::announce_attribute(scope, node, &record_name, old.as_deref());
            }
        }
        Some(Err(error)) => crate::bindings::throw_dom_error(scope, error),
        None => {}
    }
}

/// Writes one namespaced attribute, and announces the change to the observers.
///
/// `setAttributeNodeNS` reaches this function, so the namespace, the prefix and
/// the local name stay apart in the tree and a later lookup by namespace finds
/// the attribute again.
pub(super) fn attribute_set_ns(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = element_argument(scope, &arguments) else {
        return;
    };
    let namespace = if arguments.get(1).is_null_or_undefined() {
        String::new()
    } else {
        arguments.get(1).to_rust_string_lossy(scope)
    };
    let prefix = arguments.get(2);
    let prefix = if prefix.is_null_or_undefined() {
        None
    } else {
        Some(prefix.to_rust_string_lossy(scope))
    };
    let local = arguments.get(3).to_rust_string_lossy(scope);
    let value = arguments.get(4).to_rust_string_lossy(scope);
    let observing = mutation::observing(scope);
    let old = if observing || crate::custom_elements::active() {
        with_session(|session| {
            session
                .document
                .attribute_ns(node, &namespace, &local)
                .map(str::to_owned)
        })
        .flatten()
    } else {
        None
    };
    let written = with_session_mut(|session| {
        session
            .document
            .set_attribute_ns(node, &namespace, prefix.as_deref(), &local, &value)
    });
    match written {
        Some(Ok(())) => {
            note_attribute_realm(scope, node, &namespace, &local);
            if namespace.is_empty() {
                crate::connection::script_attribute_changed(scope, node, &local);
                crate::connection::image_attribute_changed(scope, node, &local);
                crate::connection::meta_attribute_changed(scope, node, &local);
                crate::csp::handler_attribute_changed(scope, node, &local);
                crate::frame::attribute_changed(scope, node, &local);
                crate::svg::attribute_changed(scope, node, &local);
            } else if local.eq_ignore_ascii_case("href") {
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
            if namespace.is_empty() && (local == "slot" || local == "name") {
                crate::shadow::notify(scope, node);
            }
            if observing {
                mutation::announce_attribute(scope, node, &local, old.as_deref());
            }
        }
        Some(Err(error)) => crate::bindings::throw_dom_error(scope, error),
        None => {}
    }
}

/// Sets a whole attribute node built from its parts.
///
/// `setAttributeNode` reaches this function, so the attribute keeps the
/// namespace, the prefix and the local name it was created with, and replaces
/// the attribute of the same qualified name in place.
pub(super) fn attribute_set_node(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = element_argument(scope, &arguments) else {
        return;
    };
    let local = arguments.get(1).to_rust_string_lossy(scope);
    let prefix = arguments.get(2);
    let prefix = if prefix.is_null_or_undefined() {
        None
    } else {
        Some(prefix.to_rust_string_lossy(scope))
    };
    let namespace = if arguments.get(3).is_null_or_undefined() {
        String::new()
    } else {
        arguments.get(3).to_rust_string_lossy(scope)
    };
    let value = arguments.get(4).to_rust_string_lossy(scope);
    let mut attribute = Attribute::new(local.as_str(), value.clone());
    if let Some(prefix) = prefix {
        attribute = attribute.with_prefix(prefix.into_boxed_str());
    }
    if !namespace.is_empty() {
        attribute = attribute.with_namespace(namespace.clone().into_boxed_str());
    }
    let observing = mutation::observing(scope);
    let old = if observing || crate::custom_elements::active() {
        with_session(|session| {
            find(&session.document, node, &local, true)
                .map(|attribute| attribute.value().to_owned())
        })
        .flatten()
    } else {
        None
    };
    let written = with_session_mut(|session| session.document.set_attribute_node(node, attribute));
    match written {
        Some(Ok(())) => {
            note_attribute_realm(scope, node, &namespace, &local);
            if namespace.is_empty() {
                crate::connection::script_attribute_changed(scope, node, &local);
                crate::connection::image_attribute_changed(scope, node, &local);
                crate::connection::meta_attribute_changed(scope, node, &local);
                crate::csp::handler_attribute_changed(scope, node, &local);
                crate::frame::attribute_changed(scope, node, &local);
                crate::svg::attribute_changed(scope, node, &local);
            }
            crate::custom_elements::attribute_changed(
                scope,
                node,
                &local,
                old.as_deref(),
                Some(&value),
                (!namespace.is_empty()).then_some(namespace.as_str()),
            );
            if namespace.is_empty() && (local == "slot" || local == "name") {
                crate::shadow::notify(scope, node);
            }
            if observing {
                mutation::announce_attribute(scope, node, &local, old.as_deref());
            }
        }
        Some(Err(error)) => crate::bindings::throw_dom_error(scope, error),
        None => {}
    }
}

/// Removes one attribute, and announces the change to the observers.
pub(super) fn attribute_remove(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = element_argument(scope, &arguments) else {
        return;
    };
    let name = arguments.get(1).to_rust_string_lossy(scope);
    let exact = arguments.get(2).boolean_value(scope);
    let present =
        with_session(|session| is_present(&session.document, node, &name, exact)).unwrap_or(false);
    if !present {
        return_value.set(v8::Boolean::new(scope, false).into());
        return;
    }
    let observing = mutation::observing(scope);
    let old = if observing || crate::custom_elements::active() {
        with_session(|session| {
            find(&session.document, node, &name, exact)
                .map(|attribute| attribute.value().to_owned())
        })
        .flatten()
    } else {
        None
    };
    // The store removes an attribute by its local name, which would take a
    // different attribute when a name is shared across namespaces. The found
    // attribute decides: a namespaced one is removed by namespace and local
    // name, and a plain one by its qualified name.
    let target = with_session(|session| {
        find(&session.document, node, &name, exact).map(|attribute| {
            (
                qualified_name(attribute),
                attribute.name().to_owned(),
                attribute.namespace().map(str::to_owned),
            )
        })
    })
    .flatten();
    let Some((qualified, local, namespace)) = target else {
        return_value.set(v8::Boolean::new(scope, false).into());
        return;
    };
    let plain = namespace.is_none();
    let removed = with_session_mut(|session| match namespace.as_deref() {
        Some(namespace) => session
            .document
            .remove_attribute_ns(node, namespace, &local),
        None => session.document.remove_attribute(node, &qualified),
    });
    match removed {
        Some(Ok(())) => {
            if plain {
                crate::connection::script_attribute_changed(scope, node, &local);
                crate::connection::image_attribute_changed(scope, node, &local);
                crate::connection::meta_attribute_changed(scope, node, &local);
                crate::csp::handler_attribute_changed(scope, node, &local);
                crate::frame::attribute_changed(scope, node, &local);
                crate::svg::attribute_changed(scope, node, &local);
                crate::interfaces::form_control_attribute_changed(scope, node, &local);
            }
            crate::custom_elements::attribute_changed(
                scope,
                node,
                &local,
                old.as_deref(),
                None,
                namespace.as_deref(),
            );
            if plain && (local == "slot" || local == "name") {
                crate::shadow::notify(scope, node);
            }
            if observing {
                mutation::announce_attribute(
                    scope,
                    node,
                    &name.to_ascii_lowercase(),
                    old.as_deref(),
                );
            }
            return_value.set(v8::Boolean::new(scope, true).into());
        }
        Some(Err(error)) => crate::bindings::throw_dom_error(scope, error),
        None => {}
    }
}
