//! String and `url(...)` token scanning.

use super::chars::{char_len, is_whitespace};
use super::escapes::{consume_escape, is_valid_escape};
use crate::token::TokenKind;

/// Scans a quoted string that starts at `start`, where `quote` is the quote byte.
pub(crate) fn consume_string(input: &str, start: usize, quote: u8) -> (TokenKind, usize) {
    let bytes = input.as_bytes();
    let mut index = start + 1;
    loop {
        let Some(&byte) = bytes.get(index) else {
            return (TokenKind::String { unclosed: true }, index);
        };
        if byte == quote {
            return (TokenKind::String { unclosed: false }, index + 1);
        }
        match byte {
            b'\\' => index = consume_escape(input, index),
            b'\n' | b'\r' | 0x0c => return (TokenKind::BadString, index),
            _ => index += char_len(input, index),
        }
    }
}

/// Scans the unquoted `url(...)` body that starts at `paren`, the `(` offset.
pub(crate) fn consume_url(input: &str, paren: usize) -> (TokenKind, usize) {
    let bytes = input.as_bytes();
    let mut index = paren + 1;
    while matches!(bytes.get(index), Some(byte) if is_whitespace(*byte)) {
        index += 1;
    }
    match bytes.get(index) {
        None => return (TokenKind::Url, index),
        Some(&b')') => return (TokenKind::Url, index + 1),
        Some(&b'"') | Some(&b'\'') | Some(&b'(') => return consume_bad_url(input, index),
        Some(_) => {}
    }
    loop {
        let Some(&byte) = bytes.get(index) else {
            return (TokenKind::Url, index);
        };
        match byte {
            b')' => return (TokenKind::Url, index + 1),
            b'\\' if is_valid_escape(input, index) => index = consume_escape(input, index),
            b'"' | b'\'' | b'(' => return consume_bad_url(input, index),
            byte if is_whitespace(byte) => {
                let mut probe = index;
                while matches!(bytes.get(probe), Some(byte) if is_whitespace(*byte)) {
                    probe += 1;
                }
                match bytes.get(probe) {
                    Some(&b')') => return (TokenKind::Url, probe + 1),
                    None => return (TokenKind::Url, probe),
                    _ => return consume_bad_url(input, probe),
                }
            }
            _ => index += char_len(input, index),
        }
    }
}

/// Consumes the rest of a malformed `url(...)` token.
fn consume_bad_url(input: &str, start: usize) -> (TokenKind, usize) {
    let bytes = input.as_bytes();
    let mut index = start;
    loop {
        let Some(&byte) = bytes.get(index) else {
            return (TokenKind::BadUrl, index);
        };
        match byte {
            b')' => return (TokenKind::BadUrl, index + 1),
            b'\\' if is_valid_escape(input, index) => index = consume_escape(input, index),
            _ => index += char_len(input, index),
        }
    }
}
