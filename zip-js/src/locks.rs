//! `navigator.locks`: the Web Locks API shared by the page and its workers.
//!
//! The lock table lives in one JavaScript object of the realm state, so a
//! page, its frames and its workers see one set of locks. A worker that ends
//! releases the locks it holds.

use crate::ScriptError;
use v8::PinScope;

/// Runs `__zipLocksBus`: returns the shared lock state object.
fn locks_bus_callback(
    scope: &mut PinScope<'_, '_>,
    _arguments: v8::FunctionCallbackArguments<'_>,
    mut return_value: v8::ReturnValue<'_, v8::Value>,
) {
    if let Some(handle) = crate::worker::locks_bus(scope) {
        return_value.set(v8::Local::new(scope, &handle).into());
    }
}

/// Runs `__zipLockOwnerId`: returns the agent that owns the current realm.
fn locks_owner_callback(
    scope: &mut PinScope<'_, '_>,
    _arguments: v8::FunctionCallbackArguments<'_>,
    mut return_value: v8::ReturnValue<'_, v8::Value>,
) {
    let owner = crate::worker::locks_owner(scope);
    return_value.set(v8::Number::new(scope, owner as f64).into());
}

/// Runs `__zipLocksSetRelease`: stores the function that releases one owner.
fn locks_set_release_callback(
    scope: &mut PinScope<'_, '_>,
    arguments: v8::FunctionCallbackArguments<'_>,
    _return_value: v8::ReturnValue<'_, v8::Value>,
) {
    if let Ok(function) = v8::Local::<v8::Function>::try_from(arguments.get(0)) {
        crate::worker::locks_set_release(scope, function);
    }
}

/// Installs `navigator.locks` in one realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::set_function(scope, "__zipLocksBus", locks_bus_callback);
    crate::js_modules::set_function(scope, "__zipLockOwnerId", locks_owner_callback);
    crate::js_modules::set_function(scope, "__zipLocksSetRelease", locks_set_release_callback);
    crate::js_modules::run(scope, "src/locks.js")
}
