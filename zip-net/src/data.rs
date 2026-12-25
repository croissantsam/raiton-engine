//! Data URL decoding.
//!
//! The processor follows the `data:` URL processor of Fetch: the input is the
//! serialized URL without its scheme and fragment, the media type is
//! everything before the first comma, and the payload is percent-decoded. A
//! media type that ends with `;base64` decodes the decoded payload with the
//! forgiving-base64 algorithm, and a media type that the MIME Sniffing parser
//! rejects becomes `text/plain;charset=US-ASCII`.

use crate::mime::MimeType;
use std::fmt;
use whatwg_url_parser::Url;

/// A decoded `data:` URL.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DataUrl {
    mime_type: String,
    content_type: String,
    charset: Option<String>,
    bytes: Vec<u8>,
}

impl DataUrl {
    /// Decodes a URL when its scheme is `data`.
    ///
    /// Returns `Ok(None)` for other schemes.
    pub fn parse(url: &Url) -> Result<Option<Self>, DataUrlError> {
        let Some(rest) = url.as_str().strip_prefix("data:") else {
            return Ok(None);
        };
        let input = rest.split_once('#').map_or(rest, |(before, _)| before);
        let Some((metadata, payload)) = input.split_once(',') else {
            return Err(DataUrlError::MissingComma);
        };
        let media_type = metadata.trim_matches(|character: char| character.is_ascii_whitespace());
        // A `base64` flag is a `;` followed by spaces and the word, at the end
        // of the media type. It is read before the parameters are parsed, so
        // `;base64;charset=x` keeps its charset and does not decode base64.
        let (media_type, is_base64) = match strip_base64_flag(media_type) {
            Some(stripped) => (stripped, true),
            None => (media_type, false),
        };
        let bytes = percent_decode(payload);
        let bytes = if is_base64 {
            decode_base64(&bytes)?
        } else {
            bytes
        };
        let media_type = match media_type.strip_prefix(';') {
            Some(rest) => format!("text/plain;{rest}"),
            None => media_type.to_owned(),
        };
        let parsed = MimeType::parse(&media_type).unwrap_or_else(MimeType::data_default);
        Ok(Some(Self {
            mime_type: parsed.essence().to_owned(),
            charset: parsed
                .parameter("charset")
                .map(|value| value.to_ascii_lowercase()),
            content_type: parsed.serialize(),
            bytes,
        }))
    }

    /// Returns the media type with its parameters, as the `Content-Type` of
    /// the response carries it.
    pub fn content_type(&self) -> &str {
        &self.content_type
    }

    /// Returns the lowercase `charset` parameter, when one is present.
    pub fn charset(&self) -> Option<&str> {
        self.charset.as_deref()
    }

    /// Returns the decoded payload bytes.
    pub fn bytes(&self) -> &[u8] {
        &self.bytes
    }

    /// Returns `true` for `text/html` payloads.
    pub fn is_html(&self) -> bool {
        self.mime_type == "text/html"
    }
}

/// A data URL decoding failure.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DataUrlError {
    /// The data URL has no comma that separates metadata from data.
    MissingComma,
    /// A base64 payload has a character outside the alphabet or a bad length.
    InvalidBase64,
}

impl fmt::Display for DataUrlError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        let message = match self {
            Self::MissingComma => "data URL has no comma",
            Self::InvalidBase64 => "data URL has an invalid base64 payload",
        };
        formatter.write_str(message)
    }
}

impl std::error::Error for DataUrlError {}

/// Removes a trailing `;`, spaces and `base64` flag from a media type, without
/// regard to the case of the word.
fn strip_base64_flag(media_type: &str) -> Option<&str> {
    let bytes = media_type.as_bytes();
    let start = bytes.len().checked_sub(6)?;
    if !bytes[start..].eq_ignore_ascii_case(b"base64") {
        return None;
    }
    media_type[..start].trim_end_matches(' ').strip_suffix(';')
}

/// Decodes a base64 payload with the forgiving-base64 algorithm.
///
/// ASCII whitespace is removed. When the cleaned length is a multiple of four,
/// one or two trailing `=` are removed. A length with remainder one fails, and
/// so does any byte outside the alphabet, `-` and `_` included.
fn decode_base64(payload: &[u8]) -> Result<Vec<u8>, DataUrlError> {
    let mut cleaned: Vec<u8> = payload
        .iter()
        .copied()
        .filter(|byte| !byte.is_ascii_whitespace())
        .collect();
    if cleaned.len() % 4 == 0 {
        if cleaned.last() == Some(&b'=') {
            cleaned.pop();
        }
        if cleaned.last() == Some(&b'=') {
            cleaned.pop();
        }
    }
    if cleaned.len() % 4 == 1 {
        return Err(DataUrlError::InvalidBase64);
    }
    let mut output = Vec::with_capacity(cleaned.len() / 4 * 3 + 2);
    let mut buffer: u32 = 0;
    let mut bits: u32 = 0;
    for byte in cleaned {
        let value = base64_value(byte).ok_or(DataUrlError::InvalidBase64)?;
        buffer = (buffer << 6) | u32::from(value);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            output.push((buffer >> bits) as u8);
            buffer &= (1 << bits) - 1;
        }
    }
    Ok(output)
}

fn base64_value(byte: u8) -> Option<u8> {
    match byte {
        b'A'..=b'Z' => Some(byte - b'A'),
        b'a'..=b'z' => Some(byte - b'a' + 26),
        b'0'..=b'9' => Some(byte - b'0' + 52),
        b'+' => Some(62),
        b'/' => Some(63),
        _ => None,
    }
}

/// Percent-decodes a payload; a `%` that is not followed by two hexadecimal
/// digits stays literal, as URL percent-decoding does.
fn percent_decode(payload: &str) -> Vec<u8> {
    let input = payload.as_bytes();
    let mut output = Vec::with_capacity(input.len());
    let mut index = 0;
    while index < input.len() {
        if input[index] == b'%'
            && let Some(high) = input.get(index + 1).copied().and_then(hex_value)
            && let Some(low) = input.get(index + 2).copied().and_then(hex_value)
        {
            output.push((high << 4) | low);
            index += 3;
            continue;
        }
        output.push(input[index]);
        index += 1;
    }
    output
}

fn hex_value(byte: u8) -> Option<u8> {
    match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        b'A'..=b'F' => Some(byte - b'A' + 10),
        _ => None,
    }
}
