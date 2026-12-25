use super::*;

/// Reads the body of a response with the framing its status and fields give.
pub(super) fn read_body<R: BufRead>(
    reader: &mut R,
    status: u16,
    method: &str,
    headers: &[(String, String)],
    max_body: usize,
) -> Result<Vec<u8>, HttpError> {
    read_body_with(reader, status, method, headers, max_body, None)
}

/// Reads the body of a response, optionally reporting each piece that arrives.
pub(super) fn read_body_with<R: BufRead>(
    reader: &mut R,
    status: u16,
    method: &str,
    headers: &[(String, String)],
    max_body: usize,
    on_chunk: ChunkSink<'_>,
) -> Result<Vec<u8>, HttpError> {
    if has_no_body(status, method) {
        return Ok(Vec::new());
    }
    let codings = content::codings(headers)?;
    if codings.is_empty() {
        return read_framed(reader, headers, max_body, on_chunk);
    }
    // A coded body is decoded before the page reads it. The head already went
    // out, so a body that does not decode fails the body of the response and
    // not the response itself.
    let raw = read_framed(reader, headers, max_body, None)?;
    let body = content::decode(&codings, raw, max_body)?;
    if let Some(sink) = on_chunk {
        content::emit(&body, sink);
    }
    Ok(body)
}

/// Reads the body with the framing that its fields give, without decoding it.
pub(super) fn read_framed<R: BufRead>(
    reader: &mut R,
    headers: &[(String, String)],
    max_body: usize,
    on_chunk: ChunkSink<'_>,
) -> Result<Vec<u8>, HttpError> {
    if let Some(chunked) = transfer_coding(headers)? {
        if !chunked {
            return Err(HttpError::InvalidResponse(
                "the transfer coding is not chunked",
            ));
        }
        return read_chunked(reader, max_body, on_chunk);
    }
    match content_length(headers)? {
        Some(length) => read_fixed(reader, length, max_body, on_chunk),
        None => read_to_close(reader, max_body, on_chunk),
    }
}

/// Returns whether the response uses the chunked transfer coding.
pub(super) fn transfer_coding(headers: &[(String, String)]) -> Result<Option<bool>, HttpError> {
    let mut present = false;
    let mut chunked = false;
    for (name, value) in headers {
        if !name.eq_ignore_ascii_case("transfer-encoding") {
            continue;
        }
        present = true;
        chunked = value
            .split(',')
            .next_back()
            .map(|coding| coding.trim().eq_ignore_ascii_case("chunked"))
            .unwrap_or(false);
    }
    if !present {
        return Ok(None);
    }
    Ok(Some(chunked))
}

/// Reads the `Content-Length` of a response.
///
/// Every value of every `Content-Length` field, split on a comma and trimmed,
/// must be the same text; two values that differ are an error, and so is an
/// empty value next to another one. A single value that is not a decimal number
/// is ignored, and the body is read to the end of the connection, as the Fetch
/// standard says and `fetch/content-length/parsing.window.js` checks. A leading
/// zero is part of the text, so `030` is 30 and `030` next to `30` is an error.
pub(super) fn content_length(headers: &[(String, String)]) -> Result<Option<u64>, HttpError> {
    let mut candidate: Option<&str> = None;
    for (name, value) in headers {
        if !name.eq_ignore_ascii_case("content-length") {
            continue;
        }
        for part in value.split(',') {
            let part = part.trim();
            match candidate {
                Some(previous) if previous != part => {
                    return Err(HttpError::InvalidResponse("the Content-Lengths disagree"));
                }
                _ => candidate = Some(part),
            }
        }
    }
    let Some(part) = candidate else {
        return Ok(None);
    };
    if part.is_empty() || !part.bytes().all(|byte| byte.is_ascii_digit()) {
        return Ok(None);
    }
    part.parse()
        .map(Some)
        .map_err(|_| HttpError::InvalidResponse("a Content-Length is too large"))
}

