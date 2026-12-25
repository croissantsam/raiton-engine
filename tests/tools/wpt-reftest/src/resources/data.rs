//! Decodes `data:` URLs and their base64 or percent-encoded payloads.

use super::fonts::decode_font;

/// Decodes the percent escapes of a byte payload.
pub(super) fn percent_decode_bytes(text: &str) -> Vec<u8> {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' && index + 2 < bytes.len() {
            let hex = std::str::from_utf8(&bytes[index + 1..index + 3]).ok();
            if let Some(byte) = hex.and_then(|hex| u8::from_str_radix(hex, 16).ok()) {
                out.push(byte);
                index += 3;
                continue;
            }
        }
        out.push(bytes[index]);
        index += 1;
    }
    out
}

/// Returns the bytes of a `data:` URL, when its media type is one the engine
/// can use.
///
/// Only PNG, JPEG, ICO, SVG and TrueType, OpenType or WOFF fonts are read. A
/// GIF, WOFF2 or other media type returns `None`, so the page keeps its skip
/// rather than paints nothing.
pub(crate) fn data_url_bytes(url: &str) -> Option<Vec<u8>> {
    let trimmed = url.trim();
    let rest = trimmed
        .get(..5)
        .filter(|head| head.eq_ignore_ascii_case("data:"))
        .and_then(|_| trimmed.get(5..))?;
    let (meta, data) = rest.split_once(',')?;
    let data = data.split_once('#').map_or(data, |(before, _)| before);
    let meta = meta.trim().to_ascii_lowercase();
    let media = meta.split(';').next().unwrap_or("").trim();
    let supported = matches!(
        media,
        "image/png"
            | "image/gif"
            | "image/avif"
            | "image/jpeg"
            | "image/jpg"
            | "image/x-icon"
            | "image/vnd.microsoft.icon"
            | "image/svg+xml"
            | "font/ttf"
            | "font/otf"
            | "font/woff"
            | "font/woff2"
            | "application/font-woff2"
            | "application/x-font-woff2"
            | "application/font-woff"
            | "application/x-font-woff"
            | "application/x-font-ttf"
            | "application/x-font-otf"
            | "application/font-sfnt"
    );
    if !supported {
        return None;
    }
    let bytes = if meta.ends_with(";base64") {
        base64_decode(data.trim())?
    } else {
        percent_decode_bytes(data)
    };
    if matches!(
        media,
        "font/woff2" | "application/font-woff2" | "application/x-font-woff2"
    ) {
        decode_font(bytes)
    } else {
        Some(bytes)
    }
}

/// Decodes standard base64, ignoring ASCII whitespace.
fn base64_decode(text: &str) -> Option<Vec<u8>> {
    let mut out = Vec::with_capacity(text.len() * 3 / 4);
    let mut buffer = 0_u32;
    let mut bits = 0_u32;
    let mut padding = 0_usize;
    for byte in text.bytes() {
        if padding > 0 && byte != b'=' && !byte.is_ascii_whitespace() {
            return None;
        }
        let value = match byte {
            b'A'..=b'Z' => byte - b'A',
            b'a'..=b'z' => byte - b'a' + 26,
            b'0'..=b'9' => byte - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            b'=' => {
                padding += 1;
                continue;
            }
            b' ' | b'\t' | b'\n' | b'\r' => continue,
            _ => return None,
        };
        buffer = (buffer << 6) | u32::from(value);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push(((buffer >> bits) & 0xFF) as u8);
        }
    }
    if padding > 2 {
        return None;
    }
    Some(out)
}

/// Returns the text of a `data:text/css` URL.
///
/// Only a plain payload is read. A base64 one returns `None`, so the page keeps
/// its skip rather than paints nothing.
pub(super) fn data_sheet(href: &str) -> Option<String> {
    let href = href.trim();
    if !href
        .get(..5)
        .is_some_and(|head| head.eq_ignore_ascii_case("data:"))
    {
        return None;
    }
    let (meta, data) = href.get(5..)?.split_once(',')?;
    let meta = meta.to_ascii_lowercase();
    if !meta.starts_with("text/css") || meta.contains(";base64") {
        return None;
    }
    Some(percent_decode(data))
}

/// Decodes the percent escapes of a `data:` payload.
///
/// A `%` that does not start two hex digits stays as written. A `+` is a plus,
/// because a data URL is not form data.
pub(super) fn percent_decode(text: &str) -> String {
    String::from_utf8_lossy(&percent_decode_bytes(text)).into_owned()
}
