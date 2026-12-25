//! Document byte decoding with the harness single-byte tables.

use crate::runner::encodings::ISO_8859_3;
use crate::runner::encodings::ISO_8859_7;
use crate::runner::encodings::ISO_8859_9;
use crate::runner::encodings::WINDOWS_1252;

/// Returns the charset label of a document response, if it has one.
pub(super) fn response_charset(headers: &[(String, String)]) -> Option<String> {
    for (name, value) in headers {
        if !name.eq_ignore_ascii_case("content-type") {
            continue;
        }
        let lower = value.to_ascii_lowercase();
        let Some(at) = lower.find("charset=") else {
            continue;
        };
        let mut label = lower[at + "charset=".len()..].trim();
        if let Some(end) = label.find(';') {
            label = label[..end].trim();
        }
        let label = label.trim_matches(|ch| ch == '"' || ch == '\'');
        if !label.is_empty() {
            return Some(label.to_owned());
        }
    }
    None
}

pub(super) fn decode_single_byte_table(bytes: &[u8], table: &[u32; 256]) -> String {
    bytes
        .iter()
        .map(|byte| char::from_u32(table[*byte as usize]).unwrap_or('\u{FFFD}'))
        .collect()
}

/// Decodes an HTML response body with the charset of its Content-Type field.
pub(super) fn decode_document(bytes: &[u8], headers: &[(String, String)]) -> String {
    match response_charset(headers).as_deref() {
        Some("iso-8859-3") => decode_single_byte_table(bytes, &ISO_8859_3),
        Some("iso-8859-7") => decode_single_byte_table(bytes, &ISO_8859_7),
        Some("iso-8859-9") => decode_single_byte_table(bytes, &ISO_8859_9),
        Some("iso-8859-1" | "latin1" | "windows-1252" | "cp1252" | "us-ascii" | "ascii") => {
            decode_single_byte_table(bytes, &WINDOWS_1252)
        }
        _ => String::from_utf8_lossy(bytes).into_owned(),
    }
}
