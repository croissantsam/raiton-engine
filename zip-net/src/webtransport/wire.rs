//! HTTP/3 frame, QPACK field section and error-code wire helpers.

use qpack::HeaderField;
use tokio::io::{AsyncRead, AsyncReadExt};

/// HTTP/3 frame types used by this client.
pub(super) const FRAME_DATA: u64 = 0x00;
pub(super) const FRAME_HEADERS: u64 = 0x01;
pub(super) const FRAME_SETTINGS: u64 = 0x04;
/// HTTP/3 unidirectional stream types.
pub(super) const STREAM_CONTROL: u64 = 0x00;
pub(super) const STREAM_QPACK_ENCODER: u64 = 0x02;
pub(super) const STREAM_QPACK_DECODER: u64 = 0x03;
/// WebTransport stream signals.
pub(super) const STREAM_WEBTRANSPORT: u64 = 0x54;
pub(super) const FRAME_WEBTRANSPORT_STREAM: u64 = 0x41;
/// Capsule types.
pub(super) const CAPSULE_CLOSE: u64 = 0x2843;
pub(super) const CAPSULE_DRAIN: u64 = 0x78ae;
/// HTTP/3 settings.
pub(super) const SETTING_CONNECT_PROTOCOL: u64 = 0x08;
pub(super) const SETTING_H3_DATAGRAM: u64 = 0x33;
pub(super) const SETTING_ENABLE_WEBTRANSPORT: u64 = 0x2b603742;
pub(super) const SETTING_MAX_SESSIONS: u64 = 0xc671706a;
/// The largest HTTP/3 frame this client buffers.
pub(super) const MAX_FRAME: usize = 16 * 1024 * 1024;
/// The first identifier of a server-initiated WebTransport stream.
pub(super) const INCOMING_ID_BASE: u32 = 0x4000_0000;

/// Encodes a QUIC variable-length integer.
pub(super) fn put_varint(out: &mut Vec<u8>, value: u64) {
    if value < (1 << 6) {
        out.push(value as u8);
    } else if value < (1 << 14) {
        out.push(0x40 | (value >> 8) as u8);
        out.push(value as u8);
    } else if value < (1 << 30) {
        out.push(0x80 | (value >> 24) as u8);
        out.push((value >> 16) as u8);
        out.push((value >> 8) as u8);
        out.push(value as u8);
    } else {
        out.push(0xc0 | (value >> 56) as u8);
        out.push((value >> 48) as u8);
        out.push((value >> 40) as u8);
        out.push((value >> 32) as u8);
        out.push((value >> 24) as u8);
        out.push((value >> 16) as u8);
        out.push((value >> 8) as u8);
        out.push(value as u8);
    }
}

/// Returns the number of bytes a QUIC variable-length integer takes.
pub(super) fn varint_len(value: u64) -> usize {
    if value < (1 << 6) {
        1
    } else if value < (1 << 14) {
        2
    } else if value < (1 << 30) {
        4
    } else {
        8
    }
}

/// Decodes one QUIC variable-length integer from a slice.
pub(super) fn read_varint_slice(data: &[u8]) -> Option<(u64, usize)> {
    let first = *data.first()?;
    let rest = match first >> 6 {
        0 => 0,
        1 => 1,
        2 => 3,
        _ => 7,
    };
    if data.len() < 1 + rest {
        return None;
    }
    let mut value = u64::from(first & 0x3f);
    for &byte in &data[1..=rest] {
        value = (value << 8) | u64::from(byte);
    }
    Some((value, 1 + rest))
}

/// Reads one QUIC variable-length integer from an async stream.
///
/// Returns `None` on a clean end of stream before the first byte.
pub(super) async fn read_varint<R: AsyncRead + Unpin>(
    reader: &mut R,
) -> std::io::Result<Option<u64>> {
    let mut first = [0u8; 1];
    if reader.read(&mut first).await? == 0 {
        return Ok(None);
    }
    let byte = first[0];
    let rest = match byte >> 6 {
        0 => 0,
        1 => 1,
        2 => 3,
        _ => 7,
    };
    let mut value = u64::from(byte & 0x3f);
    if rest > 0 {
        let mut tail = [0u8; 7];
        reader.read_exact(&mut tail[..rest]).await?;
        for &byte in &tail[..rest] {
            value = (value << 8) | u64::from(byte);
        }
    }
    Ok(Some(value))
}

