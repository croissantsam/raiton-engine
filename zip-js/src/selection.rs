//! `Selection` and `getSelection`.
//!
//! The feature-module contract is in [`super`]. A realm owns one selection, and
//! `getSelection()` and `document.getSelection()` return that object. The
//! selection holds at most one [`super::range`] `Range` and hands it back from
//! `getRangeAt`, so the journal of the range module moves the selection too: a
//! selection never copies boundary points.
//!
//! # What a selection is here
//!
//! The DOM standard gives a selection a list of ranges and a direction. Zip
//! keeps one range, adds a range only when the selection is empty, and reports
//! `forward` as the direction, because no page script can set the direction
//! without a user gesture. `modify()` does nothing, for the same reason.

use super::bindings::set_function;
use crate::ScriptError;
use v8::{FunctionCallbackArguments, Local, Object, PinScope, ReturnValue, Value};

/// Installs the `Selection` class and the `getSelection` globals.
///
/// Compiles the JavaScript of the module. Called once per realm, after the
/// range module, because a selection makes its first range with `createRange`.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/selection.js")
}

/// Adds `document.getSelection` to the `document` object.
///
/// Called for every document, so it sets a function and compiles nothing. Every
/// document of one realm answers with the selection of the realm.
pub(crate) fn install_document(scope: &mut PinScope<'_, '_>, document: Local<'_, Object>) {
    set_function(scope, document, "getSelection", document_get_selection);
}

/// Returns the selection of the realm as `document.getSelection` does.
fn document_get_selection(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    if let Some(value) = crate::js_modules::lookup(scope, "__zipSelection") {
        return_value.set(value);
    }
}
