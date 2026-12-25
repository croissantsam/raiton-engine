//! Escape sequence scanning and decoding.

use super::chars::{char_len, is_whitespace};

/// Returns true when the backslash at `backslash` starts a valid escape.
///
/// A backslash at end of input, or before a newline, is not an escape.
pub(crate) fn is_valid_escape(input: &str, backslash: usize) -> bool {
    let bytes = input.as_bytes();
    if bytes.get(backslash) != Some(&b'\\') {
        return false;
    }
    !matches!(bytes.get(backslash + 1), Some(b'\n' | b'\r' | 0x0c))
}

/// Returns the offset just past the escape that starts at `backslash`.
pub(crate) fn consume_escape(input: &str, backslash: usize) -> usize {
    let bytes = input.as_bytes();
    let mut index = backslash + 1;
    if index >= bytes.len() {
        return index;
    }
    if bytes[index].is_ascii_hexdigit() {
        let mut digits = 0;
        while digits < 6 && matches!(bytes.get(index), Some(byte) if byte.is_ascii_hexdigit()) {
            index += 1;
            digits += 1;
        }
        return skip_one_whitespace(input, index);
    }
    if bytes[index] == b'\r' && bytes.get(index + 1) == Some(&b'\n') {
        return index + 2;
    }
    index + char_len(input, index)
}

/// Decodes CSS escape sequences in raw token text.
///
/// Token text keeps escapes exactly as written. Call this when the decoded
/// value is needed, for example for `\31 0px`. Hex escapes of one to six digits
/// are decoded, a following whitespace is removed, and `\` before a newline is
/// dropped as a line continuation. An invalid code point becomes `U+FFFD`.
pub fn decode_escapes(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut output = String::with_capacity(text.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] != b'\\' {
            let length = char_len(text, index);
            output.push_str(&text[index..index + length]);
            index += length;
            continue;
        }
        let next = index + 1;
        match bytes.get(next) {
            None => {
                output.push('\u{fffd}');
                index = next;
            }
            Some(&b'\r') | Some(&b'\n') | Some(&0x0c) => index = skip_one_whitespace(text, next),
            Some(byte) if byte.is_ascii_hexdigit() => {
                let mut value = 0u32;
                let mut digits = 0;
                let mut probe = next;
                while digits < 6 {
                    let Some(digit) = bytes
                        .get(probe)
                        .and_then(|byte| (*byte as char).to_digit(16))
                    else {
                        break;
                    };
                    value = value.saturating_mul(16).saturating_add(digit);
                    probe += 1;
                    digits += 1;
                }
                output.push(decode_code_point(value));
                index = skip_one_whitespace(text, probe);
            }
            Some(_) => {
                let length = char_len(text, next);
                output.push_str(&text[next..next + length]);
                index = next + length;
            }
        }
    }
    output
}

/// Turns one escape code point into a character, with `U+FFFD` for invalid ones.
fn decode_code_point(value: u32) -> char {
    if value == 0 || (0xd800..=0xdfff).contains(&value) {
        return '\u{fffd}';
    }
    char::from_u32(value).unwrap_or('\u{fffd}')
}

/// Skips one whitespace character, treating CR LF as a single one.
fn skip_one_whitespace(input: &str, index: usize) -> usize {
    let bytes = input.as_bytes();
    if bytes.get(index) == Some(&b'\r') && bytes.get(index + 1) == Some(&b'\n') {
        return index + 2;
    }
    match bytes.get(index) {
        Some(byte) if is_whitespace(*byte) => index + 1,
        _ => index,
    }
}
