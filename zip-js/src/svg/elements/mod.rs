//! The SVG element interfaces and the reflected attributes.
//!
//! A parsed SVG element keeps `Element.prototype` in this engine, so every
//! SVG accessor lives on `Element.prototype` and checks the SVG namespace. The
//! interface constructors are still real functions with their prototype chain,
//! so `instanceof` and the class string follow the interface of the local name.

use crate::ScriptError;
use v8::PinScope;

/// Installs the SVG element interfaces in the open realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/svg/elements/js/interfaces.js")
}
