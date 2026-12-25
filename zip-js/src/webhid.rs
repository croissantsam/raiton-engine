//! The WebHID page and worker API (`navigator.hid`, `HID`, `HIDDevice`,
//! `HIDConnectionEvent` and `HIDInputReportEvent`).
//!
//! The engine has no HID device source, no permission prompt and no chooser:
//! `getDevices()` resolves with an empty sequence when the `hid`
//! permissions-policy feature allows the realm and rejects with
//! `SecurityError` otherwise. The JavaScript surface lives in `src/webhid.ts`.

use crate::ScriptError;
use v8::PinScope;

/// Installs the WebHID interfaces in the current window or worker realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/webhid.js")
}
