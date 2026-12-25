//! `window.navigation`: the Navigation API over the entry list of the realm.
//!
//! The feature-module contract is in [`super`]. The object keeps its own entry
//! list in JavaScript, seeded with the address of the document and the length
//! of the session history, so `currentEntry` and `entries()` answer at once.
//!
//! A call to `navigate`, `back`, `forward` or `traverseTo` sends a `navigate`
//! event first. A listener that calls `preventDefault()` aborts the move, and a
//! listener that calls `intercept()` keeps it in the document. The entry list
//! changes, and the two promises of the result resolve with the new entry.

use crate::ScriptError;
use v8::PinScope;

/// Installs the Navigation API objects into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/navigation/js/core.js")
}
