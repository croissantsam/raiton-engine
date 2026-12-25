//! Cookie storage for page requests.
//!
//! The jar holds the cookies of one page origin set, and gives back the two
//! forms a browser needs: the `Cookie` field of a network request, and the
//! string that `document.cookie` reads. The rules are the storage model of
//! RFC 6265: the domain, path, secure and expiry match, the default path, and
//! the replacement of a cookie that has the same name, domain and path.
//!
//! The jar is owned by the HTTP client of [`crate::http`]: [`CookieJar::store`]
//! runs after the response head arrives, and [`CookieJar::header_for`] before
//! the request goes out. Nothing here opens a socket, reads a clock other than
//! the system clock, or knows about the document.
//!
//! # Supported subset
//!
//! `Set-Cookie` parsing covers `Domain`, `Path`, `Expires`, `Max-Age`,
//! `Secure` and `HttpOnly`. `SameSite` is ignored. A public suffix list is not
//! pinned, so a `Domain` that the host does not domain-match is rejected but a
//! shared suffix such as `com` is not. An unknown attribute is ignored, as the
//! standard says.
//!
//! # Partitions
//!
//! A cookie also carries a partition key. An empty key is the unpartitioned
//! jar of the first party; a third-party document reads and writes a
//! partitioned jar keyed by its top-level origin and the target origin. The
//! storage access policy decides which jar a document reaches: when the policy
//! blocks the pair and no grant applies, the request reaches only the
//! partitioned jar. The policy allows third-party cookies until a
//! `set_storage_access` rule blocks them.

use crate::Url;
use std::time::{SystemTime, UNIX_EPOCH};

/// The number of cookies a jar keeps before it drops the oldest.
const MAX_COOKIES: usize = 3_000;

/// What [`CookieJar::store`] did with one `Set-Cookie` field.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum StoreOutcome {
    /// The jar had no cookie with this name, domain and path.
    Added,
    /// The jar replaced a cookie with the same name, domain and path.
    Replaced,
    /// The field named an expired cookie, so the jar removed the matching one.
    Removed,
    /// The field was malformed, or its domain did not match the request host.
    Rejected,
}

/// One stored cookie.
#[derive(Clone, Debug)]
struct Cookie {
    /// Name, already validated as a token.
    name: String,
    /// Value, already validated as cookie octets.
    value: String,
    /// Lowercase domain, without a leading dot.
    domain: String,
    /// True when the cookie came from a host-only `Set-Cookie`.
    host_only: bool,
    /// Path, always starting with `/`.
    path: String,
    /// True when only a secure scheme sends the cookie.
    secure: bool,
    /// True when a page script may not read the cookie.
    http_only: bool,
    /// True when the cookie carried the `Partitioned` attribute.
    partitioned: bool,
    /// Partition key: empty for the unpartitioned jar, else the top-level
    /// origin and the target origin separated by a unit separator.
    partition: String,
    /// Creation time in seconds since the Unix epoch, used for ordering.
    created: u64,
    /// Expiry in seconds since the Unix epoch, or `None` for a session cookie.
    expires: Option<u64>,
}

/// The cookies of one page.
#[derive(Clone, Debug, Default)]
pub struct CookieJar {
    /// Stored cookies, in creation order.
    cookies: Vec<Cookie>,
    /// The next creation serial.
    serial: u64,
}

impl CookieJar {
    /// Creates an empty jar.
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    /// Stores one `Set-Cookie` field received from `url`.
    ///
    /// The domain comes from the attribute when it is present, and from the
    /// host of `url` otherwise. A domain the host does not match is rejected,
    /// as is a field with no valid name or value.
    pub fn store(&mut self, url: &Url, set_cookie: &str) -> StoreOutcome {
        self.store_with(url, set_cookie, false, "", "")
    }

    /// Stores one `Set-Cookie` field in the jar its document context reaches.
    ///
    /// `partition` is the jar a plain cookie reaches, and `partitioned` is the
    /// top-level partition a `Partitioned` cookie belongs to.
    pub fn store_in_context(
        &mut self,
        url: &Url,
        set_cookie: &str,
        partition: &str,
        partitioned: &str,
    ) -> StoreOutcome {
        self.store_with(url, set_cookie, false, partition, partitioned)
    }

    /// Stores one `Set-Cookie` field that a page script wrote.
    ///
    /// A script may not overwrite a cookie that the server marked `HttpOnly`,
    /// so a field that names one changes nothing, as RFC 6265bis says.
    pub fn store_from_script(&mut self, url: &Url, set_cookie: &str) -> StoreOutcome {
        self.store_with(url, set_cookie, true, "", "")
    }

