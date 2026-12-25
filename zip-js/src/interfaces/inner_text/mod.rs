//! `innerText` and `outerText` on HTML elements, and `CSS.supports`.
//!
//! The property lives on `Element.prototype` and checks the namespace, so an
//! HTML element keeps the standard surface while an SVG or MathML element
//! answers `undefined` and ignores a write. An HTML element that a creator
//! made inherits the accessors through its own interface, which inherits
//! `Element.prototype`.
//!
//! The getter reads the computed style of each element and runs the rendered
//! text collection steps of the HTML standard: blocks break lines, `p` adds a
//! blank line, table cells join with tabs and rows with newlines, inline
//! blocks stay inline and trim their own edges, and white-space and
//! text-transform apply to the text of each node. The setter turns newlines
//! into `br` elements and replaces the children or the element itself.
//!
//! `CSS.supports` is defined here for the one question the suite asks of it:
//! whether a `display` value is one this surface knows.

use crate::ScriptError;
use v8::PinScope;

/// Installs `innerText`, `outerText` and `CSS.supports` into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/interfaces/inner_text/js/css.js")
}
