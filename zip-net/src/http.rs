//! The HTTP/1.1 client behind a page request.
//!
//! This module sends one request to one origin and reads one response. It owns
//! the cookie jar and the cache of one page, and no promise: it is the
//! transport under the network trait of `zip-js`, and the engine decides what a
//! page sees.
//!
//! # Supported subset
//!
//! - `http:` over a TCP connection, and `https:` over TLS with `rustls` and
//!   the Mozilla root store. A host may trust one more root certificate and
//!   map a host suffix to a fixed loopback address.
//! - One response per connection: every request asks for `Connection:
//!   keep-alive`, closes its own socket after the response and reads the body
//!   to end of file when no length is given. There is no connection pool yet.
//! - A `421` response is retried once on a new connection.
//! - Line endings: `\r\n` and a lone `\n` terminate a line, as RFC 9112
//!   allows. A bare `\r`, and a field line that folds, is an error. A line
//!   that ends at the end of file, without its terminator, is an error.
//! - The field section ends at a blank line or at the end of the connection,
//!   so a server that closes after its last field line sends a complete
//!   response, as `fetch/h1-parsing/resources/status-code.py` does.
//! - Status codes 0 to 999 with up to three digits, as the Fetch standard
//!   accepts them. An interim `1xx` response is skipped; `101` is a final
//!   response with no body.
//! - Body framing: `Content-Length` (duplicate values must agree), chunked
//!   transfer coding, no body for `HEAD`, `101`, `204` and `304`, and end of
//!   file otherwise. No transfer coding other than `chunked` is supported.
//! - Content coding: `gzip`, `deflate`, `br` and `zstd` are decoded. The
//!   client sends `Accept-Encoding: gzip, deflate, br, zstd` when the page did
//!   not set the field and the request carries no `Range`, and it sends
//!   `Accept-Encoding: identity` for a `Range` request. A body that does not
//!   decode fails the body of the response, not its head.
//! - Redirects: followed up to the client limit, or stopped at the first hop
//!   when the page asks for `manual` or `error` and decides itself.
//! - HSTS: a verified `https:` response may set a bounded in-memory host entry
//!   with `Strict-Transport-Security`; later `http:` requests to it are
//!   rewritten to `https:` before the cache and at every redirect hop. A
//!   cross-site child-frame navigation is not upgraded.
//! - HTTPS upgrades: a main-frame `GET` or `HEAD` `http:` navigation is
//!   rewritten to `https:` on the same port before the cache and at every
//!   redirect hop; a transport failure of the secure request retries the
//!   original `http:` URL once for that hop.
//!
//! The parser follows the WPT `fetch/h1-parsing/` and `fetch/content-length/`
//! cases. `docs/conformance/README.md` records what runs.

mod content;
mod metadata;
mod request;
mod response;

mod client;
mod cors;
mod cors_check;
mod exchange;
mod https_upgrade;
mod mixed_redirect;
mod orb;
mod preflight;
mod redirect;
mod referrer;
mod reply;
mod send;
mod transport;

pub use referrer::referrer_for;
pub(crate) use transport::{io_error, is_field_value, is_token, trim_ows};

use cors::*;
use cors_check::*;
use https_upgrade::*;
use mixed_redirect::*;
use preflight::*;
use redirect::*;
use referrer::*;
use reply::*;
use transport::*;

use crate::cache::{CacheLookup, HttpCache};
use crate::cancel::CancelToken;
use crate::cookie::{CookieJar, StorageAccessContext, StorageAccessPolicy};
use crate::data::{DataUrl, DataUrlError};
use crate::hsts::HstsStore;
use rustls::pki_types::{CertificateDer, ServerName};
use rustls::{ClientConfig, ClientConnection, RootCertStore, StreamOwned};
use std::fmt;
use std::io::{BufReader, Read, Write};
use std::net::{IpAddr, SocketAddr, TcpStream, ToSocketAddrs};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use whatwg_url_parser::{Url, UrlError};

pub use cors_check::same_site_hosts;
pub use metadata::FetchMetadata;
pub use request::{CacheMode, CredentialsRequestMode, HttpRequest, RequestMode};
pub use response::HttpResponse;

/// Why a request produced no response.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum HttpError {
    /// The URL does not parse.
    Url(UrlError),
    /// The URL scheme is not `http` or `https`.
    UnsupportedScheme,
    /// The TLS connection failed or its certificate was rejected.
    Tls(String),
    /// A request cannot be written as HTTP.
    InvalidRequest(&'static str),
    /// The bytes on the connection are not one HTTP/1.1 response.
    InvalidResponse(&'static str),
    /// The connection failed, or it closed in the middle of a response.
    Io(String),
    /// The redirect chain is longer than the client allows.
    TooManyRedirects,
    /// The response body is larger than the client allows.
    BodyTooLarge,
    /// A `data:` URL that does not decode.
    DataUrl(DataUrlError),
    /// The response body does not decode with its `Content-Encoding`.
    ContentCoding,
    /// The CORS protocol refused the request or its response.
    Cors,
    /// The `Cross-Origin-Resource-Policy` field refused the response.
    Corp,
    /// Opaque response blocking refused a cross-origin `no-cors` response.
    OpaqueBlocked,
    /// A secure context refused a redirect to an insecure URL.
    MixedContent,
    /// The caller cancelled the request while it was in flight.
    Cancelled,
}

impl fmt::Display for HttpError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Url(error) => write!(formatter, "invalid URL: {error:?}"),
            Self::UnsupportedScheme => formatter.write_str("only http: and https: are supported"),
            Self::Tls(reason) => write!(formatter, "TLS failed: {reason}"),
            Self::InvalidRequest(reason) => write!(formatter, "invalid request: {reason}"),
            Self::InvalidResponse(reason) => write!(formatter, "invalid response: {reason}"),
            Self::Io(reason) => write!(formatter, "connection failed: {reason}"),
            Self::TooManyRedirects => formatter.write_str("too many redirects"),
            Self::BodyTooLarge => formatter.write_str("the response body is too large"),
            Self::DataUrl(error) => write!(formatter, "invalid data URL: {error}"),
            Self::ContentCoding => {
                formatter.write_str("the body does not decode with its Content-Encoding")
            }
            Self::Cors => formatter.write_str("the CORS protocol refused the request"),
            Self::Corp => {
                formatter.write_str("the Cross-Origin-Resource-Policy refused the response")
            }
            Self::OpaqueBlocked => {
                formatter.write_str("opaque response blocking refused the response")
            }
            Self::MixedContent => {
                formatter.write_str("the mixed content rules refused the redirect")
            }
            Self::Cancelled => formatter.write_str("the request was cancelled"),
        }
    }
}

