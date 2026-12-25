//! Types that describe one URL run and its failure.

use std::error::Error;
use std::fmt::{self, Write as _};
use std::path::PathBuf;
use zip_conformance::ObservedStatus;

/// The outcome of one JSON file.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FileOutcome {
    /// Suite-relative path.
    pub path: String,
    /// Recorded status of the file.
    pub status: ObservedStatus,
    /// Number of cases in the file.
    pub cases: usize,
    /// Number of cases that failed.
    pub failed: usize,
    /// Why the file was skipped, when it was.
    pub detail: Option<String>,
}

/// One case whose result differed from its expectation.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Failure {
    /// Suite-relative path of the case file.
    pub path: String,
    /// Zero-based index of the case in its file.
    pub index: usize,
    /// Input URL of the case.
    pub input: String,
    /// Base URL of the case, when it has one.
    pub base: Option<String>,
    /// What differed, or why the case failed.
    pub detail: String,
}

/// The outcome of one full run.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RunSummary {
    /// Pinned upstream commit of the checkout that was run.
    pub revision: String,
    /// One record per JSON file, in path order.
    pub outcomes: Vec<FileOutcome>,
    /// Number of cases in the run, including the skipped files.
    pub cases: usize,
    /// Number of cases that failed.
    pub failing_cases: usize,
    /// Number of cases in skipped files.
    pub skipped_cases: usize,
    /// Every case that did not match, in path and case order.
    pub failures: Vec<Failure>,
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

    /// Returns the number of cases that passed.
    #[must_use]
    pub fn passed_cases(&self) -> usize {
        self.cases - self.failing_cases - self.skipped_cases
    }

    /// Builds one line per case file with its case counts.
    #[must_use]
    pub fn details(&self) -> String {
        let mut text = String::new();
        for outcome in &self.outcomes {
            let status = match outcome.status {
                ObservedStatus::Pass => "pass",
                ObservedStatus::Fail => "fail",
                ObservedStatus::Skip => "skip",
            };
            let _ = write!(
                text,
                "{status} {}: {} cases, {} failed",
                outcome.path, outcome.cases, outcome.failed
            );
            if let Some(detail) = &outcome.detail {
                let _ = write!(text, ", {detail}");
            }
            text.push('\n');
        }
        text
    }

    /// Builds one line per failed case.
    #[must_use]
    pub fn failures(&self) -> String {
        let mut text = String::new();
        for failure in &self.failures {
            let base = failure.base.as_deref().unwrap_or("<none>");
            let _ = writeln!(
                text,
                "{} case {}: input `{}` base `{}`: {}",
                failure.path, failure.index, failure.input, base, failure.detail
            );
        }
        text
    }

    /// Builds the results file in the `zip-conformance` format.
    #[must_use]
    pub fn results_file(&self) -> String {
        let mut text = String::from("# zip-conformance results v1\n");
        let _ = writeln!(text, "suite wpt");
        let _ = writeln!(text, "revision {}", self.revision);
        for outcome in &self.outcomes {
            let status = match outcome.status {
                ObservedStatus::Pass => "pass",
                ObservedStatus::Fail => "fail",
                ObservedStatus::Skip => "skip",
            };
            let _ = writeln!(text, "{status} {}", outcome.path);
        }
        text
    }
}

/// A case file collection or read that failed.
#[derive(Clone, Debug, PartialEq, Eq)]
#[non_exhaustive]
pub enum RunError {
    /// A data file could not be read.
    Io {
        /// Path that failed.
        path: PathBuf,
        /// Operating system message.
        message: String,
    },
    /// A data file is not valid JSON of the expected shape.
    Format {
        /// Path that failed.
        path: PathBuf,
        /// What was wrong.
        message: String,
    },
}

impl fmt::Display for RunError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Io { path, message } => {
                write!(formatter, "cannot read {}: {message}", path.display())
            }
            Self::Format { path, message } => {
                write!(formatter, "invalid {}: {message}", path.display())
            }
        }
    }
}

impl Error for RunError {}
