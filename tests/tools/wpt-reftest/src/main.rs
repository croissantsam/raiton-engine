//! Runs the WPT reftest cases and writes a conformance results file.
//!
//! Each case renders its page and its reference and compares the pixels. With
//! `--chromium`, a real browser paints the reference page instead.

use std::path::{Path, PathBuf};
use std::process::{Command, ExitCode};
use zip_wpt_reftest::{Chrome, Outcome, RunSummary, run_cases, run_suite, run_suite_with_jobs};

mod cli;

use cli::{HELP, build_chrome, parse, read_cases};

struct Options {
    suite: PathBuf,
    filter: String,
    cases: Option<PathBuf>,
    out: Option<PathBuf>,
    revision: Option<String>,
    chromium: Option<String>,
    references: PathBuf,
    refresh: bool,
    verify_passes: bool,
    jobs: usize,
    fail_causes: bool,
    summary: bool,
    details: bool,
}

enum Invocation {
    Help,
    Version,
    Run(Box<Options>),
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match parse(&args) {
        Ok(Invocation::Help) => {
            print!("{HELP}");
            ExitCode::SUCCESS
        }
        Ok(Invocation::Version) => {
            println!("zip-wpt-reftest {}", env!("CARGO_PKG_VERSION"));
            ExitCode::SUCCESS
        }
        Ok(Invocation::Run(options)) => {
            if !in_ci() {
                eprintln!(
                    "zip-wpt-reftest: reftests run only in CI (set CI or GITHUB_ACTIONS). \
                     Push a branch and run a CI job instead."
                );
                return ExitCode::from(2);
            }
            match run(&options) {
                Ok(()) => ExitCode::SUCCESS,
                Err(message) => {
                    eprintln!("zip-wpt-reftest: {message}");
                    ExitCode::from(1)
                }
            }
        }
        Err(message) => {
            eprintln!("zip-wpt-reftest: {message}\nTry 'zip-wpt-reftest --help'.");
            ExitCode::from(2)
        }
    }
}

/// Reftests run only in CI. GitHub Actions sets `CI` and `GITHUB_ACTIONS`.
fn in_ci() -> bool {
    std::env::var_os("CI").is_some() || std::env::var_os("GITHUB_ACTIONS").is_some()
}

fn run(options: &Options) -> Result<(), String> {
    let revision = match &options.revision {
        Some(revision) => revision.clone(),
        None => read_revision(&options.suite)?,
    };
    let chrome = build_chrome(&options.chromium, &options.references, options.refresh)?;
    let verify_chrome = if options.verify_passes {
        match chrome.clone() {
            Some(chrome) => Some(chrome),
            None => {
                let binary = Chrome::detect().ok_or("no Chromium binary found on this machine")?;
                eprintln!("chromium reference: {}", binary.display());
                Some(Chrome::new(binary, &options.references, options.refresh))
            }
        }
    } else {
        None
    };
    let started = std::time::Instant::now();
    let summary = match &options.cases {
        Some(cases) => {
            let paths = read_cases(cases)?;
            run_cases(
                &options.suite,
                &revision,
                &paths,
                chrome.as_ref(),
                options.jobs,
            )
        }
        None => run_suite_with_jobs(
            &options.suite,
            &revision,
            &options.filter,
            chrome.as_ref(),
            options.jobs,
        ),
    }
    .map_err(|error| error.to_string())?;
    eprintln!(
        "{} ({:.1} s, {} jobs)",
        describe(&summary),
        started.elapsed().as_secs_f64(),
        options.jobs
    );
    if options.summary {
        eprint!("{}", summary.per_directory());
    }
    if options.fail_causes {
        eprint!("{}", summary.fail_causes());
    }
    if options.details {
        eprint!("{}", summary.details());
    }
    if let Some(verify_chrome) = &verify_chrome {
        verify(
            &options.suite,
            &revision,
            &summary,
            verify_chrome,
            options.jobs,
        )?;
    }

    let results = summary.results_file();
    match &options.out {
        Some(path) => std::fs::write(path, results)
            .map_err(|error| format!("cannot write {}: {error}", path.display())),
        None => {
            print!("{results}");
            Ok(())
        }
    }
}

