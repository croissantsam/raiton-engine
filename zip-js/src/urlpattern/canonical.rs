//! Pattern-string encoding callbacks and the URL canonicalization rules.
//!
//! The URL brick has no public state-override parser, so host and pathname
//! normalization go through the dummy URL `https://dummy.invalid/` with the
//! URL setters. The remaining components use the percent-encode sets of the
//! URL Standard directly.

use crate::urlpattern::Error;
use zip_net::Url;

/// The dummy URL of the spec.
const DUMMY: &str = "https://dummy.invalid/";

/// Removes ASCII tab, newline and carriage return, as URL parsing does.
fn remove_tabs(value: &str) -> String {
    if value
        .bytes()
        .any(|byte| matches!(byte, b'\t' | b'\n' | b'\r'))
    {
        value
            .chars()
            .filter(|character| !matches!(character, '\t' | '\n' | '\r'))
            .collect()
    } else {
        value.to_owned()
    }
}

fn is_c0(byte: u8) -> bool {
    !(0x20..=0x7E).contains(&byte)
}

fn is_query(byte: u8) -> bool {
    is_c0(byte) || matches!(byte, b' ' | b'"' | b'#' | b'<' | b'>')
}

fn is_special_query(byte: u8) -> bool {
    is_query(byte) || byte == b'\''
}

fn is_path(byte: u8) -> bool {
    is_query(byte) || matches!(byte, b'?' | b'^' | b'`' | b'{' | b'}')
}

fn is_userinfo(byte: u8) -> bool {
    is_path(byte)
        || matches!(
            byte,
            b'/' | b':' | b';' | b'=' | b'@' | b'[' | b'\\' | b']' | b'|'
        )
}

fn is_fragment(byte: u8) -> bool {
    is_c0(byte) || matches!(byte, b' ' | b'"' | b'<' | b'>' | b'`')
}

fn percent_encode(value: &str, in_set: fn(u8) -> bool) -> String {
    let mut out = String::with_capacity(value.len());
    for byte in value.bytes() {
        if in_set(byte) {
            out.push('%');
            out.push_str(&format!("{byte:02X}"));
        } else {
            out.push(byte as char);
        }
    }
    out
}

/// Returns true for a special scheme of the URL Standard.
pub(crate) fn is_special_scheme(scheme: &str) -> bool {
    matches!(scheme, "http" | "https" | "ws" | "wss" | "ftp" | "file")
}

/// Returns the default port of a special scheme, when it has one.
pub(crate) fn default_port(scheme: &str) -> Option<u16> {
    match scheme {
        "http" | "ws" => Some(80),
        "https" | "wss" => Some(443),
        "ftp" => Some(21),
        _ => None,
    }
}

/// Returns true when `port` is the decimal default port of `scheme`.
pub(crate) fn is_default_port(scheme: &str, port: &str) -> bool {
    if port.is_empty() || !port.bytes().all(|byte| byte.is_ascii_digit()) {
        return false;
    }
    let Ok(number) = port.parse::<u32>() else {
        return false;
    };
    default_port(scheme) == Some(number as u16) && number <= u16::MAX as u32
}

/// Canonicalizes a protocol string, as the spec does.
pub(crate) fn protocol(value: &str) -> Result<String, Error> {
    if value.is_empty() {
        return Ok(String::new());
    }
    let probe = format!("{value}://dummy.invalid/");
    let url = Url::parse(&probe).map_err(|_| Error)?;
    Ok(url.scheme().to_owned())
}

/// Canonicalizes a hostname string, as the spec does.
pub(crate) fn hostname(value: &str) -> Result<String, Error> {
    if value.is_empty() {
        return Ok(String::new());
    }
    let value = remove_tabs(value);
    let mut inside_brackets = false;
    for character in value.chars() {
        match character {
            '[' => inside_brackets = true,
            ']' => inside_brackets = false,
            ':' if !inside_brackets => return Err(Error),
            _ => {}
        }
    }
    let mut url = Url::parse(DUMMY).map_err(|_| Error)?;
    url.set_hostname(&value);
    let host = url.host().unwrap_or("");
    if host == "dummy.invalid" && !value.eq_ignore_ascii_case("dummy.invalid") {
        return Err(Error);
    }
    Ok(host.to_owned())
}

/// Canonicalizes an IPv6 hostname pattern: only hex digits, brackets and
/// colons are allowed, and letters are lowercased.
pub(crate) fn ipv6_hostname(value: &str) -> Result<String, Error> {
    let mut out = String::with_capacity(value.len());
    for character in value.chars() {
        match character {
            '0'..='9' | 'a'..='f' | '[' | ']' | ':' => out.push(character),
            'A'..='F' => out.push(character.to_ascii_lowercase()),
            _ => return Err(Error),
        }
    }
    Ok(out)
}

/// Canonicalizes a port with an optional protocol, as the URL port state does.
pub(crate) fn port(value: &str, protocol: Option<&str>) -> Result<String, Error> {
    if value.is_empty() {
        return Ok(String::new());
    }
    let value = remove_tabs(value);
    let mut number: u32 = 0;
    let mut digits = 0usize;
    for character in value.chars() {
        if let Some(digit) = character.to_digit(10) {
            number = number * 10 + digit;
            if number > u32::from(u16::MAX) {
                return Err(Error);
            }
            digits += 1;
        } else {
            break;
        }
    }
    if digits == 0 {
        return Err(Error);
    }
    if let Some(scheme) = protocol
        && default_port(scheme) == Some(number as u16)
    {
        return Ok(String::new());
    }
    Ok(number.to_string())
}

/// Canonicalizes a username or password with the userinfo set.
pub(crate) fn userinfo(value: &str) -> String {
    percent_encode(&remove_tabs(value), is_userinfo)
}

/// Canonicalizes a pathname with the path start state of the URL parser.
pub(crate) fn pathname(value: &str) -> Result<String, Error> {
    if value.is_empty() {
        return Ok(String::new());
    }
    let leading_slash = value.starts_with('/');
    let modified = if leading_slash {
        value.to_owned()
    } else {
        format!("/-{value}")
    };
    let mut url = Url::parse(DUMMY).map_err(|_| Error)?;
    url.set_pathname(&modified);
    let result = url.path().to_owned();
    if leading_slash {
        Ok(result)
    } else {
        Ok(result.get(2..).unwrap_or("").to_owned())
    }
}

/// Canonicalizes an opaque pathname with the C0 control set.
pub(crate) fn opaque_pathname(value: &str) -> String {
    percent_encode(&remove_tabs(value), is_c0)
}

/// Canonicalizes a search with the special-query set.
pub(crate) fn search(value: &str) -> String {
    percent_encode(&remove_tabs(value), is_special_query)
}

/// Canonicalizes a hash with the fragment set.
pub(crate) fn hash(value: &str) -> String {
    percent_encode(&remove_tabs(value), is_fragment)
}

/// Escapes pattern syntax inside a string, as the spec's escape a pattern
/// string does.
pub(crate) fn escape_pattern_string(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for character in input.chars() {
        if matches!(
            character,
            '+' | '*' | '?' | ':' | '{' | '}' | '(' | ')' | '\\'
        ) {
            out.push('\\');
        }
        out.push(character);
    }
    out
}
