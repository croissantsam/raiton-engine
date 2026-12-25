//! `AbortController` and `AbortSignal`.
//!
//! The feature-module contract is in [`super`]. A signal is an `EventTarget`
//! over the classes that `events` installs, so this module runs after it in
//! every realm. The abort of a signal marks it, then marks every dependent
//! signal of `AbortSignal.any`, and only then dispatches the `abort` events in
//! that order, as the DOM standard has it: a listener reads every aborted
//! signal before any event fires.
//!
//! `onabort` is an accessor of this module, not of `events`, because the event
//! module installs its handler attributes on the element prototypes and the
//! window. The accessor adds and removes an `abort` listener, so the handler
//! keeps its place among the listeners of the signal.

use crate::ScriptError;
use v8::PinScope;

/// Installs `AbortController` and `AbortSignal` in the realm.
///
/// The caller runs this after [`super::events`], because a signal is an
/// `EventTarget` and the source reads `globalThis.EventTarget`.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/abort.js")
}
