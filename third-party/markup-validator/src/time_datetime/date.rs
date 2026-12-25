use super::*;

/// Checks the clock and the optional time zone after a date.
pub(super) fn check_clock_tail(year: u32, month: u32, day: u32, tail: &str) -> Result<(), Failure> {
    check_date(year, month, day)?;
    let body = tail.strip_suffix('Z').unwrap_or(tail);
    let (clock, zone) = if body == tail {
        split_timezone_tail(body)
    } else {
        (body, None)
    };
    check_clock(clock)?;
    if let Some(zone) = zone {
        check_timezone(zone)?;
    }
    Ok(())
}

/// Splits a trailing numeric time zone from a clock.
pub(super) fn split_timezone_tail(text: &str) -> (&str, Option<&str>) {
    if let Some(index) = text.rfind(['+', '-']) {
        let candidate = &text[index..];
        if is_timezone(candidate) {
            return (&text[..index], Some(candidate));
        }
    }
    (text, None)
}

/// Checks a time value without a date.
pub(super) fn check_time_value(value: &str) -> Result<(), Failure> {
    check_clock(value)
}

/// Checks `HH:MM`, `HH:MM:SS` and an optional fraction.
pub(super) fn check_clock(clock: &str) -> Result<(), Failure> {
    let bytes = clock.as_bytes();
    if bytes.len() < 5 || bytes[2] != b':' {
        return Err(format_failure());
    }
    if !is_digits(&bytes[..2]) || !is_digits(&bytes[3..5]) {
        return Err(format_failure());
    }
    let hour = number(&bytes[..2]);
    let minute = number(&bytes[3..5]);
    if bytes.len() == 5 {
        return check_hour_minute(hour, minute);
    }
    if bytes[5] != b':' || bytes.len() < 8 || !is_digits(&bytes[6..8]) {
        return Err(format_failure());
    }
    let second = number(&bytes[6..8]);
    let rest = &clock[8..];
    let fraction = if rest.is_empty() {
        None
    } else {
        let Some(fraction) = rest.strip_prefix('.') else {
            return Err(format_failure());
        };
        if !is_digits(fraction.as_bytes()) {
            return Err(format_failure());
        }
        Some(fraction)
    };
    check_hour_minute(hour, minute)?;
    if second > 59 {
        return Err(fail("Second cannot be greater than 59."));
    }
    if let Some(fraction) = fraction {
        if fraction.len() > 3 {
            return Err(fail(
                "A fraction of a second must be one, two, or three digits.",
            ));
        }
    }
    Ok(())
}

/// Checks an hour and a minute pair.
pub(super) fn check_hour_minute(hour: u32, minute: u32) -> Result<(), Failure> {
    if hour > 23 {
        return Err(fail("Hour cannot be greater than 23."));
    }
    if minute > 59 {
        return Err(fail("Minute cannot be greater than 59."));
    }
    Ok(())
}

/// Checks a `YYYY-MM` value.
pub(super) fn check_month(year: u32, month: u32) -> Result<(), Failure> {
    if month < 1 {
        return Err(fail("Month cannot be less than 1."));
    }
    if month > 12 {
        return Err(fail("Month cannot be greater than 12."));
    }
    check_year(year)
}

/// Checks a `YYYY-MM-DD` value.
pub(super) fn check_date(year: u32, month: u32, day: u32) -> Result<(), Failure> {
    if month < 1 {
        return Err(fail("Month cannot be less than 1."));
    }
    if month > 12 {
        return Err(fail("Month cannot be greater than 12."));
    }
    if day < 1 {
        return Err(fail("Day cannot be less than 1."));
    }
    const DAYS: [u32; 12] = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    if day > DAYS[(month - 1) as usize] && !(day == 29 && month == 2 && is_leap_year(year)) {
        return Err(fail("Day out of range."));
    }
    check_year(year)
}

/// Checks a `MM-DD` value.
pub(super) fn check_yearless(month: &[u8], day: &[u8]) -> Result<(), Failure> {
    let month = number(month);
    let day = number(day);
    if month < 1 {
        return Err(fail("Month cannot be less than 1."));
    }
    if month > 12 {
        return Err(fail("Month cannot be greater than 12."));
    }
    if day < 1 {
        return Err(fail("Day cannot be less than 1."));
    }
    Ok(())
}

/// Checks a `YYYY-Www` value.
pub(super) fn check_week(year: u32, week: u32) -> Result<(), Failure> {
    if week < 1 {
        return Err(fail("Week cannot be less than 1."));
    }
    if week > 53 {
        return Err(fail("Week cannot be greater than 53."));
    }
    check_year(year)
}

/// Checks a year with the warning rules of the suite runner.
pub(super) fn check_year(year: u32) -> Result<(), Failure> {
    if year < 1 {
        return Err(fail("Year cannot be less than 1."));
    }
    if !(1000..3000).contains(&year) {
        return Err(warn("Year may be mistyped.", true));
    }
    Ok(())
}

/// Returns true for a numeric time zone designator.
pub(super) fn is_timezone(text: &str) -> bool {
    let bytes = text.as_bytes();
    if bytes.len() != 5 && bytes.len() != 6 {
        return false;
    }
    if !matches!(bytes[0], b'+' | b'-') || !is_digits(&bytes[1..3]) {
        return false;
    }
    if bytes.len() == 5 {
        is_digits(&bytes[3..5])
    } else {
        bytes[3] == b':' && is_digits(&bytes[4..6])
    }
}

/// Checks a numeric time zone designator.
pub(super) fn check_timezone(text: &str) -> Result<(), Failure> {
    if text == "Z" {
        return Ok(());
    }
    let bytes = text.as_bytes();
    let negative = bytes[0] == b'-';
    let hours = number(&bytes[1..3]);
    let minute_start = if bytes.len() == 5 { 3 } else { 4 };
    let minutes = number(&bytes[minute_start..]);
    if negative && hours == 0 && minutes == 0 {
        return Err(fail(
            "Minus sign not allowed in time zone designator when offset is zero. Use plus sign instead.",
        ));
    }
    if hours > 23 {
        return Err(fail("Hours out of range in time zone designator."));
    }
    if minutes > 59 {
        return Err(fail("Minutes out of range in time zone designator."));
    }
    if hours > 14 {
        return Err(warn(
            "Hours in time zone designator should be from “-12:00” to ”+14:00”",
            true,
        ));
    }
    if minutes != 0 && minutes != 30 && minutes != 45 {
        return Err(warn(
            "Minutes in time zone designator should be either “00”, “30”, or “45”.",
            true,
        ));
    }
    Ok(())
}
