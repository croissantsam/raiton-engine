//! The Ink API (`navigator.ink`, `Ink` and `DelegatedInkTrailPresenter`).
//!
//! The JavaScript surface lives in `src/delegated_ink.ts`. The engine has no
//! compositor ink trail and no host paint hook, so a valid
//! `updateInkTrailStartPoint()` call paints nothing; the pinned
//! `delegated-ink/` cases check the promise and the thrown errors only.

use crate::ScriptError;
use v8::PinScope;

/// Installs the Ink API in the current window realm, after `sw::install` has
/// created the navigator interface.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/delegated_ink.js")
}
