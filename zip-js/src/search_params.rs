//! `URLSearchParams` and the `searchParams` view of a `URL`.
//!
//! The feature-module contract is in [`super`]. A parameter list is plain
//! JavaScript data: it needs no node and no host call, so the class lives here
//! with the URL area it belongs to.
//!
//! The encoding is `application/x-www-form-urlencoded`: a space becomes `+`,
//! and every byte outside the ASCII alphanumeric set and `*`, `-`, `.` and `_`
//! becomes `%XX`. A `URL.searchParams` object writes its list back to the
//! `search` of its URL on every mutation, and it re-reads that `search` when the
//! URL changed under it.

use crate::ScriptError;
use v8::PinScope;

/// Installs `URLSearchParams` and `URL.prototype.searchParams` into the realm.
///
/// It runs after the `URL` module, because the view hangs off `URL.prototype`.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/search_params.js")
}
