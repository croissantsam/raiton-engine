//! CSS tokenizer.
//!
//! [`tokenize`] splits one string into tokens that keep exact source slices.
//! Escapes decide token boundaries but are not decoded; call
//! [`decode_escapes`] for decoded text.
//!
//! Bad input is handled the way CSS Syntax describes: an unclosed comment or
//! string ends at the end of input, and an unterminated `url(` becomes a bad
//! URL token. The tokenizer never panics, and every step moves forward.

mod chars;
mod escapes;
mod numbers;
mod string;

use crate::token::{Token, TokenKind, Tokens};
use chars::{char_len, is_ident_char, is_ident_start, is_whitespace};
use escapes::{consume_escape, is_valid_escape};
use numbers::{consume_number, starts_number};

pub use escapes::decode_escapes;

/// Splits CSS text into tokens.
///
/// Comments and whitespace become tokens too, so the parser can tell them
/// apart from real input. Adjacent tokens always cover the whole input.
pub fn tokenize(input: &str) -> Tokens<'_> {
    let mut items = Vec::new();
    let mut position = 0;
    while position < input.len() {
        let (kind, end) = next_token(input, position);
        if end <= position {
            // Defensive: every scanner branch advances, so this never runs.
            break;
        }
        items.push(Token {
            kind,
            text: &input[position..end],
            start: position,
        });
        position = end;
    }
    Tokens::from_tokens(items)
}

/// Returns the token class and end offset of the token at `start`.
fn next_token(input: &str, start: usize) -> (TokenKind, usize) {
    let bytes = input.as_bytes();
    let byte = bytes[start];
    if is_whitespace(byte) {
        return (TokenKind::Whitespace, consume_whitespace(input, start));
    }
    match byte {
        b'/' if bytes.get(start + 1) == Some(&b'*') => {
            (TokenKind::Comment, consume_comment(input, start))
        }
        b'"' | b'\'' => string::consume_string(input, start, byte),
        b'#' => consume_hash(input, start),
        b'@' => {
            let end = consume_name(input, start + 1);
            if end > start + 1 {
                (TokenKind::AtKeyword, end)
            } else {
                (TokenKind::Delim('@'), start + 1)
            }
        }
        b'+' | b'.' => {
            if starts_number(input, start) {
                consume_numeric(input, start)
            } else {
                (TokenKind::Delim(byte as char), start + 1)
            }
        }
        b'-' => consume_dash(input, start),
        b'<' if input[start..].starts_with("<!--") => (TokenKind::Cdo, start + 4),
        b'<' if input[start..].starts_with("<![CDATA[") => (TokenKind::Comment, start + 9),
        b'0'..=b'9' => consume_numeric(input, start),
        b'\\' => {
            if is_valid_escape(input, start) {
                consume_ident_like(input, start)
            } else {
                (TokenKind::Delim('\\'), start + 1)
            }
        }
        b':' => (TokenKind::Colon, start + 1),
        b';' => (TokenKind::Semicolon, start + 1),
        b',' => (TokenKind::Comma, start + 1),
        b'[' => (TokenKind::LeftBracket, start + 1),
        b']' if input[start..].starts_with("]]>") => (TokenKind::Cdc, start + 3),
        b']' => (TokenKind::RightBracket, start + 1),
        b'(' => (TokenKind::LeftParen, start + 1),
        b')' => (TokenKind::RightParen, start + 1),
        b'{' => (TokenKind::LeftBrace, start + 1),
        b'}' => (TokenKind::RightBrace, start + 1),
        _ => {
            if is_ident_start(byte) {
                consume_ident_like(input, start)
            } else {
                let width = char_len(input, start);
                (TokenKind::delim(input, start), start + width)
            }
        }
    }
}

/// Consumes a run of whitespace.
fn consume_whitespace(input: &str, start: usize) -> usize {
    let bytes = input.as_bytes();
    let mut index = start;
    while matches!(bytes.get(index), Some(byte) if is_whitespace(*byte)) {
        index += 1;
    }
    index
}

