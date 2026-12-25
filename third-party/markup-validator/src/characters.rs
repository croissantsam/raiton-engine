//! Code points that HTML disallows in a document.
//!
//! The set follows the HTML parser rules: C0 controls other than the ASCII
//! whitespace, C1 controls and the noncharacters are forbidden. The message
//! uses lowercase hexadecimal digits, as the suite expects.

/// Returns true when `c` is a code point that HTML forbids.
pub(crate) fn is_forbidden(c: char) -> bool {
    let cp = u32::from(c);
    if cp == 0 {
        return true;
    }
    if cp < 0x20 && !matches!(c, '\t' | '\n' | '\x0C' | '\r') {
        return true;
    }
    if (0x80..=0x9F).contains(&cp) {
        return true;
    }
    if (0xFDD0..=0xFDEF).contains(&cp) {
        return true;
    }
    cp <= 0x10FFFF && (cp & 0xFFFE) == 0xFFFE
}

/// Builds the message for a forbidden code point.
pub(crate) fn message(c: char) -> String {
    format!("Forbidden code point U+{:04x}.", u32::from(c))
}

/// Returns one entry for each numeric character reference that expands to zero.
pub(crate) fn zero_references(source: &str) -> usize {
    let bytes = source.as_bytes();
    let mut count = 0;
    let mut index = 0;
    while index + 2 < bytes.len() {
        if bytes[index] == b'&' && bytes[index + 1] == b'#' {
            index += 2;
            let hexadecimal = matches!(bytes.get(index), Some(b'x' | b'X'));
            if hexadecimal {
                index += 1;
            }
            let start = index;
            let mut value: u32 = 0;
            let mut overflow = false;
            while index < bytes.len() {
                let digit = match bytes[index] {
                    b'0'..=b'9' => u32::from(bytes[index] - b'0'),
                    b'a'..=b'f' if hexadecimal => u32::from(bytes[index] - b'a' + 10),
                    b'A'..=b'F' if hexadecimal => u32::from(bytes[index] - b'A' + 10),
                    _ => break,
                };
                value = value.saturating_mul(if hexadecimal { 16 } else { 10 });
                if value > 0x10FFFF {
                    overflow = true;
                } else {
                    value += digit;
                }
                index += 1;
            }
            if index > start && !overflow && value == 0 {
                count += 1;
            }
            continue;
        }
        index += 1;
    }
    count
}

/// Returns the messages for numeric character references with forbidden values.
pub(crate) fn character_reference_messages(source: &str) -> Vec<String> {
    let mut messages = Vec::new();
    let bytes = source.as_bytes();
    let mut index = 0usize;
    while index + 2 < bytes.len() {
        if bytes[index] == b'&' && bytes[index + 1] == b'#' {
            let (radix_start, radix) =
                if bytes.get(index + 2) == Some(&b'x') || bytes.get(index + 2) == Some(&b'X') {
                    (index + 3, 16)
                } else {
                    (index + 2, 10)
                };
            let mut end = radix_start;
            while end < bytes.len()
                && (if radix == 16 {
                    bytes[end].is_ascii_hexdigit()
                } else {
                    bytes[end].is_ascii_digit()
                })
            {
                end += 1;
            }
            if end > radix_start && bytes.get(end) == Some(&b';') {
                if let Ok(value) = u32::from_str_radix(&source[radix_start..end], radix) {
                    if let Some(message) = character_reference_message(value) {
                        messages.push(message);
                    }
                }
                index = end + 1;
                continue;
            }
        }
        index += 1;
    }
    messages
}

/// Returns the message of one numeric character reference value, when bad.
fn character_reference_message(value: u32) -> Option<String> {
    if value == 0x0d {
        return Some("A numeric character reference expanded to carriage return.".to_owned());
    }
    if value > 0x10ffff || (0xd800..=0xdfff).contains(&value) {
        return Some("Character reference outside the permissible Unicode range.".to_owned());
    }
    if (value < 0x20 && !matches!(value, 0x09 | 0x0a | 0x0d)) || value == 0x7f {
        return Some(format!(
            "Character reference expands to a control character (U+{value:04x})."
        ));
    }
    if (0xfdd0..=0xfdef).contains(&value) {
        return Some(
            "Character reference expands to a permanently unassigned code point.".to_owned(),
        );
    }
    if value > 0xffff && (value & 0xffff) >= 0xfffe {
        return Some(format!(
            "Character reference expands to an astral non-character (U+{value:06x})."
        ));
    }
    if value <= 0xffff && (value & 0xffff) >= 0xfffe {
        return Some(format!(
            "Character reference expands to a non-character (U+{value:04x})."
        ));
    }
    None
}
