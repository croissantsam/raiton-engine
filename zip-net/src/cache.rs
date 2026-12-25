//! The HTTP cache of page requests.
//!
//! The cache answers the two questions a request has: does a stored response
//! serve it, and if not, can the stored response validate it with a conditional
//! request. The rules follow RFC 9111 for the parts an engine needs first:
//! `Cache-Control: max-age`, `s-maxage`, `no-store`, `no-cache`, `must-revalidate`,
//! `Age`, `Expires`, `ETag`, `Last-Modified` and a `304 Not Modified` answer.
//!
//! The HTTP client of [`crate::http`] owns the call sites: [`HttpCache::lookup`]
//! before a request, [`HttpCache::conditional`] when the stored response is
//! stale, and [`HttpCache::store`] or [`HttpCache::validated`] after the
//! response head. [`HttpCache::invalidated_by`] runs after an unsafe method.
//!
//! # Supported subset
//!
//! One cache per page, keyed by URL for `GET` and the two hundred responses it
//! keeps. A stored entry carries the names of its `Vary` field and the request
//! values they named, so a request with another variant misses. A response that
//! names a `No-Vary-Search` field makes two URLs one resource: the cache ignores
//! the query parameters that field names, and their order when it asks for it.
//! `private` is honoured as if it were a page-private cache, which it is. A
//! response with an `Expires` field keeps the freshness lifetime that field and
//! `Date` give, and a response with only `Last-Modified` gets the heuristic
//! lifetime of a tenth of its age. A `206 Partial Content` response is not
//! stored yet, and a `Content-Location` of an unsafe method is.

use crate::http::{CredentialsRequestMode, HttpRequest, HttpResponse};
use std::time::{SystemTime, UNIX_EPOCH};

/// The number of responses the cache keeps before it drops the oldest.
const MAX_ENTRIES: usize = 200;

/// The status codes a cache may store without explicit freshness information.
const DEFAULT_CACHEABLE: [u16; 12] = [200, 203, 204, 206, 300, 301, 308, 404, 405, 410, 414, 501];

mod entry;
mod headers;
mod no_vary;
mod range;

pub use entry::CacheLookup;
use entry::*;
use headers::*;
use no_vary::*;
use range::*;

/// The stored responses of one page.
#[derive(Clone, Debug, Default)]
pub struct HttpCache {
    /// Stored entries, in arrival order.
    entries: Vec<Entry>,
    /// The next arrival serial.
    serial: u64,
    /// How far the clock of the page moved ahead of the real time, in
    /// milliseconds. A test harness that fires a delayed timer at once moves it
    /// so a cached entry ages as the page sees the time pass.
    clock_offset_ms: u64,
}

impl HttpCache {
    /// Creates an empty cache.
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    /// Moves the clock of the cache forward by `millis` milliseconds.
    ///
    /// The freshness math reads the time as the real clock plus this offset, so
    /// a test that waits on a timer that a harness fires at once still sees a
    /// stored entry age by the delay it asked for.
    pub fn advance_time(&mut self, millis: u64) {
        self.clock_offset_ms = self.clock_offset_ms.saturating_add(millis);
    }

    /// Returns the time of the page in seconds since the Unix epoch.
    fn now_seconds(&self) -> u64 {
        now_seconds().saturating_add(self.clock_offset_ms / 1000)
    }

    /// Removes the stored response of one URL.
    pub fn invalidate(&mut self, url: &str) {
        let url = without_fragment(url);
        self.entries.retain(|entry| entry.url != url);
    }

    /// Answers whether a stored response can serve `request`.
    ///
    /// Only `GET` takes part in the cache. A fresh entry answers `Fresh`; an
    /// entry that needs a check answers `Stale`; anything else is a `Miss`.
    /// The request directives `no-cache`, `max-age`, `min-fresh` and `max-stale`
    /// take part, as RFC 9111 §5.2.1 defines them.
    pub fn lookup(&mut self, request: &HttpRequest) -> CacheLookup {
        if !request.method().eq_ignore_ascii_case("GET") {
            return CacheLookup::Miss;
        }
        let url = without_fragment(request.url().as_str());
        let Some(index) = self
            .entries
            .iter()
            .enumerate()
            .filter(|(_, entry)| entry.serves_url(&url) && entry.matches(request))
            .max_by_key(|(_, entry)| entry.serial)
            .map(|(index, _)| index)
        else {
            return CacheLookup::Miss;
        };
        let Some(lifetime) = self.entries[index].lifetime else {
            return CacheLookup::Stale;
        };
        let directives = directives_of(request.headers());
        if self.entries[index].no_cache
            || directives.iter().any(|directive| directive == "no-cache")
        {
            return CacheLookup::Stale;
        }
        let age = self.entries[index].current_age(self.now_seconds());
        if let Some(max_age) = directive_seconds(&directives, "max-age") {
            // `max-age=0` asks for a fresh copy even when the entry just
            // arrived, as every browser reads it.
            if age >= max_age {
                return CacheLookup::Stale;
            }
        }
        if let Some(min_fresh) = directive_seconds(&directives, "min-fresh") {
            if lifetime.saturating_sub(age) < min_fresh {
                return CacheLookup::Stale;
            }
        }
        let fresh = age < lifetime
            // A stale entry still serves a request that allows the staleness.
            || max_stale(&directives).is_some_and(|allowed| {
                allowed.is_none_or(|allowed| age - lifetime <= allowed)
            });
        match self.entries[index].served(request) {
            Some(response) if fresh => CacheLookup::Fresh(Box::new(response)),
            Some(response) => {
                let entry = &self.entries[index];
                let in_window = !entry.no_cache
                    && !entry.must_revalidate
                    && entry
                        .stale_while_revalidate
                        .is_some_and(|window| age.saturating_sub(lifetime) <= window);
                if in_window {
                    CacheLookup::StaleWhileRevalidate(Box::new(response))
                } else {
                    // The entry holds the bytes, but its clock ran out: the
                    // request must validate it.
                    CacheLookup::Stale
                }
            }
            // The requested range is outside what the entry holds.
            None => CacheLookup::Miss,
        }
    }

