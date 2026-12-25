/// Reads a `Set-Cookie` field as the text of the cookie jar.
///
/// The field is a byte string of one code point per byte, and the jar stores
/// text that `document.cookie` reads as a string: the bytes are decoded as
/// UTF-8, so a UTF-8 value survives (`cookies/encoding/charset.html`) and a
/// byte that is not UTF-8 becomes U+FFFD.
pub(super) fn cookie_text(value: &str) -> String {
    let bytes: Vec<u8> = value
        .chars()
        .filter_map(|character| u8::try_from(character as u32).ok())
        .collect();
    String::from_utf8_lossy(&bytes).into_owned()
}

/// The preflight answers of the page, with the time they have left.
///
/// One entry answers one origin, one URL, one method and one set of header
/// names until its `Access-Control-Max-Age` runs out, so a second request of
/// the same shape skips its `OPTIONS` probe.
#[derive(Debug, Default)]
pub(super) struct PreflightCache {
    entries: Vec<PreflightEntry>,
}

/// One cached preflight answer.
#[derive(Debug)]
pub(super) struct PreflightEntry {
    origin: String,
    url: String,
    method: String,
    headers: Vec<String>,
    include_credentials: bool,
    remaining_ms: u64,
}

impl PreflightCache {
    /// Creates an empty cache.
    pub(super) fn new() -> Self {
        Self::default()
    }

    /// Ages every entry by `millis` milliseconds and drops the expired ones.
    pub(super) fn advance_time(&mut self, millis: u64) {
        for entry in &mut self.entries {
            entry.remaining_ms = entry.remaining_ms.saturating_sub(millis);
        }
        self.entries.retain(|entry| entry.remaining_ms > 0);
    }

    /// Reports whether a fresh entry covers the request.
    pub(super) fn contains(
        &mut self,
        origin: &str,
        url: &str,
        method: &str,
        headers: &[String],
        include_credentials: bool,
    ) -> bool {
        self.advance_time(0);
        self.entries.iter().any(|entry| {
            entry.origin == origin
                && entry.url == url
                && entry.method == method
                && entry.headers == headers
                && entry.include_credentials == include_credentials
        })
    }

    /// Stores one answer for `max_age_seconds` seconds.
    pub(super) fn store(
        &mut self,
        origin: &str,
        url: &str,
        method: &str,
        headers: &[String],
        include_credentials: bool,
        max_age_seconds: u32,
    ) {
        self.entries.retain(|entry| {
            !(entry.origin == origin
                && entry.url == url
                && entry.method == method
                && entry.headers == headers
                && entry.include_credentials == include_credentials)
        });
        self.entries.push(PreflightEntry {
            origin: origin.to_owned(),
            url: url.to_owned(),
            method: method.to_owned(),
            headers: headers.to_vec(),
            include_credentials,
            remaining_ms: u64::from(max_age_seconds).saturating_mul(1000),
        });
    }

    /// Drops every answer for one origin and URL after a network error.
    pub(super) fn clear(&mut self, origin: &str, url: &str) {
        self.entries
            .retain(|entry| !(entry.origin == origin && entry.url == url));
    }
}
