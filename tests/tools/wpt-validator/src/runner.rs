//! Suite runner over the WPT `conformance-checkers` documents.
//!
//! The pass rules follow the reference conformance-checker runner:
//!
//! - A valid file must report no error and no warning.
//! - A file whose path contains `novalid` must report an error, and the first
//!   error must match its `messages.json` text when it has one.
//! - A file whose path contains `haswarn` must report no error, and its first
//!   warning must match its `messages.json` text.
//! - A file whose path contains `hasinfo` must report an info message that
//!   matches its `messages.json` text.
//!
//! Messages are compared after every Unicode category C character becomes `?`,
//! as the reference runner does.

use markup_validator::{check_html, check_xhtml};
use std::collections::HashMap;
use std::error::Error;
use std::fmt::{self, Write as _};
use std::path::{Path, PathBuf};
use zip_conformance::ObservedStatus;

mod families;
mod files;
mod judge;

pub use families::ENABLED_FAMILIES;
use families::family_of;
use files::{discover, load_messages};
use judge::judge;

/// Directory that holds the conformance-checker files inside the suite.
pub const AREA_DIRECTORY: &str = "conformance-checkers";

/// The outcome of one document.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FileOutcome {
    /// Suite-relative path, from the WPT root.
    pub path: String,
    /// Recorded status of the file.
    pub status: ObservedStatus,
    /// Why the file was skipped or failed, when it did.
    pub detail: Option<String>,
}

/// The outcome of one full run.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RunSummary {
    /// Pinned upstream commit of the checkout that was run.
    pub revision: String,
    /// One record per file, in path order.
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

    /// Builds one line per file with its detail.
    #[must_use]
    pub fn details(&self) -> String {
        let mut text = String::new();
        for outcome in &self.outcomes {
            let status = status_name(outcome.status);
            let detail = outcome.detail.as_deref().unwrap_or("ok");
            let _ = writeln!(text, "{status} {}: {detail}", outcome.path);
        }
        text
    }

    /// Builds one line per failed file.
    #[must_use]
    pub fn failures(&self) -> String {
        let mut text = String::new();
        for outcome in &self.outcomes {
            if outcome.status == ObservedStatus::Fail {
                let detail = outcome.detail.as_deref().unwrap_or("no detail");
                let _ = writeln!(text, "fail {}: {detail}", outcome.path);
            }
        }
        text
    }

    /// Builds the results file in the `zip-conformance` format.
    #[must_use]
    pub fn results_file(&self) -> String {
        let mut text = String::from("# zip-conformance results v1\n");
        text.push_str("suite wpt\n");
        let _ = writeln!(text, "revision {}", self.revision);
        for outcome in &self.outcomes {
            match (outcome.status, &outcome.detail) {
                (ObservedStatus::Skip, Some(detail)) => {
                    let _ = writeln!(text, "skip {} {}", outcome.path, one_line(detail));
                }
                _ => {
                    let _ = writeln!(text, "{} {}", status_name(outcome.status), outcome.path);
                }
            }
        }
        text
    }
}

/// A run that could not start or finish.
#[derive(Clone, Debug, PartialEq, Eq)]
#[non_exhaustive]
pub enum RunError {
    /// A directory or file could not be read.
    Io {
        /// Path that failed.
        path: PathBuf,
        /// Operating system message.
        message: String,
    },
    /// `messages.json` is not the expected object of strings.
    Format {
        /// Path that failed.
        path: PathBuf,
        /// What the reader expected.
        message: String,
    },
    /// No checkable file matched the filter.
    NoFiles {
        /// Directory that was searched.
        directory: PathBuf,
    },
}

impl fmt::Display for RunError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Io { path, message } => {
                write!(formatter, "cannot read {}: {message}", path.display())
            }
            Self::Format { path, message } => {
                write!(formatter, "{}: {message}", path.display())
            }
            Self::NoFiles { directory } => {
                write!(
                    formatter,
                    "no conformance-checker file in {}",
                    directory.display()
                )
            }
        }
    }
}

