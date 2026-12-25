//! The window viewport: `innerWidth`, `innerHeight` and
//! `window.visualViewport`.
//!
//! The host gives the layout viewport size of the realm in CSS pixels. A
//! realm with no host size keeps the 1024 by 768 default that the WPT harness
//! uses. The visual viewport starts unzoomed (`scale` 1, offset 0) and its
//! `pageLeft`/`pageTop` read the scroll offset of the window.

use crate::ScriptError;
use crate::services;
use v8::{FunctionCallbackArguments, Number, PinScope, ReturnValue, Value};

/// Installs the viewport globals and the `VisualViewport` class.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::set_function(scope, "__zipViewportWidth", viewport_width);
    crate::js_modules::set_function(scope, "__zipViewportHeight", viewport_height);
    crate::js_modules::run(scope, "src/viewport/js/core.js")
}

/// Runs `__zipViewportWidth`: the layout viewport width in CSS pixels.
fn viewport_width(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let (width, _) = services::viewport_size();
    return_value.set(Number::new(scope, f64::from(width)).into());
}

/// Runs `__zipViewportHeight`: the layout viewport height in CSS pixels.
fn viewport_height(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let (_, height) = services::viewport_size();
    return_value.set(Number::new(scope, f64::from(height)).into());
}
