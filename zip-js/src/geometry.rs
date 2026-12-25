//! The geometry interfaces of a realm: `DOMRectReadOnly`, `DOMRect` and
//! `DOMQuad` (with `DOMPointReadOnly` and `DOMPoint`).
//!
//! The feature-module contract is in [`super`]. The globals install lazily on
//! first read, and a frame realm registers the same names, so a page can use
//! the geometry interfaces of a frame window and the default `toJSON` of each
//! interface creates its result in the realm that owns the function.

use crate::ScriptError;
use v8::PinScope;

/// The global names of the geometry domain.
const GEOMETRY_GLOBALS: &[&str] = &["DOMRectReadOnly", "DOMRect", "DOMQuad", "DOMPointReadOnly"];

/// Registers the geometry interfaces for lazy loading in a realm.
pub(crate) fn install_lazy(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::register_lazy(scope, GEOMETRY_GLOBALS, install);
    Ok(())
}

/// Installs the geometry interfaces into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/geometry.js")
}
