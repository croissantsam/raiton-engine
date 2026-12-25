//! CSS animations, CSS transitions and Web Animations for SVG properties.
//!
//! The style module asks `__zipSvgAnimatedValue(element, name)` for an
//! animated value before it reads an attribute, an inline declaration or a
//! stylesheet. This module installs that hook and keeps a small model of the
//! animations a page creates with `Element.prototype.animate`, `@keyframes`
//! and `transition-*`. It covers the interpolation and composition rules the
//! SVG WPT tests use.

use crate::ScriptError;
use v8::PinScope;

/// Installs the CSS animation, transition and Web Animations hook.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/animations/js/core.js")
}
