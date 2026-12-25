use super::super::support::*;
use super::super::wrapper::*;
use crate::dom;
use crate::{with_session, with_session_mut};
use v8::{
    FunctionCallbackArguments, Local, Name, PinScope, PropertyCallbackArguments, ReturnValue, Value,
};
use zip_dom::NodeId;

use super::html::apply_inner_html;

use super::names::owner_is_xml_document;

/// Writes the serialized children of one node.
pub(crate) fn write_inner_html(
    scope: &mut PinScope<'_, '_>,
    node: NodeId,
    xml: bool,
    return_value: &mut ReturnValue<'_, Value>,
) {
    if xml {
        match with_session(|session| dom::inner_html_xml(&session.document, node)) {
            Some(Some(markup)) => {
                if let Some(markup) = string(scope, &markup) {
                    return_value.set(markup.into());
                }
            }
            Some(None) => throw_dom_exception(
                scope,
                "InvalidStateError",
                "the node cannot be serialized as XML",
            ),
            None => {}
        }
        return;
    }
    let markup =
        with_session(|session| dom::inner_html(&session.document, node)).unwrap_or_default();
    if let Some(markup) = string(scope, &markup) {
        return_value.set(markup.into());
    }
}

/// Reads `Element.prototype.innerHTML`.
pub(crate) fn element_get_inner_html(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let holder = arguments.holder();
    let Some(node) = node_from_object(scope, holder) else {
        return;
    };
    let xml = owner_is_xml_document(scope, holder);
    write_inner_html(scope, node, xml, &mut return_value);
}

/// Writes `Element.prototype.innerHTML`.
pub(crate) fn element_set_inner_html(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    value: Local<'_, Value>,
    arguments: PropertyCallbackArguments<'_>,
    _return_value: ReturnValue<'_, ()>,
) {
    let holder = arguments.holder();
    let Some(node) = node_from_object(scope, holder) else {
        return;
    };
    let html = if value.is_null() {
        String::new()
    } else {
        value.to_rust_string_lossy(scope)
    };
    let xml = owner_is_xml_document(scope, holder);
    apply_inner_html(scope, node, &html, xml);
}

