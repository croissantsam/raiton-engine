//! `VirtualKeyboard`: the page surface of the VirtualKeyboard API and its host
//! bridge.
//!
//! The feature-module contract is in [`super`]. The virtual keyboard belongs
//! to the host through [`WindowHost`]. A host with no keyboard answers an
//! empty rectangle and ignores show and hide, so the page API stays inert.
//! The host reports geometry changes through a generation counter, which
//! [`pump`] delivers to the realm as a `geometrychange` event.
//!
//! [`WindowHost`]: crate::WindowHost

use crate::ScriptError;
use v8::{FunctionCallbackArguments, PinScope, ReturnValue, Value};

/// Installs `VirtualKeyboard`, `navigator.virtualKeyboard` and the host
/// functions in the current page or frame realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::set_function(scope, "__zipVirtualKeyboardShow", show);
    crate::js_modules::set_function(scope, "__zipVirtualKeyboardHide", hide);
    crate::js_modules::set_function(scope, "__zipVirtualKeyboardVisible", visible);
    crate::js_modules::set_function(scope, "__zipVirtualKeyboardRect", rect);
    crate::js_modules::set_function(scope, "__zipVirtualKeyboardOverlaysContent", overlays);
    crate::js_modules::set_function(
        scope,
        "__zipVirtualKeyboardSetOverlaysContent",
        set_overlays,
    );
    crate::js_modules::set_function(scope, "__zipVirtualKeyboardGeneration", generation);
    crate::js_modules::run(scope, "src/virtual_keyboard.js")
}

/// Runs `__zipVirtualKeyboardShow`: asks the host to show its keyboard.
fn show(
    _scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    if let Some(host) = crate::services::window_host() {
        host.virtual_keyboard_show();
    }
}

/// Runs `__zipVirtualKeyboardHide`: asks the host to hide its keyboard.
fn hide(
    _scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    if let Some(host) = crate::services::window_host() {
        host.virtual_keyboard_hide();
    }
}

/// Runs `__zipVirtualKeyboardVisible`: reports whether the host keyboard is
/// shown.
fn visible(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let shown = crate::services::window_host().is_some_and(|host| host.virtual_keyboard_visible());
    return_value.set(v8::Boolean::new(scope, shown).into());
}

/// Runs `__zipVirtualKeyboardRect`: returns `[x, y, width, height]` of the
/// keyboard, all zero when it is hidden or the host has no keyboard.
fn rect(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let (x, y, width, height) = crate::services::window_host()
        .map_or((0.0, 0.0, 0.0, 0.0), |host| host.virtual_keyboard_rect());
    let array = v8::Array::new(scope, 4);
    for (index, value) in [x, y, width, height].into_iter().enumerate() {
        let key = v8::Number::new(scope, index as f64);
        let number = v8::Number::new(scope, value);
        let _ = array.set(scope, key.into(), number.into());
    }
    return_value.set(array.into());
}

/// Runs `__zipVirtualKeyboardOverlaysContent`: returns the page flag.
fn overlays(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let value =
        crate::services::window_host().is_some_and(|host| host.virtual_keyboard_overlays_content());
    return_value.set(v8::Boolean::new(scope, value).into());
}

/// Runs `__zipVirtualKeyboardSetOverlaysContent(value)`: stores the flag.
fn set_overlays(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let value = arguments.get(0).boolean_value(scope);
    if let Some(host) = crate::services::window_host() {
        host.set_virtual_keyboard_overlays_content(value);
    }
}

/// Runs `__zipVirtualKeyboardGeneration`: returns the geometry generation of
/// the host keyboard.
fn generation(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let value = crate::services::window_host().map_or(0, |host| host.virtual_keyboard_generation());
    return_value.set(v8::Number::new(scope, value as f64).into());
}

/// Delivers a pending `geometrychange` event of the host to the realm.
///
/// The JavaScript pump compares the host generation with the last one it saw
/// and dispatches the event at `navigator.virtualKeyboard`.
pub(crate) fn pump(scope: &mut PinScope<'_, '_>) -> usize {
    let Some(function) = crate::js_modules::lookup(scope, "__zipVirtualKeyboardPump")
        .and_then(|value| v8::Local::<v8::Function>::try_from(value).ok())
    else {
        return 0;
    };
    let global = scope.get_current_context().global(scope);
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    if function.call(&try_catch, global.into(), &[]).is_some() {
        1
    } else {
        0
    }
}
