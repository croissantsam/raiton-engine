//! Computed ARIA role and accessible name (HTML-AAM, SVG-AAM and AccName).
//!
//! The JavaScript lives in `src/accessibility/` (bundle `src/accessibility.js`)
//! and publishes the `computedRole` and `computedLabel` hooks on the window
//! state. The WPT test_driver bridge calls those hooks; Zip still has no
//! accessibility tree or platform mapping.

use crate::ScriptError;
use v8::PinScope;

/// Installs the computed-role and accessible-name hooks in the current page
/// or frame realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/accessibility.js")
}
