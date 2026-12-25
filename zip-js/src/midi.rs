//! The Web MIDI interface subset: `MIDIMessageEvent`.
//!
//! The engine has no MIDI device source and no `navigator.requestMIDIAccess`.
//! This module gives the page the event interface so argument conversion of
//! `MIDIMessageEventInit` follows WebIDL: `data` is a `Uint8Array` without
//! `[AllowShared]`, so a view over a `SharedArrayBuffer` throws `TypeError`.

use crate::ScriptError;
use v8::PinScope;

/// Installs `MIDIMessageEvent` in the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/midi.js")
}
