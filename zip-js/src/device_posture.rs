//! The Device Posture API (`navigator.devicePosture` and `DevicePosture`).
//!
//! `[SecureContext, Exposed=Window]`: the module installs in page and frame
//! realms only, and `src/device_posture.ts` does nothing outside a secure
//! context. Zip has no foldable display source, so the host posture is
//! `"continuous"`; the WPT testdriver bridge writes a posture through the
//! window state symbol and the page dispatches `change`. The module runs after
//! `gpc` has created `Navigator.prototype` and before the receiver pass.

use crate::ScriptError;
use v8::PinScope;

/// Installs `DevicePosture` and `navigator.devicePosture` in the current page
/// or frame realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/device_posture.js")
}
