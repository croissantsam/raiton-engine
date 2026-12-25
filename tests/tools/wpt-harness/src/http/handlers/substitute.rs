//! The `{{...}}` placeholder substitutions of `.sub.` resources.

use super::super::{ALT_HOST, HOST, Ports, Request};
use super::reply::query_value;
use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

/// Fills the `{{...}}` placeholders of a `.sub.` resource or header.
pub(super) fn substitute_values(
    text: &str,
    request: &Request,
    ports: Ports,
    variables: &mut HashMap<String, String>,
) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(start) = rest.find("{{") {
        out.push_str(&rest[..start]);
        let Some(end) = rest[start + 2..].find("}}") else {
            out.push_str(&rest[start..]);
            return out;
        };
        let key = &rest[start + 2..start + 2 + end];
        out.push_str(&replacement(key, request, ports, variables));
        rest = &rest[start + 2 + end + 2..];
    }
    out.push_str(rest);
    out
}

/// Returns a fresh random-looking UUID for a `{{$id:uuid()}}` variable.
pub(super) fn new_uuid() -> String {
    static COUNTER: AtomicU64 = AtomicU64::new(1);
    let count = COUNTER.fetch_add(1, Ordering::Relaxed);
    let time = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |duration| duration.as_nanos() as u64);
    let mut state =
        time ^ count.wrapping_mul(0x9E37_79B9_7F4A_7C15) ^ u64::from(std::process::id());
    let mut next = || {
        state = state
            .wrapping_add(0x9E37_79B9_7F4A_7C15)
            .wrapping_mul(0xBF58_476D_1CE4_E5B9);
        let mut value = state;
        value = (value ^ (value >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        value = (value ^ (value >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        value ^ (value >> 31)
    };
    let a = next();
    let b = next();
    format!(
        "{:08x}-{:04x}-4{:03x}-{:04x}-{:012x}",
        a as u32,
        (a >> 32) as u16,
        ((a >> 48) & 0x0fff) as u16,
        ((b as u16) & 0x3fff) | 0x8000,
        (b >> 16) & 0xffff_ffff_ffff
    )
}

/// Returns the value of one substitution key.
pub(super) fn replacement(
    key: &str,
    request: &Request,
    ports: Ports,
    variables: &mut HashMap<String, String>,
) -> String {
    if let Some(rest) = key.strip_prefix('$') {
        let (name, expression) = match rest.split_once(':') {
            Some((name, expression)) => (name.trim(), Some(expression.trim())),
            None => (rest.trim(), None),
        };
        let full = format!("${name}");
        if let Some(expression) = expression {
            let value = match expression {
                "uuid()" => new_uuid(),
                _ => String::new(),
            };
            variables.insert(full, value.clone());
            return value;
        }
        return variables.get(&full).cloned().unwrap_or_default();
    }
    if key.trim() == "uuid()" {
        return new_uuid();
    }
    let port = if request.scheme == "https" {
        ports.https_first
    } else {
        ports.first
    };
    if let Some(index) = key.strip_prefix("ports[") {
        let Some((scheme, rest)) = index.split_once("][") else {
            return String::new();
        };
        let index = rest.trim_end_matches(']');
        return ports
            .lookup(scheme, index)
            .map(|port| port.to_string())
            .unwrap_or_default();
    }
    match key {
        // The suite uses `web-platform.test` and its subdomains as hosts. The
        // harness maps them to its loopback listener, so a case gets the same
        // origins and same-site relationships it gets under wptserve.
        "host" => HOST.to_owned(),
        "location" => format!("{}://{HOST}:{port}{}", request.scheme, request.target),
        key if key.starts_with("location[") && key.ends_with(']') => {
            match &key["location[".len()..key.len() - 1] {
                "scheme" => request.scheme.to_owned(),
                "host" => format!("{HOST}:{port}"),
                "hostname" => HOST.to_owned(),
                "port" => port.to_string(),
                "path" => request.path().to_owned(),
                "pathname" => request.path().to_owned(),
                "query" => request.query().to_owned(),
                "server" => format!("{}://{HOST}:{port}", request.scheme),
                _ => String::new(),
            }
        }
        "scheme" => request.scheme.to_owned(),
        "path" => request.path().to_owned(),
        "query" => request.query().to_owned(),
        "url" => format!("{}://{HOST}:{port}{}", request.scheme, request.target),
        key if key.starts_with("domains[") => {
            let name = key
                .strip_prefix("domains[")
                .and_then(|rest| rest.strip_suffix(']'))
                .unwrap_or("");
            if name.is_empty() {
                HOST.to_owned()
            } else {
                format!("{name}.{HOST}")
            }
        }
        key if key.starts_with("hosts[") => alternate_host(key),
        key if key.starts_with("GET[") && key.ends_with(']') => {
            let name = &key[4..key.len() - 1];
            query_value(request.query(), name).unwrap_or_default()
        }
        key if key.starts_with("headers[") && key.ends_with(']') => {
            let name = &key["headers[".len()..key.len() - 1];
            request
                .headers
                .iter()
                .rev()
                .find(|(field, _)| field.eq_ignore_ascii_case(name))
                .map(|(_, value)| value.clone())
                .unwrap_or_default()
        }
        key if key.starts_with("header_or_default(") && key.ends_with(')') => {
            let arguments = &key["header_or_default(".len()..key.len() - 1];
            let (name, fallback) = arguments.split_once(',').unwrap_or((arguments, ""));
            let name = name.trim();
            let value = request
                .headers
                .iter()
                .rev()
                .find(|(field, _)| field.eq_ignore_ascii_case(name))
                .map_or(fallback.trim(), |(_, value)| value.as_str());
            let mut escaped = String::new();
            for character in value.chars() {
                match character {
                    '&' => escaped.push_str("&amp;"),
                    '<' => escaped.push_str("&lt;"),
                    '>' => escaped.push_str("&gt;"),
                    '"' => escaped.push_str("&quot;"),
                    other => escaped.push(other),
                }
            }
            escaped
        }
        _ => String::new(),
    }
}

/// Returns the host of a `{{hosts[ALT][SUB]}}` substitution.
pub(super) fn alternate_host(key: &str) -> String {
    let Some(inner) = key
        .strip_prefix("hosts[")
        .and_then(|rest| rest.strip_suffix(']'))
    else {
        return ALT_HOST.to_owned();
    };
    let Some((alternate, subdomain)) = inner.split_once("][") else {
        return ALT_HOST.to_owned();
    };
    let base = if alternate.is_empty() { HOST } else { ALT_HOST };
    if subdomain.is_empty() {
        base.to_owned()
    } else {
        format!("{subdomain}.{base}")
    }
}
