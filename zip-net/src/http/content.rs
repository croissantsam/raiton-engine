//! Content codings of a response body: gzip, deflate, brotli and zstd.
//!
//! The client advertises the codings it decodes, and decodes the body of a
//! response that carries a `Content-Encoding` field before the page sees it.
//! A coding that is unknown or a body that does not decode is an error of the
//! response body, not a reason to hide the head the page already received.
//!
//! The zstd decoder accepts a window up to 8 MB, as RFC 9659 requires of a
//! decoder of the `zstd` coding; a frame with a larger window is an error.

use super::HttpError;
use std::io::Read;

/// The largest zstd window the decoder accepts: 8 MB, as RFC 9659 says.
const MAX_ZSTD_WINDOW: u64 = 8 * 1024 * 1024;
/// Size of one body piece reported to the progress sink.
const PIECE_BYTES: usize = 16 * 1024;

/// Reads the content codings of a response, in the order they were applied.
///
/// Every `Content-Encoding` field is split on commas, trimmed and lowercased.
/// Empty entries and `identity` are skipped. An unsupported coding is an error,
/// because the client cannot give the page the decoded body it asked for.
pub(super) fn codings(headers: &[(String, String)]) -> Result<Vec<String>, HttpError> {
    let mut list = Vec::new();
    for (name, value) in headers {
        if !name.eq_ignore_ascii_case("content-encoding") {
            continue;
        }
        for part in value.split(',') {
            let coding = part.trim().to_ascii_lowercase();
            if coding.is_empty() || coding == "identity" {
                continue;
            }
            if !matches!(
                coding.as_str(),
                "gzip" | "x-gzip" | "deflate" | "br" | "zstd"
            ) {
                return Err(HttpError::ContentCoding);
            }
            list.push(coding);
        }
    }
    Ok(list)
}

/// Decodes a body with the codings that were applied to it, last first.
///
/// The result is limited to `max_body` bytes, so a small compressed body
/// cannot expand past the limit of the client.
pub(super) fn decode(
    codings: &[String],
    raw: Vec<u8>,
    max_body: usize,
) -> Result<Vec<u8>, HttpError> {
    let mut body = raw;
    for coding in codings.iter().rev() {
        body = match coding.as_str() {
            "gzip" | "x-gzip" => {
                read_bounded(flate2::read::MultiGzDecoder::new(&body[..]), max_body)?
            }
            "deflate" => inflate(&body, max_body)?,
            "br" => read_bounded(brotli::Decompressor::new(&body[..], 4096), max_body)?,
            "zstd" => {
                let decoder = ruzstd::decoding::StreamingDecoder::new_with_max_window_size(
                    &body[..],
                    MAX_ZSTD_WINDOW,
                )
                .map_err(|_| HttpError::ContentCoding)?;
                read_bounded(decoder, max_body)?
            }
            _ => return Err(HttpError::ContentCoding),
        };
    }
    Ok(body)
}

/// Splits a decoded body into pieces for a progress sink.
pub(super) fn emit(body: &[u8], sink: &mut dyn FnMut(&[u8])) {
    for piece in body.chunks(PIECE_BYTES) {
        sink(piece);
    }
}

/// Decodes a `deflate` body: zlib-wrapped first, raw deflate as a fallback.
///
/// The standard names the zlib format, but some servers send a raw deflate
/// stream. A body that decodes neither way is an error.
fn inflate(raw: &[u8], max_body: usize) -> Result<Vec<u8>, HttpError> {
    match read_bounded(flate2::read::ZlibDecoder::new(raw), max_body) {
        Err(HttpError::ContentCoding) => {
            read_bounded(flate2::read::DeflateDecoder::new(raw), max_body)
        }
        other => other,
    }
}

/// Reads a decoder to its end, bounded by `max_body` decoded bytes.
fn read_bounded<R: Read>(mut reader: R, max_body: usize) -> Result<Vec<u8>, HttpError> {
    let mut body = Vec::new();
    let mut buffer = [0u8; 8192];
    loop {
        let read = reader
            .read(&mut buffer)
            .map_err(|_| HttpError::ContentCoding)?;
        if read == 0 {
            return Ok(body);
        }
        if body.len().saturating_add(read) > max_body {
            return Err(HttpError::BodyTooLarge);
        }
        body.extend_from_slice(&buffer[..read]);
    }
}
