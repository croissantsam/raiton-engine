//! The WebTransport over HTTP/3 client of `zip-net`.
//!
//! The client speaks the draft-02 WebTransport protocol that the WPT
//! `webtransport/` server implements: a QUIC connection with ALPN `h3`, one
//! HTTP/3 extended `CONNECT` request with `:protocol: webtransport`, QPACK
//! field sections with static table only, and WebTransport streams that open
//! with the `0x41` (bidirectional) or `0x54` (unidirectional) signal and the
//! session stream identifier.
//!
//! The page never blocks on the transport. [`Client::webtransport_connect`]
//! starts one session task on a shared runtime and returns a
//! [`WebTransportSession`] handle. The session task pushes events into a queue
//! that the host takes when its event loop turns. Commands go the other way
//! through a channel, so a page write streams into QUIC without blocking the
//! script thread.
//!
//! Capsules travel in HTTP/3 `DATA` frames on the `CONNECT` stream:
//! `CLOSE_WEBTRANSPORT_SESSION` (`0x2843`) carries a 32-bit code and a reason,
//! `WT_DRAIN_SESSION` (`0x78ae`) has an empty body. Datagrams carry the
//! quarter stream identifier of the session stream, then the payload (RFC
//! 9297).

mod client;
mod control;
mod messages;
mod session;
mod session_commands;
mod session_events;
mod session_loop;
mod stream;
mod types;
mod wire;

pub use types::{
    WebTransportCommand, WebTransportError, WebTransportEvent, WebTransportOptions,
    WebTransportSession,
};