/// Returns the serialized children of a node for the page global.
///
/// The second argument says whether the owner document is an XML one: the
/// getter then follows the XML fragment serialization algorithm.
pub(crate) fn inner_html(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_argument(scope, arguments.get(0)) else {
        return;
    };
    let xml = arguments.get(1).is_true();
    write_inner_html(scope, node, xml, &mut return_value);
}
/// Runs `setAttribute`.
pub(crate) fn element_set_attribute(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.this()) else {
        return;
    };
    let name = arguments.get(0).to_rust_string_lossy(scope);
    let value = super::super::dom_string(scope, arguments.get(1));
    if !crate::attrs::is_valid_attribute_name(&name) {
        throw_dom_exception(
            scope,
            "InvalidCharacterError",
            "the attribute name is not valid",
        );
        return;
    }
    let name = with_session(|session| dom::attribute_name(&session.document, node, &name))
        .unwrap_or_else(|| name.to_ascii_lowercase());
    // `setAttribute` changes the value of the first attribute whose qualified
    // name is `name`, in whatever namespace it sits, and creates a plain
    // attribute only when none carries that name.
    let existing = with_session(|session| {
        let element = session.document.node(node)?.data().as_element()?;
        element.attributes().iter().find_map(|attribute| {
            let matches = match attribute.prefix() {
                Some(prefix) => {
                    name.len() == prefix.len() + 1 + attribute.name().len()
                        && name[..prefix.len()].eq_ignore_ascii_case(prefix)
                        && name.as_bytes().get(prefix.len()) == Some(&b':')
                        && name[prefix.len() + 1..].eq_ignore_ascii_case(attribute.name())
                }
                None => name.eq_ignore_ascii_case(attribute.name()),
            };
            matches.then(|| {
                (
                    attribute.namespace().map(str::to_owned),
                    attribute.prefix().map(str::to_owned),
                    attribute.name().to_owned(),
                )
            })
        })
    })
    .flatten();
    match existing {
        Some((namespace, prefix, local)) => write_attribute_ns(
            scope,
            node,
            namespace.as_deref().unwrap_or(""),
            prefix.as_deref(),
            &local,
            &value,
            &name.to_ascii_lowercase(),
        ),
        None => write_attribute(scope, node, &name, &value, &name.to_ascii_lowercase()),
    }
}
/// Writes one namespaced attribute and announces the change to the observers.
pub(crate) fn write_attribute_ns(
    scope: &mut PinScope<'_, '_>,
    node: NodeId,
    namespace: &str,
    prefix: Option<&str>,
    local: &str,
    value: &str,
    record_name: &str,
) {
    let observing = crate::mutation::observing(scope);
    let old = if observing || crate::custom_elements::active() {
        with_session(|session| {
            session
                .document
                .attribute(node, record_name)
                .map(str::to_owned)
        })
        .flatten()
    } else {
        None
    };
    match with_session_mut(|session| {
        session
            .document
            .set_attribute_ns(node, namespace, prefix, local, value)
    }) {
        Some(Ok(())) => {
            crate::attrs::note_attribute_realm(scope, node, namespace, local);
            if !namespace.is_empty() && local.eq_ignore_ascii_case("href") {
                crate::connection::script_attribute_changed(scope, node, local);
                crate::connection::image_attribute_changed(scope, node, local);
            }
            if namespace.is_empty() {
                crate::connection::script_attribute_changed(scope, node, local);
                crate::connection::image_attribute_changed(scope, node, local);
                crate::connection::meta_attribute_changed(scope, node, local);
                crate::frame::attribute_changed(scope, node, local);
                crate::svg::attribute_changed(scope, node, local);
                crate::interfaces::form_control_attribute_changed(scope, node, local);
                notify_style_attribute(scope, node, local, value);
            }
            // Replacing a handler attribute such as `onwheel` keeps its
            // listener, which must read the new text on the next dispatch.
            if namespace.is_empty() {
                note_content_handler(scope, node, record_name, value);
            }
            crate::custom_elements::attribute_changed(
                scope,
                node,
                local,
                old.as_deref(),
                Some(value),
                (!namespace.is_empty()).then_some(namespace),
            );
            if observing {
                crate::mutation::announce_attribute(scope, node, record_name, old.as_deref());
            }
        }
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    }
}
/// Writes one attribute and announces the change to the observers.
pub(crate) fn write_attribute(
    scope: &mut PinScope<'_, '_>,
    node: NodeId,
    name: &str,
    value: &str,
    record_name: &str,
) {
    let observing = crate::mutation::observing(scope);
    let old = if observing || crate::custom_elements::active() {
        with_session(|session| session.document.attribute(node, name).map(str::to_owned)).flatten()
    } else {
        None
    };
    match with_session_mut(|session| {
        session
            .document
            .set_attribute_preserving_case(node, name, value)
    }) {
        Some(Ok(())) => {
            crate::attrs::note_attribute_realm(scope, node, "", name);
            crate::connection::script_attribute_changed(scope, node, name);
            crate::connection::image_attribute_changed(scope, node, name);
            crate::connection::meta_attribute_changed(scope, node, name);
            crate::frame::attribute_changed(scope, node, name);
            crate::svg::attribute_changed(scope, node, name);
            crate::interfaces::form_control_attribute_changed(scope, node, name);
            notify_style_attribute(scope, node, name, value);
            note_content_handler(scope, node, name, value);
            crate::custom_elements::attribute_changed(
                scope,
                node,
                name,
                old.as_deref(),
                Some(value),
                None,
            );
            if observing {
                crate::mutation::announce_attribute(scope, node, record_name, old.as_deref());
            }
        }
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    }
}

/// Tells the style module that an element attribute changed, so a CSS URL
/// in a style or presentation attribute starts its request.
pub(crate) fn notify_style_attribute(
    scope: &mut PinScope<'_, '_>,
    node: NodeId,
    name: &str,
    value: &str,
) {
    let global = scope.get_current_context().global(scope);
    let Some(hook) = crate::js_modules::lookup(scope, "__zipStyleAttributeSet")
        .and_then(|value| Local::<v8::Function>::try_from(value).ok())
    else {
        return;
    };
    let Some(name) = string(scope, name) else {
        return;
    };
    let Some(value) = string(scope, value) else {
        return;
    };
    let object = node_object(scope, node);
    let _ = hook.call(
        scope,
        global.into(),
        &[object.into(), name.into(), value.into()],
    );
}

/// Tells the event module that a content attribute changed.
///
/// An attribute method is an own property of each node object, not a member of a
/// prototype, so this hook lives at the one place every write passes: a handler
/// such as `onclick` is a listener as soon as its attribute is written, and an
/// event dispatched before the property is read still calls it. A realm without
/// the event module, such as a parser test, has no hook and nothing happens.
pub(crate) fn note_content_handler(
    scope: &mut PinScope<'_, '_>,
    node: NodeId,
    name: &str,
    value: &str,
) {
    let Some(hook) = crate::js_modules::lookup(scope, "__zipNoteContentHandler")
        .and_then(|value| Local::<v8::Function>::try_from(value).ok())
    else {
        return;
    };
    let Some(name) = string(scope, name) else {
        return;
    };
    let Some(value) = string(scope, value) else {
        return;
    };
    let object = node_object(scope, node);
    let _ = hook.call(scope, object.into(), &[name.into(), value.into()]);
}
