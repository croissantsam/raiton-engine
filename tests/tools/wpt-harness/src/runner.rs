//! Suite runner over the WPT document test files.
//!
//! One record is written per test file, as `zip-conformance` expects. A file
//! passes when every test it declares passes and no script threw. A file that
//! the harness cannot run yet is recorded as a skip with a reason.

mod captured_mouse;
mod classify;
mod decode;
mod document;
mod encodings;
mod frame_driver;
mod keyboard;
mod manual;
mod options;
mod outcome;
mod realm;
mod report;
mod resources;
mod scripts;
mod support;
mod variants;

use crate::discover::Candidate;
use crate::discover::{Kind, discover};
use crate::http::Server;
use crate::limits::short_limit;
use crate::scripts::{Extraction, PageScript, extract, extract_xml, wrap_script_test};
use std::collections::BTreeMap;
use std::error::Error;
use std::fmt;
use std::net::{IpAddr, Ipv4Addr};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::mpsc::channel;
use std::thread;
use std::time::{Duration, Instant};
use zip_conformance::ObservedStatus;
use zip_engine::{
    FrameRequest, FrameSource, HttpNetwork, Page, ScriptRealm, ScriptRequest, ScriptSource,
    SharedNetwork, ViewportSize,
};
use zip_net::Client;

use document::{
    PageFields, RealmJob, run_diagnostic_document, run_document, run_script_test, run_xml_document,
};
pub use options::{RunError, RunOptions, Shard};
pub use outcome::{DiagnosticOutcome, FileOutcome, RunSummary};

/// Runs every document test of one WPT directory.
///
/// `directory` is relative to `suite`, such as `dom`. `revision` is written to
/// the results file.
pub fn run_suite(suite: &Path, directory: &str, revision: &str) -> Result<RunSummary, RunError> {
    run_suite_with(suite, directory, revision, &RunOptions::default())
}

/// Runs the document tests of one WPT directory whose path contains `filter`.
///
/// `None` runs every file, as [`run_suite`] does. A filter such as
/// `xhr/event-progress` runs one file or one group of files while iterating.
///
/// # Errors
///
/// Returns [`RunError::Io`] when the directory cannot be read, [`RunError::NoTests`]
/// when no file matches, and [`RunError::Server`] when the loopback server fails.
pub fn run_suite_matching(
    suite: &Path,
    directory: &str,
    revision: &str,
    filter: Option<&str>,
) -> Result<RunSummary, RunError> {
    let options = RunOptions {
        filters: filter.map(str::to_owned).into_iter().collect(),
        ..RunOptions::default()
    };
    run_suite_with(suite, directory, revision, &options)
}

/// Runs one page for the opt-in diagnostic tool with a post-load script.
///
/// The tool uses this to fill a manual page's form and click its button on
/// request of a person, never as part of a suite run: the run does not write
/// a results or expectation file and never changes the score of an area. The
/// generic manual skip does not apply to this call; every other rule of a
/// document run does. `file_time_limit` is the wall-clock limit of the page
/// in seconds and at least one. `after_load` runs once, after the page load
/// event and before the event loop starts.
///
/// # Errors
///
/// Returns [`RunError::Io`] when `path` is not a plain suite-relative path,
/// and [`RunError::Server`] when the loopback server cannot start.
pub fn run_diagnostic_page(
    suite: &Path,
    path: &str,
    after_load: &str,
    file_time_limit: u64,
) -> Result<DiagnosticOutcome, RunError> {
    if path.is_empty()
        || path.starts_with('/')
        || path
            .split('/')
            .any(|segment| segment.is_empty() || segment == "." || segment == "..")
    {
        return Err(RunError::Io {
            path: suite.join(path),
            message: "the page path must be a plain suite-relative path".to_owned(),
        });
    }
    support::set_file_time_limit(file_time_limit.max(1));
    let server = Server::start(suite.to_path_buf()).map_err(RunError::Server)?;
    let (outcome, failures) = run_diagnostic_document(&server, path, after_load);
    Ok(DiagnosticOutcome { outcome, failures })
}

