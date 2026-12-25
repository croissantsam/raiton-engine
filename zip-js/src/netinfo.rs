//! The Network Information API (`navigator.connection` and `NetworkInformation`).
//!
//! A realm has one constant `NetworkInformation` object: the engine has no
//! network-quality source, so the values stay fixed, and no `change` event
//! fires. The JavaScript surface lives in `src/netinfo.ts`.

use crate::ScriptError;
use v8::PinScope;

/// Installs `navigator.connection` and `NetworkInformation` in the current
/// realm, after `sw::install` has created the navigator interface.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/netinfo.js")
}
