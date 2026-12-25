//! The Media Capabilities API (`navigator.mediaCapabilities` and
//! `MediaCapabilities`).
//!
//! The engine has no media decode stack, so the capability answers are fixed
//! in the JavaScript module. The JavaScript surface lives in
//! `src/media_capabilities/index.ts`.

use crate::ScriptError;
use v8::PinScope;

/// Installs `navigator.mediaCapabilities` and `MediaCapabilities` in the
/// current realm, after `sw::install` has created the navigator interface.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/media_capabilities.js")
}