/// Runs the document tests of one WPT directory with the given options.
///
/// # Errors
///
/// Returns [`RunError::Io`] when the directory cannot be read, [`RunError::NoTests`]
/// when no file matches, and [`RunError::Server`] when the loopback server fails.
pub fn run_suite_with(
    suite: &Path,
    directory: &str,
    revision: &str,
    options: &RunOptions,
) -> Result<RunSummary, RunError> {
    let mut candidates = discover(suite, directory).map_err(|message| RunError::Io {
        path: suite.join(directory),
        message,
    })?;
    if !options.filters.is_empty() {
        candidates.retain(|candidate| {
            options
                .filters
                .iter()
                .any(|filter| candidate.path.contains(filter))
        });
    }
    if options.direct {
        let directory = directory.trim_end_matches('/');
        candidates.retain(|candidate| {
            candidate
                .path
                .rsplit_once('/')
                .is_some_and(|(parent, _)| parent == directory)
        });
    }
    if candidates.is_empty() {
        return Err(RunError::NoTests {
            directory: suite.join(directory),
        });
    }
    if let Some(shard) = options.shard {
        candidates = shard_by_directory(candidates, shard)?;
        if candidates.is_empty() {
            return Ok(RunSummary {
                revision: revision.to_owned(),
                outcomes: Vec::new(),
            });
        }
    }
    let run_limit = options.file_time_limit.max(1);
    let server = Arc::new(Server::start(suite.to_path_buf()).map_err(RunError::Server)?);
    let mut outcomes = Vec::with_capacity(candidates.len());
    let jobs = options.jobs.clamp(1, candidates.len());
    if jobs == 1 {
        for candidate in &candidates {
            let started = Instant::now();
            let limit = candidate_limit(&candidate.path, run_limit);
            let mut outcome = run_candidate_bounded(Arc::clone(&server), candidate.clone(), limit);
            outcome.duration_ms = started.elapsed().as_millis() as u64;
            report_progress(&outcome);
            outcomes.push(outcome);
        }
    } else {
        let next = AtomicUsize::new(0);
        let (sender, receiver) = channel();
        thread::scope(|scope| {
            for _ in 0..jobs {
                let sender = sender.clone();
                let next = &next;
                let candidates = &candidates;
                let server = &server;
                scope.spawn(move || {
                    loop {
                        let index = next.fetch_add(1, Ordering::Relaxed);
                        let Some(candidate) = candidates.get(index) else {
                            break;
                        };
                        let started = Instant::now();
                        let limit = candidate_limit(&candidate.path, run_limit);
                        let mut outcome =
                            run_candidate_bounded(Arc::clone(server), candidate.clone(), limit);
                        outcome.duration_ms = started.elapsed().as_millis() as u64;
                        report_progress(&outcome);
                        if sender.send((index, outcome)).is_err() {
                            break;
                        }
                    }
                });
            }
            drop(sender);
        });
        let mut slots: Vec<Option<FileOutcome>> = candidates.iter().map(|_| None).collect();
        for (index, outcome) in receiver {
            if let Some(slot) = slots.get_mut(index) {
                *slot = Some(outcome);
            }
        }
        outcomes.extend(slots.into_iter().flatten());
    }
    Ok(RunSummary {
        revision: revision.to_owned(),
        outcomes,
    })
}

/// Lists the scopes of one WPT directory for `--list`.
///
/// A scope is a direct subfolder, such as `html/canvas`, or the directory
/// itself with a trailing slash when it holds test files directly. Subfolders
/// are in path order, so the list is stable for a CI matrix.
pub fn list_scopes(suite: &Path, directory: &str) -> Result<Vec<String>, RunError> {
    let directory = directory.trim_end_matches('/');
    let candidates = discover(suite, directory).map_err(|message| RunError::Io {
        path: suite.join(directory),
        message,
    })?;
    if candidates.is_empty() {
        return Err(RunError::NoTests {
            directory: suite.join(directory),
        });
    }
    let mut scopes = Vec::new();
    let mut has_root = false;
    for candidate in &candidates {
        let Some(rest) = candidate.path.strip_prefix(directory) else {
            continue;
        };
        let Some(rest) = rest.strip_prefix('/') else {
            continue;
        };
        match rest.split_once('/') {
            Some((subfolder, _)) => scopes.push(format!("{directory}/{subfolder}")),
            None => has_root = true,
        }
    }
    scopes.sort();
    scopes.dedup();
    if has_root {
        scopes.insert(0, format!("{directory}/"));
    }
    Ok(scopes)
}

