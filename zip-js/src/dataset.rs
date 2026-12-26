//! `DOMStringMap` and `Element.dataset`.
//!
//! The feature-module contract is in [`super`]. The map is a platform object
//! over the `data-*` attributes, so every read walks the element's attributes
//! and the map stays live. The named properties live in a V8 named property
//! handler: a JavaScript `Proxy` cannot ignore the `configurable` flag of a
//! data define, which WebIDL asks of a named property setter.
//!
//! The name conversion follows the HTML standard: an attribute name loses its
//! `data-` prefix and each `-` followed by an ASCII lower alpha becomes the
//! upper-case letter. Writing a key runs the conversion backwards, and the
//! local name it gives must be valid.

use super::namespaces;
use crate::ScriptError;
use crate::realm_local::RealmLocal;
use std::cell::RefCell;
use v8::{
    Array, Function, FunctionCallbackArguments, Global, IndexedPropertyHandlerConfiguration,
    Intercepted, Local, Name, NamedPropertyHandlerConfiguration, Object, ObjectTemplate, PinScope,
    PropertyCallbackArguments, PropertyDescriptor, ReturnValue, Value,
};

/// The template of a `DOMStringMap` in the open realm.
static DATASET_TEMPLATE: RealmLocal<RefCell<Option<Global<ObjectTemplate>>>> =
    RealmLocal::new(Default::default);

/// Drops the template with the realm that used it.
pub(crate) fn clear() {
    DATASET_TEMPLATE.clear_active();
}

/// Installs the `DOMStringMap` class, its host helpers and the getter.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::set_function(scope, "__zipIsValidAttributeName", is_valid_attribute_name);
    crate::js_modules::set_function(scope, "__zipCreateDataset", create_dataset);
    crate::js_modules::run(scope, "src/dataset.js")
}

