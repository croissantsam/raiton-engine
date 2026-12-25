//! The Badging API (`navigator.setAppBadge` and `navigator.clearAppBadge`).
//!
//! `NavigatorBadge` is a `[SecureContext]` mixin on `Navigator` and
//! `WorkerNavigator`. The badge reaches the host through
//! [`WindowHost::set_app_badge`] and [`WindowHost::clear_app_badge`], so the
//! shell can show it on the operating-system badge. The JavaScript surface
//! lives in `src/badging.ts`.
//!
//! [`WindowHost::set_app_badge`]: crate::WindowHost::set_app_badge
//! [`WindowHost::clear_app_badge`]: crate::WindowHost::clear_app_badge

use crate::ScriptError;
use v8::{FunctionCallbackArguments, PinScope, ReturnValue, Value};

/// Installs the badging methods in the current realm, after `sw::install` has
/// created the navigator interface.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::set_function(scope, "__zipSetAppBadge", set_badge);
    crate::js_modules::set_function(scope, "__zipClearAppBadge", clear_badge);
    crate::js_modules::run(scope, "src/badging.js")
}

/// Runs `__zipSetAppBadge`: `-1` is the flag mode, a non-negative number is
/// the badge count.
fn set_badge(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(value) = arguments.get(0).number_value(scope) else {
        return;
    };
    if !value.is_finite() || value < -1.0 {
        return;
    }
    let contents = if value < 0.0 {
        None
    } else {
        Some(value as u64)
    };
    if let Some(host) = crate::services::window_host() {
        host.set_app_badge(contents);
    }
}

/// Runs `__zipClearAppBadge`: clears the badge of the page.
fn clear_badge(
    _scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    if let Some(host) = crate::services::window_host() {
        host.clear_app_badge();
    }
}