impl std::error::Error for HttpError {}

impl From<UrlError> for HttpError {
    fn from(error: UrlError) -> Self {
        Self::Url(error)
    }
}

impl From<DataUrlError> for HttpError {
    fn from(error: DataUrlError) -> Self {
        Self::DataUrl(error)
    }
}

/// What the client does with a response that redirects.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum RedirectPolicy {
    /// Follows the chain, up to the limit of the client.
    #[default]
    Follow,
    /// Returns the first hop as it came, so the page decides what it means.
    Stop,
}

/// One response, with the URL that produced it.
///
/// The URL differs from the request URL when a redirect was followed, and the
/// page reports both through `Response.url` and `Response.redirected`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Fetched {
    /// The response the page sees.
    pub response: HttpResponse,
    /// The URL of the response: the last hop of the chain.
    pub url: Url,
    /// Whether at least one redirect was followed.
    pub redirected: bool,
    /// Every URL of the chain, in request order, ending with `url`.
    pub url_list: Vec<String>,
}

impl Fetched {
    /// Wraps a response that was not redirected.
    fn new(response: HttpResponse, url: Url) -> Self {
        Self {
            url_list: vec![url.as_str().to_owned()],
            response,
            url,
            redirected: false,
        }
    }
}

/// One piece of a response as its body arrives.
///
/// A client reports the head and the body pieces through
/// [`Client::send_referring_progress`]; a reader of a page request can show the
/// response before its body is complete. A response that comes from the cache,
/// from a `data:` URL or from a request that stops at a redirect reports no
/// piece.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ResponseProgress {
    /// The status line and the headers of the response.
    Head {
        /// Status code, from 0 to 999.
        status: u16,
        /// Reason phrase, empty when the status line had none.
        status_text: String,
        /// Field lines visible to the page, in wire order.
        headers: Vec<(String, String)>,
        /// The URL that answered the request.
        url: String,
        /// Whether the chain followed at least one redirect.
        redirected: bool,
        /// Every URL of the chain, in request order, ending with `url`.
        url_list: Vec<String>,
    },
    /// One piece of the decoded body, as the connection delivered it.
    Chunk(Vec<u8>),
}

/// The redirect chain of a response whose pieces are reported.
#[derive(Clone, Copy)]
struct ResponseChain<'a> {
    /// Whether the chain followed at least one redirect.
    redirected: bool,
    /// Every URL of the chain, in request order.
    urls: &'a [String],
}

/// What the observer of one response head decides.
enum ObserveHead {
    /// Do not report the head or the body pieces.
    Skip,
    /// Report the head with the headers visible to the page.
    Emit { headers: Vec<(String, String)> },
}

/// An HTTP/1.1 client for page requests.
///
/// One client serves one page. It keeps the cookies that page received and the
/// responses its cache may reuse, so both outlive a call to [`Client::send`].
/// It opens one connection per request and holds none between calls.
///
/// The jar and the cache sit behind a lock so the engine can read the cookies
/// of a page from the thread that runs its scripts, while the worker thread
/// sends them. A [`RefCell`] would refuse the second thread.
#[derive(Clone, Debug)]
pub struct Client {
    timeout: Duration,
    max_redirects: usize,
    max_body_bytes: usize,
    cookies: Arc<Mutex<CookieJar>>,
    storage_access: Arc<Mutex<StorageAccessPolicy>>,
    hsts: Arc<Mutex<HstsStore>>,
    cache: Arc<Mutex<HttpCache>>,
    preflight: Arc<Mutex<PreflightCache>>,
    tls: Option<Arc<ClientConfig>>,
    hosts: Vec<HostMapping>,
}

/// One host and its subdomains that resolve to a fixed IP address.
#[derive(Clone, Debug, PartialEq, Eq)]
struct HostMapping {
    suffix: String,
    address: IpAddr,
}

impl Default for Client {
    fn default() -> Self {
        Self::new()
    }
}

impl Client {
    /// Returns the TLS configuration of the client, when it has one.
    pub(crate) fn tls_configuration(&self) -> Option<Arc<ClientConfig>> {
        self.tls.clone()
    }

    /// Returns the loopback address of one mapped host, when the client
    /// overrides its resolution.
    pub(crate) fn mapped_address(&self, host: &str, port: u16) -> Option<SocketAddr> {
        let lowered = host.trim_matches(['[', ']']).to_ascii_lowercase();
        self.hosts
            .iter()
            .find(|mapping| {
                lowered == mapping.suffix
                    || (lowered.len() > mapping.suffix.len()
                        && lowered.ends_with(&mapping.suffix)
                        && lowered.as_bytes()[lowered.len() - mapping.suffix.len() - 1] == b'.')
            })
            .map(|mapping| SocketAddr::new(mapping.address, port))
    }
}
