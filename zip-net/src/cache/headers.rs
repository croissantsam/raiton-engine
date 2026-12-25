use super::*;

/// Returns the first value of `name` in `headers`, compared without case.
pub(super) fn field<'a>(headers: &'a [(String, String)], name: &str) -> Option<&'a str> {
    headers
        .iter()
        .find(|(field, _)| field.eq_ignore_ascii_case(name))
        .map(|(_, value)| value.as_str())
}

/// Returns the lowercase directives of `name` across every value.
pub(super) fn directives_of(headers: &[(String, String)]) -> Vec<String> {
    headers
        .iter()
        .filter(|(field, _)| field.eq_ignore_ascii_case("cache-control"))
        .flat_map(|(_, value)| value.split(','))
        .map(|directive| directive.trim().to_ascii_lowercase())
        .filter(|directive| !directive.is_empty())
        .collect()
}

/// Returns the seconds of a directive such as `max-age=30`.
pub(super) fn directive_seconds(directives: &[String], name: &str) -> Option<u64> {
    let prefix = format!("{name}=");
    directives.iter().find_map(|directive| {
        directive
            .strip_prefix(&prefix)
            .and_then(|value| value.trim().parse().ok())
    })
}

/// Returns the `max-stale` limit: the outer option says the directive is
/// there, the inner one that it names a number of seconds.
pub(super) fn max_stale(directives: &[String]) -> Option<Option<u64>> {
    let directive = directives
        .iter()
        .find(|directive| **directive == "max-stale" || directive.starts_with("max-stale="))?;
    Some(
        directive
            .strip_prefix("max-stale=")
            .and_then(|value| value.trim().parse().ok()),
    )
}

/// Returns the field names of `Vary`, lowercase.
pub(super) fn vary_names(headers: &[(String, String)]) -> Vec<String> {
    headers
        .iter()
        .filter(|(field, _)| field.eq_ignore_ascii_case("vary"))
        .flat_map(|(_, value)| value.split(','))
        .map(|name| name.trim().to_ascii_lowercase())
        .filter(|name| !name.is_empty())
        .collect()
}

/// Reports whether a response may be stored, as RFC 9111 §3 defines it.
pub(super) fn storable(headers: &[(String, String)], status: u16) -> bool {
    let directives = directives_of(headers);
    if directives.iter().any(|directive| directive == "no-store") {
        return false;
    }
    if vary_names(headers).iter().any(|name| name == "*") {
        return false;
    }
    // A `Pragma: no-cache` still stops a store, except when `immutable` says
    // the response never changes.
    if field(headers, "pragma").is_some_and(|value| {
        value
            .split(',')
            .any(|directive| directive.trim().eq_ignore_ascii_case("no-cache"))
    }) && !directives.iter().any(|directive| directive == "immutable")
    {
        return false;
    }
    if directives
        .iter()
        .any(|directive| directive.starts_with("max-age="))
        || field(headers, "expires").is_some()
        || directives.iter().any(|directive| directive == "public")
    {
        return true;
    }
    DEFAULT_CACHEABLE.contains(&status)
}

/// Returns the freshness lifetime of a response in seconds, as RFC 9111 §4.2
/// defines it. `received` is the time the response arrived, used as the `Date`
/// when the response carries none.
pub(super) fn freshness_lifetime(
    headers: &[(String, String)],
    status: u16,
    received: u64,
) -> Option<u64> {
    let directives = directives_of(headers);
    // `s-maxage` belongs to a shared cache; this one serves one page.
    if let Some(seconds) = directive_seconds(&directives, "max-age") {
        return Some(seconds);
    }
    let received = received as i64;
    let date = field(headers, "date")
        .and_then(parse_http_date)
        .unwrap_or(received);
    if let Some(value) = field(headers, "expires") {
        // A field that a cache cannot read, such as `0`, means already
        // expired: it never falls back to the heuristic lifetime.
        let Some(expires) = parse_http_date(value) else {
            return Some(0);
        };
        return Some(expires.saturating_sub(date).max(0) as u64);
    }
    if !heuristically_cacheable(status, &directives) {
        return None;
    }
    let modified = field(headers, "last-modified").and_then(parse_http_date)?;
    Some((date.saturating_sub(modified).max(0) / 10) as u64)
}

/// Reports whether a response without explicit expiration may use a heuristic
/// lifetime.
pub(super) fn heuristically_cacheable(status: u16, directives: &[String]) -> bool {
    DEFAULT_CACHEABLE.contains(&status) || directives.iter().any(|directive| directive == "public")
}

/// Returns the seconds of a field whose value is a delta in seconds.
pub(super) fn header_seconds(response: &HttpResponse, name: &str) -> Option<u64> {
    response.header(name)?.trim().parse().ok()
}

/// Reads an IMF-fixdate such as `Sun, 06 Nov 1994 08:49:37 GMT`.
pub(super) fn parse_http_date(value: &str) -> Option<i64> {
    let value = value.trim();
    let rest = value.split_once(", ").map_or(value, |(_, rest)| rest);
    let mut parts = rest.split_whitespace();
    let day: i64 = parts.next()?.parse().ok()?;
    let month = month_number(parts.next()?)?;
    let year: i64 = parts.next()?.parse().ok()?;
    let mut clock = parts.next()?.split(':');
    let hour: i64 = clock.next()?.parse().ok()?;
    let minute: i64 = clock.next()?.parse().ok()?;
    let second: i64 = clock.next()?.parse().ok()?;
    if !(1..=31).contains(&day) || hour > 23 || minute > 59 || second > 60 {
        return None;
    }
    Some(days_from_civil(year, month, day) * 86_400 + hour * 3_600 + minute * 60 + second)
}

/// Returns the month number of an English month name.
pub(super) fn month_number(name: &str) -> Option<i64> {
    const MONTHS: [&str; 12] = [
        "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
    ];
    MONTHS
        .iter()
        .position(|month| month.eq_ignore_ascii_case(name))
        .map(|index| index as i64 + 1)
}

/// Returns the days from 1970-01-01 to a proleptic Gregorian date.
pub(super) fn days_from_civil(year: i64, month: i64, day: i64) -> i64 {
    let year = if month <= 2 { year - 1 } else { year };
    let era = if year >= 0 { year } else { year - 399 } / 400;
    let year_of_era = year - era * 400;
    let shifted = (month + 9) % 12;
    let day_of_year = (153 * shifted + 2) / 5 + day - 1;
    let day_of_era = year_of_era * 365 + year_of_era / 4 - year_of_era / 100 + day_of_year;
    era * 146_097 + day_of_era - 719_468
}

/// Returns the current time in seconds since the Unix epoch.
pub(super) fn now_seconds() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_secs())
        .unwrap_or(0)
}