impl Error for RunError {}

/// Runs every checkable file below `suite/conformance-checkers`.
///
/// `revision` is written to the results file. `filter` keeps only the paths
/// that contain it, on the suite-relative path.
///
/// # Errors
///
/// Returns [`RunError::Io`] when the area or a file cannot be read,
/// [`RunError::Format`] when `messages.json` is malformed, and
/// [`RunError::NoFiles`] when no file matched.
pub fn run_suite(
    suite: &Path,
    revision: &str,
    filter: Option<&str>,
) -> Result<RunSummary, RunError> {
    let area_root = suite.join(AREA_DIRECTORY);
    if !area_root.is_dir() {
        return Err(RunError::Io {
            path: area_root,
            message: "the directory does not exist".to_owned(),
        });
    }
    let messages = load_messages(&area_root.join("messages.json"))?;
    let mut files = Vec::new();
    discover(&area_root, &area_root, &mut files)?;
    files.sort();
    if let Some(filter) = filter {
        files.retain(|rel| format!("{AREA_DIRECTORY}/{rel}").contains(filter));
    }
    if files.is_empty() {
        return Err(RunError::NoFiles {
            directory: area_root,
        });
    }
    let mut outcomes = Vec::with_capacity(files.len());
    for rel in &files {
        let suite_path = format!("{AREA_DIRECTORY}/{rel}");
        let outcome = run_file(&area_root, rel, &suite_path, &messages);
        eprintln!(
            "runner: {} {}: {}",
            status_name(outcome.status),
            outcome.path,
            outcome.detail.as_deref().unwrap_or("ok")
        );
        outcomes.push(outcome);
    }
    Ok(RunSummary {
        revision: revision.to_owned(),
        outcomes,
    })
}

/// Runs one file or records why it is skipped.
fn run_file(
    area_root: &Path,
    rel: &str,
    suite_path: &str,
    messages: &HashMap<String, String>,
) -> FileOutcome {
    if !rel.contains('/') {
        return outcome(
            suite_path,
            ObservedStatus::Skip,
            Some("not a test: the upstream runner checks directories only".to_owned()),
        );
    }
    if rel.starts_with("html-its/") {
        return outcome(
            suite_path,
            ObservedStatus::Skip,
            Some("ignored by the upstream runner".to_owned()),
        );
    }
    let family = family_of(area_root, rel);
    if !ENABLED_FAMILIES.contains(&family.as_str()) {
        return outcome(
            suite_path,
            ObservedStatus::Skip,
            Some("rule family not implemented".to_owned()),
        );
    }
    let source = match std::fs::read_to_string(area_root.join(rel)) {
        Ok(source) => source,
        Err(error) => {
            return outcome(
                suite_path,
                ObservedStatus::Fail,
                Some(format!("cannot read the file: {error}")),
            );
        }
    };
    let report = if rel.starts_with("xhtml/") {
        check_xhtml(&source)
    } else {
        check_html(&source)
    };
    match judge(rel, &report, messages.get(rel).map(String::as_str)) {
        Ok(()) => outcome(suite_path, ObservedStatus::Pass, None),
        Err(reason) => outcome(suite_path, ObservedStatus::Fail, Some(reason)),
    }
}

/// Builds a file outcome.
fn outcome(path: &str, status: ObservedStatus, detail: Option<String>) -> FileOutcome {
    FileOutcome {
        path: path.to_owned(),
        status,
        detail: detail.map(|text| one_line(&text)),
    }
}

/// Returns the name of a status.
fn status_name(status: ObservedStatus) -> &'static str {
    match status {
        ObservedStatus::Pass => "pass",
        ObservedStatus::Fail => "fail",
        ObservedStatus::Skip => "skip",
    }
}

/// Returns `text` as one short line.
fn one_line(text: &str) -> String {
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
