//! Conformance expectation checker for the Zip test suites.
//!
//! `check` validates the expectation files under `tests/zip-expectations/`.
//! `compare` compares one suite run with its expectation file and exits with
//! `1` when an unexpected failure happens. `baseline` writes an expectation
//! file from one run, so a new area starts from a real result.

mod cli;

use std::collections::HashMap;
use std::fmt::Write as _;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::process::ExitCode;
use zip_conformance::{
    ExpectedStatus, ObservedStatus, compare, merge_results, parse_expectations, parse_results,
};

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let mut stdout = io::stdout().lock();
    let mut stderr = io::stderr().lock();
    execute(&args, &mut stdout, &mut stderr)
}

fn execute(args: &[String], out: &mut impl Write, err: &mut impl Write) -> ExitCode {
    match cli::parse(args) {
        Ok(cli::Command::Help) => {
            if emit(out, cli::HELP) {
                ExitCode::SUCCESS
            } else {
                ExitCode::from(1)
            }
        }
        Ok(cli::Command::Version) => {
            let text = format!("zip-conformance {}\n", env!("CARGO_PKG_VERSION"));
            if emit(out, &text) {
                ExitCode::SUCCESS
            } else {
                ExitCode::from(1)
            }
        }
        Ok(cli::Command::Check { directory }) => match check(&directory) {
            Ok(report) if emit(out, &report) => ExitCode::SUCCESS,
            Ok(_) => ExitCode::from(1),
            Err(message) => fail(err, &message),
        },
        Ok(cli::Command::Compare {
            expectations,
            results,
            complete,
            scope,
        }) => match compare_files(&expectations, &results, complete, scope.as_deref()) {
            Ok((report, failed)) => {
                if !emit(out, &report) || failed {
                    ExitCode::from(1)
                } else {
                    ExitCode::SUCCESS
                }
            }
            Err(message) => fail(err, &message),
        },
        Ok(cli::Command::Merge {
            out: destination,
            results,
        }) => match merge_files(&destination, &results) {
            Ok(report) if emit(out, &report) => ExitCode::SUCCESS,
            Ok(_) => ExitCode::from(1),
            Err(message) => fail(err, &message),
        },
        Ok(cli::Command::Baseline {
            expectations,
            results,
            owner,
            reason,
            log,
            force,
        }) => match baseline_files(
            &expectations,
            &results,
            &owner,
            &reason,
            log.as_deref(),
            force,
        ) {
            Ok(report) if emit(out, &report) => ExitCode::SUCCESS,
            Ok(_) => ExitCode::from(1),
            Err(message) => fail(err, &message),
        },
        Ok(cli::Command::Update {
            expectations,
            results,
            owner,
            reason,
            log,
        }) => match update_files(
            &expectations,
            &results,
            owner.as_deref(),
            reason.as_deref(),
            log.as_deref(),
        ) {
            Ok(report) if emit(out, &report) => ExitCode::SUCCESS,
            Ok(_) => ExitCode::from(1),
            Err(message) => fail(err, &message),
        },
        Err(error) => {
            let _ = writeln!(
                err,
                "zip-conformance: {error}\nTry 'zip-conformance --help'."
            );
            ExitCode::from(2)
        }
    }
}

fn emit(out: &mut impl Write, text: &str) -> bool {
    out.write_all(text.as_bytes()).is_ok()
}

fn fail(err: &mut impl Write, message: &str) -> ExitCode {
    let _ = writeln!(err, "zip-conformance: {message}");
    ExitCode::from(1)
}

/// Parses every expectation file in a directory and describes it.
fn check(directory: &Path) -> Result<String, String> {
    let entries = std::fs::read_dir(directory)
        .map_err(|error| format!("cannot read {}: {error}", directory.display()))?;
    let mut paths = Vec::new();
    for entry in entries {
        let entry =
            entry.map_err(|error| format!("cannot read {}: {error}", directory.display()))?;
        let path = entry.path();
        if path.extension().and_then(|extension| extension.to_str()) == Some("expectations") {
            paths.push(path);
        }
    }
    paths.sort();

    let mut report = String::new();
    if paths.is_empty() {
        let _ = writeln!(report, "no expectation files in {}", directory.display());
        return Ok(report);
    }

    for path in &paths {
        let text = read(path)?;
        let file =
            parse_expectations(&text).map_err(|error| format!("{}: {error}", path.display()))?;
        let failures = file
            .entries
            .iter()
            .filter(|entry| entry.status == ExpectedStatus::Fail)
            .count();
        let _ = writeln!(
            report,
            "{}: suite {} at {}: {} entries, {} known failures, {} skipped",
            path.display(),
            file.suite,
            file.revision,
            file.entries.len(),
            failures,
            file.entries.len() - failures
        );
    }
    Ok(report)
}

