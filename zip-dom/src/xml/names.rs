//! The XML name productions and qualified name splitting.

/// XML's `NameStartChar` production, narrowed to the ranges that a web page
/// uses: letters, `_`, `:` and the non-ASCII ranges of the production.
pub(super) fn is_name_start(character: char) -> bool {
    character == ':'
        || character == '_'
        || character.is_ascii_alphabetic()
        || matches!(character as u32,
            0xC0..=0xD6 | 0xD8..=0xF6 | 0xF8..=0x2FF | 0x370..=0x37D | 0x37F..=0x1FFF
            | 0x200C..=0x200D | 0x2070..=0x218F | 0x2C00..=0x2FEF | 0x3001..=0xD7FF
            | 0xF900..=0xFDCF | 0xFDF0..=0xFFFD | 0x10000..=0xEFFFF)
}

/// XML's `NameChar` production: a name start character, a digit, `-`, `.`,
/// `\u{B7}` or one of the two combining ranges.
pub(super) fn is_name_char(character: char) -> bool {
    is_name_start(character)
        || character.is_ascii_digit()
        || character == '-'
        || character == '.'
        || matches!(character as u32, 0xB7 | 0x300..=0x36F | 0x203F..=0x2040)
}

/// Splits a qualified name into its prefix and its local name.
pub(super) fn split_name(qualified: &str) -> (Option<&str>, &str) {
    match qualified.split_once(':') {
        Some((prefix, local)) => (Some(prefix), local),
        None => (None, qualified),
    }
}
