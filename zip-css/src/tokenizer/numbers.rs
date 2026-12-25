//! Number scanning for numeric tokens.

/// Result of scanning one CSS number.
pub(crate) struct NumberEnd {
    /// Offset just past the number.
    pub(crate) end: usize,
    /// True when the number has no fraction and no exponent.
    pub(crate) integer: bool,
}

/// Returns true when a number starts at `start`.
pub(crate) fn starts_number(input: &str, start: usize) -> bool {
    let bytes = input.as_bytes();
    match bytes.get(start) {
        Some(b'+' | b'-') => match bytes.get(start + 1) {
            Some(byte) if byte.is_ascii_digit() => true,
            Some(b'.') => matches!(bytes.get(start + 2), Some(byte) if byte.is_ascii_digit()),
            _ => false,
        },
        Some(b'.') => matches!(bytes.get(start + 1), Some(byte) if byte.is_ascii_digit()),
        Some(byte) => byte.is_ascii_digit(),
        None => false,
    }
}

/// Scans the number that starts at `start`.
///
/// The caller must have checked [`starts_number`] first.
pub(crate) fn consume_number(input: &str, start: usize) -> NumberEnd {
    let bytes = input.as_bytes();
    let mut index = start;
    let mut integer = true;
    if matches!(bytes.get(index), Some(b'+' | b'-')) {
        index += 1;
    }
    while matches!(bytes.get(index), Some(byte) if byte.is_ascii_digit()) {
        index += 1;
    }
    if bytes.get(index) == Some(&b'.')
        && matches!(bytes.get(index + 1), Some(byte) if byte.is_ascii_digit())
    {
        integer = false;
        index += 1;
        while matches!(bytes.get(index), Some(byte) if byte.is_ascii_digit()) {
            index += 1;
        }
    }
    if matches!(bytes.get(index), Some(b'e' | b'E')) {
        let mut probe = index + 1;
        if matches!(bytes.get(probe), Some(b'+' | b'-')) {
            probe += 1;
        }
        if matches!(bytes.get(probe), Some(byte) if byte.is_ascii_digit()) {
            integer = false;
            index = probe;
            while matches!(bytes.get(index), Some(byte) if byte.is_ascii_digit()) {
                index += 1;
            }
        }
    }
    NumberEnd {
        end: index,
        integer,
    }
}
