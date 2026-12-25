//! Media resource selection for `audio` and `video` elements.
//!
//! The rules of mixed content and CSP live in their own modules. This module
//! starts the request of a connected media element and reports `loadeddata` or
//! `error` to the element and its `source` child.

use crate::ScriptError;
use v8::PinScope;

/// Installs the media resource loader into one realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/media.js")
}
