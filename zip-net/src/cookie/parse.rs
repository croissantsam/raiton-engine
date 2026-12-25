use super::*;

/// Reports whether two cookies have the same name, domain, path and partition,
/// which is the key the storage model replaces on.
pub(super) fn same_key(left: &Cookie, right: &Cookie) -> bool {
    left.name == right.name
        && left.domain == right.domain
        && left.path == right.path
        && left.partition == right.partition
}

/// Reports whether a field clears the cookies that have no name.
///
/// The pair carries neither a name nor a value, and an attribute puts the
/// expiry in the past, so nothing is stored. A bare `Set-Cookie: =` has no such
/// attribute and adds nothing, as the storage model says.
pub(super) fn is_unnamed_deletion(field: &str, now: u64) -> bool {
    let (pair, attributes) = field.split_once(';').unwrap_or((field, ""));
    let (name, value) = match pair.split_once('=') {
        Some((name, value)) => (name, value),
        None => ("", pair),
    };
    if !trim_whitespace(name).is_empty() || !trim_whitespace(value).is_empty() {
        return false;
    }
    attributes.split(';').any(|attribute| {
        let (key, raw) = match attribute.split_once('=') {
            Some((key, raw)) => (key.trim(), Some(raw.trim())),
            None => (attribute.trim(), None),
        };
        if key.eq_ignore_ascii_case("max-age") {
            raw.and_then(parse_max_age)
                .is_some_and(|seconds| seconds <= 0)
        } else if key.eq_ignore_ascii_case("expires") {
            raw.and_then(parse_cookie_date)
                .is_some_and(|expires| expires <= now)
        } else {
            false
        }
    })
}

/// Parses one `Set-Cookie` field against the URL that carried it.
pub(super) fn parse_set_cookie(url: &Url, field: &str, now: u64, created: u64) -> Option<Cookie> {
    let host = url.host()?;
    // A value ends at the first `;`, and keeps every byte before it: a comma
    // or a quote is part of the value, and quotes are not a wrapper to remove.
    let (pair, attributes) = field.split_once(';').unwrap_or((field, ""));
    let (name, value) = match pair.split_once('=') {
        Some((name, value)) => (name, value),
        // A field with no `=` is a value with no name, which a page reads as
        // the value alone.
        None => ("", pair),
    };
    let name = trim_whitespace(name);
    let value = trim_whitespace(value);
    // A field with no name and no value carries nothing to store, so
    // `Set-Cookie: =` and `Set-Cookie: ; bar` add no cookie at all.
    if name.is_empty() && value.is_empty() {
        return None;
    }
    if !name.bytes().all(is_token_byte) || !value.bytes().all(is_value_byte) {
        return None;
    }
    // The standard caps the pair at 4 KiB, name and value together.
    if name.len() + value.len() > 4096 {
        return None;
    }

    let mut domain = None;
    let mut path = None;
    let mut secure = false;
    let mut http_only = false;
    let mut partitioned = false;
    let mut expiry = None;
    let mut max_age = None;

    for attribute in attributes.split(';') {
        let (key, raw) = match attribute.split_once('=') {
            Some((key, raw)) => (key.trim(), Some(raw.trim())),
            None => (attribute.trim(), None),
        };
        if key.eq_ignore_ascii_case("domain") {
            // An attribute with no value names nothing, so it is ignored and
            // the cookie keeps its host-only form.
            if let Some(raw) = raw {
                let candidate = raw.trim_start_matches('.').to_ascii_lowercase();
                if candidate.is_empty() {
                    return None;
                }
                domain = Some(candidate);
            }
        } else if key.eq_ignore_ascii_case("path") {
            // A bare `Path` keeps the default path instead of rejecting the
            // cookie, as the storage model says.
            if let Some(candidate) = raw {
                path = Some(if candidate.starts_with('/') {
                    candidate.to_owned()
                } else {
                    default_path(url)
                });
            }
        } else if key.eq_ignore_ascii_case("expires") {
            expiry = parse_cookie_date(raw?);
        } else if key.eq_ignore_ascii_case("max-age") {
            max_age = parse_max_age(raw?);
        } else if key.eq_ignore_ascii_case("secure") {
            secure = true;
        } else if key.eq_ignore_ascii_case("httponly") {
            http_only = true;
        } else if key.eq_ignore_ascii_case("partitioned") {
            partitioned = true;
        }
    }

    // A prefixed name is only accepted where the standard allows it. A page
    // on a plain `http` origin sets neither prefix, whatever its attributes.
    // A nameless cookie still impersonates a prefix through its value, which
    // the suite rejects too.
    let lower_name = if name.is_empty() {
        value
            .split('=')
            .next()
            .unwrap_or_default()
            .to_ascii_lowercase()
    } else {
        name.to_ascii_lowercase()
    };
    let secure_scheme = is_secure_scheme(url.scheme());
    if lower_name.starts_with("__secure-") && !(secure && secure_scheme) {
        return None;
    }
    if lower_name.starts_with("__host-") {
        let root_path = path.as_deref() == Some("/");
        if !secure || !secure_scheme || domain.is_some() || !root_path {
            return None;
        }
    }
    if partitioned && !(secure && secure_scheme) {
        return None;
    }

    // `Max-Age` wins over `Expires`, and a value of zero or less is the past.
    if let Some(seconds) = max_age {
        expiry = Some(if seconds <= 0 {
            0
        } else {
            now.saturating_add(seconds as u64)
        });
    }

    let host = host.to_ascii_lowercase();
    let (domain, host_only) = match domain {
        Some(candidate) => {
            if !host_matches_domain(&host, &candidate) {
                return None;
            }
            (candidate, false)
        }
        None => (host, true),
    };

    Some(Cookie {
        name: name.to_owned(),
        value: value.to_owned(),
        domain,
        host_only,
        path: path.unwrap_or_else(|| default_path(url)),
        secure,
        http_only,
        partitioned,
        partition: String::new(),
        created,
        expires: expiry,
    })
}

