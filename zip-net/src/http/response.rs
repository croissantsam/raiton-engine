//! Reading one HTTP/1.1 response from a connection.

use super::content;
use super::{HttpError, io_error, is_field_value, is_token, trim_ows};

mod body;
mod head;

use body::*;
use head::*;
use std::io::{BufRead, Read};

/// The largest header section the reader accepts.
const MAX_HEADER_BYTES: usize = 64 * 1024;
/// The largest number of field lines the reader accepts.
const MAX_HEADER_LINES: usize = 1024;
/// The largest number of interim responses the reader skips.
const MAX_INTERIM: usize = 8;
/// The largest chunk-size line and trailer line the reader accepts.
const MAX_CHUNK_LINE: usize = 8 * 1024;

/// The status, the reason phrase and the field lines of one response head.
type Head = (u16, String, Vec<(String, String)>);

/// A callback that receives each decoded body piece, when streaming.
type ChunkSink<'a> = Option<&'a mut dyn FnMut(&[u8])>;

/// One HTTP response, read from one connection.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct HttpResponse {
    /// Status code, from 0 to 999.
    pub status: u16,
    /// Reason phrase, empty when the status line had none.
    pub status_text: String,
    /// Field lines in wire order, with duplicates kept.
    pub headers: Vec<(String, String)>,
    /// Decoded body, empty for `HEAD`, `101`, `204` and `304`.
    pub body: Vec<u8>,
}

impl HttpResponse {
    /// Returns the first value of `name`, compared without case.
    pub fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .iter()
            .find(|(field, _)| field.eq_ignore_ascii_case(name))
            .map(|(_, value)| value.as_str())
    }

    /// Returns every value of `name`, joined with `, ` and compared without
    /// case.
    ///
    /// This is the form the Fetch standard gives to a combined header. A
    /// `set-cookie` field is never combined.
    pub fn combined_header(&self, name: &str) -> Option<String> {
        let values: Vec<&str> = self
            .headers
            .iter()
            .filter(|(field, _)| field.eq_ignore_ascii_case(name))
            .map(|(_, value)| value.as_str())
            .collect();
        if values.is_empty() {
            return None;
        }
        if name.eq_ignore_ascii_case("set-cookie") {
            return Some(values.join("\n"));
        }
        Some(values.join(", "))
    }

    /// Reports whether the status is 2xx.
    pub fn ok(&self) -> bool {
        (200..300).contains(&self.status)
    }
}

/// Reports whether `status` is an interim response that the reader skips.
///
/// `101` is a final response of its own, with no body, as
/// `fetch/security/1xx-response.any.js` expects.
fn is_interim(status: u16) -> bool {
    (100..200).contains(&status) && status != 101
}

/// Reads the next final response head, skipping interim `1xx` responses.
fn read_final_head<R: BufRead>(reader: &mut R) -> Result<Head, HttpError> {
    for _ in 0..MAX_INTERIM {
        let head = read_head(reader)?;
        if !is_interim(head.0) {
            return Ok(head);
        }
    }
    Err(HttpError::InvalidResponse("too many interim responses"))
}

/// Reads one response, skipping interim `1xx` responses.
pub(crate) fn read<R: BufRead>(
    reader: &mut R,
    method: &str,
    max_body: usize,
) -> Result<HttpResponse, HttpError> {
    let (status, status_text, headers) = read_final_head(reader)?;
    let body = read_body(reader, status, method, &headers, max_body)?;
    Ok(HttpResponse {
        status,
        status_text,
        headers,
        body,
    })
}

/// Reads the head of one response, skipping interim `1xx` responses.
///
/// The response carries no body yet, so the caller can decide what to report
/// before it reads the remainder of the connection.
pub(super) fn read_head_response<R: BufRead>(reader: &mut R) -> Result<HttpResponse, HttpError> {
    let (status, status_text, headers) = read_final_head(reader)?;
    Ok(HttpResponse {
        status,
        status_text,
        headers,
        body: Vec::new(),
    })
}

/// Reports whether a response has no body under its status and method.
fn has_no_body(status: u16, method: &str) -> bool {
    method.eq_ignore_ascii_case("HEAD")
        || (100..200).contains(&status)
        || matches!(status, 204 | 304)
}

/// Checks the body framing fields of a response before its head goes out.
///
/// A conflicting `Content-Length` or a transfer coding whose last coding is
/// not `chunked` is a network error, so the head must not reach the page
/// before that error.
pub(super) fn check_body_framing(head: &HttpResponse, method: &str) -> Result<(), HttpError> {
    if has_no_body(head.status, method) {
        return Ok(());
    }
    if let Some(chunked) = transfer_coding(&head.headers)? {
        if !chunked {
            return Err(HttpError::InvalidResponse(
                "the transfer coding is not chunked",
            ));
        }
        return Ok(());
    }
    content_length(&head.headers)?;
    Ok(())
}

/// Reads the body of a response whose head was already read, reporting each
/// piece as it arrives.
pub(super) fn read_body_observed<R: BufRead>(
    reader: &mut R,
    head: &HttpResponse,
    method: &str,
    max_body: usize,
    on_chunk: &mut dyn FnMut(&[u8]),
) -> Result<Vec<u8>, HttpError> {
    read_body_with(
        reader,
        head.status,
        method,
        &head.headers,
        max_body,
        Some(on_chunk),
    )
}

/// Reads the body of a response whose head was already read.
pub(super) fn read_body_plain<R: BufRead>(
    reader: &mut R,
    head: &HttpResponse,
    method: &str,
    max_body: usize,
) -> Result<Vec<u8>, HttpError> {
    read_body_with(reader, head.status, method, &head.headers, max_body, None)
}

/// Reads the status line and the field lines.
fn read_head<R: BufRead>(reader: &mut R) -> Result<Head, HttpError> {
    let mut lines = Lines {
        reader,
        remaining: MAX_HEADER_BYTES,
        style: None,
        last_bare_lf: false,
    };
    let line = lines
        .next()?
        .ok_or(HttpError::InvalidResponse("the response is empty"))?;
    let (status, status_text) = parse_status_line(&line.bytes)?;

    let mut headers = Vec::new();
    // A connection that closes at the end of the field section ends the
    // message: the response has headers and no body. RFC 9112 allows it, and a
    // `status-code.py` reply of `HTTP/1.1 200` plus one field line and no blank
    // line relies on it, so end of file ends the loop like a blank line does.
    while let Some(line) = lines.next()? {
        if line.bytes.is_empty() {
            // The blank line ends the field section. `Lines` already refused a
            // line that ends the other way than the status line did.
            break;
        }
        if headers.len() >= MAX_HEADER_LINES {
            return Err(HttpError::InvalidResponse("too many header fields"));
        }
        headers.push(parse_header_line(&line.bytes)?);
    }
    Ok((status, status_text, headers))
}
