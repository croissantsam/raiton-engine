//! Suite run results.
//!
//! A results file is what a suite runner writes after one run. It pins the same
//! suite revision as the expectation file it is compared with, so a silent
//! suite update cannot weaken the comparison.
//!
//! ```text
//! # zip-conformance results v1
//! suite wpt
//! revision 8f2a1c0d9e4b3a2f1c0d9e4b3a2f1c0d9e4b3a2f
//! pass html/syntax/parsing/ok.html 300ms
//! fail html/syntax/parsing/x.html 1200ms
//! skip css/selectors/has.html 0ms runner does not support selectors yet
//! ```
//!
//! The duration in milliseconds is optional, so a runner that does not measure
//! a file writes the line without it.

use crate::format::{FormatError, is_relative_path, is_revision, is_suite_name, take_token};
use std::collections::{HashMap, HashSet};
use std::error::Error;
use std::fmt;

/// The outcome of one test in a suite run.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ObservedStatus {
    /// The test ran and passed.
    Pass,
    /// The test ran and failed.
    Fail,
    /// The runner did not run the test.
    Skip,
}

/// One test outcome from a suite run.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Observation {
    /// Suite-relative test path.
    pub path: String,
    /// Observed outcome.
    pub status: ObservedStatus,
    /// Wall-clock duration of the test file in milliseconds, when measured.
    pub duration_ms: Option<u64>,
}

/// Parses an optional duration token such as `300ms`.
fn parse_duration(token: &str) -> Option<u64> {
    let digits = token.strip_suffix("ms")?;
    if digits.is_empty() || !digits.bytes().all(|byte| byte.is_ascii_digit()) {
        return None;
    }
    digits.parse().ok()
}

/// A parsed results file with its suite pin.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ResultFile {
    /// Suite name, such as `wpt`.
    pub suite: String,
    /// Pinned upstream commit of the suite that was run.
    pub revision: String,
    /// Observed outcomes in file order.
    pub observations: Vec<Observation>,
}

/// Parses one results file.
pub fn parse_results(text: &str) -> Result<ResultFile, FormatError> {
    let mut suite: Option<String> = None;
    let mut revision: Option<String> = None;
    let mut observations = Vec::new();
    let mut seen: HashSet<&str> = HashSet::new();

    for (index, raw) in text.lines().enumerate() {
        let line = index + 1;
        let trimmed = raw.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let (directive, rest) = take_token(trimmed);
        let Some(directive) = directive else {
            continue;
        };
        match directive {
            "suite" => {
                if suite.is_some() {
                    return Err(FormatError::DuplicateDirective {
                        line,
                        directive: "suite",
                    });
                }
                let (value, rest) = take_token(rest);
                let value = value.ok_or(FormatError::MissingField {
                    line,
                    field: "suite name",
                })?;
                if !is_suite_name(value) {
                    return Err(FormatError::InvalidSuite(value.to_owned()));
                }
                if !rest.trim().is_empty() {
                    return Err(FormatError::TrailingText { line });
                }
                suite = Some(value.to_owned());
            }
            "revision" => {
                if revision.is_some() {
                    return Err(FormatError::DuplicateDirective {
                        line,
                        directive: "revision",
                    });
                }
                let (value, rest) = take_token(rest);
                let value = value.ok_or(FormatError::MissingField {
                    line,
                    field: "revision",
                })?;
                if !is_revision(value) {
                    return Err(FormatError::InvalidRevision(value.to_owned()));
                }
                if !rest.trim().is_empty() {
                    return Err(FormatError::TrailingText { line });
                }
                revision = Some(value.to_owned());
            }
            "pass" | "fail" | "skip" => {
                let (path, rest) = take_token(rest);
                let path = path.ok_or(FormatError::MissingField {
                    line,
                    field: "path",
                })?;
                if !is_relative_path(path) {
                    return Err(FormatError::InvalidPath {
                        line,
                        path: path.to_owned(),
                    });
                }
                let duration_ms = if directive == "skip" {
                    let (token, _) = take_token(rest);
                    token.and_then(parse_duration)
                } else {
                    let (token, after) = take_token(rest);
                    match token {
                        None => None,
                        Some(token) => match parse_duration(token) {
                            Some(duration) if after.trim().is_empty() => Some(duration),
                            _ => return Err(FormatError::TrailingText { line }),
                        },
                    }
                };
                if !seen.insert(path) {
                    return Err(FormatError::DuplicatePath {
                        line,
                        path: path.to_owned(),
                    });
                }
                observations.push(Observation {
                    path: path.to_owned(),
                    status: match directive {
                        "pass" => ObservedStatus::Pass,
                        "fail" => ObservedStatus::Fail,
                        _ => ObservedStatus::Skip,
                    },
                    duration_ms,
                });
            }
            _ => {
                return Err(FormatError::UnknownDirective {
                    line,
                    directive: directive.to_owned(),
                });
            }
        }
    }

    let suite = suite.ok_or(FormatError::MissingSuite)?;
    let revision = revision.ok_or(FormatError::MissingRevision)?;
    Ok(ResultFile {
        suite,
        revision,
        observations,
    })
}

