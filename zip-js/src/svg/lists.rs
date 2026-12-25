//! The SVG list interfaces and their reflected attributes.
//!
//! `SVGLengthList`, `SVGNumberList`, `SVGPointList`, `SVGStringList` and
//! `SVGTransformList` share the list rules of SVG 2: indexed and named
//! getters, item identity, detached items, read-only animated lists, and
//! synchronisation when the content attribute changes. This module owns those
//! rules and the parsing and serialisation of the attribute grammars.

use crate::ScriptError;
use v8::PinScope;

/// Installs the SVG list types in the open realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/svg/lists/classes.js")
}
