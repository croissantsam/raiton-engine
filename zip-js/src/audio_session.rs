//! The Audio Session API (`navigator.audioSession` and `AudioSession`).
//!
//! Zip has no audio session host, so a session records its requested `type`,
//! keeps `state` at `"inactive"` and never fires `statechange`. The page and
//! frame realms install the JavaScript surface in `src/audio_session.ts`,
//! after `sw::install` has created `Navigator.prototype`.

use crate::ScriptError;
use v8::PinScope;

/// Installs `AudioSession` and `navigator.audioSession` in the current page or
/// frame realm, after `autoplay` and before the receiver pass.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/audio_session.js")
}
