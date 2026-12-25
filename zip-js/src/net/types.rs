use super::*;

/// Identifier of one request started through a [`Network`].
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct RequestId(u64);

impl RequestId {
    /// Wraps a host identifier.
    pub fn new(raw: u64) -> Self {
        Self(raw)
    }

    /// Returns the host identifier.
    pub fn get(self) -> u64 {
        self.0
    }
}

/// What a page asks the client to do with a redirect.
///
/// `Follow` is the default of the Fetch standard. `Manual` returns the redirect
/// response so the page makes it an opaque redirect, and `Error` fails the
/// request. The transport follows or stops; the page decides what the response
/// means.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum RedirectMode {
    /// Follows the chain, up to the limit of the client.
    #[default]
    Follow,
    /// Returns the redirect response, for the page to make opaque.
    Manual,
    /// Fails the request instead of following it.
    Error,
}

impl RedirectMode {
    /// Reads the `redirect` member of a `RequestInit`.
    ///
    /// The script side refuses any other value, so an unknown one here can only
    /// come from a host: it reads as the default.
    pub(super) fn parse(value: &str) -> Self {
        match value {
            "manual" => Self::Manual,
            "error" => Self::Error,
            _ => Self::Follow,
        }
    }
}

/// What a page asks the client to do with the HTTP cache of its request.
///
/// The values are the six names of `RequestInit.cache`. The transport decides
/// what each one means; a host that keeps no cache reads them as the default.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum RequestCache {
    /// The usual lookup, `default`.
    #[default]
    Default,
    /// Fetches from the network and stores nothing, `no-store`.
    NoStore,
    /// Fetches from the network and replaces the stored entry, `reload`.
    Reload,
    /// Validates the stored entry with the origin, `no-cache`.
    NoCache,
    /// Uses the stored entry without checking its freshness, `force-cache`.
    ForceCache,
    /// Uses only a stored entry, `only-if-cached`.
    OnlyIfCached,
}

impl RequestCache {
    /// Reads the `cache` member of a `RequestInit`.
    ///
    /// The script side refuses any other value, so an unknown one here can only
    /// come from a host: it reads as the default.
    pub(super) fn parse(value: &str) -> Self {
        match value {
            "no-store" => Self::NoStore,
            "reload" => Self::Reload,
            "no-cache" => Self::NoCache,
            "force-cache" => Self::ForceCache,
            "only-if-cached" => Self::OnlyIfCached,
            _ => Self::Default,
        }
    }
}

/// What a page asks the client to send as credentials with its request.
///
/// The three values of `RequestInit.credentials`. They decide whether the
/// cookie jar is read and written, and whether the cache key carries them.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum CredentialsMode {
    /// Sends no cookie, `omit`.
    Omit,
    /// Sends a cookie to the same origin only, `same-origin`.
    #[default]
    SameOrigin,
    /// Sends a cookie to every origin, `include`.
    Include,
}

impl CredentialsMode {
    /// Reads the `credentials` member of a `RequestInit`.
    ///
    /// The script side refuses any other value, so an unknown one here can only
    /// come from a host: it reads as the default.
    pub(super) fn parse(value: &str) -> Self {
        match value {
            "omit" => Self::Omit,
            "include" => Self::Include,
            _ => Self::SameOrigin,
        }
    }
}

/// What a page lets the client do when the answer comes from another origin.
///
/// The values of `RequestInit.mode` that the network surface acts on. The
/// page already applies the same-origin and no-cors rules to the response,
/// and the transport reads this to decide whether a cross-origin request
/// needs a CORS preflight.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum RequestMode {
    /// Only the origin of the page is allowed, `same-origin`.
    SameOrigin,
    /// Another origin is allowed through CORS, `cors`.
    #[default]
    Cors,
    /// Another origin is allowed without CORS, as an opaque response,
    /// `no-cors`.
    NoCors,
}

impl RequestMode {
    /// Reads the `mode` member of a `RequestInit`.
    ///
    /// The script side refuses any other value, so an unknown one here can
    /// only come from a host: it reads as the default.
    pub(super) fn parse(value: &str) -> Self {
        match value {
            "same-origin" => Self::SameOrigin,
            "no-cors" => Self::NoCors,
            _ => Self::Cors,
        }
    }
}

