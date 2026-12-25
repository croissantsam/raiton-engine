use super::host::*;
use super::scan::*;
use super::*;

/// Checks a value with the `file:` scheme.
pub(super) fn check_file(tail: &str) -> Result<(), Failure> {
    let chars: Vec<char> = tail.chars().collect();
    let Some(&first) = chars.first() else {
        return Ok(());
    };
    if first == '/' || first == '\\' {
        if first == '\\' {
            return Err(error("Backslash (\"\\\") used as path segment delimiter"));
        }
        match chars.get(1) {
            Some('/') => return check_file_host(&chars, 2),
            Some('\\') => {
                return Err(error("Backslash (\"\\\") used as path segment delimiter"));
            }
            _ => return scan_path(&chars, 1),
        }
    }
    if first == '?' {
        return scan_query(&chars, 1);
    }
    if first == '#' {
        return scan_fragment(&chars, 1);
    }
    scan_path(&chars, 0)
}

/// Checks the host of a `file:` URL and the path that follows it.
pub(super) fn check_file_host(chars: &[char], start: usize) -> Result<(), Failure> {
    let mut buffer: Vec<char> = Vec::new();
    let mut index = start;
    while index < chars.len() {
        let c = chars[index];
        if matches!(c, '\t' | '\n' | '\r') {
            return Err(error("Tab, new line or carriage return found"));
        }
        if matches!(c, '/' | '\\' | '?' | '#') {
            break;
        }
        buffer.push(c);
        index += 1;
    }
    let host: String = buffer.iter().collect();
    let mut host_chars = host.chars();
    let first = host_chars.next();
    let second = host_chars.next();
    let is_drive = host_chars.next().is_none()
        && first.is_some_and(|c| c.is_ascii_alphabetic())
        && matches!(second, Some(':') | Some('|'));
    if !is_drive {
        validate_host(&host, true)?;
    }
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

/// Checks a reference without a scheme against the base URL.
pub(super) fn check_relative(value: &str) -> Result<(), Failure> {
    let chars: Vec<char> = value.chars().collect();
    let Some(&first) = chars.first() else {
        return Ok(());
    };
    match first {
        '\\' => Err(error("Backslash (\"\\\") used as path segment delimiter")),
        '/' => match chars.get(1) {
            Some('/') => check_authority_and_rest(&chars, 2, false),
            Some('\\') => Err(error("Backslash (\"\\\") used as path segment delimiter")),
            _ => scan_path(&chars, 1),
        },
        '?' => scan_query(&chars, 1),
        '#' => scan_fragment(&chars, 1),
        _ => scan_path(&chars, 0),
    }
}

/// Checks a `data:` URL, whose tail starts after the colon.
pub(super) fn check_data(tail: &str) -> Result<(), Failure> {
    let chars: Vec<char> = tail.chars().collect();
    scan_scheme_data(&chars, 0)?;
    if chars.contains(&'#') {
        return Err(Failure {
            message: "Fragment is not allowed for data: URIs according to RFC 2397.".to_owned(),
            warning: true,
        });
    }
    let end = chars.iter().position(|&c| c == '?').unwrap_or(chars.len());
    let scheme_data: String = chars[..end].iter().collect();
    data_uri::check(&scheme_data).map_err(|message| Failure {
        message,
        warning: false,
    })
}
