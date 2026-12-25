//! The Global Privacy Control signal (`navigator.globalPrivacyControl`).
//!
//! The value is page state: one boolean shared by every realm of the page
//! (the page window, its frames, its dedicated and shared workers and its
//! service worker), because frames and workers run under the realm of their
//! page. It starts `false`. When the WPT testdriver writes a value, the realm
//! also tells the page network through
//! [`Network::set_global_privacy_control`](crate::Network::set_global_privacy_control),
//! so a request built while the value is `true` carries `Sec-GPC: 1`.
//!
//! The JavaScript surface lives in `src/gpc.ts`; the module installs after
//! `sw` has created `Navigator.prototype` and before `hide_interfaces`.

use crate::ScriptError;
use crate::realm_local::RealmLocal;
use std::cell::Cell;
use v8::{FunctionCallbackArguments, PinScope, ReturnValue, Value};

/// The Global Privacy Control value of the active page realm.
static ENABLED: RealmLocal<Cell<bool>> = RealmLocal::new(|| Cell::new(false));

/// Installs the `globalPrivacyControl` attribute on the page or worker
/// navigator and the two host functions of the driver bridge.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::set_function(scope, "__zipGlobalPrivacyControl", global_privacy_control);
    crate::js_modules::set_function(
        scope,
        "__zipSetGlobalPrivacyControl",
        set_global_privacy_control,
    );
    crate::js_modules::run(scope, "src/gpc.js")
}

/// Drops the Global Privacy Control value of the realm that closes.
pub(crate) fn clear() {
    ENABLED.clear_active();
}

/// Runs `__zipGlobalPrivacyControl`: returns the page value.
fn global_privacy_control(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let enabled = ENABLED.with(Cell::get);
    return_value.set(v8::Boolean::new(scope, enabled).into());
}

/// Runs `__zipSetGlobalPrivacyControl(enabled)`: writes the page value and
/// tells the page network, and returns the stored value.
fn set_global_privacy_control(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let enabled = arguments.get(0).boolean_value(scope);
    ENABLED.with(|cell| cell.set(enabled));
    if let Some(network) = crate::network() {
        network.set_global_privacy_control(enabled);
    }
    return_value.set(v8::Boolean::new(scope, enabled).into());
}
