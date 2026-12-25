//! Captured Mouse Events: `CaptureController` and `CapturedMouseEvent`.
//!
//! `CapturedMouseEvent` is `[Exposed=Window]` and `CaptureController` is
//! `[Exposed=Window, SecureContext]`. The module installs in page and frame
//! realms only; `src/captured_mouse.ts` does nothing outside a secure context
//! for `CaptureController`. The captured surface and its mouse coordinates
//! belong to the host; this module owns only the page surface.

use crate::ScriptError;
use v8::PinScope;

/// Installs `CapturedMouseEvent` and `CaptureController` in the current page
/// or frame realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/captured_mouse.js")
}
