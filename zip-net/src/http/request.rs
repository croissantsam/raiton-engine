//! The wire form of one HTTP request.

use super::{FetchMetadata, HttpError, is_field_value, is_token};
use crate::cookie::StorageAccessContext;
use whatwg_url_parser::Url;

/// What a request asks about credentials in the HTTP cache.
///
/// The three values of `RequestInit.credentials`. The cache keeps one entry
/// per mode, so a request without credentials never reads or replaces the
/// stored response of a request that carries them.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum CredentialsRequestMode {
    /// Sends no credential, `omit`.
    Omit,
    /// Sends a credential to the same origin only, `same-origin`.
    #[default]
    SameOrigin,
    /// Sends a credential to every origin, `include`.
    Include,
}

/// What cross-origin behavior a request asks for.
///
/// The three values of `RequestInit.mode`. A `cors` request to another
/// origin answers to the CORS protocol: preflight, response check and header
/// filtering. A `no-cors` request crosses origins without those checks.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum RequestMode {
    /// Only the origin of the page is allowed, `same-origin`.
    SameOrigin,
    /// Another origin is allowed through CORS, `cors`.
    #[default]
    Cors,
    /// Another origin is allowed without CORS, `no-cors`.
    NoCors,
}

/// What the HTTP cache of the page may do for one request.
///
/// The six values of `RequestInit.cache`, as the Fetch standard maps them.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum CacheMode {
    /// The usual lookup, `default`.
    #[default]
    Default,
    /// Never reads or writes the cache, `no-store`.
    NoStore,
    /// Skips the lookup and replaces the stored response, `reload`.
    Reload,
    /// Always validates a stored response, `no-cache`.
    NoCache,
    /// Uses a stored response without validation, `force-cache`.
    ForceCache,
    /// Answers only from the cache, `only-if-cached`.
    OnlyIfCached,
}

/// One HTTP request, resolved against its base URL.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct HttpRequest {
    method: String,
    url: Url,
    headers: Vec<(String, String)>,
    body: Vec<u8>,
    credentials: CredentialsRequestMode,
    mode: RequestMode,
    cache: CacheMode,
    force_preflight: bool,
    metadata: Option<FetchMetadata>,
    destination: String,
    storage_access: Option<StorageAccessContext>,
}

impl HttpRequest {
    /// Builds a request for `url` with `method`.
    ///
    /// # Errors
    ///
    /// Returns [`HttpError::Url`] when `url` does not parse, and
    /// [`HttpError::InvalidRequest`] when `method` is empty or is not an HTTP
    /// token.
    pub fn new(method: &str, url: &str) -> Result<Self, HttpError> {
        if method.is_empty() || !method.bytes().all(is_token) {
            return Err(HttpError::InvalidRequest("method is not a token"));
        }
        Ok(Self {
            method: method.to_owned(),
            url: Url::parse(url)?,
            headers: Vec::new(),
            body: Vec::new(),
            credentials: CredentialsRequestMode::default(),
            mode: RequestMode::default(),
            cache: CacheMode::default(),
            force_preflight: false,
            metadata: None,
            destination: String::new(),
            storage_access: None,
        })
    }

    /// Builds a `GET` request.
    ///
    /// # Errors
    ///
    /// Returns [`HttpError::Url`] when `url` does not parse.
    pub fn get(url: &str) -> Result<Self, HttpError> {
        Self::new("GET", url)
    }

    /// Builds a `POST` request with `body`.
    ///
    /// # Errors
    ///
    /// Returns [`HttpError::Url`] when `url` does not parse.
    pub fn post(url: &str, body: Vec<u8>) -> Result<Self, HttpError> {
        let mut request = Self::new("POST", url)?;
        request.body = body;
        Ok(request)
    }

    /// Returns the method.
    pub fn method(&self) -> &str {
        &self.method
    }

    /// Returns the URL.
    pub fn url(&self) -> &Url {
        &self.url
    }

    /// Returns the header pairs in the order the page set them.
    pub fn headers(&self) -> &[(String, String)] {
        &self.headers
    }

