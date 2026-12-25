//! The outcome records of one test file and of one run.

use super::*;

/// The outcome of one test file.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FileOutcome {
    /// Suite-relative path of the test file.
    pub path: String,
    /// Recorded status of the file.
    pub status: ObservedStatus,
    /// Number of tests the file declared.
    pub tests: usize,
    /// Number of tests that passed.
    pub passed: usize,
    /// Number of tests that failed.
    pub failed: usize,
    /// Number of tests that timed out.
    pub timeouts: usize,
    /// Why the file was skipped or how it failed.
    pub detail: Option<String>,
    /// Name and message of the first test, script or timer that failed.
    pub first_failure: Option<String>,
    /// Wall-clock time of the file in milliseconds, recorded by the run loop.
    pub duration_ms: u64,
}

/// The outcome of one diagnostic page run.
///
/// This is the result of [`super::run_diagnostic_page`], which runs a manual
/// page on request of a person outside a suite run. It is never written to a
/// results file or an expectation file.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DiagnosticOutcome {
    /// Counts and status of the page.
    pub outcome: FileOutcome,
    /// One line per failed test, script or harness error.
    pub failures: Vec<String>,
}

/// The outcome of one full run.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RunSummary {
    /// Pinned upstream commit of the checkout that was run.
    pub revision: String,
    /// One record per test file, in path order.
    pub outcomes: Vec<FileOutcome>,
}

impl RunSummary {
    /// Returns the number of files that passed.
    #[must_use]
    pub fn passed_files(&self) -> usize {
        self.outcomes
            .iter()
            .filter(|outcome| outcome.status == ObservedStatus::Pass)
            .count()
    }

    /// Returns the number of files that failed.
    #[must_use]
    pub fn failed_files(&self) -> usize {
        self.outcomes
            .iter()
            .filter(|outcome| outcome.status == ObservedStatus::Fail)
            .count()
    }

    /// Returns the number of files that were skipped.
    #[must_use]
    pub fn skipped_files(&self) -> usize {
        self.outcomes
            .iter()
            .filter(|outcome| outcome.status == ObservedStatus::Skip)
            .count()
    }

    /// Returns the number of tests that ran and passed.
    #[must_use]
    pub fn passed_tests(&self) -> usize {
        self.outcomes.iter().map(|outcome| outcome.passed).sum()
    }

    /// Returns the number of tests that ran and failed.
    #[must_use]
    pub fn failed_tests(&self) -> usize {
        self.outcomes.iter().map(|outcome| outcome.failed).sum()
    }

    /// Returns the number of tests that timed out.
    #[must_use]
    pub fn timed_out_tests(&self) -> usize {
        self.outcomes.iter().map(|outcome| outcome.timeouts).sum()
    }

    /// Builds one line per file with its test counts.
    #[must_use]
    pub fn details(&self) -> String {
        let mut text = String::new();
        for outcome in &self.outcomes {
            let status = match outcome.status {
                ObservedStatus::Pass => "pass",
                ObservedStatus::Fail => "fail",
                ObservedStatus::Skip => "skip",
            };
            text.push_str(&format!(
                "{status} {}: {} tests, {} passed, {} failed, {} timed out",
                outcome.path, outcome.tests, outcome.passed, outcome.failed, outcome.timeouts
            ));
            if let Some(detail) = &outcome.detail {
                text.push_str(&format!(" ({detail})"));
            }
            if let Some(failure) = &outcome.first_failure {
                text.push_str(&format!("; first failure: {failure}"));
            }
            text.push('\n');
        }
        text
    }

    /// Builds one line per failed file with its first failure message.
    #[must_use]
    pub fn failures(&self) -> String {
        let mut text = String::new();
        for outcome in &self.outcomes {
            if outcome.status != ObservedStatus::Fail {
                continue;
            }
            let reason = outcome
                .first_failure
                .as_deref()
                .or(outcome.detail.as_deref())
                .unwrap_or("no detail");
            text.push_str(&format!("fail {}: {reason}\n", outcome.path));
        }
        text
    }

    /// Builds the results file in the `zip-conformance` format.
    #[must_use]
    pub fn results_file(&self) -> String {
        let mut text = String::from("# zip-conformance results v1\n");
        text.push_str("suite wpt\n");
        text.push_str(&format!("revision {}\n", self.revision));
        for outcome in &self.outcomes {
            let status = match outcome.status {
                ObservedStatus::Pass => "pass",
                ObservedStatus::Fail => "fail",
                ObservedStatus::Skip => "skip",
            };
            match (outcome.status, &outcome.detail) {
                (ObservedStatus::Skip, Some(reason)) => {
                    text.push_str(&format!(
                        "skip {} {}ms {reason}\n",
                        outcome.path, outcome.duration_ms
                    ));
                }
                _ => text.push_str(&format!(
                    "{status} {} {}ms\n",
                    outcome.path, outcome.duration_ms
                )),
            }
        }
        text
    }
}
