//! `Element.style` and `window.getComputedStyle` as a small
//! `CSSStyleDeclaration`.
//!
//! The feature-module contract is in [`super`]. The declaration is a live view
//! of the `style` attribute: every read parses the attribute text and every
//! write rewrites it through the attribute host functions, so a
//! `MutationObserver` and the cascade see the same string.
//!
//! There is no CSS value parser here. A value is stored as given, and only a
//! property name is checked against the property-name grammar. A property the
//! table does not name is not exposed as a camel-case accessor, as in a browser
//! that does not implement it; `setProperty` still accepts any valid name.

use crate::ScriptError;
use v8::{Local, Object, PinScope};

/// Installs the `CSSStyleDeclaration` class and the `style` getter.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/style/js/values/core.js")
}

/// Adds the style hooks to the `document` object.
///
/// The declaration hangs off `Element.prototype`, so the document needs no
/// method of its own.
pub(crate) fn install_document(_scope: &mut PinScope<'_, '_>, _document: Local<'_, Object>) {}
