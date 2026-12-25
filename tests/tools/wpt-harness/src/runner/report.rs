//! The `testharness.js` report summary of one document.

/// The counts of the report that the prelude returns.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(super) struct Report {
    pub(super) harness: bool,
    pub(super) total: usize,
    pub(super) passed: usize,
    pub(super) failed: usize,
    pub(super) timeouts: usize,
    pub(super) notrun: usize,
    pub(super) script_errors: usize,
    pub(super) harness_status: isize,
}

/// Parses the prelude report.
pub(super) fn parse_report(text: &str) -> Option<Report> {
    let fields: Vec<&str> = text.trim().split(',').collect();
    if fields.len() != 8 {
        return None;
    }
    let mut numbers = [0usize; 7];
    for (index, field) in fields[..7].iter().enumerate() {
        numbers[index] = field.parse().ok()?;
    }
    let harness_status: isize = fields[7].parse().ok()?;
    Some(Report {
        harness: numbers[0] == 1,
        total: numbers[1],
        passed: numbers[2],
        failed: numbers[3],
        timeouts: numbers[4],
        notrun: numbers[5],
        script_errors: numbers[6],
        harness_status,
    })
}