    /// Stores one `Set-Cookie` field that a page script wrote, in the jars its
    /// document context reaches.
    pub fn store_from_script_context(
        &mut self,
        url: &Url,
        set_cookie: &str,
        partition: &str,
        partitioned: &str,
    ) -> StoreOutcome {
        self.store_with(url, set_cookie, true, partition, partitioned)
    }

    /// Stores one field, from a response or from a page script.
    fn store_with(
        &mut self,
        url: &Url,
        set_cookie: &str,
        from_script: bool,
        partition: &str,
        partitioned: &str,
    ) -> StoreOutcome {
        let now = now_seconds();
        // A cookie with no name cannot be named a second time, so the only form
        // that deletes one is the empty pair with an expiry in the past. The
        // WebDriver `Delete All Cookies` command of the harness sends exactly
        // that once per path it knows.
        if is_unnamed_deletion(set_cookie, now) {
            return if self.remove_unnamed(url) {
                StoreOutcome::Removed
            } else {
                StoreOutcome::Rejected
            };
        }
        let Some(mut cookie) = parse_set_cookie(url, set_cookie, now, self.serial) else {
            return StoreOutcome::Rejected;
        };
        if cookie.partitioned {
            if partitioned.is_empty() {
                return StoreOutcome::Rejected;
            }
            cookie.partition = partitioned.to_owned();
        } else {
            cookie.partition = partition.to_owned();
        }
        // A script may not read, change or delete an `HttpOnly` cookie.
        if from_script
            && self
                .cookies
                .iter()
                .any(|stored| stored.http_only && same_key(stored, &cookie))
        {
            return StoreOutcome::Rejected;
        }
        // An expired cookie deletes its stored form instead of adding a dead
        // one, which is how a server logs a script out.
        if cookie.expires.is_some_and(|expires| expires <= now) {
            let removed = self.remove_matching(&cookie);
            return if removed {
                StoreOutcome::Removed
            } else {
                StoreOutcome::Rejected
            };
        }
        self.serial = self.serial.saturating_add(1);
        let replaced = self.remove_matching(&cookie);
        self.cookies.push(cookie);
        if self.cookies.len() > MAX_COOKIES {
            self.evict_oldest();
        }
        if replaced {
            StoreOutcome::Replaced
        } else {
            StoreOutcome::Added
        }
    }

    /// Builds the value of the `Cookie` field for a request to `url`.
    ///
    /// Cookies come in the order of RFC 6265: longer paths first, then the
    /// earlier creation time. An expired cookie is skipped, and so is a secure
    /// cookie on a scheme that is not `https` or `wss`. `HttpOnly` cookies are
    /// included, because the request is not a page script.
    #[must_use]
    pub fn header_for(&self, url: &Url) -> Option<String> {
        self.header_for_in(url, "")
    }

    /// Builds the value of the `Cookie` field for a request to `url`, from the
    /// jar of `partition`.
    #[must_use]
    pub fn header_for_in(&self, url: &Url, partition: &str) -> Option<String> {
        let values = self.values_for(url, true, &[partition]);
        if values.is_empty() {
            None
        } else {
            Some(values.join("; "))
        }
    }

    /// Builds the value of the `Cookie` field for a request to `url` from the
    /// jars of several partitions, such as the unpartitioned jar and the
    /// top-level partition of the request.
    #[must_use]
    pub fn header_for_partitions(&self, url: &Url, partitions: &[&str]) -> Option<String> {
        let values = self.values_for(url, true, partitions);
        if values.is_empty() {
            None
        } else {
            Some(values.join("; "))
        }
    }

    /// Builds the string that `document.cookie` reads for `url`.
    ///
    /// The form is the same as [`CookieJar::header_for`], without the
    /// `HttpOnly` cookies: a page script never sees them.
    #[must_use]
    pub fn cookie_string(&self, url: &Url) -> String {
        self.cookie_string_in(url, "")
    }

    /// Builds the string that `document.cookie` reads for `url`, from the jar
    /// of `partition`.
    #[must_use]
    pub fn cookie_string_in(&self, url: &Url, partition: &str) -> String {
        self.values_for(url, false, &[partition]).join("; ")
    }

    /// Builds the string that `document.cookie` reads for `url` from several
    /// partitions.
    #[must_use]
    pub fn cookie_string_for_partitions(&self, url: &Url, partitions: &[&str]) -> String {
        self.values_for(url, false, partitions).join("; ")
    }

