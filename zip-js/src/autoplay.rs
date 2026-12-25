//! The Autoplay Policy Detection API (`navigator.getAutoplayPolicy()`).
//!
//! Zip has no autoplay restriction, so the policy answer allows media elements
//! and `AudioContext` objects to play. Only a `Navigator` partial interface is
//! added: the page and frame realms install the JavaScript surface in
//! `src/autoplay.ts`, after `sw::install` has created `Navigator.prototype`.

use crate::ScriptError;
use v8::PinScope;

/// Installs `navigator.getAutoplayPolicy` in the current page or frame realm,
/// after `media_capabilities` and before the receiver pass.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/autoplay.js")
}