    /// Returns the stored response that matches `request`, without looking
    /// at its freshness. `force-cache` and `only-if-cached` use a stale entry
    /// as it is; `None` means no entry matches the request.
    #[must_use]
    pub fn stored(&mut self, request: &HttpRequest) -> Option<HttpResponse> {
        if !request.method().eq_ignore_ascii_case("GET") {
            return None;
        }
        let url = without_fragment(request.url().as_str());
        let index = self
            .entries
            .iter()
            .enumerate()
            .filter(|(_, entry)| entry.serves_url(&url) && entry.matches(request))
            .max_by_key(|(_, entry)| entry.serial)
            .map(|(index, _)| index)?;
        self.entries[index].served(request)
    }

    /// Returns the `Range` field that completes a partial entry.
    ///
    /// A stored `206` that starts at the first byte of its representation and
    /// does not reach the end leaves a request without a `Range` field the
    /// missing tail. `None` means the cache has nothing to complete.
    #[must_use]
    pub fn completion_range(&self, request: &HttpRequest) -> Option<String> {
        if !request.method().eq_ignore_ascii_case("GET") || request.header("range").is_some() {
            return None;
        }
        let url = without_fragment(request.url().as_str());
        let entry = self
            .entries
            .iter()
            .filter(|entry| entry.serves_url(&url) && entry.matches(request))
            .max_by_key(|entry| entry.serial)?;
        let range = entry.range?;
        let next = range.start + entry.body.len() as u64;
        match range.total {
            Some(total) if range.start == 0 && next < total => Some(format!("bytes={next}-")),
            _ => None,
        }
    }

    /// Builds the conditional request that validates a stale entry.
    ///
    /// The request gets `If-None-Match` from `ETag` and `If-Modified-Since`
    /// from `Last-Modified`. A request without a stored entry is returned
    /// unchanged, so a caller can pass every request through this method.
    #[must_use]
    pub fn conditional(&self, request: &HttpRequest) -> HttpRequest {
        if !request.method().eq_ignore_ascii_case("GET") {
            return request.clone();
        }
        let url = without_fragment(request.url().as_str());
        let Some(entry) = self
            .entries
            .iter()
            .filter(|entry| entry.serves_url(&url) && entry.matches(request))
            .max_by_key(|entry| entry.serial)
        else {
            return request.clone();
        };
        let mut conditional = request.clone();
        if let Some(etag) = &entry.etag {
            conditional = conditional.with_header("If-None-Match", etag);
        }
        if let Some(modified) = &entry.last_modified {
            conditional = conditional.with_header("If-Modified-Since", modified);
        }
        conditional
    }

    /// Stores a response for the request that produced it.
    ///
    /// Only a `GET` with a storable response is stored. A `no-store` response
    /// removes the stored form of its URL instead. The entry keeps the request
    /// values of its `Vary` fields, so another variant never serves it.
    pub fn store(&mut self, request: &HttpRequest, response: &HttpResponse) {
        if !request.method().eq_ignore_ascii_case("GET")
            || response.status == 304
            || !storable(&response.headers, response.status)
            || (response.status == 206 && response.header("content-range").is_none())
        {
            return;
        }
        self.insert(request, response, without_fragment(request.url().as_str()));
    }

