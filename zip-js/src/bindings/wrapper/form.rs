use crate::bindings::support::*;
use std::cell::Cell;
use v8::{
    Function, Intercepted, Local, Name, Object, PinScope, PropertyCallbackArguments, ReturnValue,
    Value,
};
thread_local! {
    /// Counts the active named property hooks of a form, so the JavaScript
    /// helper that reads the form does not enter the interceptor again.
    pub(crate) static FORM_RESOLVING: Cell<u32> = const { Cell::new(0) };
    /// Counts the active named property hooks of a document.
    pub(crate) static DOCUMENT_RESOLVING: Cell<u32> = const { Cell::new(0) };
}

/// Holds the named-property interceptors of forms and documents off.
///
/// The receiver guard walks the own properties of a new wrapper with
/// `Object.getOwnPropertyDescriptor`; without this, each own property of a
/// document triggers a full named-element scan through the interceptor.
pub(crate) struct NamedHooksSuspended;

impl NamedHooksSuspended {
    pub(crate) fn new() -> Self {
        FORM_RESOLVING.with(|flag| flag.set(flag.get() + 1));
        DOCUMENT_RESOLVING.with(|flag| flag.set(flag.get() + 1));
        Self
    }
}

impl Drop for NamedHooksSuspended {
    fn drop(&mut self) {
        FORM_RESOLVING.with(|flag| flag.set(flag.get().saturating_sub(1)));
        DOCUMENT_RESOLVING.with(|flag| flag.set(flag.get().saturating_sub(1)));
    }
}

/// Decrements the form resolving count when the hook returns, on every path.
pub(crate) struct FormResolving;

impl Drop for FormResolving {
    fn drop(&mut self) {
        FORM_RESOLVING.with(|flag| flag.set(flag.get().saturating_sub(1)));
    }
}

/// Marks the start of one form property hook.
pub(crate) fn enter_form_hook() -> FormResolving {
    FORM_RESOLVING.with(|flag| flag.set(flag.get() + 1));
    FormResolving
}

/// Reports whether the form has a real own data property with this name.
///
/// The built-in accessors are own accessors, so a named child still overrides
/// them, while an expando made by script stays in front of the named child.
pub(crate) fn own_data_property(
    scope: &PinScope<'_, '_>,
    holder: Local<'_, Object>,
    name: Local<'_, Name>,
) -> bool {
    let key = name.to_rust_string_lossy(scope);
    let marker = format!("__zip$builtin${key}");
    if let Some(marker_key) = string(scope, &marker)
        && holder
            .has_own_property(scope, marker_key.into())
            .unwrap_or(false)
    {
        return false;
    }
    let Some(descriptor) = holder.get_own_property_descriptor(scope, name) else {
        return false;
    };
    let Some(descriptor) = descriptor.to_object(scope) else {
        return false;
    };
    let Some(key) = string(scope, "value") else {
        return false;
    };
    descriptor
        .has_own_property(scope, key.into())
        .unwrap_or(false)
}

/// Answers one named property of a form through the named items of the form.
pub(crate) fn form_named_getter(
    scope: &mut PinScope<'_, '_>,
    name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) -> Intercepted {
    if !name.is_string() {
        return Intercepted::kNo;
    }
    if FORM_RESOLVING.with(Cell::get) > 0 {
        return Intercepted::kNo;
    }
    let _guard = enter_form_hook();
    let key = name.to_rust_string_lossy(scope);
    if key == "__node" || key.starts_with("__zip") {
        return Intercepted::kNo;
    }
    let holder = arguments.holder();
    if own_data_property(scope, holder, name) {
        return Intercepted::kNo;
    }
    let context = holder
        .get_creation_context(scope)
        .unwrap_or_else(|| scope.get_current_context());
    let global = context.global(scope);
    let Some(helper) = crate::js_modules::lookup(scope, "__zipFormNamedGet") else {
        return Intercepted::kNo;
    };
    if !helper.is_function() {
        return Intercepted::kNo;
    }
    let Some(argument) = string(scope, &key) else {
        return Intercepted::kNo;
    };
    let function = helper.cast::<Function>();
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let Some(result) = function.call(&try_catch, global.into(), &[holder.into(), argument.into()])
    else {
        return Intercepted::kNo;
    };
    if result.is_undefined() {
        return Intercepted::kNo;
    }
    return_value.set(result);
    Intercepted::kYes
}