/// Compares one results file with its expectation file.
///
/// A `scope` restricts both sides to the test paths under one directory, so a
/// single subfolder is compared alone and `--complete` covers that subfolder
/// only. Returns the report and whether the comparison failed.
fn compare_files(
    expectations: &Path,
    results: &Path,
    complete: bool,
    scope: Option<&str>,
) -> Result<(String, bool), String> {
    let expectation_text = read(expectations)?;
    let expected = parse_expectations(&expectation_text)
        .map_err(|error| format!("{}: {error}", expectations.display()))?;
    let result_text = read(results)?;
    let observed =
        parse_results(&result_text).map_err(|error| format!("{}: {error}", results.display()))?;
    let (expected, observed) = match scope {
        Some(scope) => {
            let (directory, direct) = match scope.strip_suffix('/') {
                Some(directory) => (directory, true),
                None => (scope, false),
            };
            let prefix = format!("{directory}/");
            let in_scope = |path: &str| {
                path.strip_prefix(&prefix)
                    .is_some_and(|rest| !direct || !rest.contains('/'))
            };
            let mut expected = expected;
            expected.entries.retain(|entry| in_scope(&entry.path));
            let mut observed = observed;
            observed
                .observations
                .retain(|observation| in_scope(&observation.path));
            (expected, observed)
        }
        None => (expected, observed),
    };
    let comparison = compare(&expected, &observed, complete).map_err(|error| error.to_string())?;

    let mut report = String::new();
    let scope_note = scope.map_or(String::new(), |scope| {
        if let Some(directory) = scope.strip_suffix('/') {
            format!(" directly in {directory}")
        } else {
            format!(" under {scope}")
        }
    });
    let _ = writeln!(
        report,
        "suite {} at {}{}: {} expected outcomes matched",
        expected.suite, expected.revision, scope_note, comparison.matched
    );
    for path in &comparison.unexpected_failures {
        let _ = writeln!(report, "unexpected failure: {path}");
    }
    for path in &comparison.unexpected_passes {
        let _ = writeln!(report, "unexpected pass: {path}");
    }
    for path in &comparison.not_run {
        let _ = writeln!(report, "not run: {path}");
    }
    if comparison.failed() {
        let _ = writeln!(report, "conformance check failed");
    } else {
        let _ = writeln!(report, "conformance check passed");
    }
    let failed = comparison.failed();
    Ok((report, failed))
}

/// Merges the results files of one suite run.
///
/// Writes the merged file to `out`, or prints it when no file is given.
fn merge_files(out: &Option<PathBuf>, results: &[PathBuf]) -> Result<String, String> {
    let mut files = Vec::with_capacity(results.len());
    for path in results {
        let text = read(path)?;
        let parsed =
            parse_results(&text).map_err(|error| format!("{}: {error}", path.display()))?;
        files.push(parsed);
    }
    let merged = merge_results(&files).map_err(|error| error.to_string())?;
    let text = merged.file_text();
    match out {
        Some(path) => {
            std::fs::write(path, &text)
                .map_err(|error| format!("cannot write {}: {error}", path.display()))?;
            Ok(format!(
                "{}: {} files merged, {} outcomes\n",
                path.display(),
                results.len(),
                merged.observations.len()
            ))
        }
        None => Ok(text),
    }
}

/// Writes an expectation file from one results file.
///
/// A passing file is not listed. Every failing file becomes `fail` and every
/// skipped file becomes `skip`. A reason comes from the runner log when it has
/// a line for the path, so the entry names the case counts of the run.
fn baseline_files(
    expectations: &Path,
    results: &Path,
    owner: &str,
    reason: &str,
    log: Option<&Path>,
    force: bool,
) -> Result<String, String> {
    if expectations.exists() && !force {
        return Err(format!(
            "{} exists; pass --force to replace it",
            expectations.display()
        ));
    }
    let observed = parse_results(&read(results)?)
        .map_err(|error| format!("{}: {error}", results.display()))?;
    let details = match log {
        Some(path) => read_details(&read(path)?),
        None => HashMap::new(),
    };

    let mut text = String::from("# zip-conformance expectations v1\n");
    let _ = writeln!(text, "suite {}", observed.suite);
    let _ = writeln!(text, "revision {}", observed.revision);
    let mut failures = 0usize;
    let mut skips = 0usize;
    for observation in &observed.observations {
        let (directive, note) = match observation.status {
            ObservedStatus::Pass => continue,
            ObservedStatus::Fail => {
                failures += 1;
                (
                    "fail",
                    details
                        .get(&observation.path)
                        .map_or(reason, String::as_str),
                )
            }
            ObservedStatus::Skip => {
                skips += 1;
                (
                    "skip",
                    details
                        .get(&observation.path)
                        .map_or(reason, String::as_str),
                )
            }
        };
        let _ = writeln!(text, "{directive} {} {owner} {note}", observation.path);
    }
    std::fs::write(expectations, &text)
        .map_err(|error| format!("cannot write {}: {error}", expectations.display()))?;
    Ok(format!(
        "{}: {failures} failures, {skips} skips, {} passes not listed\n",
        expectations.display(),
        observed.observations.len() - failures - skips
    ))
}

