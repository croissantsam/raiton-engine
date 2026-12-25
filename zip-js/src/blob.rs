//! `Blob`, `TextDecoder` and `TextEncoder`.
//!
//! The feature-module contract is in [`super`]. The classes live in JavaScript
//! because they need no DOM wrapper: a blob is bytes and a type, and the two
//! text classes are the UTF-8 bridges over those bytes.
//!
//! `Blob` is what `Response.blob()` of `net` reads, and what a test passes as a
//! request body. `TextDecoder` decodes the UTF-8 and Windows-1252 labels that a
//! page uses; any other label throws `RangeError`, as the Encoding standard
//! says. A malformed UTF-8 sequence becomes U+FFFD.

use crate::ScriptError;
use v8::PinScope;

/// Installs the blob and text classes into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/blob.js")
}