/// The storage access context of the document that makes a request.
///
/// The cookie jar uses it to pick the unpartitioned jar or the partitioned jar
/// of a third-party document.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct StorageAccess {
    /// Serialized origin of the top-level document.
    pub top_level_origin: String,
    /// Serialized origin of the document that makes the request.
    pub document_origin: String,
    /// Whether that document has storage access.
    pub has_access: bool,
}

/// One request a page makes, already resolved against its base URL.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Request {
    /// Method, uppercase, such as `GET`.
    pub method: String,
    /// Absolute URL, serialized.
    pub url: String,
    /// Header name and value pairs, in the order the page set them.
    pub headers: Vec<(String, String)>,
    /// Request body, empty for a body-less method.
    pub body: Vec<u8>,
    /// What to do with a redirect response.
    pub redirect: RedirectMode,
    /// URL of the document that made the request, or empty when there is none.
    pub referrer: String,
    /// URL of the document that made the request, or empty when unknown.
    pub page_url: String,
    /// The `referrerPolicy` of the request, such as
    /// `strict-origin-when-cross-origin`. An empty string means the default.
    pub referrer_policy: String,
    /// What to do with the HTTP cache.
    pub cache: RequestCache,
    /// What to send as credentials.
    pub credentials: CredentialsMode,
    /// What cross-origin behavior the request asks for.
    pub mode: RequestMode,
    /// The value of `Sec-Fetch-Dest`, such as `empty` or `image`. An empty
    /// string means `empty`.
    pub destination: String,
    /// The `Sec-Fetch-Site` value kept along a redirect chain followed in script.
    pub site_hint: String,
    /// Whether an upload listener forces a CORS preflight, as an
    /// asynchronous `XMLHttpRequest` with a body does.
    pub force_preflight: bool,
    /// Whether the host should report the response head and its body pieces
    /// as they arrive, as an asynchronous `XMLHttpRequest` asks.
    pub stream_progress: bool,
    /// The storage access context of the document that makes the request.
    pub storage_access: StorageAccess,
}

impl Request {
    /// Reports whether the transport must stop at the first redirect.
    ///
    /// A host reads this instead of naming [`RedirectMode`], so the mode can
    /// grow without a change in every host.
    #[must_use]
    pub fn stops_at_redirect(&self) -> bool {
        self.redirect != RedirectMode::Follow
    }
}

/// One response the host received.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Response {
    /// Status code, such as `200`.
    pub status: u16,
    /// Reason phrase, empty when the wire had none.
    pub status_text: String,
    /// Header name and value pairs, in wire order.
    pub headers: Vec<(String, String)>,
    /// Decoded response body.
    pub body: Vec<u8>,
    /// URL of the response: the last hop of a redirect chain.
    pub url: String,
    /// Whether at least one redirect was followed.
    pub redirected: bool,
    /// Every URL of the chain, in request order, ending with `url`.
    ///
    /// A response that followed no redirect has one entry, its own URL. A host
    /// that answers from a blob or a cache fills it with the one URL it knows.
    pub url_list: Vec<String>,
}

/// One piece of a response that arrived before the request finished.
///
/// A host that streams a response reports its pieces through
/// [`Network::take_parts`] before it reports the finished [`Response`].
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ResponsePart {
    /// The status line and the headers of the response.
    Head {
        /// Status code, such as `200`.
        status: u16,
        /// Reason phrase, empty when the wire had none.
        status_text: String,
        /// Header name and value pairs, in wire order.
        headers: Vec<(String, String)>,
        /// URL of the response: the last hop of a redirect chain.
        url: String,
        /// Whether the chain followed at least one redirect.
        redirected: bool,
        /// Every URL of the chain, in request order, ending with `url`.
        url_list: Vec<String>,
    },
    /// One piece of the response body.
    Chunk(Vec<u8>),
}

/// Why a request produced no response.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum NetError {
    /// The host gave the realm no network.
    Unavailable,
    /// The transport cannot open this URL scheme.
    UnsupportedUrl,
    /// The host refused the request before it was sent.
    Refused(String),
    /// The request failed after it was sent, or the response is malformed.
    Failed(String),
}

impl fmt::Display for NetError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Unavailable => formatter.write_str("the host gave no network"),
            Self::UnsupportedUrl => formatter.write_str("the URL scheme is not supported"),
            Self::Refused(reason) => write!(formatter, "the request was refused: {reason}"),
            Self::Failed(reason) => write!(formatter, "the request failed: {reason}"),
        }
    }
}

