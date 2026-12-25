use super::*;

/// Parses the IMF-fixdate and RFC 850 forms of a cookie date.
///
/// An unparsable date is treated as the past, as the standard says, so the
/// cookie is dropped.
pub(super) fn parse_cookie_date(value: &str) -> Option<u64> {
    // The standard scans the tokens of the field rather than one fixed layout,
    // so the zone, a comma, a weekday and a two-digit year all pass through.
    let mut time = None;
    let mut day = None;
    let mut month = None;
    let mut year = None;
    for token in
        value.split(|character: char| !character.is_ascii_alphanumeric() && character != ':')
    {
        if token.is_empty() {
            continue;
        }
        if token.contains(':') {
            time = Some(token);
        } else if token.bytes().all(|byte| byte.is_ascii_digit()) {
            if token.len() < 3 && day.is_none() {
                day = Some(token);
            } else if year.is_none() {
                year = Some(token);
            }
        } else if let Some(number) = month_number(token) {
            month = Some(number);
        }
    }
    let (day, month, year, clock) = (day?, month?, year?, time?);
    let day: u64 = day.parse().ok()?;
    let year: u64 = year.parse().ok()?;
    let mut clock = clock.split(':');
    let hour: u64 = clock.next()?.parse().ok()?;
    let minute: u64 = clock.next()?.parse().ok()?;
    let second: u64 = clock.next()?.split_non_digit_prefix().parse().ok()?;
    if !(1..=31).contains(&day) || hour > 23 || minute > 59 || second > 60 {
        return None;
    }
    Some(days_from_civil(year, month, day) * 86_400 + hour * 3_600 + minute * 60 + second)
}

/// Returns the month number of an English three-letter month name.
pub(super) fn month_number(name: &str) -> Option<u64> {
    let months = [
        "jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec",
    ];
    months
        .iter()
        .position(|month| name.eq_ignore_ascii_case(month))
        .map(|index| index as u64 + 1)
}

/// Converts a civil date to a number of days since the Unix epoch.
///
/// This is the count of days of Howard Hinnant's `days_from_civil`, which is
/// exact for every year of the Gregorian calendar.
pub(super) fn days_from_civil(year: u64, month: u64, day: u64) -> u64 {
    let year = year as i64 - i64::from(month <= 2);
    let era = if year >= 0 { year } else { year - 399 } / 400;
    let year_of_era = year - era * 400;
    let month = month as i64;
    let day_of_year = (153 * (month + if month > 2 { -3 } else { 9 }) + 2) / 5 + day as i64 - 1;
    let day_of_era = year_of_era * 365 + year_of_era / 4 - year_of_era / 100 + day_of_year;
    let days = era * 146_097 + day_of_era - 719_468;
    u64::try_from(days).unwrap_or(0)
}

/// Returns the current time in seconds since the Unix epoch.
pub(super) fn now_seconds() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_secs())
        .unwrap_or(0)
}

/// Reads the digits at the start of `text`, so `37 GMT` yields `37`.
trait LeadingDigits {
    /// Returns the leading ASCII digits.
    fn split_non_digit_prefix(&self) -> &str;
}

impl LeadingDigits for str {
    fn split_non_digit_prefix(&self) -> &str {
        match self.find(|character: char| !character.is_ascii_digit()) {
            Some(index) => &self[..index],
            None => self,
        }
    }
}
