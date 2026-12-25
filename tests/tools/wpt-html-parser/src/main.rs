//! Runs the WPT html5lib HTML parser cases and writes a conformance results
//! file.
//!
//! The engine has no browser, JavaScript or rendering yet, so this binary runs
//! the native part of WPT that `html5lib-parser` can answer today.

use std::fmt::Write as _;
use std::path::{Path, PathBuf};
use std::process::{Command, ExitCode};
use zip_wpt_html_parser::{RunSummary, run_suite};

const HELP: &str = "\
Zip WPT HTML parser runner (milestone M1)

Usage:
  zip-wpt-html-parser [OPTIONS]

Options:
  --suite DIR        WPT checkout (default: tests/wpt)
  --filter TEXT      Only case files whose name contains TEXT
  --out FILE         Write the results file to FILE (default: stdout)
  --revision PIN     Suite pin for the results file (default: git HEAD)
  --details          Print the case counts of every file to stderr
  --failures         Print every failing case and its first differing line to stderr
  -h, --help         Print this help
  -V, --version      Print the version

The runner reads html/syntax/parsing/resources/*.dat from the checkout, parses
each case with html5lib-parser and compares the tree dump. Exit code 0 means the run
finished; the comparison with the expectations decides pass or fail:

  cargo run -p zip-conformance -- compare \\
    --expectations tests/zip-expectations/wpt.expectations --results FILE
";

struct Options {
    suite: PathBuf,
    filter: Option<String>,
    out: Option<PathBuf>,
    revision: Option<String>,
    details: bool,
    failures: bool,
}

enum Invocation {
    Help,
    Version,
    Run(Options),
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match parse(&args) {
        Ok(Invocation::Help) => {
            print!("{HELP}");
            ExitCode::SUCCESS
        }
        Ok(Invocation::Version) => {
            println!("zip-wpt-html-parser {}", env!("CARGO_PKG_VERSION"));
            ExitCode::SUCCESS
        }
        Ok(Invocation::Run(options)) => match run(&options) {
            Ok(()) => ExitCode::SUCCESS,
            Err(message) => {
                eprintln!("zip-wpt-html-parser: {message}");
                ExitCode::from(1)
            }
        },
        Err(message) => {
            eprintln!("zip-wpt-html-parser: {message}\nTry 'zip-wpt-html-parser --help'.");
            ExitCode::from(2)
        }
    }
}

fn parse(args: &[String]) -> Result<Invocation, String> {
    let mut suite = PathBuf::from("tests/wpt");
    let mut filter = None;
    let mut out = None;
    let mut revision = None;
    let mut details = false;
    let mut failures = false;
    let mut index = 0;

    while index < args.len() {
        match args[index].as_str() {
            "-h" | "--help" => return Ok(Invocation::Help),
            "-V" | "--version" => return Ok(Invocation::Version),
            "--suite" => {
                suite = PathBuf::from(value(args, index, "--suite")?);
                index += 2;
            }
            "--filter" => {
                filter = Some(value(args, index, "--filter")?.to_owned());
                index += 2;
            }
            "--out" => {
                out = Some(PathBuf::from(value(args, index, "--out")?));
                index += 2;
            }
            "--revision" => {
                revision = Some(value(args, index, "--revision")?.to_owned());
                index += 2;
            }
            "--details" => {
                details = true;
                index += 1;
            }
            "--failures" => {
                failures = true;
                index += 1;
            }
            argument => return Err(format!("unexpected argument: {argument}")),
        }
    }

    Ok(Invocation::Run(Options {
        suite,
        filter,
        out,
        revision,
        details,
        failures,
    }))
}

fn value<'a>(args: &'a [String], index: usize, option: &str) -> Result<&'a str, String> {
    args.get(index + 1)
        .map(String::as_str)
        .ok_or_else(|| format!("{option} requires a value"))
}

fn run(options: &Options) -> Result<(), String> {
    let revision = match &options.revision {
        Some(revision) => revision.clone(),
        None => read_revision(&options.suite)?,
    };
    let summary = run_suite(&options.suite, options.filter.as_deref(), &revision)
        .map_err(|error| error.to_string())?;

    eprintln!("{}", describe(&summary));
    if options.details {
        eprint!("{}", summary.details());
    }
    if options.failures {
        eprint!("{}", describe_failures(&summary));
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

fn describe_failures(summary: &RunSummary) -> String {
    let mut text = String::new();
    for failure in &summary.failures {
        match &failure.difference {
            Some(difference) => {
                let _ = writeln!(
                    text,
                    "{} case {}: line {} expected `{}` got `{}`",
                    failure.path,
                    failure.index,
                    difference.line,
                    difference.expected.as_deref().unwrap_or("<end of dump>"),
                    difference.actual.as_deref().unwrap_or("<end of dump>"),
                );
            }
            None => {
                let _ = writeln!(
                    text,
                    "{} case {}: the dumps differ in trailing lines",
                    failure.path, failure.index
                );
            }
        }
        let _ = writeln!(text, "  input: {}", failure.input.replace('\n', "\\n"));
    }
    text
}

fn describe(summary: &RunSummary) -> String {
    format!(
        "wpt at {}: {} files, {} cases: {} passed, {} failed; {} failing cases",
        summary.revision,
        summary.outcomes.len(),
        summary.cases,
        summary.passed_files(),
        summary.failed_files(),
        summary.failing_cases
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
