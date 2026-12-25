//! The `Origin` interface: an origin from a URL, a window or a link.
//!
//! The constructor makes an opaque origin. `Origin.from` accepts a URL string,
//! a `URL`, an `Origin`, a window or a hyperlink element and returns an opaque
//! or tuple origin. Two opaque origins are never same-origin, even when a URL
//! made both; a tuple origin compares its scheme, host and port.

use crate::ScriptError;
use v8::PinScope;

/// Installs the `Origin` class into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/origin.js")
}