/// Reports whether one byte may appear in a cookie value.
///
/// A value keeps every visible ASCII byte, a tab and every byte above 0x7e, so
/// a comma, a quote, a backslash, a space or a UTF-8 sequence is stored as
/// written. A control character other than the tab, or a `;`, ends the value,
/// so the storage model rejects it.
pub(super) fn is_value_byte(byte: u8) -> bool {
    byte == b'\t' || (0x20..=0x7e).contains(&byte) || byte >= 0x80
}

/// Parses the `Max-Age` attribute, which is a run of digits with an optional
/// leading `-` and nothing else.
///
/// A value such as `+0`, `50,399` or `2.63` is not a number, so the attribute
/// is ignored and the cookie keeps whatever expiry the other attributes give.
pub(super) fn parse_max_age(raw: &str) -> Option<i64> {
    let digits = raw.strip_prefix('-').unwrap_or(raw);
    if digits.is_empty() || !digits.bytes().all(|byte| byte.is_ascii_digit()) {
        return None;
    }
    raw.parse::<i64>().ok()
}

/// Trims the space and tab that surround a name or a value.
///
/// Only those two bytes are trimmed: a value keeps a control character that
/// it may hold, so the check below sees it.
pub(super) fn trim_whitespace(text: &str) -> &str {
    text.trim_matches(|character| character == ' ' || character == '\t')
}

/// Reports whether one byte may appear in a cookie name.
///
/// RFC 6265 does not name the bytes a name may hold: it splits the pair at the
/// first `=` and stores what is left. The suite agrees, so a space, a quote, a
/// bracket or a UTF-8 sequence stays in the name, and only a control byte other
/// than the tab rejects the field.
pub(super) fn is_token_byte(byte: u8) -> bool {
    byte == b'\t' || (0x20..=0x7e).contains(&byte) || byte >= 0x80
}