    /// Returns the first value of `name`, compared without case.
    pub fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .iter()
            .find(|(field, _)| field.eq_ignore_ascii_case(name))
            .map(|(_, value)| value.as_str())
    }

    /// Returns the body, empty for a body-less request.
    pub fn body(&self) -> &[u8] {
        &self.body
    }

    /// Adds one header pair. A repeated name is kept as a second pair.
    pub fn with_header(mut self, name: &str, value: &str) -> Self {
        self.headers.push((name.to_owned(), value.to_owned()));
        self
    }

    /// Sets the body.
    pub fn with_body(mut self, body: Vec<u8>) -> Self {
        self.body = body;
        self
    }

    /// Returns what the request asks about credentials.
    pub fn credentials(&self) -> CredentialsRequestMode {
        self.credentials
    }

    /// Sets what the request asks about credentials.
    pub fn with_credentials(mut self, mode: CredentialsRequestMode) -> Self {
        self.credentials = mode;
        self
    }

    /// Returns what cross-origin behavior the request asks for.
    pub fn mode(&self) -> RequestMode {
        self.mode
    }

    /// Sets what cross-origin behavior the request asks for.
    pub fn with_mode(mut self, mode: RequestMode) -> Self {
        self.mode = mode;
        self
    }

    /// Returns the `Sec-Fetch-Dest` value of the request.
    pub fn destination(&self) -> &str {
        &self.destination
    }

    /// Sets the `Sec-Fetch-Dest` value of the request.
    pub fn with_destination(mut self, destination: &str) -> Self {
        self.destination = destination.to_owned();
        self
    }

    /// Returns what the request asks of the HTTP cache.
    pub fn cache(&self) -> CacheMode {
        self.cache
    }

    /// Sets what the request asks of the HTTP cache.
    pub fn with_cache(mut self, cache: CacheMode) -> Self {
        self.cache = cache;
        self
    }

    /// Reports whether the request always needs a CORS preflight, as an
    /// asynchronous upload with listeners does.
    pub fn force_preflight(&self) -> bool {
        self.force_preflight
    }

    /// Sets whether the request always needs a CORS preflight.
    pub fn with_force_preflight(mut self, force: bool) -> Self {
        self.force_preflight = force;
        self
    }

    /// Returns the storage access context of the document that makes the
    /// request, when the host gave one.
    pub fn storage_access(&self) -> Option<&StorageAccessContext> {
        self.storage_access.as_ref()
    }

    /// Attaches the storage access context of the document that makes the
    /// request. It decides the cookie partition the request reads and writes.
    pub fn with_storage_access(mut self, context: StorageAccessContext) -> Self {
        self.storage_access = Some(context);
        self
    }

    /// Returns the `Sec-Fetch-*` metadata of the request, when it carries any.
    pub fn fetch_metadata(&self) -> Option<&FetchMetadata> {
        self.metadata.as_ref()
    }

    /// Attaches the `Sec-Fetch-*` metadata the request sends.
    pub fn with_fetch_metadata(mut self, metadata: FetchMetadata) -> Self {
        self.metadata = Some(metadata);
        self
    }

    /// Replaces the URL, as a redirect does.
    pub(crate) fn set_url(&mut self, url: Url) {
        self.url = url;
    }

    /// Updates the `Sec-Fetch-Site` value after a redirect to the new URL.
    pub(crate) fn redirect_metadata(&mut self) {
        let Self { metadata, url, .. } = self;
        if let Some(metadata) = metadata.as_mut() {
            metadata.redirect_to(url);
        }
    }

    /// Replaces the method.
    pub(crate) fn set_method(&mut self, method: &str) {
        self.method = method.to_owned();
    }

    /// Replaces the body.
    pub(crate) fn set_body(&mut self, body: Vec<u8>) {
        self.body = body;
    }

    /// Removes every pair named `name`, compared without case.
    pub(crate) fn remove_header(&mut self, name: &str) {
        self.headers
            .retain(|(field, _)| !field.eq_ignore_ascii_case(name));
    }

    /// Writes the request head and body as bytes for one connection.
    ///
    /// `Host`, `Connection: keep-alive` and `Accept-Encoding` are added when
    /// the page set no value for them, and `Content-Length` follows the body
    /// when there is no explicit length and no transfer coding. A request with
    /// a `Range` field asks for `Accept-Encoding: identity`. A request with
    /// `Sec-Fetch-*` metadata sends those fields instead of any pair the page
    /// set with the same prefix.
    ///
    /// # Errors
    ///
    /// Returns [`HttpError::InvalidRequest`] for a header name that is not a
    /// token, a value with a forbidden byte, or a URL with no host.
    pub(crate) fn serialize(&self) -> Result<Vec<u8>, HttpError> {
        let mut head: Vec<u8> = Vec::with_capacity(256);
        head.extend_from_slice(self.method.as_bytes());
        head.push(b' ');
        head.extend_from_slice(target(&self.url).as_bytes());
        head.extend_from_slice(b" HTTP/1.1\r\n");

        let has_host = self.header("host").is_some();
        let has_length = self.header("content-length").is_some();
        let has_coding = self.header("transfer-encoding").is_some();
        let has_connection = self.header("connection").is_some();
        let has_encoding = self.header("accept-encoding").is_some();
        let has_accept = self.header("accept").is_some();
        let has_accept_language = self.header("accept-language").is_some();

        // Repeated names go on the wire as one field with their values joined
        // by `, `, keeping the case of the first name the page wrote.
        let mut fields: Vec<(&str, Vec<u8>)> = Vec::new();
        for (name, value) in &self.headers {
            if name.is_empty() || !name.bytes().all(is_token) {
                return Err(HttpError::InvalidRequest("header name is not a token"));
            }
            if self.metadata.is_some()
                && name.len() >= 10
                && name[..10].eq_ignore_ascii_case("sec-fetch-")
            {
                continue;
            }
            // A value is a byte string: one code point below `0x100` is one
            // byte, so a page that set `\xe9` sends the byte `0xe9`, not its
            // UTF-8 encoding.
            let bytes = byte_string(value);
            if !bytes.iter().all(|byte| is_field_value(*byte)) {
                return Err(HttpError::InvalidRequest(
                    "header value has a forbidden byte",
                ));
            }
            if let Some((_, joined)) = fields
                .iter_mut()
                .find(|(existing, _)| existing.eq_ignore_ascii_case(name))
            {
                joined.extend_from_slice(b", ");
                joined.extend_from_slice(&bytes);
            } else {
                fields.push((name.as_str(), bytes));
            }
        }
        for (name, bytes) in fields {
            head.extend_from_slice(name.as_bytes());
            head.extend_from_slice(b": ");
            head.extend_from_slice(&bytes);
            head.extend_from_slice(b"\r\n");
        }
        if !has_host {
            head.extend_from_slice(b"Host: ");
            head.extend_from_slice(authority(&self.url)?.as_bytes());
            head.extend_from_slice(b"\r\n");
        }
        if !has_connection {
            head.extend_from_slice(b"Connection: keep-alive\r\n");
        }
        if !has_accept {
            head.extend_from_slice(b"Accept: */*\r\n");
        }
        if !has_accept_language {
            head.extend_from_slice(b"Accept-Language: en-US,en;q=0.9\r\n");
        }
        if !has_encoding {
            // A range request asks for the bytes as they are, so it tells the
            // server not to code the selected body, as the suite expects.
            if self.header("range").is_some() {
                head.extend_from_slice(b"Accept-Encoding: identity\r\n");
            } else {
                head.extend_from_slice(b"Accept-Encoding: gzip, deflate, br, zstd\r\n");
            }
        }
        if let Some(metadata) = self.metadata.as_ref() {
            // The Fetch Metadata standard sends these fields only to a
            // potentially trustworthy URL, such as `https:` or loopback.
            if crate::mixed::is_potentially_trustworthy_url(self.url.as_str()) {
                metadata.write(&mut head, self.mode, self.credentials);
            }
        }
        if !self.body.is_empty() && !has_length && !has_coding {
            head.extend_from_slice(b"Content-Length: ");
            head.extend_from_slice(self.body.len().to_string().as_bytes());
            head.extend_from_slice(b"\r\n");
        }
        head.extend_from_slice(b"\r\n");
        head.extend_from_slice(&self.body);
        Ok(head)
    }
}

