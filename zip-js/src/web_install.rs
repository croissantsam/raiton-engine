//! The Web Install API page surface: `navigator.install()`.
//!
//! The IDL is `[SecureContext] partial interface Navigator { Promise<
//! WebInstallResult> install(); Promise<WebInstallResult> install(
//! InstallParams options); }` with `InstallParams { required USVString
//! manifest; USVString? manifestId; }`. The argument conversion, the
//! precondition checks and the rejection errors live in
//! `src/web_install.ts`; this installer only runs the bundle in a secure page
//! or frame realm. No install UI or host install flow exists yet, so a call
//! that passes every precondition rejects with `NotSupportedError` (see
//! `docs/conformance/gaps.md`).

use crate::ScriptError;
use v8::PinScope;

/// Installs `navigator.install()` in the current page or frame realm.
///
/// Outside a secure context the module installs nothing, so `'install' in
/// navigator` stays false and `typeof navigator.install` stays `undefined`.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/web_install.js")
}