/// Replays every passing case with Chromium and reports which passes hold.
///
/// A pass that the browser contradicts is listed with its first difference,
/// because a reftest can pass on two pages that share the same wrong paint.
fn verify(
    suite: &Path,
    revision: &str,
    summary: &RunSummary,
    chrome: &Chrome,
    jobs: usize,
) -> Result<(), String> {
    let passes: Vec<String> = summary
        .cases
        .iter()
        .filter(|case| matches!(case.outcome, Outcome::Pass))
        .map(|case| case.path.clone())
        .collect();
    let started = std::time::Instant::now();

    // Each worker takes one browser profile and a share of the passes. Shares
    // keep the case order, so the report reads like the run.
    let workers = jobs.clamp(1, passes.len().max(1));
    let share = passes.len().div_ceil(workers).max(1);
    let mut outcomes: Vec<(String, Outcome)> = Vec::with_capacity(passes.len());
    std::thread::scope(|scope| -> Result<(), String> {
        let mut handles = Vec::new();
        for (index, chunk) in passes.chunks(share).enumerate() {
            let worker = chrome.worker(index);
            let suite = suite.to_path_buf();
            let revision = revision.to_owned();
            handles.push(scope.spawn(move || {
                let mut share = Vec::with_capacity(chunk.len());
                for path in chunk {
                    let outcome = match run_suite(&suite, &revision, path, Some(&worker)) {
                        Ok(single) => single.cases.into_iter().next().map_or_else(
                            || Outcome::Skip("no result".to_owned()),
                            |case| case.outcome,
                        ),
                        Err(error) => Outcome::Skip(format!("verify error: {error}")),
                    };
                    share.push((path.clone(), outcome));
                }
                share
            }));
        }
        for handle in handles {
            let share = handle.join().map_err(|_| "a verify worker panicked")?;
            outcomes.extend(share);
        }
        Ok(())
    })?;

    let mut confirmed = Vec::new();
    let mut disproved = Vec::new();
    let mut unverified = Vec::new();
    for (path, outcome) in outcomes {
        match outcome {
            Outcome::Pass => confirmed.push(path),
            Outcome::Fail(reason) => disproved.push((path, reason)),
            Outcome::Skip(reason) => unverified.push((path, reason)),
        }
    }

    eprintln!(
        "verify ({workers} jobs, {:.1} s): {} passes, {} confirmed, {} disproved, {} unverified",
        started.elapsed().as_secs_f64(),
        passes.len(),
        confirmed.len(),
        disproved.len(),
        unverified.len()
    );
    for path in &confirmed {
        eprintln!("confirmed {path}");
    }
    for (path, reason) in &disproved {
        eprintln!("disproved {path}: {reason}");
    }
    for (path, reason) in &unverified {
        eprintln!("unverified {path}: {reason}");
    }
    Ok(())
}

fn describe(summary: &RunSummary) -> String {
    format!(
        "wpt at {}: {} case files, {} passed, {} failed, {} skipped",
        summary.revision,
        summary.cases.len(),
        summary.passed_files(),
        summary.failed_files(),
        summary.skipped_files()
    )
}

fn read_revision(suite: &Path) -> Result<String, String> {
    let output = Command::new("git")
        .arg("-C")
        .arg(suite)
        .args(["rev-parse", "HEAD"])
        .output()
        .map_err(|error| format!("cannot run git in {}: {error}", suite.display()))?;
    if !output.status.success() {
        return Err(format!(
            "cannot read the suite revision in {}: is the WPT submodule checked out?",
            suite.display()
        ));
    }
    let revision = String::from_utf8_lossy(&output.stdout).trim().to_owned();
    if revision.is_empty() {
        return Err(format!("empty suite revision for {}", suite.display()));
    }
    Ok(revision)
}
