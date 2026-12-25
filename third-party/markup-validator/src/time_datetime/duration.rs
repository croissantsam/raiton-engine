use super::*;

/// Returns true for the body of a `P...` duration.
pub(super) fn is_p_duration(rest: &str) -> bool {
    if rest.is_empty() {
        return false;
    }
    let bytes = rest.as_bytes();
    let mut index = 0;
    let date_part = take_number(bytes, &mut index);
    if index < bytes.len() && bytes[index] == b'D' {
        index += 1;
        if index == bytes.len() {
            return true;
        }
        if bytes[index] != b'T' {
            return false;
        }
    } else if index < bytes.len() && bytes[index] == b'T' {
    } else {
        return false;
    }
    if index >= bytes.len() || bytes[index] != b'T' {
        return false;
    }
    index += 1;
    let start = index;
    let mut fields = 0;
    while index < bytes.len() {
        if !take_number(bytes, &mut index) {
            if index == start && fields == 0 {
                return false;
            }
            break;
        }
        if index >= bytes.len() {
            return false;
        }
        match bytes[index] {
            b'H' | b'M' => {
                index += 1;
                fields += 1;
            }
            b'S' => {
                index += 1;
                return index == bytes.len();
            }
            b'.' => {
                index += 1;
                let fraction_start = index;
                while index < bytes.len() && bytes[index].is_ascii_digit() {
                    index += 1;
                }
                if index == fraction_start || bytes.get(index) != Some(&b'S') {
                    return false;
                }
                index += 1;
                return index == bytes.len();
            }
            _ => return false,
        }
    }
    let _ = date_part;
    fields > 0 && index == bytes.len()
}

/// Takes a non-empty run of digits.
pub(super) fn take_number(bytes: &[u8], index: &mut usize) -> bool {
    let start = *index;
    while *index < bytes.len() && bytes[*index].is_ascii_digit() {
        *index += 1;
    }
    *index > start
}

/// Checks the fractions of a `P...` duration.
pub(super) fn check_duration_fractions(rest: &str) -> Result<(), Failure> {
    if let Some(index) = rest.find('.') {
        let fraction: String = rest[index + 1..]
            .chars()
            .take_while(char::is_ascii_digit)
            .collect();
        if fraction.len() > 3 {
            return Err(fail(
                "A fraction of a second must be one, two, or three digits.",
            ));
        }
    }
    Ok(())
}

/// Returns true for a duration with unit words such as `1h 2m`.
pub(super) fn is_text_duration(value: &str) -> bool {
    let mut rest = value.trim_start_matches(is_whitespace);
    let mut fields = 0;
    loop {
        let start = rest;
        let digits = rest.chars().take_while(char::is_ascii_digit).count();
        if digits == 0 {
            return fields > 0 && start.is_empty();
        }
        rest = &rest[digits..];
        if rest.starts_with('.') {
            let fraction = rest[1..].chars().take_while(char::is_ascii_digit).count();
            if fraction == 0 {
                return false;
            }
            rest = &rest[1 + fraction..];
            rest = rest.trim_start_matches(is_whitespace);
            let Some(after) = rest.strip_prefix(['S', 's']) else {
                return false;
            };
            rest = after;
        } else {
            rest = rest.trim_start_matches(is_whitespace);
            let mut chars = rest.chars();
            let Some(unit) = chars.next() else {
                return false;
            };
            if !matches!(
                unit,
                'W' | 'w' | 'D' | 'd' | 'H' | 'h' | 'M' | 'm' | 'S' | 's'
            ) {
                return false;
            }
            rest = chars.as_str();
            if matches!(unit, 'S' | 's') {
                return rest.is_empty();
            }
            fields += 1;
        }
    }
}

/// Checks the fractions of a text duration.
pub(super) fn check_text_duration(value: &str) -> Result<(), Failure> {
    for (index, part) in value
        .match_indices('.')
        .map(|(index, _)| (index, &value[index + 1..]))
    {
        let _ = index;
        let fraction = part.chars().take_while(char::is_ascii_digit).count();
        let after = part[fraction..].trim_start_matches(is_whitespace);
        if after.starts_with(['S', 's']) && fraction > 3 {
            return Err(fail(
                "A fraction of a second must be one, two, or three digits.",
            ));
        }
    }
    Ok(())
}