/// Builds one HTTP/3 frame.
pub(super) fn encode_frame(kind: u64, payload: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(payload.len() + 8);
    put_varint(&mut out, kind);
    put_varint(&mut out, payload.len() as u64);
    out.extend_from_slice(payload);
    out
}

/// Encodes a QPACK field section with the static table only.
pub(super) fn encode_headers(fields: &[(&str, &str)]) -> Result<Vec<u8>, String> {
    let list: Vec<HeaderField> = fields
        .iter()
        .map(|(name, value)| HeaderField::new(*name, *value))
        .collect();
    let mut block = Vec::new();
    qpack::encode_stateless(&mut block, list).map_err(|error| error.to_string())?;
    Ok(block)
}

/// Decodes a QPACK field section with the static table only.
pub(super) fn decode_headers(payload: &[u8]) -> Result<Vec<(String, String)>, String> {
    let mut slice = payload;
    let decoded =
        qpack::decode_stateless(&mut slice, 1 << 20).map_err(|error| error.to_string())?;
    Ok(decoded
        .fields
        .into_iter()
        .map(|field| {
            (
                String::from_utf8_lossy(&field.name).into_owned(),
                String::from_utf8_lossy(&field.value).into_owned(),
            )
        })
        .collect())
}

/// Encodes the HTTP/3 SETTINGS frame payload.
pub(super) fn encode_settings(settings: &[(u64, u64)]) -> Vec<u8> {
    let mut out = Vec::new();
    for &(id, value) in settings {
        put_varint(&mut out, id);
        put_varint(&mut out, value);
    }
    out
}

/// Encodes a structured-field list of strings for `wt-available-protocols`.
pub(super) fn encode_protocols(protocols: &[String]) -> String {
    protocols
        .iter()
        .map(|protocol| {
            let mut out = String::with_capacity(protocol.len() + 2);
            out.push('"');
            for character in protocol.chars() {
                if character == '"' || character == '\\' {
                    out.push('\\');
                }
                out.push(character);
            }
            out.push('"');
            out
        })
        .collect::<Vec<_>>()
        .join(", ")
}

/// Reads the first header value with the given name.
pub(super) fn header_value<'a>(headers: &'a [(String, String)], name: &str) -> Option<&'a str> {
    headers
        .iter()
        .find(|(header, _)| header.eq_ignore_ascii_case(name))
        .map(|(_, value)| value.as_str())
}

/// Picks the negotiated subprotocol from `wt-protocol`, when the page offered it.
pub(super) fn negotiate_protocol(offered: &[String], header: Option<&str>) -> String {
    let Some(header) = header else {
        return String::new();
    };
    let first = header.split(';').next().unwrap_or("").trim();
    let Some(quoted) = first
        .strip_prefix('"')
        .and_then(|value| value.strip_suffix('"'))
    else {
        return String::new();
    };
    let mut protocol = String::with_capacity(quoted.len());
    let mut escaped = false;
    for character in quoted.chars() {
        if escaped {
            protocol.push(character);
            escaped = false;
        } else if character == '\\' {
            escaped = true;
        } else {
            protocol.push(character);
        }
    }
    if offered.contains(&protocol) {
        protocol
    } else {
        String::new()
    }
}

/// Maps a WebTransport error code to the HTTP/3 application error code of
/// the WPT server: `0x52e4a40fa8db` plus a carry every 30 codes.
pub(super) fn webtransport_http_code(code: u32) -> u64 {
    const FIRST: u64 = 0x52e4_a40f_a8db;
    FIRST + u64::from(code) + u64::from(code / 30)
}

/// Maps an HTTP/3 application error code back to the WebTransport code.
///
/// The WPT server adds `0x52e4a40fa8db` and a carry every 30 codes, so the
/// inverse removes the carry again.
pub(super) fn webtransport_code(http: u64) -> u32 {
    const FIRST: u64 = 0x52e4_a40f_a8db;
    if http >= FIRST {
        let offset = http - FIRST;
        (offset - offset / 31) as u32
    } else {
        http as u32
    }
}
