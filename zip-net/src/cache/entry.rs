use super::*;

/// The bytes one stored response holds.
#[derive(Clone, Copy, Debug)]
pub(super) struct ByteRange {
    /// The first byte the body holds.
    pub(super) start: u64,
    /// The length of the representation, when the field named one.
    pub(super) total: Option<u64>,
}

/// The answer of [`HttpCache::lookup`] for one request.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum CacheLookup {
    /// The cache holds no response for this URL.
    Miss,
    /// The stored response is fresh and serves the request.
    Fresh(Box<HttpResponse>),
    /// The cache holds the response, but it must be validated first.
    Stale,
    /// The cache holds a stale response that is still inside its
    /// `stale-while-revalidate` window: serve it now and validate the entry.
    StaleWhileRevalidate(Box<HttpResponse>),
}

/// One stored response.
#[derive(Clone, Debug)]
pub(super) struct Entry {
    /// Absolute URL, serialized, without a fragment.
    pub(super) url: String,
    /// Status code of the stored response.
    pub(super) status: u16,
    /// Reason phrase of the stored response.
    pub(super) status_text: String,
    /// Field lines of the stored response.
    pub(super) headers: Vec<(String, String)>,
    /// Body of the stored response.
    pub(super) body: Vec<u8>,
    /// Validator of the response, when it had one.
    pub(super) etag: Option<String>,
    /// Modification date of the response, when it had one.
    pub(super) last_modified: Option<String>,
    /// Freshness lifetime in seconds, from the response fields.
    pub(super) lifetime: Option<u64>,
    /// Age the response already had when it arrived, in seconds.
    pub(super) age: u64,
    /// Time the response was stored, in seconds since the Unix epoch.
    pub(super) stored_at: u64,
    /// True when the response must be validated before every use.
    pub(super) no_cache: bool,
    /// True when the response forbids serving it stale.
    pub(super) must_revalidate: bool,
    /// Seconds the entry may serve stale while it revalidates, from
    /// `stale-while-revalidate`.
    pub(super) stale_while_revalidate: Option<u64>,
    /// The bytes this entry holds, when it is a `206` response.
    pub(super) range: Option<ByteRange>,
    /// The `Range` field of the request that produced a `206` response.
    pub(super) request_range: Option<String>,
    /// The field names of `Vary`, lowercase.
    pub(super) vary: Vec<String>,
    /// The request value of each `Vary` field at the time of the store.
    pub(super) vary_values: Vec<Option<String>>,
    /// The `No-Vary-Search` field of the response, when it had one.
    pub(super) no_vary: Option<NoVarySearch>,
    /// What the request that stored the entry asked about credentials.
    pub(super) credentials: CredentialsRequestMode,
    /// The order of arrival, so a full cache can drop the oldest entry.
    pub(super) serial: u64,
}

/// The `No-Vary-Search` field of a response.
///
/// The field tells a cache which parts of the query string do not make two URLs
/// two resources. A field the cache cannot read is no field at all, so the URLs
/// must match exactly.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(super) struct NoVarySearch {
    /// True when the order of the remaining parameters does not matter.
    pub(super) key_order: bool,
    /// Which parameters the cache ignores.
    pub(super) params: VaryingParams,
}

/// Which query parameters a `No-Vary-Search` field ignores.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(super) enum VaryingParams {
    /// Every parameter is ignored, except the ones the field keeps.
    All { except: Vec<String> },
    /// Only the named parameters are ignored.
    Only(Vec<String>),
}

impl NoVarySearch {
    /// Reports whether two URLs name the same resource under this field.
    pub(super) fn same_resource(&self, stored: &str, requested: &str) -> bool {
        let (stored_base, stored_query) = split_query(stored);
        let (requested_base, requested_query) = split_query(requested);
        if stored_base != requested_base {
            return false;
        }
        let mut left = self.kept(stored_query);
        let mut right = self.kept(requested_query);
        if self.key_order {
            left.sort();
            right.sort();
        }
        left == right
    }

    /// Returns the parameters of `query` that take part in the comparison.
    pub(super) fn kept(&self, query: &str) -> Vec<(String, String)> {
        let pairs: Vec<(String, String)> = query
            .split('&')
            .filter(|part| !part.is_empty())
            .map(|part| match part.split_once('=') {
                Some((name, value)) => (name.to_owned(), value.to_owned()),
                None => (part.to_owned(), String::new()),
            })
            .collect();
        match &self.params {
            VaryingParams::All { except } => pairs
                .into_iter()
                .filter(|(name, _)| except.iter().any(|kept| kept == name))
                .collect(),
            VaryingParams::Only(ignored) => pairs
                .into_iter()
                .filter(|(name, _)| !ignored.iter().any(|ignored| ignored == name))
                .collect(),
        }
    }
}

impl Entry {
    /// Returns the stored response in its wire shape.
    pub(super) fn response(&self) -> HttpResponse {
        HttpResponse {
            status: self.status,
            status_text: self.status_text.clone(),
            headers: self.headers.clone(),
            body: self.body.clone(),
        }
    }

    /// Returns the current age of the entry in seconds.
    pub(super) fn current_age(&self, now: u64) -> u64 {
        now.saturating_sub(self.stored_at).saturating_add(self.age)
    }

    /// Returns the response this entry gives `request`, or `None` when the
    /// requested byte range is not inside what the entry holds.
    pub(super) fn served(&self, request: &HttpRequest) -> Option<HttpResponse> {
        let requested = request.header("range").map(str::trim);
        match self.range {
            None => match requested {
                None => Some(self.response()),
                Some(value) => ranged_response(&self.headers, &self.body, 0, value, None),
            },
            Some(range) => {
                let value = requested?;
                if self.request_range.as_deref() == Some(value) {
                    return Some(self.response());
                }
                let total = range
                    .total
                    .map(|total| total.max(range.start + self.body.len() as u64));
                ranged_response(&self.headers, &self.body, range.start, value, total)
            }
        }
    }

    /// Reports whether the request named by `vary_values` selects this entry.
    ///
    /// The credentials mode takes part too, so an anonymous request never reads
    /// the entry stored for one that carries credentials. A cached response
    /// keeps its `Age`, so the store was done with the same credentials as the
    /// lookup, which already decides whether part of the entry is read.
    pub(super) fn matches(&self, request: &HttpRequest) -> bool {
        self.credentials == request.credentials()
            && self
                .vary
                .iter()
                .zip(&self.vary_values)
                .all(|(name, value)| {
                    request.header(name).map(str::trim) == value.as_deref().map(str::trim)
                })
    }

    /// Reports whether this entry answers a request for `url`.
    ///
    /// The URL must match exactly, unless the response named a
    /// `No-Vary-Search` field that makes two URLs one resource.
    pub(super) fn serves_url(&self, url: &str) -> bool {
        self.url == url
            || self
                .no_vary
                .as_ref()
                .is_some_and(|no_vary| no_vary.same_resource(&self.url, url))
    }
}
