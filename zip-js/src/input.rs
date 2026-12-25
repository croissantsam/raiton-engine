//! Synthetic keyboard input of the WPT test_driver bridge.
//!
//! The page-side event contract of `send_keys` and the key action of an action
//! sequence lives in `src/input.ts` (bundle `src/input.js`). It publishes the
//! `sendKeys` and `keyboardAction` hooks on the window state.

use crate::ScriptError;
use v8::PinScope;

/// Installs the synthetic keyboard hooks in the current page or frame realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/input.js")
}
