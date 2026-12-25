use super::*;

/// The response header names a cross-origin script may always read.
pub(super) const SAFELISTED_RESPONSE_HEADERS: &[&str] = &[
    "cache-control",
    "content-language",
    "content-length",
    "content-type",
    "expires",
    "last-modified",
    "pragma",
];

/// Request header names the transport adds itself and never lists in a
/// preflight: a page cannot set them, or they describe the connection.
pub(super) const REQUEST_HEADERS_NOT_LISTED: &[&str] = &[
    "accept-encoding",
    "cache-control",
    "connection",
    "content-length",
    "cookie",
    "host",
    "origin",
    "pragma",
    "referer",
    "transfer-encoding",
    "user-agent",
];

/// The number of bytes of one header value, as the Fetch standard counts
/// them: one code point below `0x100` is one byte.
pub(super) fn byte_string_len(value: &str) -> usize {
    value
        .chars()
        .map(|character| {
            if (character as u32) <= 0xff {
                1
            } else {
                character.len_utf8()
            }
        })
        .sum()
}

/// Reports whether `value` is a byte string without a CORS-unsafe request
/// header byte and of at most 128 bytes.
pub(super) fn cors_safelisted_value(value: &str) -> bool {
    if byte_string_len(value) > 128 {
        return false;
    }
    !value.chars().any(|character| {
        let code = character as u32;
        code <= 0x08
            || (0x0a..=0x1f).contains(&code)
            || matches!(
                code,
                0x22 | 0x28
                    | 0x29
                    | 0x3a
                    | 0x3c
                    | 0x3e
                    | 0x3f
                    | 0x40
                    | 0x5b
                    | 0x5c
                    | 0x5d
                    | 0x7b
                    | 0x7d
                    | 0x7f
            )
    })
}

/// Reports whether `name` is one of the five CORS-safelisted request header
/// names.
pub(super) fn is_cors_safelisted_name(name: &str) -> bool {
    matches!(
        name,
        "accept" | "accept-language" | "content-language" | "content-type" | "range"
    )
}

/// Reports whether `name` with `value` is a CORS-safelisted request header.
pub(super) fn is_cors_safelisted(name: &str, value: &str) -> bool {
    if !cors_safelisted_value(value) {
        return false;
    }
    match name {
        "accept" => true,
        "accept-language" | "content-language" => value.bytes().all(|byte| {
            byte.is_ascii_alphanumeric()
                || matches!(byte, b' ' | b'*' | b',' | b'-' | b'.' | b';' | b'=')
        }),
        "range" => is_simple_range(value),
        "content-type" => {
            let essence = value
                .split(';')
                .next()
                .unwrap_or("")
                .trim()
                .to_ascii_lowercase();
            matches!(
                essence.as_str(),
                "application/x-www-form-urlencoded" | "multipart/form-data" | "text/plain"
            )
        }
        _ => false,
    }
}

/// Reports whether `value` is a simple range header value that the CORS
/// protocol safelists: `bytes=START-` or `bytes=START-END`, with digits only
/// and a start that is not past the end. A suffix range with no start, such
/// as `bytes=-500`, is not safelisted.
pub(super) fn is_simple_range(value: &str) -> bool {
    let Some(range) = value.strip_prefix("bytes=") else {
        return false;
    };
    let Some((start, end)) = range.split_once('-') else {
        return false;
    };
    if start.is_empty() || !start.bytes().all(|byte| byte.is_ascii_digit()) {
        return false;
    }
    if end.bytes().any(|byte| !byte.is_ascii_digit()) {
        return false;
    }
    if end.is_empty() {
        return true;
    }
    let start = start.trim_start_matches('0');
    let end = end.trim_start_matches('0');
    start.len() < end.len() || (start.len() == end.len() && start <= end)
}

/// The sorted, lowercase names of the request headers that a preflight must
/// list in `Access-Control-Request-Headers`.
pub(super) fn cors_unsafe_headers(request: &HttpRequest) -> Vec<String> {
    let mut names: Vec<String> = Vec::new();
    let mut potentially: Vec<String> = Vec::new();
    let mut safelist_size = 0usize;
    for (name, value) in request.headers() {
        let lower = name.to_ascii_lowercase();
        if REQUEST_HEADERS_NOT_LISTED.contains(&lower.as_str()) {
            continue;
        }
        if !is_cors_safelisted_name(&lower) || !is_cors_safelisted(&lower, value) {
            if !names.contains(&lower) {
                names.push(lower);
            }
            continue;
        }
        safelist_size += byte_string_len(value);
        if !potentially.contains(&lower) {
            potentially.push(lower);
        }
    }
    // The values of the CORS-safelisted headers together may hold at most
    // 1024 bytes; above that, every such header needs a preflight.
    if safelist_size > 1024 {
        for name in potentially {
            if !names.contains(&name) {
                names.push(name);
            }
        }
    }
    names.sort();
    names
}
