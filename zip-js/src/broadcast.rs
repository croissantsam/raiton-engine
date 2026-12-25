//! `BroadcastChannel`, `window.status` and `navigator.userActivation`.
//!
//! The feature-module contract is in [`super`]. A channel belongs to the realm,
//! so a page and each of its frames get their own set, and a message reaches
//! the other channels of the same name in that realm. A page that a host
//! reloads starts with no channel, which is the documented limit of this
//! module.
//!
//! `window.status` is a string the page reads and writes; nothing paints it.
//! `navigator.userActivation` answers false for both of its flags, because the
//! engine has no user activation of its own yet.

use crate::ScriptError;
use v8::PinScope;

/// Runs `__zipBroadcastOpen`: registers one channel and returns its id.
fn broadcast_open(
    scope: &mut PinScope<'_, '_>,
    arguments: v8::FunctionCallbackArguments<'_>,
    mut return_value: v8::ReturnValue<'_, v8::Value>,
) {
    let name = arguments.get(0).to_rust_string_lossy(scope);
    let id = crate::worker::broadcast_register(scope, &name);
    return_value.set(v8::Number::new(scope, id as f64).into());
}

/// Runs `__zipBroadcastPost`: queues one message for the other channels.
fn broadcast_post(
    scope: &mut PinScope<'_, '_>,
    arguments: v8::FunctionCallbackArguments<'_>,
    _return_value: v8::ReturnValue<'_, v8::Value>,
) {
    let id = arguments.get(0).number_value(scope).unwrap_or(0.0).max(0.0) as u64;
    if !crate::worker::broadcast_send(scope, id, arguments.get(1)) {
        crate::bindings::throw_dom_exception(
            scope,
            "DataCloneError",
            "The object could not be cloned.",
        );
    }
}

/// Runs `__zipBroadcastClose`: marks one channel closed.
fn broadcast_close(
    scope: &mut PinScope<'_, '_>,
    arguments: v8::FunctionCallbackArguments<'_>,
    _return_value: v8::ReturnValue<'_, v8::Value>,
) {
    let id = arguments.get(0).number_value(scope).unwrap_or(0.0).max(0.0) as u64;
    crate::worker::broadcast_close(id);
}

/// Installs the broadcast channel, `window.status` and `navigator.userActivation`.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::set_function(scope, "__zipBroadcastOpen", broadcast_open);
    crate::js_modules::set_function(scope, "__zipBroadcastPost", broadcast_post);
    crate::js_modules::set_function(scope, "__zipBroadcastClose", broadcast_close);
    crate::js_modules::run(scope, "src/broadcast.js")
}