/// Reads exactly `length` bytes.
pub(super) fn read_fixed<R: Read>(
    reader: &mut R,
    length: u64,
    max_body: usize,
    mut on_chunk: ChunkSink<'_>,
) -> Result<Vec<u8>, HttpError> {
    let length = usize::try_from(length).map_err(|_| HttpError::BodyTooLarge)?;
    if length > max_body {
        return Err(HttpError::BodyTooLarge);
    }
    let mut body = Vec::with_capacity(length.min(64 * 1024));
    let mut remaining = length;
    let mut buffer = [0u8; 8192];
    while remaining > 0 {
        let want = remaining.min(buffer.len());
        let read = reader.read(&mut buffer[..want]).map_err(io_error)?;
        if read == 0 {
            return Err(HttpError::InvalidResponse(
                "the body is shorter than its Content-Length",
            ));
        }
        let piece = &buffer[..read];
        body.extend_from_slice(piece);
        if let Some(sink) = on_chunk.as_deref_mut() {
            sink(piece);
        }
        remaining -= read;
    }
    Ok(body)
}

/// Reads the body until the connection closes.
pub(super) fn read_to_close<R: Read>(
    reader: &mut R,
    max_body: usize,
    mut on_chunk: ChunkSink<'_>,
) -> Result<Vec<u8>, HttpError> {
    let mut body = Vec::new();
    let mut buffer = [0u8; 8192];
    loop {
        let read = reader.read(&mut buffer).map_err(io_error)?;
        if read == 0 {
            return Ok(body);
        }
        if body.len().saturating_add(read) > max_body {
            return Err(HttpError::BodyTooLarge);
        }
        let piece = &buffer[..read];
        body.extend_from_slice(piece);
        if let Some(sink) = on_chunk.as_deref_mut() {
            sink(piece);
        }
    }
}

/// Reads a chunked body, with its trailers.
pub(super) fn read_chunked<R: BufRead>(
    reader: &mut R,
    max_body: usize,
    mut on_chunk: ChunkSink<'_>,
) -> Result<Vec<u8>, HttpError> {
    let mut body = Vec::new();
    loop {
        let mut budget = MAX_CHUNK_LINE;
        let line = read_line(reader, &mut budget, false)?
            .ok_or(HttpError::InvalidResponse("the chunked body ended early"))?;
        let size = chunk_size(&line.bytes)?;
        if size == 0 {
            read_trailers(reader)?;
            return Ok(body);
        }
        let size = usize::try_from(size).map_err(|_| HttpError::BodyTooLarge)?;
        if body.len().saturating_add(size) > max_body {
            return Err(HttpError::BodyTooLarge);
        }
        let start = body.len();
        body.resize(start + size, 0);
        reader.read_exact(&mut body[start..]).map_err(|error| {
            if error.kind() == std::io::ErrorKind::UnexpectedEof {
                HttpError::InvalidResponse("a chunk is shorter than its size")
            } else {
                io_error(error)
            }
        })?;
        if let Some(sink) = on_chunk.as_deref_mut() {
            sink(&body[start..]);
        }
        let mut budget = MAX_CHUNK_LINE;
        let line = read_line(reader, &mut budget, false)?.ok_or(HttpError::InvalidResponse(
            "a chunk is not followed by a line end",
        ))?;
        if !line.bytes.is_empty() {
            return Err(HttpError::InvalidResponse(
                "a chunk is not followed by a line end",
            ));
        }
    }
}

/// Reads the trailer section of a chunked body.
pub(super) fn read_trailers<R: BufRead>(reader: &mut R) -> Result<(), HttpError> {
    loop {
        let mut budget = MAX_CHUNK_LINE;
        let line = read_line(reader, &mut budget, false)?.ok_or(HttpError::InvalidResponse(
            "the trailer section ended early",
        ))?;
        if line.bytes.is_empty() {
            return Ok(());
        }
        parse_header_line(&line.bytes)?;
    }
}

/// Parses one chunk size, with an optional chunk extension.
pub(super) fn chunk_size(line: &[u8]) -> Result<u64, HttpError> {
    let size = line.split(|byte| *byte == b';').next().unwrap_or_default();
    let size = trim_ows(size);
    if size.is_empty() || size.len() > 16 || !size.iter().all(u8::is_ascii_hexdigit) {
        return Err(HttpError::InvalidResponse(
            "a chunk size is not hexadecimal",
        ));
    }
    let mut value = 0_u64;
    for byte in size {
        let digit = match byte {
            b'0'..=b'9' => u64::from(byte - b'0'),
            b'a'..=b'f' => u64::from(byte - b'a') + 10,
            _ => u64::from(byte - b'A') + 10,
        };
        value = value
            .checked_mul(16)
            .and_then(|value| value.checked_add(digit))
            .ok_or(HttpError::BodyTooLarge)?;
    }
    Ok(value)
}
