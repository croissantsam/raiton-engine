//! Datetime microsyntax of the `datetime` attribute of `ins` and `del`.
//!
//! The attribute accepts a date or a global date and time. The checker tries
//! both datatypes and reports the errors of both, in the same order as the
//! reference checker: the order of a Java `HashMap` whose keys are the message
//! texts.

/// The result of checking one datatype of the attribute.
struct DatatypeFailure {
    /// Message after `Bad date: ` or `Bad datetime with timezone: `.
    message: String,
    /// True when the reference checker reports the message as a warning.
    warning: bool,
}

/// One rejected `datetime` value.
pub(crate) struct Failure {
    /// Combined text of the datatype errors.
    pub(crate) message: String,
    /// True when either datatype error is a warning.
    pub(crate) warning: bool,
}

/// Checks a `datetime` value on `ins` or `del`.
pub(crate) fn check_datetime(value: &str) -> Option<Failure> {
    match (check_date_datatype(value), check_datetime_tz(value)) {
        (None, _) | (_, None) => None,
        (Some(date), Some(datetime)) => {
            let date_text = format!("Bad date: {}", date.message);
            let datetime_text = format!("Bad datetime with timezone: {}", datetime.message);
            let message = if bucket(&date_text) < bucket(&datetime_text) {
                format!("{date_text} {datetime_text}")
            } else {
                format!("{datetime_text} {date_text}")
            };
            Some(Failure {
                warning: date.warning || datetime.warning,
                message,
            })
        }
    }
}

/// Computes the `HashMap` bucket of a message key, as Java does.
fn bucket(text: &str) -> u32 {
    let mut hash: u32 = 0;
    for unit in text.encode_utf16() {
        hash = hash.wrapping_mul(31).wrapping_add(u32::from(unit));
    }
    (hash ^ (hash >> 16)) & 15
}

/// Checks a value as a date with the `date` datatype.
fn check_date_datatype(value: &str) -> Option<DatatypeFailure> {
    let bytes = value.as_bytes();
    let Some((year, month, day)) = split_date(bytes) else {
        return Some(format_failure(
            "The literal did not satisfy the date format.",
        ));
    };
    if bytes.len() != day_end(bytes) {
        return Some(format_failure(
            "The literal did not satisfy the date format.",
        ));
    }
    check_date(year, month, day)
}

/// Returns the byte offset after the `YYYY-MM-DD` prefix, when it is present.
fn day_end(bytes: &[u8]) -> usize {
    let mut index = 0;
    while index < bytes.len() && bytes[index].is_ascii_digit() {
        index += 1;
    }
    if index < 4 {
        return 0;
    }
    let year_end = index;
    if bytes.get(year_end) != Some(&b'-') {
        return 0;
    }
    let month_start = year_end + 1;
    if !two_digits(bytes, month_start) || bytes.get(month_start + 2) != Some(&b'-') {
        return 0;
    }
    let day_start = month_start + 3;
    if !two_digits(bytes, day_start) {
        return 0;
    }
    day_start + 2
}

/// Splits `YYYY-MM-DD` into its three parts.
fn split_date(bytes: &[u8]) -> Option<(u32, u32, u32)> {
    let end = day_end(bytes);
    if end == 0 {
        return None;
    }
    let year_end = bytes.iter().position(|b| *b == b'-')?;
    let year = digits(&bytes[..year_end])?;
    let month_start = year_end + 1;
    let month = digits(&bytes[month_start..month_start + 2])?;
    let day_start = month_start + 3;
    let day = digits(&bytes[day_start..day_start + 2])?;
    Some((year, month, day))
}

/// Returns true when two ASCII digits start at `index`.
fn two_digits(bytes: &[u8], index: usize) -> bool {
    bytes.get(index).is_some_and(u8::is_ascii_digit)
        && bytes.get(index + 1).is_some_and(u8::is_ascii_digit)
}

/// Parses ASCII digits into a number.
fn digits(bytes: &[u8]) -> Option<u32> {
    if bytes.is_empty() {
        return None;
    }
    let mut value: u32 = 0;
    for byte in bytes {
        if !byte.is_ascii_digit() {
            return None;
        }
        value = value.checked_mul(10)?.checked_add(u32::from(byte - b'0'))?;
    }
    Some(value)
}

/// Builds a non-warning failure.
fn format_failure(message: &str) -> DatatypeFailure {
    DatatypeFailure {
        message: message.to_owned(),
        warning: false,
    }
}

/// Checks a date the way `AbstractDatetime.checkDate` does.
fn check_date(year: u32, month: u32, day: u32) -> Option<DatatypeFailure> {
    if month < 1 {
        return Some(format_failure("Month cannot be less than 1."));
    }
    if month > 12 {
        return Some(format_failure("Month cannot be greater than 12."));
    }
    if day < 1 {
        return Some(format_failure("Day cannot be less than 1."));
    }
    const DAYS: [u32; 12] = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    if day > DAYS[(month - 1) as usize] && !(day == 29 && month == 2 && is_leap_year(year)) {
        return Some(format_failure("Day out of range."));
    }
    check_year(year)
}

