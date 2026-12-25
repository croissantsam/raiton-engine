//! `EyeDropper`: the page surface of the EyeDropper API and its host bridge.
//!
//! The feature-module contract is in [`super`]. The realm checks transient
//! user activation and the abort signal; the screen sampler belongs to the
//! host through [`WindowHost`]. A host with no picker returns `None` from
//! [`WindowHost::open_color_picker`], so the page promise stays pending until
//! its signal aborts. The host reports a picked color or a dismissal through
//! [`WindowHost::take_color_picker_result`], which [`pump`] delivers to the
//! realm.
//!
//! [`WindowHost`]: crate::WindowHost
//! [`WindowHost::open_color_picker`]: crate::WindowHost::open_color_picker
//! [`WindowHost::take_color_picker_result`]: crate::WindowHost::take_color_picker_result

use crate::ScriptError;
use v8::{FunctionCallbackArguments, PinScope, ReturnValue, Value};

/// Registers `EyeDropper` for lazy loading in a page realm.
///
/// The worker realm never registers it, because the interface is exposed on
/// `Window` only.
pub(crate) fn install_lazy(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::register_lazy(scope, &["EyeDropper"], install);
    Ok(())
}

/// Installs the `EyeDropper` interface object and its host functions.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::set_function(scope, "__zipEyeDropperOpen", open_picker);
    crate::js_modules::set_function(scope, "__zipEyeDropperCancel", dismiss_picker);
    crate::js_modules::run(scope, "src/eyedropper.js")
}

/// Runs `__zipEyeDropperOpen`: asks the host to open its picker and returns
/// the request identifier, or 0 when the host has no picker.
fn open_picker(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let id = crate::services::window_host()
        .and_then(|host| host.open_color_picker())
        .unwrap_or(0);
    return_value.set(v8::Number::new(scope, id as f64).into());
}

/// Runs `__zipEyeDropperCancel`: asks the host to dismiss one pending picker.
fn dismiss_picker(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(id) = arguments.get(0).number_value(scope) else {
        return;
    };
    if !id.is_finite() || id <= 0.0 {
        return;
    }
    if let Some(host) = crate::services::window_host() {
        host.dismiss_color_picker(id as u64);
    }
}

/// Delivers every completed picker request of the host to the realm.
///
/// A color arrives as its `#rrggbb` string and a dismissal as `null`.
pub(crate) fn pump(scope: &mut PinScope<'_, '_>) -> usize {
    let Some(host) = crate::services::window_host() else {
        return 0;
    };
    let Some(function) = crate::js_modules::lookup(scope, "__zipEyeDropperResult")
        .and_then(|value| v8::Local::<v8::Function>::try_from(value).ok())
    else {
        return 0;
    };
    let global = scope.get_current_context().global(scope);
    let mut count = 0;
    while let Some((id, hex)) = host.take_color_picker_result() {
        let id_value = v8::Number::new(scope, id as f64);
        let hex_value: v8::Local<'_, Value> = match hex {
            Some(text) => match v8::String::new(scope, &text) {
                Some(value) => value.into(),
                None => break,
            },
            None => v8::null(scope).into(),
        };
        function.call(scope, global.into(), &[id_value.into(), hex_value]);
        count += 1;
    }
    count
}