/// Adds nothing to `document`: the map is reached through `Element.dataset`.
pub(crate) fn install_document(_scope: &mut PinScope<'_, '_>, _document: Local<'_, Object>) {}

/// Creates an empty `DOMStringMap` object with the named property handler.
fn create_dataset(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let template = dataset_template(scope);
    let Some(object) = template.new_instance(scope) else {
        return;
    };
    let global = scope.get_current_context().global(scope);
    if let Some(key) = crate::bindings::string(scope, "DOMStringMap")
        && let Some(constructor) = global.get(scope, key.into())
        && let Some(constructor) = constructor.to_object(scope)
        && let Some(proto_key) = crate::bindings::string(scope, "prototype")
        && let Some(prototype) = constructor.get(scope, proto_key.into())
    {
        object.set_prototype(scope, prototype);
    }
    return_value.set(object.into());
}

/// Returns the template of a `DOMStringMap`, and makes it on first use.
fn dataset_template<'s>(scope: &mut PinScope<'s, '_>) -> Local<'s, ObjectTemplate> {
    if let Some(template) = DATASET_TEMPLATE.with(|cell| {
        cell.borrow()
            .as_ref()
            .map(|template| Local::new(scope, template))
    }) {
        return template;
    }
    let template = ObjectTemplate::new(scope);
    let configuration = NamedPropertyHandlerConfiguration::new()
        .getter(dataset_get)
        .setter(dataset_set)
        .query(dataset_query)
        .deleter(dataset_delete)
        .enumerator(dataset_keys)
        .definer(dataset_define)
        .descriptor(dataset_descriptor);
    template.set_named_property_handler(configuration);
    let indexed = IndexedPropertyHandlerConfiguration::new()
        .getter(dataset_indexed_get)
        .setter(dataset_indexed_set)
        .query(dataset_indexed_query)
        .deleter(dataset_indexed_delete)
        .enumerator(dataset_indexed_keys)
        .definer(dataset_indexed_define)
        .descriptor(dataset_indexed_descriptor);
    template.set_indexed_property_handler(indexed);
    DATASET_TEMPLATE.with(|cell| *cell.borrow_mut() = Some(Global::new(scope, template)));
    template
}

/// Calls one value helper of the map and sets its result when it is present.
fn helper_value(
    scope: &mut PinScope<'_, '_>,
    arguments: PropertyCallbackArguments<'_>,
    helper_name: &str,
    key: Option<&str>,
    mut return_value: ReturnValue<'_, Value>,
) -> Intercepted {
    let holder = arguments.holder();
    let context = holder
        .get_creation_context(scope)
        .unwrap_or_else(|| scope.get_current_context());
    let global = context.global(scope);
    let Some(helper) = crate::js_modules::lookup(scope, helper_name) else {
        return Intercepted::kNo;
    };
    if !helper.is_function() {
        return Intercepted::kNo;
    }
    let function = helper.cast::<Function>();
    let mut call_arguments: Vec<Local<'_, Value>> = vec![holder.into()];
    if let Some(key) = key {
        let Some(argument) = crate::bindings::string(scope, key) else {
            return Intercepted::kNo;
        };
        call_arguments.push(argument.into());
    }
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let Some(result) = function.call(&try_catch, global.into(), &call_arguments) else {
        return Intercepted::kNo;
    };
    if result.is_undefined() {
        return Intercepted::kNo;
    }
    return_value.set(result);
    Intercepted::kYes
}

/// Calls one boolean helper of the map, with an optional key and value.
fn helper_bool(
    scope: &mut PinScope<'_, '_>,
    arguments: PropertyCallbackArguments<'_>,
    helper_name: &str,
    key: &str,
    value: Option<Local<'_, Value>>,
    rethrow: bool,
) -> Option<bool> {
    let holder = arguments.holder();
    let context = holder
        .get_creation_context(scope)
        .unwrap_or_else(|| scope.get_current_context());
    let global = context.global(scope);
    let helper = crate::js_modules::lookup(scope, helper_name)?;
    if !helper.is_function() {
        return None;
    }
    let argument = crate::bindings::string(scope, key)?;
    let function = helper.cast::<Function>();
    let mut call_arguments: Vec<Local<'_, Value>> = vec![holder.into(), argument.into()];
    if let Some(value) = value {
        call_arguments.push(value);
    }
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let mut try_catch = try_catch.init();
    let result = function.call(&try_catch, global.into(), &call_arguments);
    if try_catch.has_caught() {
        if rethrow {
            try_catch.rethrow();
        }
        return None;
    }
    Some(result?.is_true())
}

/// Answers one named property of a map.
fn dataset_get(
    scope: &mut PinScope<'_, '_>,
    name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    return_value: ReturnValue<'_, Value>,
) -> Intercepted {
    if !name.is_string() {
        return Intercepted::kNo;
    }
    let key = name.to_rust_string_lossy(scope);
    if key.starts_with("__zip") {
        return Intercepted::kNo;
    }
    helper_value(
        scope,
        arguments,
        "__zipDatasetGet",
        Some(&key),
        return_value,
    )
}

/// Writes one named property of a map through its setter.
fn dataset_set(
    scope: &mut PinScope<'_, '_>,
    name: Local<'_, Name>,
    value: Local<'_, Value>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, v8::Boolean>,
) -> Intercepted {
    if !name.is_string() {
        return Intercepted::kNo;
    }
    let key = name.to_rust_string_lossy(scope);
    match helper_bool(scope, arguments, "__zipDatasetSet", &key, Some(value), true) {
        Some(result) => {
            return_value.set_bool(result);
            Intercepted::kYes
        }
        None => Intercepted::kNo,
    }
}

/// Answers one indexed property of a map.
fn dataset_indexed_get(
    scope: &mut PinScope<'_, '_>,
    index: u32,
    arguments: PropertyCallbackArguments<'_>,
    return_value: ReturnValue<'_, Value>,
) -> Intercepted {
    let key = index.to_string();
    let Some(name) = crate::bindings::string(scope, &key) else {
        return Intercepted::kNo;
    };
    dataset_get(scope, name.into(), arguments, return_value)
}

/// Writes one indexed property of a map through its setter.
fn dataset_indexed_set(
    scope: &mut PinScope<'_, '_>,
    index: u32,
    value: Local<'_, Value>,
    arguments: PropertyCallbackArguments<'_>,
    return_value: ReturnValue<'_, v8::Boolean>,
) -> Intercepted {
    let key = index.to_string();
    let Some(name) = crate::bindings::string(scope, &key) else {
        return Intercepted::kNo;
    };
    dataset_set(scope, name.into(), value, arguments, return_value)
}

/// Reports whether one indexed property of a map exists.
fn dataset_indexed_query(
    scope: &mut PinScope<'_, '_>,
    index: u32,
    arguments: PropertyCallbackArguments<'_>,
    return_value: ReturnValue<'_, v8::Integer>,
) -> Intercepted {
    let key = index.to_string();
    let Some(name) = crate::bindings::string(scope, &key) else {
        return Intercepted::kNo;
    };
    dataset_query(scope, name.into(), arguments, return_value)
}

/// Deletes one indexed property of a map.
fn dataset_indexed_delete(
    scope: &mut PinScope<'_, '_>,
    index: u32,
    arguments: PropertyCallbackArguments<'_>,
    return_value: ReturnValue<'_, v8::Boolean>,
) -> Intercepted {
    let key = index.to_string();
    let Some(name) = crate::bindings::string(scope, &key) else {
        return Intercepted::kNo;
    };
    dataset_delete(scope, name.into(), arguments, return_value)
}

/// Lists the indexed properties of a map.
fn dataset_indexed_keys(
    scope: &mut PinScope<'_, '_>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Array>,
) {
    let holder = arguments.holder();
    let context = holder
        .get_creation_context(scope)
        .unwrap_or_else(|| scope.get_current_context());
    let global = context.global(scope);
    let Some(helper) = crate::js_modules::lookup(scope, "__zipDatasetIndexKeys") else {
        return_value.set(Array::new(scope, 0));
        return;
    };
    if !helper.is_function() {
        return_value.set(Array::new(scope, 0));
        return;
    }
    let function = helper.cast::<Function>();
    let result = function.call(scope, global.into(), &[holder.into()]);
    if let Some(value) = result
        && let Some(object) = value.to_object(scope)
    {
        return_value.set(object.cast::<Array>());
        return;
    }
    return_value.set(Array::new(scope, 0));
}

/// Returns the descriptor of one indexed property of a map.
fn dataset_indexed_descriptor(
    scope: &mut PinScope<'_, '_>,
    index: u32,
    arguments: PropertyCallbackArguments<'_>,
    return_value: ReturnValue<'_, Value>,
) -> Intercepted {
    let key = index.to_string();
    let Some(name) = crate::bindings::string(scope, &key) else {
        return Intercepted::kNo;
    };
    dataset_descriptor(scope, name.into(), arguments, return_value)
}

/// Defines one indexed property of a map.
fn dataset_indexed_define(
    scope: &mut PinScope<'_, '_>,
    index: u32,
    descriptor: &PropertyDescriptor,
    arguments: PropertyCallbackArguments<'_>,
    return_value: ReturnValue<'_, v8::Boolean>,
) -> Intercepted {
    let key = index.to_string();
    let Some(name) = crate::bindings::string(scope, &key) else {
        return Intercepted::kNo;
    };
    dataset_define(scope, name.into(), descriptor, arguments, return_value)
}

/// Reports whether one named property of a map exists.
fn dataset_query(
    scope: &mut PinScope<'_, '_>,
    name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, v8::Integer>,
) -> Intercepted {
    if !name.is_string() {
        return Intercepted::kNo;
    }
    let key = name.to_rust_string_lossy(scope);
    if key.starts_with("__zip") {
        return Intercepted::kNo;
    }
    if helper_bool(scope, arguments, "__zipDatasetHas", &key, None, false) != Some(true) {
        return Intercepted::kNo;
    }
    // Writable, enumerable and configurable: no attribute bit is set.
    return_value.set_int32(0);
    Intercepted::kYes
}

/// Deletes one named property of a map.
fn dataset_delete(
    scope: &mut PinScope<'_, '_>,
    name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, v8::Boolean>,
) -> Intercepted {
    if !name.is_string() {
        return Intercepted::kNo;
    }
    let key = name.to_rust_string_lossy(scope);
    if key.starts_with("__zip") {
        return Intercepted::kNo;
    }
    let _ = helper_bool(scope, arguments, "__zipDatasetDelete", &key, None, false);
    return_value.set_bool(true);
    Intercepted::kYes
}

/// Lists the supported named properties of a map.
fn dataset_keys(
    scope: &mut PinScope<'_, '_>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Array>,
) {
    let holder = arguments.holder();
    let context = holder
        .get_creation_context(scope)
        .unwrap_or_else(|| scope.get_current_context());
    let global = context.global(scope);
    let Some(helper) = crate::js_modules::lookup(scope, "__zipDatasetKeys") else {
        return_value.set(Array::new(scope, 0));
        return;
    };
    if !helper.is_function() {
        return_value.set(Array::new(scope, 0));
        return;
    }
    let function = helper.cast::<Function>();
    let result = function.call(scope, global.into(), &[holder.into()]);
    if let Some(value) = result
        && let Some(object) = value.to_object(scope)
    {
        return_value.set(object.cast::<Array>());
        return;
    }
    return_value.set(Array::new(scope, 0));
}

/// Returns the descriptor of one named property of a map.
fn dataset_descriptor(
    scope: &mut PinScope<'_, '_>,
    name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    return_value: ReturnValue<'_, Value>,
) -> Intercepted {
    if !name.is_string() {
        return Intercepted::kNo;
    }
    let key = name.to_rust_string_lossy(scope);
    if key.starts_with("__zip") {
        return Intercepted::kNo;
    }
    helper_value(
        scope,
        arguments,
        "__zipDatasetDescriptor",
        Some(&key),
        return_value,
    )
}

/// Defines one named property of a map. An accessor is refused; the
/// descriptor flags are ignored, as a named property setter asks.
fn dataset_define(
    scope: &mut PinScope<'_, '_>,
    name: Local<'_, Name>,
    descriptor: &PropertyDescriptor,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, v8::Boolean>,
) -> Intercepted {
    if !name.is_string() {
        return Intercepted::kNo;
    }
    if descriptor.has_get() || descriptor.has_set() {
        return_value.set_bool(false);
        return Intercepted::kYes;
    }
    if !descriptor.has_value() {
        return_value.set_bool(true);
        return Intercepted::kYes;
    }
    let key = name.to_rust_string_lossy(scope);
    match helper_bool(
        scope,
        arguments,
        "__zipDatasetDefine",
        &key,
        Some(descriptor.value()),
        true,
    ) {
        Some(result) => {
            return_value.set_bool(result);
            Intercepted::kYes
        }
        None => Intercepted::kNo,
    }
}

/// Reports whether a name is a valid attribute local name.
///
/// It must match the XML `Name` production and hold no colon, which would make
/// it a qualified name.
fn is_valid_attribute_name(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let name = arguments.get(0).to_rust_string_lossy(scope);
    let valid = namespaces::is_valid_name(&name) && !name.contains(':');
    return_value.set(v8::Boolean::new(scope, valid).into());
}