    /// Invalidates what an unsafe method changed, and stores its answer.
    ///
    /// RFC 9111 §4.4: a non-error response to an unsafe method invalidates the
    /// target URL, its `Location` and its `Content-Location`. A stored
    /// `Content-Location` makes the answer itself the new stored response.
    pub fn invalidated_by(&mut self, request: &HttpRequest, response: &HttpResponse) {
        let method = request.method();
        if method.eq_ignore_ascii_case("GET") || method.eq_ignore_ascii_case("HEAD") {
            return;
        }
        if response.status >= 400 {
            return;
        }
        self.invalidate(request.url().as_str());
        for name in ["location", "content-location"] {
            if let Some(value) = response.header(name) {
                if let Ok(url) = request.url().join(value) {
                    self.invalidate(url.as_str());
                }
            }
        }
        if let Some(value) = response.header("content-location") {
            if let Ok(url) = request.url().join(value) {
                if storable(&response.headers, response.status) {
                    self.insert(request, response, without_fragment(url.as_str()));
                }
            }
        }
    }

    /// Adds one entry, replacing the entry of the same URL and variant.
    fn insert(&mut self, request: &HttpRequest, response: &HttpResponse, url: String) {
        let now = self.now_seconds();
        let directives = directives_of(&response.headers);
        let vary = vary_names(&response.headers);
        let vary_values: Vec<Option<String>> = vary
            .iter()
            .map(|name| request.header(name).map(|value| value.trim().to_owned()))
            .collect();
        let entry = Entry {
            url,
            status: response.status,
            range: response
                .header("content-range")
                .and_then(parse_content_range),
            request_range: request.header("range").map(|value| value.trim().to_owned()),
            status_text: response.status_text.clone(),
            headers: response.headers.clone(),
            body: response.body.clone(),
            etag: response.header("etag").map(str::to_owned),
            last_modified: response.header("last-modified").map(str::to_owned),
            lifetime: freshness_lifetime(&response.headers, response.status, now),
            age: header_seconds(response, "age").unwrap_or(0),
            stored_at: now,
            no_cache: directives.iter().any(|directive| directive == "no-cache"),
            must_revalidate: directives
                .iter()
                .any(|directive| directive == "must-revalidate"),
            stale_while_revalidate: directive_seconds(&directives, "stale-while-revalidate"),
            vary,
            vary_values,
            no_vary: response
                .header("no-vary-search")
                .and_then(parse_no_vary_search),
            credentials: request.credentials(),
            serial: self.serial,
        };
        self.serial = self.serial.saturating_add(1);
        // A response replaces the stored one of the same resource and variant,
        // and a `No-Vary-Search` field makes two URLs one resource. The
        // credentials mode is part of the variant.
        self.entries.retain(|stored| {
            stored.vary_values != entry.vary_values
                || stored.credentials != entry.credentials
                || !entry.serves_url(&stored.url)
        });
        self.entries.push(entry);
        if self.entries.len() > MAX_ENTRIES {
            self.evict_oldest();
        }
    }

    /// Completes a stale entry with a `304 Not Modified` answer.
    ///
    /// The stored field lines gain the ones the `304` repeated, its freshness
    /// starts again, and the caller gets the stored response to hand to the
    /// page. `None` means the cache had no entry for the request.
    pub fn validated(
        &mut self,
        request: &HttpRequest,
        response: &HttpResponse,
    ) -> Option<HttpResponse> {
        let url = without_fragment(request.url().as_str());
        let index = self
            .entries
            .iter()
            .enumerate()
            .filter(|(_, entry)| entry.serves_url(&url) && entry.matches(request))
            .max_by_key(|(_, entry)| entry.serial)
            .map(|(index, _)| index)?;
        let now = self.now_seconds();
        let entry = &mut self.entries[index];
        for (name, value) in &response.headers {
            if name.eq_ignore_ascii_case("content-length")
                || name.eq_ignore_ascii_case("transfer-encoding")
                || name.eq_ignore_ascii_case("content-encoding")
                || name.eq_ignore_ascii_case("content-range")
            {
                continue;
            }
            entry
                .headers
                .retain(|(field, _)| !field.eq_ignore_ascii_case(name));
            entry.headers.push((name.clone(), value.clone()));
        }
        entry.stored_at = now;
        entry.age = header_seconds(response, "age").unwrap_or(0);
        entry.etag = response
            .header("etag")
            .map(str::to_owned)
            .or_else(|| entry.etag.clone());
        entry.last_modified = response
            .header("last-modified")
            .map(str::to_owned)
            .or_else(|| entry.last_modified.clone());
        entry.lifetime = freshness_lifetime(&entry.headers, entry.status, now);
        let directives = directives_of(&entry.headers);
        entry.no_cache = directives.iter().any(|directive| directive == "no-cache");
        entry.must_revalidate = directives
            .iter()
            .any(|directive| directive == "must-revalidate");
        entry.stale_while_revalidate = directive_seconds(&directives, "stale-while-revalidate");
        Some(entry.response())
    }

    /// Drops the response that arrived first when the cache is full.
    fn evict_oldest(&mut self) {
        if let Some(index) = self
            .entries
            .iter()
            .enumerate()
            .min_by_key(|(_, entry)| entry.serial)
            .map(|(index, _)| index)
        {
            self.entries.remove(index);
        }
    }
}