/// Returns the bytes of one header value.
///
/// A code point below `0x100` is one byte, as the Fetch standard's byte string
/// says, so a page sends the bytes it set. A larger code point is text rather
/// than a byte string, such as a cookie value the jar built, and goes out as
/// its UTF-8 encoding.
fn byte_string(text: &str) -> Vec<u8> {
    let mut bytes = Vec::with_capacity(text.len());
    for character in text.chars() {
        let code = character as u32;
        if code <= 0xff {
            bytes.push(code as u8);
        } else {
            let mut buffer = [0u8; 4];
            bytes.extend_from_slice(character.encode_utf8(&mut buffer).as_bytes());
        }
    }
    bytes
}

/// Returns the request target: the path and the query.
fn target(url: &Url) -> String {
    let path = url.path();
    let mut target = if path.is_empty() {
        "/".to_owned()
    } else {
        path.to_owned()
    };
    if let Some(query) = url.query() {
        target.push('?');
        target.push_str(query);
    }
    target
}

/// Returns the `Host` value of a URL.
fn authority(url: &Url) -> Result<String, HttpError> {
    let host = url
        .host()
        .ok_or(HttpError::InvalidRequest("URL has no host"))?;
    let mut authority = if host.contains(':') && !host.starts_with('[') {
        format!("[{host}]")
    } else {
        host.to_owned()
    };
    if let Some(port) = url.port() {
        authority.push(':');
        authority.push_str(&port.to_string());
    }
    Ok(authority)
}
