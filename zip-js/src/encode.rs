//! `btoa` and `atob`.
//!
//! The feature-module contract is in [`super`]. Both functions are pure
//! JavaScript: they work on one byte per code point, which is the form the rest
//! of this crate uses at the host boundary, so no host function is needed.
//!
//! A code unit above U+00FF throws `InvalidCharacterError`, because the string
//! cannot be a byte string. `atob` ignores the ASCII whitespace of the HTML
//! standard, rejects a character outside the base64 alphabet, and rejects a
//! length that leaves one character over. The two errors carry the name
//! `InvalidCharacterError`, which `assert_throws_dom` checks.

use crate::ScriptError;
use v8::PinScope;

/// Installs `btoa` and `atob` into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/encode.js")
}
