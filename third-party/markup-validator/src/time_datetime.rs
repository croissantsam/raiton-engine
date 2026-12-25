//! The `time-datetime` microsyntax of the `datetime` attribute of `time`.
//!
//! The accepted forms are those of the reference datatype: month, date,
//! yearless date, time, local date and time, time zone offset, global date and
//! time, week, year and duration. The checks after the shape follow
//! `AbstractDatetime` of the reference checker.
mod date;
mod duration;

use self::{date::*, duration::*};

use crate::datetime::is_leap_year;

/// One rejected `time-datetime` value.
pub(crate) struct Failure {
    /// Message after `Bad time-datetime: `.
    pub(crate) message: String,
    /// True when the reference checker reports a warning.
    pub(crate) warning: bool,
}

/// Checks one `time` element `datetime` value.
pub(crate) fn check_time_datetime(value: &str) -> Option<Failure> {
    let trimmed = value.trim_matches(is_whitespace);
    check_shape(trimmed).err()
}

/// Returns true for an HTML whitespace character.
fn is_whitespace(c: char) -> bool {
    matches!(c, ' ' | '\t' | '\x0C' | '\n' | '\r')
}

/// A plain non-warning failure.
fn fail(message: &str) -> Failure {
    Failure {
        message: message.to_owned(),
        warning: false,
    }
}

/// A failure with its warning flag.
fn warn(message: &str, warning: bool) -> Failure {
    Failure {
        message: message.to_owned(),
        warning,
    }
}

/// Checks the shape and the field ranges of one value.
fn check_shape(value: &str) -> Result<(), Failure> {
    if value.is_empty() {
        return Err(format_failure());
    }
    if let Some(rest) = value.strip_prefix('P') {
        if is_p_duration(rest) {
            return check_duration_fractions(rest);
        }
        return Err(format_failure());
    }
    if is_text_duration(value) {
        return check_text_duration(value);
    }
    if value == "Z" || is_timezone(value) {
        return check_timezone(value);
    }
    let bytes = value.as_bytes();
    if digits_len(bytes, 0) >= 4 {
        return check_year_prefix(value);
    }
    if bytes.len() >= 2 && bytes[0].is_ascii_digit() && bytes[1].is_ascii_digit() {
        if bytes.get(2) == Some(&b':') {
            return check_time_value(value);
        }
        if bytes.get(2) == Some(&b'-') && bytes.len() == 5 && is_digits(&bytes[3..]) {
            return check_yearless(&bytes[..2], &bytes[3..]);
        }
    }
    Err(format_failure())
}

/// The format error of the datatype.
fn format_failure() -> Failure {
    fail("The literal did not satisfy the time-datetime format.")
}

/// Returns true when all bytes are ASCII digits.
fn is_digits(bytes: &[u8]) -> bool {
    !bytes.is_empty() && bytes.iter().all(u8::is_ascii_digit)
}

/// Returns the count of ASCII digits that start at `index`.
fn digits_len(bytes: &[u8], index: usize) -> usize {
    bytes[index..]
        .iter()
        .take_while(|b| b.is_ascii_digit())
        .count()
}

/// Parses an ASCII digit slice into a number.
fn number(bytes: &[u8]) -> u32 {
    bytes
        .iter()
        .fold(0u32, |acc, b| acc * 10 + u32::from(b - b'0'))
}

/// Checks a value that starts with a year of at least four digits.
fn check_year_prefix(value: &str) -> Result<(), Failure> {
    let bytes = value.as_bytes();
    let year_len = digits_len(bytes, 0);
    let year = number(&bytes[..year_len]);
    let rest = &value[year_len..];
    if rest.is_empty() {
        return check_year(year);
    }
    let Some(rest) = rest.strip_prefix('-') else {
        return Err(format_failure());
    };
    if let Some(week) = rest.strip_prefix('W') {
        if week.len() != 2 || !is_digits(week.as_bytes()) {
            return Err(format_failure());
        }
        return check_week(year, number(week.as_bytes()));
    }
    let rb = rest.as_bytes();
    if rb.len() < 2 || !is_digits(&rb[..2]) {
        return Err(format_failure());
    }
    let month = number(&rb[..2]);
    if rb.len() == 2 {
        return check_month(year, month);
    }
    if rb.get(2) != Some(&b'-') {
        return Err(format_failure());
    }
    if rb.len() < 5 || !is_digits(&rb[3..5]) {
        return Err(format_failure());
    }
    let day = number(&rb[3..5]);
    let tail = &rest[5..];
    if tail.is_empty() {
        return check_date(year, month, day);
    }
    let sep = tail.as_bytes()[0];
    if sep != b'T' && sep != b' ' {
        return Err(format_failure());
    }
    check_clock_tail(year, month, day, &tail[1..])
}