impl std::error::Error for NetError {}

/// What the page asked a `WebTransport` session to connect to.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct WebTransportRequest {
    /// The absolute session URL.
    pub url: String,
    /// Subprotocols the page offered.
    pub protocols: Vec<String>,
    /// The `Origin` header of the page.
    pub origin: String,
    /// SHA-256 digests of pinned server certificates.
    pub server_certificate_hashes: Vec<Vec<u8>>,
    /// Extra request headers, lowercased names, after the page filter.
    pub headers: Vec<(String, String)>,
    /// Anticipated concurrent incoming bidirectional streams.
    pub anticipated_bidi: Option<u32>,
    /// Anticipated concurrent incoming unidirectional streams.
    pub anticipated_uni: Option<u32>,
}

/// One command to a running WebTransport session.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum WebTransportCommand {
    /// Opens a bidirectional stream with the given page identifier.
    OpenBidi(u32),
    /// Opens a unidirectional stream with the given page identifier.
    OpenUni(u32),
    /// Writes bytes to a stream.
    Write {
        /// The page identifier of the stream.
        id: u32,
        /// The bytes to write.
        data: Vec<u8>,
    },
    /// Ends the send side of a stream.
    Finish(u32),
    /// Resets the send side of a stream.
    Reset {
        /// The page identifier of the stream.
        id: u32,
        /// The WebTransport error code.
        code: u32,
    },
    /// Stops the receive side of a stream.
    Stop {
        /// The page identifier of the stream.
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
        /// The close reason.
        reason: String,
    },
}

/// One event a WebTransport session reports to its page.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum WebTransportEvent {
    /// The session handshake succeeded.
    Ready {
        /// The HTTP/3 status code.
        status: u16,
        /// The negotiated subprotocol.
        protocol: String,
        /// The response headers.
        headers: Vec<(String, String)>,
        /// The largest datagram payload the page may send.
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
    /// The server refused the handshake with a non-2xx status.
    ConnectFailed {
        /// The HTTP/3 status code.
        status: u16,
        /// The response headers.
        headers: Vec<(String, String)>,
    },
    /// The connection failed before the handshake finished.
    ConnectError(String),
    /// The server opened a stream.
    Stream {
        /// The page identifier of the stream.
        id: u32,
        /// Whether the page can read it.
        readable: bool,
        /// Whether the page can write it.
        writable: bool,
    },
    /// Answers one request to open a local stream.
    StreamOpened {
        /// The page identifier of the stream.
        id: u32,
        /// Why the stream could not be opened, when it failed.
        error: Option<String>,
    },
    /// Data arrived on a stream.
    Data {
        /// The page identifier of the stream.
        id: u32,
        /// The bytes that arrived.
        data: Vec<u8>,
    },
    /// The peer ended the receive side of a stream.
    Finish {
        /// The page identifier of the stream.
        id: u32,
    },
    /// The peer reset a stream.
    Reset {
        /// The page identifier of the stream.
        id: u32,
        /// The WebTransport error code, when the reset carried one.
        error_code: Option<u32>,
    },
    /// The peer stopped the send side of a stream.
    StopSending {
        /// The page identifier of the stream.
        id: u32,
        /// The WebTransport error code.
        error_code: u32,
    },
    /// One datagram arrived.
    Datagram(Vec<u8>),
    /// The server asked the session to drain.
    Draining,
    /// The session closed.
    Closed {
        /// The close code, when the close carried one.
        code: Option<u32>,
        /// The close reason.
        reason: String,
    },
    /// The connection failed or was lost.
    Error(String),
}

/// The transport a realm uses for page requests.
///
/// The host owns the sockets, the cache and the cookies. The realm owns the
/// promises. One implementation serves every realm of a thread.
pub trait Network: Send + Sync {
    /// Starts one request and returns its identifier.
    fn start(&self, request: Request) -> RequestId;

    /// Moves every response that arrived since the last call out of the queue.
    fn take_finished(&self, into: &mut Vec<(RequestId, Result<Response, NetError>)>);

