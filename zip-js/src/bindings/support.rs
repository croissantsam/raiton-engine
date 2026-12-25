//! Shared helpers of the bindings: the session reads, the error and throw helpers and the property setters.
//!
//! See `super` for the feature-module contract.

use super::super::dom;
use super::super::with_session;
use super::wrapper::*;
use crate::ScriptError;
use v8::{
    AccessorConfiguration, AccessorNameGetterCallback, AccessorNameSetterCallback,
    FunctionCallback, Local, MapFnTo, Object, PinScope, PropertyAttribute,
};
use zip_dom::{DomError, NodeId};
/// Reads one character node's data from the session.
pub(crate) fn session_data(node: NodeId) -> Option<String> {
    with_session(|session| dom::character_data(&session.document, node).map(str::to_owned))
        .flatten()
}
/// Reads the children of one node from the session.
pub(crate) fn session_children(node: NodeId) -> Vec<NodeId> {
    with_session(|session| {
        session
            .document
            .node(node)
            .map(|node| node.children().to_vec())
    })
    .flatten()
    .unwrap_or_default()
}
/// Reads the siblings of one node from the session.
pub(crate) fn session_siblings(node: NodeId) -> (Option<NodeId>, Option<NodeId>) {
    with_session(|session| {
        (
            dom::sibling(&session.document, node, false),
            dom::sibling(&session.document, node, true),
        )
    })
    .unwrap_or((None, None))
}
/// Reads the node a just-inserted wrapper stands for, if it is still attached.
pub(crate) fn inserted_nodes(child: NodeId) -> Vec<NodeId> {
    let fragment = with_session(|session| dom::kind(&session.document, child)).flatten()
        == Some(dom::NodeKind::TemplateContents);
    if fragment {
        session_children(child)
    } else {
        vec![child]
    }
}
/// Builds a typed error for a host binding failure.
pub(crate) fn error(message: &str) -> ScriptError {
    ScriptError {
        name: "Error".to_owned(),
        message: message.to_owned(),
    }
}
/// Allocates a V8 string.
pub(crate) fn string<'s>(scope: &PinScope<'s, '_>, value: &str) -> Option<Local<'s, v8::String>> {
    v8::String::new(scope, value)
}
/// Reads a JavaScript string, keeping lone surrogates distinct from U+FFFD.
///
/// A lone surrogate becomes a private-use character outside plane 0, so a
/// selector that writes U+FFFD does not match an id that holds a lone
/// surrogate. Valid scalar values take the usual encoding.
pub(crate) fn dom_string(scope: &PinScope<'_, '_>, value: Local<'_, v8::Value>) -> String {
    let Some(text) = value.to_string(scope) else {
        return String::new();
    };
    let mut units = vec![0u16; text.length()];
    text.write_v2(scope, 0, &mut units, v8::WriteFlags::empty());
    let mut out = String::with_capacity(units.len());
    let mut index = 0;
    while index < units.len() {
        let unit = units[index];
        if (0xd800..=0xdbff).contains(&unit)
            && index + 1 < units.len()
            && (0xdc00..=0xdfff).contains(&units[index + 1])
        {
            let code =
                0x10000 + ((u32::from(unit - 0xd800)) << 10) + u32::from(units[index + 1] - 0xdc00);
            out.push(char::from_u32(code).unwrap_or('\u{fffd}'));
            index += 2;
        } else if (0xd800..=0xdfff).contains(&unit) {
            let code = 0xf0000 + u32::from(unit - 0xd800);
            out.push(char::from_u32(code).unwrap_or('\u{fffd}'));
            index += 1;
        } else {
            out.push(char::from_u32(u32::from(unit)).unwrap_or('\u{fffd}'));
            index += 1;
        }
    }
    out
}
/// Adds a method to an object.
pub(crate) fn set_function(
    scope: &mut PinScope<'_, '_>,
    object: Local<'_, Object>,
    name: &str,
    callback: impl MapFnTo<FunctionCallback>,
) {
    let Some(key) = string(scope, name) else {
        return;
    };
    let Some(function) = v8::Function::new(scope, callback) else {
        return;
    };
    object.set(scope, key.into(), function.into());
}
/// The attributes of an internal marker property of a wrapper: hidden from
/// enumeration, writable and configurable.
pub(crate) fn hidden_attribute() -> PropertyAttribute {
    PropertyAttribute::DONT_ENUM
}

