//! Suite runner over the WPT parser case files.
//!
//! One record is written per `.dat` file, because WPT runs one variant per
//! file. A file passes when every case inside it passes.

use crate::dat::{Case, Scripting, parse_dat};
use crate::script::PageScripts;
use crate::serialize::serialize_document;
use html5lib_parser::ParseOptions;
use std::error::Error;
use std::fmt::{self, Write as _};
use std::path::{Path, PathBuf};
use zip_conformance::ObservedStatus;
use zip_dom::{parse_document_with, parse_document_with_scripts, parse_fragment};

/// Directory that holds the parser cases inside the WPT checkout.
pub const CASE_DIRECTORY: &str = "html/syntax/parsing/resources";

/// The outcome of one `.dat` file.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FileOutcome {
    /// Suite-relative path without the `.dat` suffix.
    pub path: String,
    /// Recorded status of the file.
    pub status: ObservedStatus,
    /// Number of cases in the file.
    pub cases: usize,
    /// Number of cases that failed.
    pub failed: usize,
}

/// The first line where a case dump differs from its expectation.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Difference {
    /// One-based line number in the dump, where line 1 is `#document`.
    pub line: usize,
    /// Expected line, or `None` when the dump is too short.
    pub expected: Option<String>,
    /// Actual line, or `None` when the dump is too long.
    pub actual: Option<String>,
}

/// One case whose dump did not match its expectation.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct CaseFailure {
    /// Suite-relative case file path without the `.dat` suffix.
    pub path: String,
    /// Zero-based index of the case in its file.
    pub index: usize,
    /// Input HTML of the case.
    pub input: String,
    /// First differing line, or `None` when only trailing newlines differ.
    pub difference: Option<Difference>,
}

impl CaseFailure {
    fn new(path: &str, index: usize, case: &Case, actual: &str) -> Self {
        let expected = format!("#document\n{}", case.document);
        Self {
            path: path.to_owned(),
            index,
            input: case.data.clone(),
            difference: first_difference(&expected, actual),
        }
    }
}

fn first_difference(expected: &str, actual: &str) -> Option<Difference> {
    let mut expected_lines = expected.lines();
    let mut actual_lines = actual.lines();
    for line in 1.. {
        match (expected_lines.next(), actual_lines.next()) {
            (None, None) => return None,
            (expected, actual) if expected == actual => {}
            (expected, actual) => {
                return Some(Difference {
                    line,
                    expected: expected.map(str::to_owned),
                    actual: actual.map(str::to_owned),
                });
            }
        }
    }
    None
}

/// The outcome of one full run.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RunSummary {
    /// Pinned upstream commit of the checkout that was run.
    pub revision: String,
    /// One record per case file, in path order.
    pub outcomes: Vec<FileOutcome>,
    /// Number of cases in the run.
    pub cases: usize,
    /// Number of cases that failed.
    pub failing_cases: usize,
    /// Every case that did not match, in path and case order.
    pub failures: Vec<CaseFailure>,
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
            let _ = writeln!(
                text,
                "{status} {}: {} cases, {} failed",
                outcome.path, outcome.cases, outcome.failed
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
    /// The case directory has no `.dat` file, or none matched the filter.
    NoCases {
        /// Directory that was searched.
        directory: PathBuf,
    },
    /// A file or directory could not be read.
    Io {
        /// Path that failed.
        path: PathBuf,
        /// Operating system message.
        message: String,
    },
}

impl fmt::Display for RunError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::NoCases { directory } => {
                write!(formatter, "no .dat case files in {}", directory.display())
            }
            Self::Io { path, message } => {
                write!(formatter, "cannot read {}: {message}", path.display())
            }
        }
    }
}

impl Error for RunError {}

/// Runs every case file of a WPT checkout.
///
/// `revision` is written to the results file. `filter` keeps only the files
/// whose name contains it, which a pull request uses for a fast subset.
pub fn run_suite(
    suite: &Path,
    filter: Option<&str>,
    revision: &str,
) -> Result<RunSummary, RunError> {
    let directory = suite.join(CASE_DIRECTORY);
    let entries = std::fs::read_dir(&directory).map_err(|error| RunError::Io {
        path: directory.clone(),
        message: error.to_string(),
    })?;

    let mut paths = Vec::new();
    for entry in entries {
        let entry = entry.map_err(|error| RunError::Io {
            path: directory.clone(),
            message: error.to_string(),
        })?;
        let path = entry.path();
        if path.extension().and_then(|extension| extension.to_str()) != Some("dat") {
            continue;
        }
        let keep = match (filter, path.file_stem().and_then(|stem| stem.to_str())) {
            (None, _) => true,
            (Some(filter), Some(stem)) => stem.contains(filter),
            (Some(_), None) => false,
        };
        if keep {
            paths.push(path);
        }
    }
    paths.sort();
    if paths.is_empty() {
        return Err(RunError::NoCases { directory });
    }

    let mut outcomes = Vec::with_capacity(paths.len());
    let mut cases = 0;
    let mut failing_cases = 0;
    let mut failures = Vec::new();

    for path in &paths {
        let text = std::fs::read_to_string(path).map_err(|error| RunError::Io {
            path: path.clone(),
            message: error.to_string(),
        })?;
        let parsed = parse_dat(&text);
        let stem = path
            .file_stem()
            .and_then(|stem| stem.to_str())
            .unwrap_or("case");
        let label = format!("{CASE_DIRECTORY}/{stem}");
        let mut failed = 0;
        for (index, case) in parsed.iter().enumerate() {
            match run_case(case) {
                CaseOutcome::Pass => {}
                CaseOutcome::Fail(actual) => {
                    failed += 1;
                    failures.push(CaseFailure::new(&label, index, case, &actual));
                }
            }
        }
        let status = if failed > 0 {
            ObservedStatus::Fail
        } else {
            ObservedStatus::Pass
        };
        outcomes.push(FileOutcome {
            path: label,
            status,
            cases: parsed.len(),
            failed,
        });
        cases += parsed.len();
        failing_cases += failed;
    }

    Ok(RunSummary {
        revision: revision.to_owned(),
        outcomes,
        cases,
        failing_cases,
        failures,
    })
}

enum CaseOutcome {
    Pass,
    /// The dump did not match; it is kept so the failure can be described.
    Fail(String),
}

fn run_case(case: &Case) -> CaseOutcome {
    let options = ParseOptions {
        scripting: case.scripting == Scripting::On,
        quirks: false,
    };
    let document = match &case.fragment {
        Some(context) => parse_fragment(&case.data, context, options),
        // With scripting on, a `script` element of the input runs while the
        // tree is built, as it does in the browser that WPT uses.
        None if options.scripting => {
            let mut runner = PageScripts;
            parse_document_with_scripts(&case.data, options, &mut runner)
        }
        None => parse_document_with(&case.data, options),
    };
    let actual = serialize_document(&document);
    // WPT compares the dump, which starts with the `#document` marker, against
    // the `#document` section prefixed with that marker.
    let expected = format!("#document\n{}", case.document);
    if actual == expected {
        CaseOutcome::Pass
    } else {
        CaseOutcome::Fail(actual)
    }
}
