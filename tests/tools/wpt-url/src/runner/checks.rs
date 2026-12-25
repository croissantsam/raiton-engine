//! Compares one URL case with its expected result.

use crate::json::Json;
use whatwg_url_parser::{Url, domain_to_ascii};

/// Applies one setter and returns its first difference.
pub(super) fn check_setter_case(setter: &str, entry: &Json) -> Option<String> {
    let href = entry.get("href").and_then(Json::as_str)?;
    let new_value = entry.get("new_value").and_then(Json::as_str)?;
    let expected = match entry.get("expected") {
        Some(expected) => expected,
        None => return Some("malformed case: missing expected".to_owned()),
    };
    let mut url = match Url::parse(href) {
        Ok(url) => url,
        Err(error) => return Some(format!("base `{href}` does not parse: {error}")),
    };
    match setter {
        "protocol" => url.set_protocol(new_value),
        "username" => url.set_username(new_value),
        "password" => url.set_password(new_value),
        "host" => url.set_host(new_value),
        "hostname" => url.set_hostname(new_value),
        "port" => url.set_port(new_value),
        "pathname" => url.set_pathname(new_value),
        "search" => url.set_search(new_value),
        "hash" => url.set_hash(new_value),
        "href" => url.set_href(new_value),
        other => return Some(format!("unknown setter `{other}`")),
    }
    let actual = [
        ("href", url.as_str().to_owned()),
        ("protocol", format!("{}:", url.scheme())),
        ("username", url.username().unwrap_or_default().to_owned()),
        ("password", url.password().unwrap_or_default().to_owned()),
        ("host", host(&url)),
        ("hostname", url.host().unwrap_or_default().to_owned()),
        (
            "port",
            url.port().map(|port| port.to_string()).unwrap_or_default(),
        ),
        ("pathname", url.path().to_owned()),
        (
            "search",
            match url.query() {
                Some(query) if !query.is_empty() => format!("?{query}"),
                _ => String::new(),
            },
        ),
        (
            "hash",
            match url.fragment() {
                Some(fragment) if !fragment.is_empty() => format!("#{fragment}"),
                _ => String::new(),
            },
        ),
    ];
    compare_fields(expected, &actual)
}

/// Returns the first difference of one domain to ASCII case.
pub(super) fn check_toascii_case(entry: &Json) -> Option<String> {
    let input = entry.get("input").and_then(Json::as_str)?;
    let expected = entry.get("output")?;
    match (domain_to_ascii(input), expected) {
        (Ok(value), Json::String(text)) if value == *text => None,
        (Err(_), Json::Null) => None,
        (Ok(value), Json::String(text)) => Some(format!("expected `{text}` got `{value}`")),
        (Ok(value), _) => Some(format!("expected failure, got `{value}`")),
        (Err(error), _) => Some(format!("unexpected error: {error}")),
    }
}

/// Returns the first difference of one case, or `None` when it passes.
pub(super) fn check_case(entry: &Json) -> Option<String> {
    let input = match entry.get("input").and_then(Json::as_str) {
        Some(input) => input,
        None => return Some("malformed case: missing input".to_owned()),
    };
    let base = entry.get("base").and_then(Json::as_str);
    if entry.get("failure").and_then(Json::as_bool) == Some(true) {
        return match Url::parse_with_base(base, input) {
            Ok(url) => Some(format!("expected failure, parsed as `{url}`")),
            Err(_) => None,
        };
    }
    let url = match Url::parse_with_base(base, input) {
        Ok(url) => url,
        Err(error) => return Some(format!("unexpected error: {error}")),
    };
    let actual = [
        ("href", url.as_str().to_owned()),
        ("origin", url.origin().unwrap_or_else(|| "null".to_owned())),
        ("protocol", format!("{}:", url.scheme())),
        ("username", url.username().unwrap_or_default().to_owned()),
        ("password", url.password().unwrap_or_default().to_owned()),
        ("host", host(&url)),
        ("hostname", url.host().unwrap_or_default().to_owned()),
        (
            "port",
            url.port().map(|port| port.to_string()).unwrap_or_default(),
        ),
        ("pathname", url.path().to_owned()),
        (
            "search",
            match url.query() {
                Some(query) if !query.is_empty() => format!("?{query}"),
                _ => String::new(),
            },
        ),
        (
            "hash",
            match url.fragment() {
                Some(fragment) if !fragment.is_empty() => format!("#{fragment}"),
                _ => String::new(),
            },
        ),
    ];
    compare_fields(entry, &actual)
}

/// Returns the first field that differs from the expected object.
fn compare_fields<const N: usize>(entry: &Json, actual: &[(&str, String); N]) -> Option<String> {
    for (field, value) in actual {
        if let Some(expected) = entry.get(field).and_then(Json::as_str) {
            if expected != value {
                return Some(format!("{field}: expected `{expected}` got `{value}`"));
            }
        }
    }
    None
}

/// The host and the port, as the `host` member reports them.
fn host(url: &Url) -> String {
    let mut host = url.host().unwrap_or_default().to_owned();
    if let Some(port) = url.port() {
        host.push(':');
        host.push_str(&port.to_string());
    }
    host
}
