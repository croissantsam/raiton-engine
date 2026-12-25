//! Turns one report into a recorded file outcome.

use super::*;
use crate::runner::report::Report;

/// Classifies a file from its report.
pub(super) fn classify(path: &str, report: Report, first_failure: Option<String>) -> FileOutcome {
    let harness_error = report.harness_status == 1 || report.harness_status == 2;
    let detail = if !report.harness {
        Some("testharness.js did not load".to_owned())
    } else if report.script_errors > 0 {
        Some(format!(
            "{} failed, {} timed out, {} script errors",
            report.failed, report.timeouts, report.script_errors
        ))
    } else if report.total == 0 && harness_error {
        Some("the testharness reported an error".to_owned())
    } else if report.total == 0 {
        Some("the file declared no tests".to_owned())
    } else if report.failed > 0 || report.timeouts > 0 || harness_error {
        Some(format!(
            "{} failed, {} timed out, harness status {}",
            report.failed, report.timeouts, report.harness_status
        ))
    } else {
        None
    };
    let status = if detail.is_none() {
        ObservedStatus::Pass
    } else {
        ObservedStatus::Fail
    };
    FileOutcome {
        path: path.to_owned(),
        status,
        tests: report.total,
        passed: report.passed,
        failed: report.failed,
        timeouts: report.timeouts,
        detail,
        first_failure,
        duration_ms: 0,
    }
}

/// Classifies a crashtest document, which has no testharness.
///
/// It passes when its scripts ran with no reported error and its `test-wait`
/// class cleared. That proves only that the page did not crash or hang.
pub(super) fn classify_crashtest(
    path: &str,
    report: Report,
    first_failure: Option<String>,
    wait_cleared: bool,
) -> FileOutcome {
    let detail = if report.script_errors > 0 {
        Some(format!("crashtest: {} script errors", report.script_errors))
    } else if !wait_cleared {
        Some("crashtest: the document kept the test-wait class".to_owned())
    } else {
        None
    };
    let status = if detail.is_none() {
        ObservedStatus::Pass
    } else {
        ObservedStatus::Fail
    };
    FileOutcome {
        path: path.to_owned(),
        status,
        tests: 0,
        passed: 0,
        failed: 0,
        timeouts: 0,
        detail,
        first_failure,
        duration_ms: 0,
    }
}

/// Returns `text` as one short line for a log.
pub(super) fn one_line(text: &str) -> String {
    const LIMIT: usize = 300;
    let mut out = String::with_capacity(text.len().min(LIMIT));
    for character in text.chars() {
        if out.len() >= LIMIT {
            out.push_str("...");
            break;
        }
        out.push(if character.is_control() {
            ' '
        } else {
            character
        });
    }
    out
}

/// Escapes `value` as one JavaScript string literal.
pub(super) fn js_string(value: &str) -> String {
    let mut out = String::with_capacity(value.len() + 2);
    out.push('"');
    for character in value.chars() {
        match character {
            '\\' => out.push_str("\\\\"),
            '"' => out.push_str("\\\""),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            '\u{2028}' => out.push_str("\\u2028"),
            '\u{2029}' => out.push_str("\\u2029"),
            character if (character as u32) < 0x20 => {
                out.push_str(&format!("\\u{:04x}", character as u32));
            }
            character => out.push(character),
        }
    }
    out.push('"');
    out
}
