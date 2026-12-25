//! WebVTT text tracks: `VTTCue`, `VTTRegion`, `TextTrack` and `track` loading.
//!
//! The WebVTT file parser, the cue text parser and the object model live in
//! `zip-js/src/webvtt/`. A `track` element loads its resource through the page
//! network, so the module runs in page and frame realms only.

mod snapshot;

use crate::ScriptError;
use v8::PinScope;

pub use snapshot::{
    WebVttCue, WebVttNode, WebVttNodeKind, WebVttNumber, WebVttRegionData, WebVttSnapshot,
    WebVttTrackStyle,
};

/// Collects the active cues and track style blocks of the open realm.
pub(crate) fn snapshot_active(scope: &mut PinScope<'_, '_>) -> WebVttSnapshot {
    snapshot::snapshot(scope)
}

/// Installs the WebVTT objects into one realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/webvtt.js")
}
