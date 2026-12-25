use super::*;

/// One line of the head, without its terminator.
pub(super) struct Line {
    pub(super) bytes: Vec<u8>,
    /// The line ended with a lone `\n`, not with `\r\n`.
    pub(super) bare_lf: bool,
}

/// Reads lines that end with `\r\n` or with a lone `\n`, inside a byte budget.
///
/// One head uses one line ending throughout: the status line sets it, and a
/// later line that ends the other way is an error. A message that mixes the two
/// is ambiguous, and `h1-parsing.tentative.html` reads every mixed case as a
/// network error, while `status-code.window.js` and
/// `content-length/identical-duplicates.asis` send a head that ends every line
/// with a lone `\n` and expect it to parse.
pub(super) struct Lines<'a, R: BufRead> {
    pub(super) reader: &'a mut R,
    pub(super) remaining: usize,
    /// The terminator of the first line: `true` for a lone `\n`.
    pub(super) style: Option<bool>,
    /// The line just read ended with a lone `\n`.
    pub(super) last_bare_lf: bool,
}

impl<R: BufRead> Lines<'_, R> {
    /// Returns the next line without its terminator, or `None` at end of file.
    pub(super) fn next(&mut self) -> Result<Option<Line>, HttpError> {
        let line = read_line(self.reader, &mut self.remaining, self.last_bare_lf)?;
        if let Some(line) = &line {
            match self.style {
                None => self.style = Some(line.bare_lf),
                Some(style) if style != line.bare_lf => {
                    return Err(HttpError::InvalidResponse(
                        "the line ends of the head differ",
                    ));
                }
                Some(_) => {}
            }
        }
        self.last_bare_lf = line.as_ref().is_some_and(|line| line.bare_lf);
        Ok(line)
    }
}

/// Reads one line without its terminator, or `None` at end of file.
///
/// A lone `\n` ends a line, as RFC 9112 allows a recipient to accept. Two
/// sequences stay errors because the end of the line is then ambiguous: a
/// `\r` that follows a lone `\n`, and a `\r` inside the line. The caller
/// passes `after_bare_lf` from the line before.
pub(super) fn read_line<R: BufRead>(
    reader: &mut R,
    budget: &mut usize,
    after_bare_lf: bool,
) -> Result<Option<Line>, HttpError> {
    let mut line = Vec::new();
    let read = reader.read_until(b'\n', &mut line).map_err(io_error)?;
    if read == 0 {
        return Ok(None);
    }
    if read > *budget {
        return Err(HttpError::InvalidResponse(
            "the header section is too large",
        ));
    }
    *budget -= read;
    if line.last() != Some(&b'\n') {
        return Err(HttpError::InvalidResponse(
            "the response ended inside a line",
        ));
    }
    // A `\r` at the start of this line, right after a lone `\n`, is a bare CR:
    // the LF already ended the line before it.
    if after_bare_lf && line.len() > 1 && line[0] == b'\r' {
        return Err(HttpError::InvalidResponse("a bare CR follows a lone LF"));
    }
    line.pop();
    let bare_lf = line.last() != Some(&b'\r');
    if !bare_lf {
        line.pop();
    }
    if line.contains(&b'\r') {
        return Err(HttpError::InvalidResponse("a bare CR ends the line"));
    }
    Ok(Some(Line {
        bytes: line,
        bare_lf,
    }))
}

/// Parses one status line.
///
/// The version is `HTTP/1.x`, the code is one to three digits from 0 to 999,
/// and an optional reason phrase follows one space. A colon, a `NUL`, a bare
/// `CR` and a `LF` are errors wherever they appear on the line.
pub(super) fn parse_status_line(line: &[u8]) -> Result<(u16, String), HttpError> {
    if line.len() < 12 || !line.starts_with(b"HTTP/1.") || !line[7].is_ascii_digit() {
        return Err(HttpError::InvalidResponse(
            "the status line is not HTTP/1.x",
        ));
    }
    if line[8] != b' ' {
        return Err(HttpError::InvalidResponse("the status line has no code"));
    }
    if line.contains(&b':') {
        return Err(HttpError::InvalidResponse(
            "a colon appears in the status line",
        ));
    }
    let rest = &line[9..];
    let digits = rest.iter().take_while(|byte| byte.is_ascii_digit()).count();
    if digits == 0 || digits > 3 {
        return Err(HttpError::InvalidResponse(
            "the status code is not one to three digits",
        ));
    }
    if rest.len() > digits && rest[digits] != b' ' {
        return Err(HttpError::InvalidResponse(
            "the status code is not followed by a space",
        ));
    }
    let mut status = 0_u16;
    for byte in &rest[..digits] {
        status = status * 10 + u16::from(byte - b'0');
    }
    let reason = if rest.len() > digits + 1 {
        &rest[digits + 1..]
    } else {
        &[]
    };
    if !reason.iter().all(|byte| is_field_value(*byte)) {
        return Err(HttpError::InvalidResponse(
            "the reason phrase has a forbidden byte",
        ));
    }
    Ok((status, String::from_utf8_lossy(reason).into_owned()))
}

/// Parses one field line.
pub(super) fn parse_header_line(line: &[u8]) -> Result<(String, String), HttpError> {
    if line
        .first()
        .is_some_and(|byte| *byte == b' ' || *byte == b'\t')
    {
        return Err(HttpError::InvalidResponse("a field line is folded"));
    }
    let Some(colon) = line.iter().position(|byte| *byte == b':') else {
        return Err(HttpError::InvalidResponse("a field line has no colon"));
    };
    let (name, rest) = line.split_at(colon);
    if name.is_empty() || !name.iter().all(|byte| is_token(*byte)) {
        return Err(HttpError::InvalidResponse("a field name is not a token"));
    }
    let value = trim_ows(&rest[1..]);
    if !value.iter().all(|byte| is_field_value(*byte)) {
        return Err(HttpError::InvalidResponse(
            "a field value has a forbidden byte",
        ));
    }
    Ok((latin1(name), latin1(value)))
}

/// Writes bytes as one code point per byte.
///
/// A field name and value are byte sequences in HTTP, and a page reads them
/// back as a byte string: every byte of the wire becomes one character below
/// `0x100`. A byte the UTF-8 decoder would replace, such as a raw `0xff`, thus
/// survives for the page and for the `Location` field of a redirect.
pub(super) fn latin1(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| *byte as char).collect()
}