    /// Moves the response pieces that arrived since the last call out of the
    /// queue.
    ///
    /// A host that streams a response reports its head and body pieces here
    /// before it reports the finished response. The default queues nothing,
    /// so a host that answers whole needs no change.
    fn take_parts(&self, _into: &mut Vec<(RequestId, ResponsePart)>) {}

    /// Stops one request. A response that arrives later is dropped.
    fn cancel(&self, id: RequestId);

    /// Opens a WebSocket, sends one text message and returns the reply.
    ///
    /// A host that does not speak WebSocket keeps the default and returns
    /// `None`.
    fn websocket_echo(&self, _url: &str, _message: &str) -> Option<String> {
        None
    }

    /// Sends one request and waits for its response on the calling thread.
    ///
    /// A page that opens `XMLHttpRequest` with `async` false blocks until the
    /// answer arrives, so this is the one path that lets V8 wait on a socket.
    /// A host that cannot send that way keeps the default, and the script then
    /// throws `NetworkError` instead of hanging.
    fn send_blocking(&self, _request: Request) -> Result<Response, NetError> {
        Err(NetError::Unavailable)
    }

    /// Tells the transport that the user turned Global Privacy Control on or
    /// off.
    ///
    /// A host that sends network requests adds `Sec-GPC: 1` to each request
    /// it builds while the value is on. A host that keeps no such signal
    /// ignores the call.
    fn set_global_privacy_control(&self, _enabled: bool) {}

    /// Returns the cookie pot of this network, when it keeps one.
    ///
    /// `document.cookie` reads and writes through it. A network that keeps no
    /// pot returns `None`, and the page then reads an empty string.
    fn cookie_bridge(&self) -> Option<std::sync::Arc<dyn crate::CookieBridge>> {
        None
    }

    /// Tells the transport that the virtual time of the page moved by
    /// `millis` milliseconds.
    ///
    /// The test harness fires a delayed timer at once and advances the page
    /// clock by the delay, so a cache that ages an entry by its clock can
    /// follow. A host that keeps no such clock ignores the call.
    fn advance_time(&self, _millis: u64) {}

    /// Starts one WebTransport session and returns its identifier.
    ///
    /// A host without WebTransport returns an error, and the `ready` promise
    /// of the page rejects.
    fn webtransport_start(&self, _request: WebTransportRequest) -> Result<u64, NetError> {
        Err(NetError::UnsupportedUrl)
    }

    /// Sends one command to a WebTransport session.
    fn webtransport_command(
        &self,
        _id: u64,
        _command: WebTransportCommand,
    ) -> Result<(), NetError> {
        Err(NetError::Unavailable)
    }

    /// Moves every WebTransport event that arrived since the last call out of
    /// the queue.
    fn take_webtransport_events(&self, _into: &mut Vec<(u64, WebTransportEvent)>) {}
}

impl<T: Network + ?Sized> Network for Box<T> {
    fn start(&self, request: Request) -> RequestId {
        (**self).start(request)
    }

    fn take_finished(&self, into: &mut Vec<(RequestId, Result<Response, NetError>)>) {
        (**self).take_finished(into);
    }

    fn take_parts(&self, into: &mut Vec<(RequestId, ResponsePart)>) {
        (**self).take_parts(into);
    }

    fn cancel(&self, id: RequestId) {
        (**self).cancel(id);
    }

    fn websocket_echo(&self, url: &str, message: &str) -> Option<String> {
        (**self).websocket_echo(url, message)
    }

    fn send_blocking(&self, request: Request) -> Result<Response, NetError> {
        (**self).send_blocking(request)
    }

    fn cookie_bridge(&self) -> Option<Arc<dyn crate::CookieBridge>> {
        (**self).cookie_bridge()
    }

    fn advance_time(&self, millis: u64) {
        (**self).advance_time(millis);
    }

    fn set_global_privacy_control(&self, enabled: bool) {
        (**self).set_global_privacy_control(enabled);
    }

    fn webtransport_start(&self, request: WebTransportRequest) -> Result<u64, NetError> {
        (**self).webtransport_start(request)
    }

    fn webtransport_command(&self, id: u64, command: WebTransportCommand) -> Result<(), NetError> {
        (**self).webtransport_command(id, command)
    }

    fn take_webtransport_events(&self, into: &mut Vec<(u64, WebTransportEvent)>) {
        (**self).take_webtransport_events(into);
    }
}