/// Checks the year with the warning rules of the suite runner.
fn check_year(year: u32) -> Option<DatatypeFailure> {
    if year < 1 {
        return Some(format_failure("Year cannot be less than 1."));
    }
    if !(1000..3000).contains(&year) {
        return Some(DatatypeFailure {
            message: "Year may be mistyped.".to_owned(),
            warning: true,
        });
    }
    None
}

/// Returns true for a Gregorian leap year.
pub(crate) fn is_leap_year(year: u32) -> bool {
    year % 400 == 0 || (year % 4 == 0 && year % 100 != 0)
}

/// Checks a value as a global date and time with a time zone designator.
fn check_datetime_tz(value: &str) -> Option<DatatypeFailure> {
    let Some(parts) = split_datetime_tz(value) else {
        return Some(format_failure(
            "The literal did not satisfy the datetime with timezone format.",
        ));
    };
    if let Some(failure) = check_date(parts.year, parts.month, parts.day) {
        return Some(failure);
    }
    if parts.hour > 23 {
        return Some(format_failure("Hour cannot be greater than 23."));
    }
    if parts.minute > 59 {
        return Some(format_failure("Minute cannot be greater than 59."));
    }
    if let Some(second) = parts.second {
        if second > 59 {
            return Some(format_failure("Second cannot be greater than 59."));
        }
    }
    if let Some(fraction) = parts.fraction {
        if fraction.len() > 3 {
            return Some(format_failure(
                "A fraction of a second must be one, two, or three digits.",
            ));
        }
    }
    if let Some(timezone) = parts.timezone {
        return check_timezone(timezone);
    }
    None
}

/// The fields of a global date and time.
struct DateTimeParts<'a> {
    year: u32,
    month: u32,
    day: u32,
    hour: u32,
    minute: u32,
    second: Option<u32>,
    fraction: Option<&'a str>,
    timezone: Option<&'a str>,
}

/// Splits a global date and time with a time zone designator.
fn split_datetime_tz(value: &str) -> Option<DateTimeParts<'_>> {
    let bytes = value.as_bytes();
    let date_end = day_end(bytes);
    if date_end == 0 || date_end + 1 >= bytes.len() {
        return None;
    }
    let (year, month, day) = split_date(&bytes[..date_end])?;
    let separator = bytes[date_end];
    if separator != b'T' && separator != b' ' {
        return None;
    }
    let mut index = date_end + 1;
    if !two_digits(bytes, index) || bytes.get(index + 2) != Some(&b':') {
        return None;
    }
    let hour = digits(&bytes[index..index + 2])?;
    index += 3;
    if !two_digits(bytes, index) {
        return None;
    }
    let minute = digits(&bytes[index..index + 2])?;
    index += 2;
    let mut second = None;
    let mut fraction = None;
    if bytes.get(index) == Some(&b':') {
        index += 1;
        if !two_digits(bytes, index) {
            return None;
        }
        second = Some(digits(&bytes[index..index + 2])?);
        index += 2;
        if bytes.get(index) == Some(&b'.') {
            index += 1;
            let start = index;
            while index < bytes.len() && bytes[index].is_ascii_digit() {
                index += 1;
            }
            if index == start {
                return None;
            }
            fraction = Some(&value[start..index]);
        }
    }
    let rest = &value[index..];
    let timezone = if rest == "Z" {
        None
    } else if is_timezone(rest) {
        Some(rest)
    } else {
        return None;
    };
    Some(DateTimeParts {
        year,
        month,
        day,
        hour,
        minute,
        second,
        fraction,
        timezone,
    })
}

/// Returns true for a numeric time zone designator such as `-08:00`.
fn is_timezone(text: &str) -> bool {
    let bytes = text.as_bytes();
    if bytes.len() != 5 && bytes.len() != 6 {
        return false;
    }
    if !matches!(bytes[0], b'+' | b'-') || !two_digits(bytes, 1) {
        return false;
    }
    match bytes.len() {
        5 => two_digits(bytes, 3),
        6 => bytes[3] == b':' && two_digits(bytes, 4),
        _ => false,
    }
}

/// Checks a numeric time zone designator.
fn check_timezone(text: &str) -> Option<DatatypeFailure> {
    let bytes = text.as_bytes();
    let negative = bytes[0] == b'-';
    let hours = i32::try_from(digits(&bytes[1..3])?).ok()?;
    let minute_start = if bytes.len() == 5 { 3 } else { 4 };
    let minutes = digits(&bytes[minute_start..])?;
    let hours = if negative { -hours } else { hours };
    if negative && hours == 0 && minutes == 0 {
        return Some(format_failure(
            "Minus sign not allowed in time zone designator when offset is zero. Use plus sign instead.",
        ));
    }
    if !(-23..=23).contains(&hours) {
        return Some(format_failure(
            "Hours out of range in time zone designator.",
        ));
    }
    if minutes > 59 {
        return Some(format_failure(
            "Minutes out of range in time zone designator.",
        ));
    }
    if !(-12..=14).contains(&hours) {
        return Some(DatatypeFailure {
            message: "Hours in time zone designator should be from “-12:00” to ”+14:00”".to_owned(),
            warning: true,
        });
    }
    if minutes != 0 && minutes != 30 && minutes != 45 {
        return Some(DatatypeFailure {
            message: "Minutes in time zone designator should be either “00”, “30”, or “45”."
                .to_owned(),
            warning: true,
        });
    }
    None
}
