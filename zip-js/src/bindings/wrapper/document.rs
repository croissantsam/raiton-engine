use super::*;
use crate::bindings::support::*;
use std::cell::Cell;
use v8::{
    Function, Intercepted, Local, Name, PinScope, PropertyCallbackArguments, ReturnValue, Value,
};
/// Marks the start of one document property hook.
pub(crate) struct DocumentResolving;

impl Drop for DocumentResolving {
    fn drop(&mut self) {
        DOCUMENT_RESOLVING.with(|flag| flag.set(flag.get().saturating_sub(1)));
    }
}

/// Calls one document named helper with the holder and a key.
pub(crate) fn document_named_helper<'s>(
    scope: &mut PinScope<'s, '_>,
    arguments: PropertyCallbackArguments<'_>,
    helper_name: &str,
    key: Option<&str>,
) -> Option<Local<'s, Value>> {
    let holder = arguments.holder();
    let global = scope.get_current_context().global(scope);
    let helper = crate::js_modules::lookup(scope, helper_name)?;
    if !helper.is_function() {
        return None;
    }
    let function = helper.cast::<Function>();
    let argument = match key {
        Some(key) => Some(string(scope, key)?),
        None => None,
    };
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    match argument {
        Some(argument) => {
            function.call(&try_catch, global.into(), &[holder.into(), argument.into()])
        }
        None => function.call(&try_catch, global.into(), &[holder.into()]),
    }
}

/// Answers one named property of a document through its named elements.
pub(crate) fn document_named_getter(
    scope: &mut PinScope<'_, '_>,
    name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) -> Intercepted {
    if !name.is_string() || DOCUMENT_RESOLVING.with(Cell::get) > 0 {
        return Intercepted::kNo;
    }
    let _guard = DocumentResolving;
    DOCUMENT_RESOLVING.with(|flag| flag.set(flag.get() + 1));
    let key = name.to_rust_string_lossy(scope);
    if key == "__node" || key.starts_with("__zip") {
        return Intercepted::kNo;
    }
    if arguments
        .holder()
        .has_own_property(scope, name)
        .unwrap_or(false)
    {
        return Intercepted::kNo;
    }
    let Some(result) = document_named_helper(scope, arguments, "__zipDocumentNamedGet", Some(&key))
    else {
        return Intercepted::kNo;
    };
    if result.is_undefined() {
        return Intercepted::kNo;
    }
    return_value.set(result);
    Intercepted::kYes
}

/// Reports whether one named property of a document exists.
pub(crate) fn document_named_query(
    scope: &mut PinScope<'_, '_>,
    name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, v8::Integer>,
) -> Intercepted {
    if !name.is_string() || DOCUMENT_RESOLVING.with(Cell::get) > 0 {
        return Intercepted::kNo;
    }
    let _guard = DocumentResolving;
    DOCUMENT_RESOLVING.with(|flag| flag.set(flag.get() + 1));
    let key = name.to_rust_string_lossy(scope);
    if key == "__node" || key.starts_with("__zip") {
        return Intercepted::kNo;
    }
    if arguments
        .holder()
        .has_own_property(scope, name)
        .unwrap_or(false)
    {
        return Intercepted::kNo;
    }
    let Some(result) = document_named_helper(scope, arguments, "__zipDocumentNamedHas", Some(&key))
    else {
        return Intercepted::kNo;
    };
    if !result.boolean_value(scope) {
        return Intercepted::kNo;
    }
    // ReadOnly and DontEnum: not writable, not enumerable, configurable.
    return_value.set_int32(3);
    Intercepted::kYes
}

/// Lists the supported named properties of a document.
pub(crate) fn document_named_enumerator(
    scope: &mut PinScope<'_, '_>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, v8::Array>,
) {
    if DOCUMENT_RESOLVING.with(Cell::get) == 0 {
        let _guard = DocumentResolving;
        DOCUMENT_RESOLVING.with(|flag| flag.set(flag.get() + 1));
        if let Some(result) =
            document_named_helper(scope, arguments, "__zipDocumentNamedKeys", None)
            && let Some(object) = result.to_object(scope)
        {
            return_value.set(object.cast::<v8::Array>());
            return;
        }
    }
    return_value.set(v8::Array::new(scope, 0));
}

/// Answers one indexed property of a document as a named property.
pub(crate) fn document_indexed_getter(
    scope: &mut PinScope<'_, '_>,
    index: u32,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) -> Intercepted {
    if DOCUMENT_RESOLVING.with(Cell::get) > 0 {
        return Intercepted::kNo;
    }
    let _guard = DocumentResolving;
    DOCUMENT_RESOLVING.with(|flag| flag.set(flag.get() + 1));
    let key = index.to_string();
    let Some(result) = document_named_helper(scope, arguments, "__zipDocumentNamedGet", Some(&key))
    else {
        return Intercepted::kNo;
    };
    if result.is_undefined() {
        return Intercepted::kNo;
    }
    return_value.set(result);
    Intercepted::kYes
}

/// Reports whether one indexed property of a document exists.
pub(crate) fn document_indexed_query(
    scope: &mut PinScope<'_, '_>,
    index: u32,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, v8::Integer>,
) -> Intercepted {
    if DOCUMENT_RESOLVING.with(Cell::get) > 0 {
        return Intercepted::kNo;
    }
    let _guard = DocumentResolving;
    DOCUMENT_RESOLVING.with(|flag| flag.set(flag.get() + 1));
    let key = index.to_string();
    let Some(result) = document_named_helper(scope, arguments, "__zipDocumentNamedHas", Some(&key))
    else {
        return Intercepted::kNo;
    };
    if !result.boolean_value(scope) {
        return Intercepted::kNo;
    }
    return_value.set_int32(1);
    Intercepted::kYes
}
