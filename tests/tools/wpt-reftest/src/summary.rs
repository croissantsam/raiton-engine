//! Text reports over the cases of one run.

use std::collections::BTreeMap;
use std::fmt::Write as _;

use crate::{Outcome, RunSummary};

impl RunSummary {
    /// Number of case files that rendered and passed.
    #[must_use]
    pub fn passed_files(&self) -> usize {
        self.cases
            .iter()
            .filter(|case| matches!(case.outcome, Outcome::Pass))
            .count()
    }

    /// Number of case files that rendered and failed.
    #[must_use]
    pub fn failed_files(&self) -> usize {
        self.cases
            .iter()
            .filter(|case| matches!(case.outcome, Outcome::Fail(_)))
            .count()
    }

    /// Number of case files that did not run.
    #[must_use]
    pub fn skipped_files(&self) -> usize {
        self.cases
            .iter()
            .filter(|case| matches!(case.outcome, Outcome::Skip(_)))
            .count()
    }

    /// One line per directory of the run, for `--summary`.
    ///
    /// A case belongs to the directory that holds its file, so the deepest
    /// directory of a path counts. A file at the scope root shows as `(root)`.
    #[must_use]
    pub fn per_directory(&self) -> String {
        let mut directories: BTreeMap<&str, [usize; 3]> = BTreeMap::new();
        for case in &self.cases {
            let directory = case
                .path
                .rsplit_once('/')
                .map_or("(root)", |(directory, _)| directory);
            let counts = directories.entry(directory).or_default();
            match &case.outcome {
                Outcome::Pass => counts[0] += 1,
                Outcome::Fail(_) => counts[1] += 1,
                Outcome::Skip(_) => counts[2] += 1,
            }
        }
        let mut text = String::new();
        for (directory, [passed, failed, skipped]) in directories {
            let total = passed + failed + skipped;
            let _ = writeln!(
                text,
                "{directory}: {total} case files, {passed} passed, {failed} failed, {skipped} skipped"
            );
        }
        text
    }

    /// Groups the failures of a run by directory and by first difference, for
    /// `--fail-causes`.
    ///
    /// A failure that is not a pixel difference, such as a mismatch pair whose
    /// pages are identical, keeps its own reason as the cause. Directories are
    /// ordered by failure count, then by path, and each shows its five most
    /// common causes.
    #[must_use]
    pub fn fail_causes(&self) -> String {
        let mut directories: BTreeMap<String, BTreeMap<String, usize>> = BTreeMap::new();
        for case in &self.cases {
            let Outcome::Fail(reason) = &case.outcome else {
                continue;
            };
            let directory = case
                .path
                .rsplit_once('/')
                .map_or(String::from("(root)"), |(directory, _)| {
                    directory.to_owned()
                });
            *directories
                .entry(directory)
                .or_default()
                .entry(fail_cause(reason))
                .or_default() += 1;
        }

        let mut entries: Vec<FailGroup> = directories
            .into_iter()
            .map(|(directory, causes)| {
                let total = causes.values().sum();
                let mut causes: Vec<(String, usize)> = causes.into_iter().collect();
                causes.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
                (directory, total, causes)
            })
            .collect();
        entries.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));

        // Only the top causes of a directory are listed, so the table stays a
        // triage input and not a dump of every first-difference coordinate.
        const TOP_CAUSES: usize = 5;
        let mut text = String::new();
        for (directory, total, causes) in entries {
            let shown = causes.len().min(TOP_CAUSES);
            let hidden = causes.len() - shown;
            let mut list: Vec<String> = causes
                .into_iter()
                .take(shown)
                .map(|(cause, count)| format!("{count} {cause}"))
                .collect();
            if hidden > 0 {
                list.push(format!("+{hidden} more"));
            }
            let _ = writeln!(text, "{directory}: {total} fails: {}", list.join(", "));
        }
        text
    }

    /// One line per case, for `--details`.
    #[must_use]
    pub fn details(&self) -> String {
        let mut text = String::new();
        for case in &self.cases {
            let _ = match &case.outcome {
                Outcome::Pass => writeln!(text, "pass {}", case.path),
                Outcome::Fail(reason) => writeln!(text, "fail {}: {reason}", case.path),
                Outcome::Skip(reason) => {
                    let reference = case.reference.as_deref().unwrap_or("none");
                    writeln!(text, "skip {} -> {reference}: {reason}", case.path)
                }
            };
        }
        text
    }

    /// The results file in the `zip-conformance` format.
    #[must_use]
    pub fn results_file(&self) -> String {
        let mut text = String::from("# zip-conformance results v1\nsuite wpt\n");
        let _ = writeln!(text, "revision {}", self.revision);
        for case in &self.cases {
            let _ = match &case.outcome {
                Outcome::Pass => writeln!(text, "pass {}", case.path),
                Outcome::Fail(_) => writeln!(text, "fail {}", case.path),
                Outcome::Skip(reason) => writeln!(text, "skip {} {reason}", case.path),
            };
        }
        text
    }
}

/// One directory of the failure table: its path, its total and its causes.
type FailGroup = (String, usize, Vec<(String, usize)>);

/// Returns the cause of one failure, from the reason of its outcome.
///
/// A pixel difference keeps its coordinate, as `at (x, y)`; any other reason
/// stays as written.
fn fail_cause(reason: &str) -> String {
    reason
        .strip_prefix("first difference ")
        .map_or_else(|| reason.to_owned(), str::to_owned)
}
