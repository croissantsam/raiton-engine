use super::*;

/// Checks a host name, an IPv6 address in brackets, or an empty host.
pub(super) fn validate_host(host: &str, allow_empty: bool) -> Result<(), Failure> {
    if host.starts_with('[') {
        if !host.ends_with(']') {
            return Err(host_error("Illegal character"));
        }
        let inner = &host[1..host.len() - 1];
        if !is_ipv6(inner) {
            return Err(host_error("Illegal character"));
        }
        return Ok(());
    }
    if host.is_empty() {
        if allow_empty {
            return Ok(());
        }
        return Err(host_error("empty host"));
    }
    let decoded = percent_decode(host);
    let mapped = uts46_map(&decoded);
    for c in mapped.chars() {
        if is_idna_disallowed(c) {
            return Err(host_error(
                "A label or domain name contains disallowed characters.",
            ));
        }
    }
    for c in mapped.chars() {
        if matches!(
            c,
            '\0' | '\t'
                | '\n'
                | '\r'
                | ' '
                | '#'
                | '%'
                | '/'
                | ':'
                | '<'
                | '>'
                | '?'
                | '@'
                | '['
                | '\\'
                | ']'
                | '^'
                | '|'
        ) {
            let description = match c {
                ' ' => "space is not allowed".to_owned(),
                '\t' => "tab is not allowed".to_owned(),
                '\n' => "line break is not allowed".to_owned(),
                '\r' => "carriage return is not allowed".to_owned(),
                other => format!("“{other}” is not allowed"),
            };
            return Err(host_error(&format!(
                "Illegal character in domain: {description}"
            )));
        }
    }
    Ok(())
}

/// Returns true when `c` is a code point that IDNA disallows in a domain.
pub(super) fn is_idna_disallowed(c: char) -> bool {
    let cp = u32::from(c);
    if (0xFDD0..=0xFDEF).contains(&cp) {
        return true;
    }
    if cp >= 0xFFFE && (cp & 0xFFFE) == 0xFFFE {
        return true;
    }
    cp < 0x20 || cp == 0x7F || (0x80..=0x9F).contains(&cp)
}

/// Decodes the percent-encoded bytes of a host name.
pub(super) fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%'
            && index + 2 < bytes.len()
            && bytes[index + 1].is_ascii_hexdigit()
            && bytes[index + 2].is_ascii_hexdigit()
        {
            let high = hex_value(bytes[index + 1]);
            let low = hex_value(bytes[index + 2]);
            out.push((high << 4) | low);
            index += 3;
        } else {
            out.push(bytes[index]);
            index += 1;
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Applies the UTS 46 mapping that changes the shape of a domain.
pub(super) fn uts46_map(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for c in input.chars() {
        let cp = u32::from(c);
        match c {
            '\u{3002}' | '\u{FF0E}' | '\u{FF61}' => out.push('.'),
            '\u{FF01}'..='\u{FF5E}' => out.push(char::from_u32(cp - 0xFEE0).unwrap_or(c)),
            '\u{00AD}' | '\u{200B}' | '\u{200C}' | '\u{200D}' | '\u{2060}' | '\u{FEFF}' => {}
            other => out.push(other),
        }
    }
    out
}

/// Returns the value of one ASCII hex digit.
pub(super) fn hex_value(byte: u8) -> u8 {
    match byte {
        b'0'..=b'9' => byte - b'0',
        b'a'..=b'f' => byte - b'a' + 10,
        _ => byte - b'A' + 10,
    }
}

/// Returns true when `input` is an IPv6 address without its brackets.
pub(super) fn is_ipv6(input: &str) -> bool {
    let (head, tail) = match input.split_once("::") {
        Some((head, tail)) => {
            if tail.contains("::") {
                return false;
            }
            (head, Some(tail))
        }
        None => (input, None),
    };
    match tail {
        Some(tail) => match (
            count_ipv6_groups(head, false),
            count_ipv6_groups(tail, true),
        ) {
            (Some(left), Some(right)) => left + right < 8,
            _ => false,
        },
        None => count_ipv6_groups(head, true) == Some(8),
    }
}

/// Counts the 16-bit groups of one side of an IPv6 address.
pub(super) fn count_ipv6_groups(side: &str, allow_ipv4: bool) -> Option<usize> {
    if side.is_empty() {
        return Some(0);
    }
    let parts: Vec<&str> = side.split(':').collect();
    let mut count = 0;
    for (index, part) in parts.iter().enumerate() {
        if part.is_empty() {
            return None;
        }
        if part.contains('.') {
            if !allow_ipv4 || index != parts.len() - 1 || !is_ipv4(part) {
                return None;
            }
            count += 2;
        } else {
            if part.len() > 4 || !part.chars().all(|c| c.is_ascii_hexdigit()) {
                return None;
            }
            count += 1;
        }
    }
    Some(count)
}

/// Returns true when `input` is a dotted IPv4 address.
pub(super) fn is_ipv4(input: &str) -> bool {
    let parts: Vec<&str> = input.split('.').collect();
    parts.len() == 4
        && parts.iter().all(|part| {
            !part.is_empty() && part.len() <= 3 && part.chars().all(|c| c.is_ascii_digit())
        })
}
