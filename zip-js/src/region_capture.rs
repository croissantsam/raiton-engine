//! `CropTarget`: the page surface of Region Capture.
//!
//! The feature-module contract is in [`super`]. This module installs the
//! `CropTarget` interface object and its static `fromElement`, which returns a
//! promise of a new `CropTarget` for an `Element` of the realm and rejects
//! with a `TypeError` for anything else. The member is exposed in a secure
//! page realm only; worker exposure and `BrowserCaptureMediaStreamTrack`
//! (`cropTo`, `clone`) are not implemented yet; see `docs/conformance/gaps.md`.

use crate::ScriptError;
use v8::PinScope;

/// Registers `CropTarget` for lazy loading in a page realm.
///
/// The worker realm never registers it, because only the page realm installs
/// this module for now.
pub(crate) fn install_lazy(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::register_lazy(scope, &["CropTarget"], install);
    Ok(())
}

/// Installs the `CropTarget` interface object into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/region_capture.js")
}
