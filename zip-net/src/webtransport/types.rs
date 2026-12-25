//! Public types of the WebTransport client.

use std::fmt;
use std::sync::{Arc, Mutex};
use tokio::sync::mpsc;

/// Options of one WebTransport session.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct WebTransportOptions {
    /// Subprotocols the page offers, in `wt-available-protocols` order.
    pub protocols: Vec<String>,
    /// The `Origin` header value of the page that opens the session.
    pub origin: String,
    /// SHA-256 digests of accepted server certificates, when the page pins
    /// them instead of trusting a root.
    pub server_certificate_hashes: Vec<Vec<u8>>,
    /// Extra request headers the page gave, lowercased names.
    pub headers: Vec<(String, String)>,
    /// Anticipated concurrent incoming bidirectional streams, when set.
    pub anticipated_bidi: Option<u32>,
    /// Anticipated concurrent incoming unidirectional streams, when set.
    pub anticipated_uni: Option<u32>,
}

/// Why a session could not start.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum WebTransportError {
    /// The URL does not parse.
    InvalidUrl(String),
    /// The URL scheme or host is not usable for WebTransport.
    UnsupportedUrl,
    /// The host gave no TLS configuration.
    Unavailable,
    /// The connection or handshake failed.
    Connect(String),
}

impl fmt::Display for WebTransportError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::InvalidUrl(reason) => write!(formatter, "the URL is not valid: {reason}"),
            Self::UnsupportedUrl => formatter.write_str("the URL is not a WebTransport URL"),
            Self::Unavailable => formatter.write_str("the host gave no TLS configuration"),
            Self::Connect(reason) => write!(formatter, "the session failed to connect: {reason}"),
        }
    }
}

impl std::error::Error for WebTransportError {}

/// One event the session task reports to its host.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum WebTransportEvent {
    /// The extended `CONNECT` succeeded.
    Ready {
        /// The HTTP/3 status code.
        status: u16,
        /// The negotiated subprotocol, or the empty string.
        protocol: String,
        /// The response headers, including pseudo-headers.
        headers: Vec<(String, String)>,
        /// The largest datagram payload the page may send on this session.
        max_datagram_size: u32,
    },
    /// Answers one `exportKeyingMaterial` request.
    KeyingMaterial {
        /// The page identifier of the request.
        request: u32,
        /// The exported bytes, empty when `error` is set.
        data: Vec<u8>,
        /// Why the TLS exporter failed, when it did.
        error: Option<String>,
    },
    /// The server answered the handshake with a non-2xx status.
    ConnectFailed {
        /// The HTTP/3 status code.
        status: u16,
        /// The response headers.
        headers: Vec<(String, String)>,
    },
    /// The connection failed before the handshake finished.
    ConnectError(String),
    /// The server opened a WebTransport stream.
    Stream {
        /// Local identifier of the stream.
        id: u32,
        /// Whether the page can read it.
        readable: bool,
        /// Whether the page can write it.
        writable: bool,
    },
    /// Answers one request to open a local stream.
    StreamOpened {
        /// Local identifier of the stream.
        id: u32,
        /// Why the stream could not be opened, when it failed.
        error: Option<String>,
    },
    /// Data arrived on a WebTransport stream.
    Data {
        /// Local identifier of the stream.
        id: u32,
        /// The bytes that arrived.
        data: Vec<u8>,
    },
    /// The peer ended the receive side of a stream.
    Finish {
        /// Local identifier of the stream.
        id: u32,
    },
    /// The peer reset a stream.
    Reset {
        /// Local identifier of the stream.
        id: u32,
        /// The WebTransport error code, when the reset carried one.
        error_code: Option<u32>,
    },
    /// The peer stopped the send side of a stream.
    StopSending {
        /// Local identifier of the stream.
        id: u32,
        /// The WebTransport error code.
        error_code: u32,
    },
    /// One datagram arrived.
    Datagram(Vec<u8>),
    /// The server asked the session to drain.
    Draining,
    /// The session closed with a code and a reason, locally or by the peer.
    Closed {
        /// The close code, when the close carried one.
        code: Option<u32>,
        /// The close reason.
        reason: String,
    },
    /// The connection failed or was lost abruptly.
    Error(String),
}

/// One command from the host to the session task.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum WebTransportCommand {
    /// Opens a bidirectional stream with the given local identifier.
    OpenBidi(u32),
    /// Opens a unidirectional stream with the given local identifier.
    OpenUni(u32),
    /// Writes bytes to a stream.
    Write {
        /// Local identifier of the stream.
        id: u32,
        /// The bytes to write.
        data: Vec<u8>,
    },
    /// Ends the send side of a stream.
    Finish(u32),
    /// Resets the send side of a stream with a WebTransport error code.
    Reset {
        /// Local identifier of the stream.
        id: u32,
        /// The WebTransport error code.
        code: u32,
    },
    /// Stops the receive side of a stream with a WebTransport error code.
    Stop {
        /// Local identifier of the stream.
        id: u32,
        /// The WebTransport error code.
        code: u32,
    },
    /// Sends one datagram.
    Datagram(Vec<u8>),
    /// Exports keying material from the TLS session.
    ExportKeyingMaterial {
        /// The page identifier of the request.
        request: u32,
        /// The exporter label.
        label: Vec<u8>,
        /// The exporter context.
        context: Vec<u8>,
        /// The number of bytes to export.
        length: u32,
    },
    /// Closes the session with a code and a reason.
    Close {
        /// The close code.
        code: u32,
        /// The close reason text.
        reason: String,
    },
}

/// A running WebTransport session, viewed from the host.
pub struct WebTransportSession {
    pub(super) commands: mpsc::UnboundedSender<WebTransportCommand>,
    pub(super) events: Arc<Mutex<Vec<WebTransportEvent>>>,
}

impl WebTransportSession {
    /// Sends one command to the session task.
    ///
    /// Returns `false` when the session task already stopped.
    pub fn send(&self, command: WebTransportCommand) -> bool {
        self.commands.send(command).is_ok()
    }

    /// Takes every event that arrived since the last call.
    #[must_use]
    pub fn take_events(&self) -> Vec<WebTransportEvent> {
        self.events
            .lock()
            .map(|mut events| std::mem::take(&mut *events))
            .unwrap_or_default()
    }
}

impl fmt::Debug for WebTransportSession {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter
            .debug_struct("WebTransportSession")
            .finish_non_exhaustive()
    }
}
