//! Judges one validator report against the expectation of its path.

use markup_validator::{Report, Severity};

/// The kind of expectation that a file path declares.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Kind {
    Valid,
    Invalid,
    HasWarn,
    HasInfo,
}

/// Reads the expectation kind of a suite-relative path.
fn kind_of(rel: &str) -> Kind {
    if rel.contains("novalid") {
        Kind::Invalid
    } else if rel.contains("haswarn") {
        Kind::HasWarn
    } else if rel.contains("hasinfo") {
        Kind::HasInfo
    } else {
        Kind::Valid
    }
}

/// Compares one report with the expectation of its path.
pub(super) fn judge(rel: &str, report: &Report, expected: Option<&str>) -> Result<(), String> {
    if report.checked_elements == 0 {
        return Err("the checker inspected no element".to_owned());
    }
    if report.checked_attributes == 0 && report.diagnostics.is_empty() {
        return Err("the checker inspected no URL attribute".to_owned());
    }
    match kind_of(rel) {
        Kind::Valid => {
            if let Some(diagnostic) = report
                .diagnostics
                .iter()
                .find(|diagnostic| diagnostic.severity != Severity::Info)
            {
                return Err(format!(
                    "unexpected {}: {}",
                    severity_name(diagnostic.severity),
                    diagnostic.message
                ));
            }
            Ok(())
        }
        Kind::Invalid => {
            let Some(first) = report
                .diagnostics
                .iter()
                .find(|diagnostic| diagnostic.severity == Severity::Error)
            else {
                return Err("expected an error but saw none".to_owned());
            };
            compare_message(first.message.as_str(), expected)
        }
        Kind::HasWarn => {
            if let Some(error) = report
                .diagnostics
                .iter()
                .find(|diagnostic| diagnostic.severity == Severity::Error)
            {
                return Err(format!(
                    "expected a warning but saw an error: {}",
                    error.message
                ));
            }
            let Some(first) = report
                .diagnostics
                .iter()
                .find(|diagnostic| diagnostic.severity == Severity::Warning)
            else {
                return Err("expected a warning but saw none".to_owned());
            };
            compare_message(first.message.as_str(), expected)
        }
        Kind::HasInfo => {
            if let Some(error) = report
                .diagnostics
                .iter()
                .find(|diagnostic| diagnostic.severity == Severity::Error)
            {
                return Err(format!(
                    "expected an info message but saw an error: {}",
                    error.message
                ));
            }
            let Some(first) = report
                .diagnostics
                .iter()
                .find(|diagnostic| diagnostic.severity == Severity::Info)
            else {
                return Err("expected an info message but saw none".to_owned());
            };
            compare_message(first.message.as_str(), expected)
        }
    }
}

/// Compares a reported message with the expected text, when there is one.
fn compare_message(reported: &str, expected: Option<&str>) -> Result<(), String> {
    if let Some(expected) = expected {
        if normalize(reported) != normalize(expected) {
            return Err(format!("expected “{expected}” but saw “{reported}”"));
        }
    }
    Ok(())
}

/// Normalizes a message as the reference runner does.
///
/// Every Unicode category C character becomes `?`. The control characters,
/// the private-use code points and the noncharacters are covered; the
/// remaining unassigned code points are not, because the crate has no Unicode
/// table.
fn normalize(text: &str) -> String {
    let text = swap_datetime_parts(text);
    text.chars()
        .map(|c| if is_category_c(c) { '?' } else { c })
        .collect()
}

/// Swaps the timezone and date parts of an `ins` or `del` datetime message,
/// as the reference runner does for a Java ordering difference.
fn swap_datetime_parts(text: &str) -> String {
    const ZONE: &str = "Bad datetime with timezone: ";
    const DATE: &str = " Bad date: ";
    let Some(zone_at) = text.find(ZONE) else {
        return text.to_owned();
    };
    let Some(date_rel) = text[zone_at..].rfind(DATE) else {
        return text.to_owned();
    };
    let date_at = zone_at + date_rel;
    let zone = &text[zone_at..date_at];
    let date = &text[date_at + 1..];
    format!("{}{} {}", &text[..zone_at], date, zone)
}

/// Returns true for control, private-use and noncharacter code points.
fn is_category_c(c: char) -> bool {
    let cp = u32::from(c);
    c.is_control()
        || (0xE000..=0xF8FF).contains(&cp)
        || (0xF0000..=0xFFFFD).contains(&cp)
        || (0x100000..=0x10FFFD).contains(&cp)
        || (0xFDD0..=0xFDEF).contains(&cp)
        || (cp >= 0xFFFE && (cp & 0xFFFE) == 0xFFFE)
}

/// Returns the name of a severity.
fn severity_name(severity: Severity) -> &'static str {
    match severity {
        Severity::Error => "error",
        Severity::Warning => "warning",
        Severity::Info => "info",
    }
}
