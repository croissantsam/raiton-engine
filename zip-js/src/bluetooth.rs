//! The Web Bluetooth page API (`navigator.bluetooth` and the `Bluetooth*`
//! interfaces).
//!
//! The engine has no radio and no simulated adapter, so no device exists yet:
//! the JavaScript module installs the IDL surface and rejects GATT operations.
//! `Bluetooth` and the GATT interfaces are `[SecureContext]`, so they install
//! nothing outside a secure context. The JavaScript surface lives in
//! `src/bluetooth/index.ts`.

use crate::ScriptError;
use v8::PinScope;

/// Installs the Web Bluetooth interfaces in the current page or frame realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/bluetooth.js")
}