/// Consumes a comment, including the markers. An unclosed comment runs to the end.
fn consume_comment(input: &str, start: usize) -> usize {
    let bytes = input.as_bytes();
    let mut index = start + 2;
    while index + 1 < bytes.len() {
        if bytes[index] == b'*' && bytes[index + 1] == b'/' {
            return index + 2;
        }
        index += 1;
    }
    input.len()
}

/// Consumes the name that starts at `start`, escapes included.
fn consume_name(input: &str, start: usize) -> usize {
    let bytes = input.as_bytes();
    let mut index = start;
    loop {
        match bytes.get(index) {
            Some(byte) if is_ident_char(*byte) => index += 1,
            Some(&b'\\') if is_valid_escape(input, index) => index = consume_escape(input, index),
            _ => return index,
        }
    }
}

/// Consumes `--` content or a number or an identifier after a leading `-`.
fn consume_dash(input: &str, start: usize) -> (TokenKind, usize) {
    let bytes = input.as_bytes();
    if bytes.get(start + 1) == Some(&b'-') && bytes.get(start + 2) == Some(&b'>') {
        return (TokenKind::Cdc, start + 3);
    }
    if starts_identifier(input, start) {
        return consume_ident_like(input, start);
    }
    if starts_number(input, start) {
        return consume_numeric(input, start);
    }
    (TokenKind::Delim('-'), start + 1)
}

/// Returns true when an identifier would start at `index`.
///
/// A dash starts an identifier only before an identifier start, another dash
/// or a valid escape, so `-123` is a number and `#-123` is no ID selector.
fn starts_identifier(input: &str, index: usize) -> bool {
    let bytes = input.as_bytes();
    match bytes.get(index) {
        Some(b'-') => {
            matches!(bytes.get(index + 1), Some(byte) if is_ident_start(*byte) || *byte == b'-')
                || is_valid_escape(input, index + 1)
        }
        Some(byte) if is_ident_start(*byte) => true,
        Some(&b'\\') => is_valid_escape(input, index),
        _ => false,
    }
}

/// Consumes a hash token after the `#`.
fn consume_hash(input: &str, start: usize) -> (TokenKind, usize) {
    let next = start + 1;
    if !matches!(input.as_bytes().get(next), Some(byte) if is_ident_char(*byte))
        && !is_valid_escape(input, next)
    {
        return (TokenKind::Delim('#'), next);
    }
    let id = starts_identifier(input, next);
    (TokenKind::Hash { id }, consume_name(input, next))
}

/// Consumes an identifier or function token, including the `url(` special case.
fn consume_ident_like(input: &str, start: usize) -> (TokenKind, usize) {
    let bytes = input.as_bytes();
    let name_end = consume_name(input, start);
    if bytes.get(name_end) != Some(&b'(') {
        return (TokenKind::Ident, name_end);
    }
    if input[start..name_end].eq_ignore_ascii_case("url") {
        let mut probe = name_end + 1;
        while matches!(bytes.get(probe), Some(byte) if is_whitespace(*byte)) {
            probe += 1;
        }
        if !matches!(bytes.get(probe), Some(b'"' | b'\'')) {
            return string::consume_url(input, name_end);
        }
    }
    (TokenKind::Function, name_end + 1)
}

/// Consumes a number, percentage or dimension token.
fn consume_numeric(input: &str, start: usize) -> (TokenKind, usize) {
    let number = consume_number(input, start);
    match input.as_bytes().get(number.end) {
        Some(b'%') => (TokenKind::Percentage, number.end + 1),
        _ if starts_identifier(input, number.end) => {
            (TokenKind::Dimension, consume_name(input, number.end))
        }
        _ => (
            TokenKind::Number {
                integer: number.integer,
            },
            number.end,
        ),
    }
}

impl TokenKind {
    /// Returns the delimiter token for the character at `start`.
    fn delim(input: &str, start: usize) -> Self {
        let character = input[start..].chars().next().unwrap_or('\u{fffd}');
        Self::Delim(character)
    }
}
