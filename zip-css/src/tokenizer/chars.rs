//! Character classes used by the tokenizer.

/// Returns true for the ASCII whitespace that CSS treats as a separator.
pub(crate) fn is_whitespace(byte: u8) -> bool {
    matches!(byte, b' ' | b'\t' | b'\n' | b'\r' | 0x0c)
}

/// Returns true when a byte can start an identifier.
pub(crate) fn is_ident_start(byte: u8) -> bool {
    byte.is_ascii_alphabetic() || byte == b'_' || byte >= 0x80
}

/// Returns true when a byte can continue an identifier.
pub(crate) fn is_ident_char(byte: u8) -> bool {
    is_ident_start(byte) || byte.is_ascii_digit() || byte == b'-'
}

/// Returns the UTF-8 length of the character at `index`.
///
/// `index` must be a character boundary. The caller only advances by whole
/// characters, so no slice ever splits a multi-byte character.
pub(crate) fn char_len(input: &str, index: usize) -> usize {
    input[index..].chars().next().map_or(1, char::len_utf8)
}