    /// Returns the `name=value` pairs that match `url` in the given partitions.
    fn values_for(&self, url: &Url, include_http_only: bool, partitions: &[&str]) -> Vec<String> {
        let now = now_seconds();
        let host = url.host().unwrap_or_default();
        let path = request_path(url);
        let secure_scheme = is_secure_scheme(url.scheme());
        let mut matching: Vec<&Cookie> = self
            .cookies
            .iter()
            .filter(|cookie| {
                partitions
                    .iter()
                    .any(|partition| cookie.partition == *partition)
            })
            .filter(|cookie| !cookie.expires.is_some_and(|expires| expires <= now))
            .filter(|cookie| include_http_only || !cookie.http_only)
            .filter(|cookie| !cookie.secure || secure_scheme)
            .filter(|cookie| domain_matches(host, cookie))
            .filter(|cookie| path_matches(path, &cookie.path))
            .collect();
        matching.sort_by(|left, right| {
            right
                .path
                .len()
                .cmp(&left.path.len())
                .then(left.created.cmp(&right.created))
        });
        matching
            .iter()
            .map(|cookie| {
                // A cookie with no name reads as its value alone, as the
                // storage model says.
                if cookie.name.is_empty() {
                    cookie.value.clone()
                } else {
                    format!("{}={}", cookie.name, cookie.value)
                }
            })
            .collect()
    }

    /// Removes every cookie that has no name and belongs to the host of `url`.
    ///
    /// The path takes no part: a nameless cookie can sit on any path, and the
    /// field that deletes it cannot name one. RFC 6265 has no such rule because
    /// a browser clears its store instead; this call stands in for that.
    fn remove_unnamed(&mut self, url: &Url) -> bool {
        let Some(host) = url.host() else {
            return false;
        };
        let host = host.to_ascii_lowercase();
        let before = self.cookies.len();
        self.cookies.retain(|stored| {
            !(stored.name.is_empty() && host_matches_domain(&host, &stored.domain))
        });
        before != self.cookies.len()
    }

    /// Removes the cookie with the same name, domain and path.
    fn remove_matching(&mut self, cookie: &Cookie) -> bool {
        let before = self.cookies.len();
        self.cookies.retain(|stored| !same_key(stored, cookie));
        before != self.cookies.len()
    }

    /// Drops the oldest cookie when the jar is full.
    fn evict_oldest(&mut self) {
        if let Some(index) = self
            .cookies
            .iter()
            .enumerate()
            .min_by_key(|(_, cookie)| cookie.created)
            .map(|(index, _)| index)
        {
            self.cookies.remove(index);
        }
    }
}

/// The storage access context of one document that makes a request.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct StorageAccessContext {
    /// Serialized origin of the top-level document.
    pub top_level_origin: String,
    /// Serialized origin of the document that makes the request.
    pub document_origin: String,
    /// Whether that document has storage access.
    pub has_access: bool,
}

/// The storage access rules set through the test driver.
///
/// No rule allows third-party cookies, as the cookie tests expect. A rule
/// names the embedded origin and the top-level origin as serialized origins or
/// as `*`; the most recent matching rule decides.
#[derive(Clone, Debug, Default)]
pub struct StorageAccessPolicy {
    /// Rules in the order they were set.
    rules: Vec<(String, String, bool)>,
}

impl StorageAccessPolicy {
    /// Records whether `origin` may use unpartitioned cookies when embedded in
    /// `embedding_origin`. `blocked` false allows the pair.
    pub fn set(&mut self, origin: &str, embedding_origin: &str, blocked: bool) {
        self.rules
            .push((origin.to_owned(), embedding_origin.to_owned(), !blocked));
    }

    /// Reports whether the pair may use unpartitioned cookies.
    #[must_use]
    pub fn is_allowed(&self, embedded_origin: &str, top_level_origin: &str) -> bool {
        self.rules
            .iter()
            .rev()
            .find(|(origin, embedding, _)| {
                (origin == "*" || origin == embedded_origin)
                    && (embedding == "*" || embedding == top_level_origin)
            })
            .is_none_or(|(_, _, allowed)| *allowed)
    }

    /// Returns the partition of the cookies of `target_origin` seen from
    /// `context`. An empty key is the unpartitioned jar.
    #[must_use]
    pub fn partition_for(&self, context: &StorageAccessContext, target_origin: &str) -> String {
        let first_party = target_origin == context.top_level_origin;
        let own = context.has_access && target_origin == context.document_origin;
        if first_party || own || self.is_allowed(target_origin, &context.top_level_origin) {
            String::new()
        } else {
            format!("{}\u{1f}{}", context.top_level_origin, target_origin)
        }
    }
}

mod date;
mod parse;
mod rules;

use date::*;
use parse::*;
use rules::*;