impl ResultFile {
    /// Builds a path to outcome map for comparison.
    pub(crate) fn status_map(&self) -> HashMap<&str, ObservedStatus> {
        self.observations
            .iter()
            .map(|observation| (observation.path.as_str(), observation.status))
            .collect()
    }

    /// Writes the file in the results format, in path order.
    #[must_use]
    pub fn file_text(&self) -> String {
        let mut text = String::from("# zip-conformance results v1\n");
        text.push_str(&format!("suite {}\n", self.suite));
        text.push_str(&format!("revision {}\n", self.revision));
        for observation in &self.observations {
            let directive = match observation.status {
                ObservedStatus::Pass => "pass",
                ObservedStatus::Fail => "fail",
                ObservedStatus::Skip => "skip",
            };
            match observation.duration_ms {
                Some(duration) => {
                    text.push_str(&format!("{directive} {} {duration}ms\n", observation.path));
                }
                None => text.push_str(&format!("{directive} {}\n", observation.path)),
            }
        }
        text
    }
}

/// An error when merging several results files into one.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum MergeError {
    /// No results file was given.
    Empty,
    /// Two files come from different suites.
    SuiteMismatch {
        /// Suite named by the first file.
        expected: String,
        /// Suite named by the other file.
        observed: String,
    },
    /// Two files pin different suite revisions.
    RevisionMismatch {
        /// Revision pinned by the first file.
        expected: String,
        /// Revision pinned by the other file.
        observed: String,
    },
    /// The same test path has an outcome in two files.
    DuplicatePath {
        /// Test path that appears twice.
        path: String,
    },
}

impl fmt::Display for MergeError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Empty => formatter.write_str("no results files to merge"),
            Self::SuiteMismatch { expected, observed } => {
                write!(
                    formatter,
                    "suite mismatch: first file names {expected}, another names {observed}"
                )
            }
            Self::RevisionMismatch { expected, observed } => write!(
                formatter,
                "revision mismatch: first file pins {expected}, another pins {observed}"
            ),
            Self::DuplicatePath { path } => write!(formatter, "test path in two files: {path}"),
        }
    }
}

impl Error for MergeError {}

/// Merges the results files of one suite run into one file.
///
/// The files must name one suite and pin one revision, and no test path may
/// appear in two files. The outcomes are sorted by path.
///
/// # Errors
///
/// Returns [`MergeError`] when the list is empty, when the suite or revision
/// differs between files, or when a path appears in two files.
pub fn merge_results(files: &[ResultFile]) -> Result<ResultFile, MergeError> {
    let Some(first) = files.first() else {
        return Err(MergeError::Empty);
    };
    let mut seen: HashSet<&str> = HashSet::new();
    let mut observations = Vec::new();
    for file in files {
        if file.suite != first.suite {
            return Err(MergeError::SuiteMismatch {
                expected: first.suite.clone(),
                observed: file.suite.clone(),
            });
        }
        if file.revision != first.revision {
            return Err(MergeError::RevisionMismatch {
                expected: first.revision.clone(),
                observed: file.revision.clone(),
            });
        }
        for observation in &file.observations {
            if !seen.insert(observation.path.as_str()) {
                return Err(MergeError::DuplicatePath {
                    path: observation.path.clone(),
                });
            }
            observations.push(observation.clone());
        }
    }
    observations.sort_by(|left, right| left.path.cmp(&right.path));
    Ok(ResultFile {
        suite: first.suite.clone(),
        revision: first.revision.clone(),
        observations,
    })
}