/// Adds a read-only accessor to an object, and its internal hidden alias.
///
/// Internal code reads node and element properties through the hidden alias so
/// a form whose named child has the same name does not hide them.
pub(crate) fn set_getter(
    scope: &mut PinScope<'_, '_>,
    object: Local<'_, Object>,
    name: &str,
    getter: impl MapFnTo<AccessorNameGetterCallback> + Copy,
) {
    let Some(key) = string(scope, name) else {
        return;
    };
    let configuration =
        AccessorConfiguration::new(getter).property_attribute(PropertyAttribute::READ_ONLY);
    object.set_accessor_with_configuration(scope, key.into(), configuration);
    let hidden = format!("__zip${name}");
    let Some(hidden_key) = string(scope, &hidden) else {
        return;
    };
    let hidden_configuration = AccessorConfiguration::new(getter)
        .property_attribute(PropertyAttribute::READ_ONLY | PropertyAttribute::DONT_ENUM);
    object.set_accessor_with_configuration(scope, hidden_key.into(), hidden_configuration);
    mark_builtin_property(scope, object, name);
}
/// Marks an own property as a built-in accessor, so a named property of a form
/// overrides it while a script expando stays in front of the named property.
fn mark_builtin_property(scope: &mut PinScope<'_, '_>, object: Local<'_, Object>, name: &str) {
    let marker = format!("__zip$builtin${name}");
    let Some(key) = string(scope, &marker) else {
        return;
    };
    let value = v8::Boolean::new(scope, true).into();
    let attributes = PropertyAttribute::READ_ONLY
        | PropertyAttribute::DONT_ENUM
        | PropertyAttribute::DONT_DELETE;
    object.define_own_property(scope, key.into(), value, attributes);
}
/// Adds a read-write accessor to an object, and its internal hidden alias.
pub(crate) fn set_getter_setter(
    scope: &mut PinScope<'_, '_>,
    object: Local<'_, Object>,
    name: &str,
    getter: impl MapFnTo<AccessorNameGetterCallback> + Copy,
    setter: impl MapFnTo<AccessorNameSetterCallback> + Copy,
) {
    let Some(key) = string(scope, name) else {
        return;
    };
    object.set_accessor_with_setter(scope, key.into(), getter, setter);
    let hidden = format!("__zip${name}");
    let Some(hidden_key) = string(scope, &hidden) else {
        return;
    };
    object.set_accessor_with_setter(scope, hidden_key.into(), getter, setter);
    mark_builtin_property(scope, object, name);
}
/// Turns a DOM failure into the matching JavaScript `DOMException`.
pub(crate) fn throw_dom_error(scope: &PinScope<'_, '_>, error: DomError) {
    let name = dom_error_name(&error);
    if name == "TypeError" {
        throw_type_error(scope, &error.to_string());
        return;
    }
    throw_dom_exception(scope, name, &error.to_string());
}
/// Returns the `DOMException` name of a DOM failure.
pub(crate) fn dom_error_name(error: &DomError) -> &'static str {
    match error {
        DomError::UnknownNode(_) | DomError::NotAChild { .. } => "NotFoundError",
        DomError::NotContainer(_)
        | DomError::AlreadyAttached(_)
        | DomError::CannotAttachRoot
        | DomError::Cycle => "HierarchyRequestError",
        DomError::NotElement(_) => "TypeError",
        DomError::InvalidAttributeName => "InvalidCharacterError",
        DomError::NotCharacterData(_) => "NoModificationAllowedError",
        _ => "NotSupportedError",
    }
}
/// Throws a `DOMException` with `name` and `message`.
///
/// The exception comes from the realm's own constructor so it is a real
/// `Error` with its state in internal slots, as a script-built one is. The
/// constructor is read from the private prototypes table, so a page that
/// replaces its `DOMException` global still throws the built-in exception.
pub(crate) fn throw_dom_exception(scope: &PinScope<'_, '_>, name: &str, message: &str) {
    if let Some(constructor) = prototype_object(scope, "domExceptionConstructor") {
        if let Ok(function) = v8::Local::<v8::Function>::try_from(constructor) {
            if let (Some(message_value), Some(name_value)) =
                (string(scope, message), string(scope, name))
            {
                if let Some(exception) =
                    function.new_instance(scope, &[message_value.into(), name_value.into()])
                {
                    scope.throw_exception(exception.into());
                    return;
                }
            }
        }
    }
    let Some(prototype) = prototype_object(scope, "domException") else {
        throw_type_error(scope, message);
        return;
    };
    let exception = Object::new(scope);
    exception.set_prototype(scope, prototype.into());
    if let Some(key) = string(scope, "message") {
        if let Some(value) = string(scope, message) {
            exception.set(scope, key.into(), value.into());
        }
    }
    if let Some(key) = string(scope, "name") {
        if let Some(value) = string(scope, name) {
            exception.set(scope, key.into(), value.into());
        }
    }
    scope.throw_exception(exception.into());
}
/// Throws a JavaScript `TypeError` with `message`.
pub(crate) fn throw_type_error(scope: &PinScope<'_, '_>, message: &str) {
    if let Some(message) = string(scope, message) {
        let exception = v8::Exception::type_error(scope, message);
        scope.throw_exception(exception);
    }
}
