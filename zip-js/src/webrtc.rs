//! The WebRTC ICE page API: `RTCIceTransport` and `RTCIceCandidate`.
//!
//! The host owns the UDP sockets and the STUN checks behind [`IceBridge`]. The
//! realm owns the objects and the events. The module installs in page and
//! frame realms after `events`, and the realm pump delivers one host event per
//! step so page microtasks and test cleanups run between events.

mod bridge;
mod identity;
mod types;

pub use types::{IceBridge, IceCandidate, IceEvent, IceParameters};

use bridge::install;
pub(crate) use bridge::pump;

use crate::ScriptError;
use v8::PinScope;

/// Installs the WebRTC ICE objects into one realm.
pub(crate) fn install_ice(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    install(scope)?;
    identity::install(scope)
}
