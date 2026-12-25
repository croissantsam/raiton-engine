//! The SVG value types: numbers, lengths, angles, points, matrices, rectangles,
//! transforms, lists and the animated wrappers.

use crate::ScriptError;
use v8::PinScope;

/// Installs the SVG value types in the open realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/svg/types/js/numbers-length.js")
}
