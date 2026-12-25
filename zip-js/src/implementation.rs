//! `DOMImplementation` and `document.implementation`.
//!
//! The feature-module contract is in [`super`]. The class stays in
//! JavaScript because it needs nothing from the document. No method of the
//! interface can fail yet, so the module adds no Rust callback of its own.
//!
//! The DOM standard makes `hasFeature` a method that always returns true: the
//! feature strings it used to test are gone. The one `document.implementation`
//! object per realm follows `[SameObject]`, so the module keeps a singleton.

use crate::ScriptError;
use v8::PinScope;

/// Installs the `DOMImplementation` class and its singleton factory.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/implementation.js")
}
