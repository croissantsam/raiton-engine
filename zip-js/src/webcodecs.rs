//! The WebCodecs interface subset: `ImageDecoder`.
//!
//! The engine has no image decode stack. This module gives the page the
//! `ImageDecoder` interface object so the argument conversion of
//! `ImageDecoderInit` follows WebIDL: `data` is an `[AllowShared]` `BufferSource`
//! and accepts a view over a `SharedArrayBuffer`.

use crate::ScriptError;
use v8::PinScope;

/// Installs `ImageDecoder` in the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/webcodecs.js")
}