/// Keeps the candidates of one shard of a directory-balanced split.
///
/// The directory of a file is its parent path below the suite. Every file of
/// one directory stays in the same shard. The longest directory first, each
/// directory goes to the shard with the fewest files, so the shards hold about
/// the same count.
fn shard_by_directory(
    mut candidates: Vec<Candidate>,
    shard: Shard,
) -> Result<Vec<Candidate>, RunError> {
    if shard.count == 0 || shard.index >= shard.count {
        return Err(RunError::InvalidShard {
            index: shard.index,
            count: shard.count,
        });
    }
    let directory_of = |path: &str| path.rsplit_once('/').map_or("", |(dir, _)| dir).to_owned();
    let mut sizes: BTreeMap<String, usize> = BTreeMap::new();
    for candidate in &candidates {
        *sizes.entry(directory_of(&candidate.path)).or_insert(0) += 1;
    }
    let mut directories: Vec<(String, usize)> = sizes.into_iter().collect();
    directories.sort_by(|left, right| right.1.cmp(&left.1).then_with(|| left.0.cmp(&right.0)));
    let mut loads = vec![0usize; shard.count];
    let mut owners: BTreeMap<String, usize> = BTreeMap::new();
    for (directory, size) in directories {
        let mut chosen = 0;
        for slot in 1..shard.count {
            if loads[slot] < loads[chosen] {
                chosen = slot;
            }
        }
        loads[chosen] += size;
        owners.insert(directory, chosen);
    }
    candidates.retain(|candidate| {
        owners.get(&directory_of(&candidate.path)).copied() == Some(shard.index)
    });
    Ok(candidates)
}

/// Returns the wall-clock limit of one file: the run limit, or the short limit
/// of a file that waits on a capability the harness lacks.
fn candidate_limit(path: &str, run_limit: u64) -> Duration {
    Duration::from_secs(short_limit(path).map_or(run_limit, |short| short.min(run_limit)))
}

/// Runs one discovered file with a hard wall-clock bound.
///
/// V8 termination stops running scripts, but a native calculation does not
/// check for it and can keep its thread busy past the file limit. The file
/// runs on its own thread so the worker can report the timeout and take the
/// next file even when that thread cannot be stopped. A small grace period
/// lets the normal script watchdog report its own failure first.
fn run_candidate_bounded(
    server: Arc<Server>,
    candidate: Candidate,
    limit: Duration,
) -> FileOutcome {
    let path = candidate.path.clone();
    let (sender, receiver) = channel();
    thread::spawn(move || {
        // The deadline checks of the file read the limit of their own thread.
        support::set_file_time_limit(limit.as_secs());
        let outcome = run_candidate(server.as_ref(), &candidate);
        let _ = sender.send(outcome);
    });
    const GRACE: Duration = Duration::from_secs(5);
    match receiver.recv_timeout(limit + GRACE) {
        Ok(outcome) => outcome,
        Err(std::sync::mpsc::RecvTimeoutError::Timeout) => failure(
            &path,
            format!("the file ran longer than {} seconds", limit.as_secs()),
        ),
        Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => {
            failure(&path, "the file runner stopped before reporting".to_owned())
        }
    }
}

/// Runs one discovered file.
pub(super) fn run_candidate(server: &Server, candidate: &Candidate) -> FileOutcome {
    match &candidate.kind {
        Kind::Skip(reason) => skipped(&candidate.path, reason),
        Kind::Document => run_document(server, &candidate.path),
        Kind::XmlDocument => run_xml_document(server, &candidate.path),
        Kind::ScriptTest => run_script_test(server, &candidate.path),
    }
}

/// Prints one progress line for a finished file.
pub(super) fn report_progress(outcome: &FileOutcome) {
    // One line per file as it finishes, so a long run shows its progress
    // instead of staying silent until the summary.
    let status = match outcome.status {
        ObservedStatus::Pass => "pass",
        ObservedStatus::Fail => "fail",
        ObservedStatus::Skip => "skip",
    };
    eprintln!(
        "runner: {status} {}: {} tests, {} passed, {} failed, {} timed out, {:.1}s",
        outcome.path,
        outcome.tests,
        outcome.passed,
        outcome.failed,
        outcome.timeouts,
        outcome.duration_ms as f64 / 1000.0
    );
}

/// Builds a skip record.
pub(super) fn skipped(path: &str, reason: &str) -> FileOutcome {
    FileOutcome {
        path: path.to_owned(),
        status: ObservedStatus::Skip,
        tests: 0,
        passed: 0,
        failed: 0,
        timeouts: 0,
        detail: Some(reason.to_owned()),
        first_failure: None,
        duration_ms: 0,
    }
}

/// Builds a failure record.
pub(super) fn failure(path: &str, detail: String) -> FileOutcome {
    FileOutcome {
        path: path.to_owned(),
        status: ObservedStatus::Fail,
        tests: 0,
        passed: 0,
        failed: 0,
        timeouts: 0,
        detail: Some(detail),
        first_failure: None,
        duration_ms: 0,
    }
}
