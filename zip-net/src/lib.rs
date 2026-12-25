//! URL handling, HTML encoding detection and the HTTP/1.1 client.
//!
//! This crate provides the URL parser of the `whatwg-url-parser` brick, the
//! HTTP/1.1 client that carries a page request, data URL decoding (percent or
//! base64) and byte-to-text decoding for HTML. A client holds a cookie jar and
//! a response cache, and reaches `https:` through `rustls`. Connection pools
//! arrive with milestone M4.
//!
//! # Supported encoding subset
//!
//! UTF-8 and Windows-1252 are supported. Detection reads a UTF-8 byte order
//! mark, an optional transport charset hint and `charset` attributes in the
//! first 1024 bytes. Without a declaration the fallback is Windows-1252. Other
//! encodings are not decoded yet.
//!
//! # Supported HTTP subset
//!
//! `http:` over one TCP connection per request and `https:` over TLS, a
//! response with a status line, field lines, `Content-Length`, chunked or
//! close-delimited bodies, and redirects, a cookie jar and a response cache.
//! Connection reuse is not implemented. See [`http`] for the exact rules.

#![forbid(unsafe_code)]

mod cache;
mod cancel;
mod cookie;
mod data;
mod encoding;
mod hsts;
mod http;
pub mod ice;
mod mime;
mod mixed;
mod webtransport;

pub use cancel::CancelToken;
pub use cookie::StorageAccessContext;
pub use data::{DataUrl, DataUrlError};
pub use encoding::{DecodeError, DecodedHtml, TextEncoding, decode_html, decode_html_with_charset};
pub use http::{
    CacheMode, Client, CredentialsRequestMode, FetchMetadata, Fetched, HttpError, HttpRequest,
    HttpResponse, RedirectPolicy, RequestMode, ResponseProgress, referrer_for, same_site_hosts,
};
pub use mime::extract_mime_type;
pub use mixed::{
    MixedContentAction, is_optionally_blockable, is_potentially_trustworthy_url,
    mixed_content_action,
};
pub use webtransport::{
    WebTransportCommand, WebTransportError, WebTransportEvent, WebTransportOptions,
    WebTransportSession,
};
pub use whatwg_url_parser::{Url, UrlError};
