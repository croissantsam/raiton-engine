//! The HSTS store of the HTTP client.
//!
//! A response over `https:` may carry
//! `Strict-Transport-Security: max-age=...`; the client remembers that host
//! and upgrades later `http:` requests for it to `https:`. The state is one
//! page's, in memory only, bounded and aged by the client clock. The rules
//! follow RFC 6797 for the directives this engine needs: `max-age` and
//! `includeSubDomains`. The third-party child-frame exception is applied by
//! the client, not here.

use std::time::{SystemTime, UNIX_EPOCH};

/// Number of hosts the store keeps before it drops the entry that expires
/// first.
const MAX_ENTRIES: usize = 1_024;

/// Longest lifetime one header may set, in seconds (one year).
const MAX_AGE_SECONDS: u64 = 31_536_000;

/// One stored HSTS host.
#[derive(Clone, Debug, PartialEq, Eq)]
struct Entry {
    /// Lowercased host without a port.
    host: String,
    /// Whether the state also covers subdomains of `host`.
    include_subdomains: bool,
    /// Expiry in seconds since the Unix epoch.
    expires_at: u64,
}

/// The HSTS hosts known to one client.
#[derive(Clone, Debug, Default)]
pub struct HstsStore {
    /// Stored entries, in insertion order.
    entries: Vec<Entry>,
    /// How far the clock of the page moved ahead of real time, in
    /// milliseconds, so `Client::advance_time` ages entries with the cache.
    clock_offset_ms: u64,
}

impl HstsStore {
    /// Creates an empty store.
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    /// Moves the store clock forward by `millis` milliseconds.
    pub fn advance_time(&mut self, millis: u64) {
        self.clock_offset_ms = self.clock_offset_ms.saturating_add(millis);
    }

    /// Returns the current time in seconds since the Unix epoch.
    fn now_seconds(&self) -> u64 {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|duration| duration.as_secs())
            .unwrap_or(0)
            .saturating_add(self.clock_offset_ms / 1000)
    }

    /// Applies one `Strict-Transport-Security` field received from `host`.
    ///
    /// A field with no valid `max-age`, or with more than one, changes
    /// nothing. A lifetime of zero removes the host entry. An accepted
    /// lifetime is clamped to one year.
    pub fn apply(&mut self, host: &str, field: &str) {
        let Some(parsed) = parse_field(field) else {
            return;
        };
        let host = host.to_ascii_lowercase();
        let now = self.now_seconds();
        self.entries.retain(|entry| entry.expires_at > now);
        if parsed.max_age == 0 {
            self.entries.retain(|entry| entry.host != host);
            return;
        }
        let expires_at = now.saturating_add(parsed.max_age.min(MAX_AGE_SECONDS));
        if let Some(entry) = self.entries.iter_mut().find(|entry| entry.host == host) {
            entry.include_subdomains = parsed.include_subdomains;
            entry.expires_at = expires_at;
            return;
        }
        self.entries.push(Entry {
            host,
            include_subdomains: parsed.include_subdomains,
            expires_at,
        });
        if self.entries.len() > MAX_ENTRIES {
            // Drop the entry that expires first; a zero lifetime never stays.
            if let Some(index) = self
                .entries
                .iter()
                .enumerate()
                .min_by_key(|(_, entry)| entry.expires_at)
                .map(|(index, _)| index)
            {
                self.entries.remove(index);
            }
        }
    }

    /// Reports whether `host` is an HSTS host now.
    ///
    /// A host matches its own entry, and an entry with `includeSubDomains`
    /// also matches a subdomain of its host.
    #[must_use]
    pub fn contains(&self, host: &str) -> bool {
        let host = host.to_ascii_lowercase();
        let now = self.now_seconds();
        self.entries.iter().any(|entry| {
            entry.expires_at > now
                && (host == entry.host
                    || (entry.include_subdomains
                        && host.len() > entry.host.len()
                        && host.ends_with(&entry.host)
                        && host.as_bytes()[host.len() - entry.host.len() - 1] == b'.'))
        })
    }
}

/// The directives of one header field that the engine reads.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct ParsedField {
    /// Requested lifetime in seconds, before clamping.
    max_age: u64,
    /// Whether the `includeSubDomains` directive is present.
    include_subdomains: bool,
}

/// Parses one `Strict-Transport-Security` field.
///
/// Returns `None` when `max-age` is missing, repeated, not decimal digits or
/// too large for a `u64`. Unknown directives are ignored.
fn parse_field(field: &str) -> Option<ParsedField> {
    let mut max_age: Option<u64> = None;
    let mut include_subdomains = false;
    for directive in field.split(';') {
        let directive = directive.trim_matches([' ', '\t']);
        if directive.is_empty() {
            continue;
        }
        let (name, value) = match directive.split_once('=') {
            Some((name, value)) => (name.trim_matches([' ', '\t']), Some(value)),
            None => (directive, None),
        };
        if name.eq_ignore_ascii_case("max-age") {
            if max_age.is_some() {
                return None;
            }
            let value = value?.trim_matches([' ', '\t']).trim_matches('"');
            if value.is_empty() || !value.bytes().all(|byte| byte.is_ascii_digit()) {
                return None;
            }
            max_age = Some(value.parse::<u64>().ok()?);
        } else if name.eq_ignore_ascii_case("includesubdomains") && value.is_none() {
            include_subdomains = true;
        }
    }
    Some(ParsedField {
        max_age: max_age?,
        include_subdomains,
    })
}
