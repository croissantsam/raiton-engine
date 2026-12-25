//! Strict URL checking for URL-valued HTML attributes.
//!
//! The rules follow the checker that the WPT `conformance-checkers/`
//! documents expect: a reference is parsed with the URL error handler in
//! strict mode, so the first parse error is reported with the message text
//! that `messages.json` at pin `3d7a5a5` expects.
mod file;
mod host;
mod scan;

use self::{file::*, scan::*};

use crate::data_uri;

/// One rejected URL value.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Failure {
    /// Message after `Bad URL: `, with its final period.
    pub(crate) message: String,
    /// True when the checker reports a warning instead of an error.
    pub(crate) warning: bool,
}

/// Checks one URL attribute value.
///
/// `allow_empty` is true for an attribute whose datatype allows an empty or
/// whitespace-only value, as `href` on `a` does. Returns the first failure, or
/// `None` when the value passes.
pub(crate) fn check_iri_ref(value: &str, allow_empty: bool) -> Option<Failure> {
    if value.trim_matches(is_html_space).is_empty() {
        if allow_empty {
            return None;
        }
        return Some(Failure {
            message: "Must be non-empty.".to_owned(),
            warning: false,
        });
    }
    let trimmed = value.trim_matches(char::is_whitespace);
    if let Some((scheme, tail_start)) = split_scheme(trimmed) {
        return check_with_scheme(&scheme, &trimmed[tail_start..]);
    }
    check_relative(trimmed).err()
}

/// Checks one value whose datatype is an absolute URL.
///
/// No relative reference passes. `allow_empty` is true for attributes whose
/// datatype accepts an empty value, as `value` on an `input` of type `url`
/// does.
pub(crate) fn check_absolute(value: &str, allow_empty: bool) -> Option<Failure> {
    if value.trim_matches(is_html_space).is_empty() {
        if allow_empty {
            return None;
        }
        return Some(Failure {
            message: format!("The string “{}” is not an absolute URL.", value),
            warning: false,
        });
    }
    let trimmed = value.trim_matches(char::is_whitespace);
    if let Some((scheme, tail_start)) = split_scheme(trimmed) {
        return check_with_scheme(&scheme, &trimmed[tail_start..]);
    }
    Some(Failure {
        message: format!("The string “{trimmed}” is not an absolute URL."),
        warning: false,
    })
}

/// Checks the rest of a value after its scheme.
fn check_with_scheme(scheme: &str, tail: &str) -> Option<Failure> {
    let result = match scheme {
        "javascript" => Ok(()),
        "data" => check_data(tail),
        "http" | "https" | "ftp" => check_authority_url(tail),
        "file" => check_file(tail),
        "feed" | "webcal" => check_authority_url(tail),
        _ => check_scheme_data_url(tail),
    };
    result.err()
}

/// Returns true for an HTML space character.
fn is_html_space(c: char) -> bool {
    matches!(c, ' ' | '\t' | '\n' | '\x0C' | '\r')
}

/// Splits a leading scheme from a value.
///
/// Returns the lowercase scheme and the byte offset just after the colon.
/// Leading HTML spaces are skipped before the scheme, as the reference checker
/// does.
fn split_scheme(value: &str) -> Option<(String, usize)> {
    let mut scheme = String::new();
    let mut started = false;
    for (index, c) in value.char_indices() {
        if !started {
            if is_html_space(c) {
                continue;
            }
            if c.is_ascii_alphabetic() {
                started = true;
                scheme.push(c.to_ascii_lowercase());
                continue;
            }
            return None;
        }
        if c == ':' {
            return Some((scheme, index + 1));
        }
        if c.is_ascii_alphanumeric() || matches!(c, '+' | '-' | '.') {
            scheme.push(c.to_ascii_lowercase());
        } else {
            return None;
        }
    }
    None
}

/// Builds a parse failure whose message takes a final period.
fn error(message: impl Into<String>) -> Failure {
    Failure {
        message: format!("{}.", message.into()),
        warning: false,
    }
}

/// Builds a host failure. `inner` keeps its own final period when it has one.
fn host_error(inner: &str) -> Failure {
    Failure {
        message: format!("Invalid host: {inner}."),
        warning: false,
    }
}

/// Describes an illegal character for a component message.
fn describe(c: char) -> String {
    match c {
        ' ' => "space is not allowed".to_owned(),
        '\t' => "tab is not allowed".to_owned(),
        '\n' => "line break is not allowed".to_owned(),
        '\r' => "carriage return is not allowed".to_owned(),
        other => format!("“{other}” is not allowed"),
    }
}

/// Returns true when `c` is a URL code point.
fn is_url_code_point(c: char) -> bool {
    if c.is_ascii_alphanumeric() {
        return true;
    }
    if matches!(
        c,
        '!' | '$'
            | '&'
            | '\''
            | '('
            | ')'
            | '*'
            | '+'
            | ','
            | '-'
            | '.'
            | '/'
            | ':'
            | ';'
            | '='
            | '?'
            | '@'
            | '_'
            | '~'
    ) {
        return true;
    }
    let cp = u32::from(c);
    (0xA0..=0xD7FF).contains(&cp)
        || (0xE000..=0xFDCF).contains(&cp)
        || (0xFDF0..=0xFFEF).contains(&cp)
        || ((0x10000..=0x10FFFD).contains(&cp) && (cp & 0xFFFF) <= 0xFFFD)
}