/// Rewrites one expectation file from a new results file.
///
/// A file that passes drops its entry. A file that fails or is skipped keeps
/// its existing owner and reason, or, when it is new, takes the owner and the
/// reason of the command line or the runner log. A path with no result in the
/// run keeps its entry, so an update from a filtered run is safe.
fn update_files(
    expectations: &Path,
    results: &Path,
    owner: Option<&str>,
    reason: Option<&str>,
    log: Option<&Path>,
) -> Result<String, String> {
    let existing = parse_expectations(&read(expectations)?)
        .map_err(|error| format!("{}: {error}", expectations.display()))?;
    let observed = parse_results(&read(results)?)
        .map_err(|error| format!("{}: {error}", results.display()))?;
    if existing.suite != observed.suite {
        return Err(format!(
            "suite {} in {} does not match suite {} in {}",
            existing.suite,
            expectations.display(),
            observed.suite,
            results.display()
        ));
    }
    let details = match log {
        Some(path) => read_details(&read(path)?),
        None => HashMap::new(),
    };
    let mut entries: HashMap<String, zip_conformance::Expectation> = existing
        .entries
        .into_iter()
        .map(|entry| (entry.path.clone(), entry))
        .collect();
    let mut passed = 0usize;
    let mut failed = 0usize;
    let mut skipped = 0usize;
    let mut added = 0usize;
    for observation in &observed.observations {
        match observation.status {
            ObservedStatus::Pass => {
                if entries.remove(&observation.path).is_some() {
                    passed += 1;
                }
            }
            status @ (ObservedStatus::Fail | ObservedStatus::Skip) => {
                let directive = if status == ObservedStatus::Fail {
                    failed += 1;
                    ExpectedStatus::Fail
                } else {
                    skipped += 1;
                    ExpectedStatus::Skip
                };
                if let Some(entry) = entries.get_mut(&observation.path) {
                    entry.status = directive;
                    continue;
                }
                let Some(owner) = owner else {
                    return Err(format!(
                        "{} is a new {} entry; pass --owner HANDLE",
                        observation.path,
                        if status == ObservedStatus::Fail {
                            "fail"
                        } else {
                            "skip"
                        }
                    ));
                };
                let note = details
                    .get(&observation.path)
                    .map_or_else(|| reason.unwrap_or("not triaged"), String::as_str);
                entries.insert(
                    observation.path.clone(),
                    zip_conformance::Expectation {
                        path: observation.path.clone(),
                        status: directive,
                        owner: owner.to_owned(),
                        reason: note.to_owned(),
                    },
                );
                added += 1;
            }
        }
    }
    let mut sorted: Vec<_> = entries.into_values().collect();
    sorted.sort_by(|left, right| left.path.cmp(&right.path));
    let mut text = String::from("# zip-conformance expectations v1\n");
    let _ = writeln!(text, "suite {}", observed.suite);
    let _ = writeln!(text, "revision {}", observed.revision);
    for entry in &sorted {
        let directive = match entry.status {
            ExpectedStatus::Fail => "fail",
            ExpectedStatus::Skip => "skip",
        };
        let _ = writeln!(
            text,
            "{directive} {} {} {}",
            entry.path, entry.owner, entry.reason
        );
    }
    std::fs::write(expectations, &text)
        .map_err(|error| format!("cannot write {}: {error}", expectations.display()))?;
    Ok(format!(
        "{}: {passed} entries removed, {added} added, {failed} failing, {skipped} skipped, {} entries total\n",
        expectations.display(),
        sorted.len()
    ))
}

/// Reads the per-file lines of a runner log, keyed by path.
///
/// The harness writes one `runner: STATUS PATH: counts` line per file to
/// stderr. A line that does not match is ignored.
fn read_details(text: &str) -> HashMap<String, String> {
    let mut details = HashMap::new();
    for line in text.lines() {
        let Some(rest) = line.strip_prefix("runner: ") else {
            continue;
        };
        let Some((_status, rest)) = rest.split_once(' ') else {
            continue;
        };
        let Some((path, detail)) = rest.split_once(": ") else {
            continue;
        };
        details.insert(path.to_owned(), detail.trim().to_owned());
    }
    details
}

fn read(path: &Path) -> Result<String, String> {
    std::fs::read_to_string(path)
        .map_err(|error| format!("cannot read {}: {error}", path.display()))
}