/// Calls one boolean helper of the form named hooks.
pub(crate) fn form_boolean_hook(
    scope: &mut PinScope<'_, '_>,
    helper_name: &str,
    arguments: PropertyCallbackArguments<'_>,
    key: &str,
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
    let argument = string(scope, key)?;
    let function = helper.cast::<Function>();
    let result = {
        let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
        let try_catch = try_catch.init();
        function.call(&try_catch, global.into(), &[holder.into(), argument.into()])
    };
    let result = result?;
    Some(result.boolean_value(scope))
}

/// Reports whether one named property of a form exists.
pub(crate) fn form_named_query(
    scope: &mut PinScope<'_, '_>,
    name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, v8::Integer>,
) -> Intercepted {
    if !name.is_string() {
        return Intercepted::kNo;
    }
    if FORM_RESOLVING.with(Cell::get) > 0 {
        return Intercepted::kNo;
    }
    let _guard = enter_form_hook();
    let key = name.to_rust_string_lossy(scope);
    if key == "__node" || key.starts_with("__zip") {
        return Intercepted::kNo;
    }
    let holder = arguments.holder();
    if own_data_property(scope, holder, name) {
        return Intercepted::kNo;
    }
    if form_boolean_hook(scope, "__zipFormHasNamed", arguments, &key) != Some(true) {
        return Intercepted::kNo;
    }
    // ReadOnly and DontEnum: not writable, not enumerable, configurable.
    return_value.set_int32(3);
    Intercepted::kYes
}

/// Refuses to redefine one supported named property of a form.
pub(crate) fn form_named_definer(
    scope: &mut PinScope<'_, '_>,
    name: Local<'_, Name>,
    _descriptor: &v8::PropertyDescriptor,
    arguments: PropertyCallbackArguments<'_>,
    _return_value: ReturnValue<'_, v8::Boolean>,
) -> Intercepted {
    if !name.is_string() {
        return Intercepted::kNo;
    }
    if FORM_RESOLVING.with(Cell::get) > 0 {
        return Intercepted::kNo;
    }
    let _guard = enter_form_hook();
    let key = name.to_rust_string_lossy(scope);
    if key == "__node" || key.starts_with("__zip") {
        return Intercepted::kNo;
    }
    let holder = arguments.holder();
    if own_data_property(scope, holder, name) {
        return Intercepted::kNo;
    }
    if form_boolean_hook(scope, "__zipFormHasNamed", arguments, &key) != Some(true) {
        return Intercepted::kNo;
    }
    throw_type_error(scope, "cannot redefine a form named property");
    Intercepted::kYes
}

/// Refuses to delete one supported named property of a form, as the standard says.
pub(crate) fn form_named_deleter(
    scope: &mut PinScope<'_, '_>,
    name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, v8::Boolean>,
) -> Intercepted {
    if !name.is_string() {
        return Intercepted::kNo;
    }
    if FORM_RESOLVING.with(Cell::get) > 0 {
        return Intercepted::kNo;
    }
    let _guard = enter_form_hook();
    let key = name.to_rust_string_lossy(scope);
    if key == "__node" || key.starts_with("__zip") {
        return Intercepted::kNo;
    }
    let holder = arguments.holder();
    if own_data_property(scope, holder, name) {
        return Intercepted::kNo;
    }
    if form_boolean_hook(scope, "__zipFormHasNamed", arguments, &key) != Some(true) {
        return Intercepted::kNo;
    }
    return_value.set_bool(false);
    Intercepted::kYes
}
