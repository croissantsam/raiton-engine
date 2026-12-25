use super::host::*;
use super::*;

/// Checks the two hexadecimal digits after a percent sign.
pub(super) fn check_percent(chars: &[char], index: usize) -> Result<(), Failure> {
    let first = chars.get(index + 1).is_some_and(|c| c.is_ascii_hexdigit());
    let second = chars.get(index + 2).is_some_and(|c| c.is_ascii_hexdigit());
    if first && second {
        Ok(())
    } else {
        Err(error(
            "Percentage (\"%\") is not followed by two hexadecimal digits",
        ))
    }
}

/// Scans a path from `index` until the end.
pub(super) fn scan_path(chars: &[char], mut index: usize) -> Result<(), Failure> {
    while index < chars.len() {
        let c = chars[index];
        match c {
            '\\' => return Err(error("Backslash (\"\\\") used as path segment delimiter")),
            '?' => return scan_query(chars, index + 1),
            '#' => return scan_fragment(chars, index + 1),
            '\t' | '\n' | '\r' => {
                return Err(error("Tab, new line or carriage return found"));
            }
            '%' => {
                check_percent(chars, index)?;
                index += 3;
                continue;
            }
            other if !is_url_code_point(other) => {
                return Err(error(format!(
                    "Illegal character in path segment: {}",
                    describe(other)
                )));
            }
            _ => {}
        }
        index += 1;
    }
    Ok(())
}

/// Scans a query from `index` until the end or a fragment.
pub(super) fn scan_query(chars: &[char], mut index: usize) -> Result<(), Failure> {
    while index < chars.len() {
        let c = chars[index];
        match c {
            '#' => return scan_fragment(chars, index + 1),
            '\t' | '\n' | '\r' => {
                return Err(error("Tab, new line or carriage return found"));
            }
            '%' => {
                check_percent(chars, index)?;
                index += 3;
                continue;
            }
            other if !is_url_code_point(other) => {
                return Err(error(format!(
                    "Illegal character in query: {}",
                    describe(other)
                )));
            }
            _ => {}
        }
        index += 1;
    }
    Ok(())
}

/// Scans a fragment from `index` until the end.
pub(super) fn scan_fragment(chars: &[char], mut index: usize) -> Result<(), Failure> {
    while index < chars.len() {
        let c = chars[index];
        match c {
            '\t' | '\n' | '\r' => {
                return Err(error("Tab, new line or carriage return found"));
            }
            '%' => {
                check_percent(chars, index)?;
                index += 3;
                continue;
            }
            other if !is_url_code_point(other) => {
                return Err(error(format!(
                    "Illegal character in fragment: {}",
                    describe(other)
                )));
            }
            _ => {}
        }
        index += 1;
    }
    Ok(())
}

/// Scans the scheme data of a non-special scheme.
pub(super) fn scan_scheme_data(chars: &[char], mut index: usize) -> Result<(), Failure> {
    while index < chars.len() {
        let c = chars[index];
        match c {
            '?' => return scan_query(chars, index + 1),
            '#' => return scan_fragment(chars, index + 1),
            '%' => {
                check_percent(chars, index)?;
                index += 3;
                continue;
            }
            other if !is_url_code_point(other) => {
                return Err(error(format!(
                    "Illegal character in scheme data: {}",
                    describe(other)
                )));
            }
            _ => {}
        }
        index += 1;
    }
    Ok(())
}

/// Checks a value with an arbitrary non-special scheme.
pub(super) fn check_scheme_data_url(tail: &str) -> Result<(), Failure> {
    let chars: Vec<char> = tail.chars().collect();
    scan_scheme_data(&chars, 0)
}

/// Checks a value with a scheme that takes an authority.
///
/// `tail` starts just after the colon.
pub(super) fn check_authority_url(tail: &str) -> Result<(), Failure> {
    let chars: Vec<char> = tail.chars().collect();
    if chars.first() != Some(&'/') || chars.get(1) != Some(&'/') {
        return Err(error("Expected a slash (\"/\")"));
    }
    check_authority_and_rest(&chars, 2, false)
}

/// Parses the authority that starts at `start`, then the rest of the value.
pub(super) fn check_authority_and_rest(
    chars: &[char],
    start: usize,
    is_file: bool,
) -> Result<(), Failure> {
    let mut at_flag = false;
    let mut buffer: Vec<char> = Vec::new();
    let mut index = start;
    while index < chars.len() {
        let c = chars[index];
        if matches!(c, '\t' | '\n' | '\r') {
            return Err(error("Tab, new line or carriage return found"));
        }
        if c == '@' {
            if at_flag {
                return Err(error(
                    "User or password contains an at symbol (\"@\") not percent-encoded",
                ));
            }
            check_userinfo(&buffer)?;
            at_flag = true;
            buffer.clear();
            index += 1;
            continue;
        }
        if matches!(c, '/' | '\\' | '?' | '#') {
            break;
        }
        buffer.push(c);
        index += 1;
    }
    let host_port: String = buffer.iter().collect();
    let (host, port) = split_host_port(&host_port);
    validate_host(host, is_file)?;
    check_port(port)?;
    if index >= chars.len() {
        return Ok(());
    }
    match chars[index] {
        '\\' => Err(error("Backslash (\"\\\") used as path segment delimiter")),
        '?' => scan_query(chars, index + 1),
        '#' => scan_fragment(chars, index + 1),
        _ => scan_path(chars, index),
    }
}

/// Checks the user or password part of an authority.
pub(super) fn check_userinfo(chars: &[char]) -> Result<(), Failure> {
    let mut index = 0;
    while index < chars.len() {
        let c = chars[index];
        if matches!(c, '\t' | '\n' | '\r') {
            return Err(error("Tab, new line or carriage return found"));
        }
        if c == '%' {
            check_percent(chars, index)?;
            index += 3;
            continue;
        }
        // The pinned checker rejects every non-BMP character here: its
        // UTF-16 loop reads a surrogate code unit instead of the code point.
        if u32::from(c) > 0xFFFF || !is_url_code_point(c) {
            return Err(error(format!(
                "Illegal character in user or password: {}",
                describe(c)
            )));
        }
        index += 1;
    }
    Ok(())
}

/// Splits an authority into its host and port parts.
pub(super) fn split_host_port(input: &str) -> (&str, &str) {
    let mut in_brackets = false;
    for (index, c) in input.char_indices() {
        match c {
            '[' => in_brackets = true,
            ']' => in_brackets = false,
            ':' if !in_brackets => return (&input[..index], &input[index + 1..]),
            _ => {}
        }
    }
    (input, "")
}

/// Checks the port part of an authority.
pub(super) fn check_port(port: &str) -> Result<(), Failure> {
    if port.is_empty() {
        return Ok(());
    }
    if let Some(bad) = port.chars().find(|c| !c.is_ascii_digit()) {
        return Err(error(format!(
            "Illegal character in port: “{bad}” is not allowed"
        )));
    }
    let trimmed = port.trim_start_matches('0');
    if trimmed.len() > 5 {
        return Err(error("Port number must be less than 65536"));
    }
    let value: u32 = if trimmed.is_empty() {
        0
    } else {
        trimmed.parse().unwrap_or(65536)
    };
    if value > 65535 {
        return Err(error("Port number must be less than 65536"));
    }
    Ok(())
}
