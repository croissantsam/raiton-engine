//! Runs the WPT `testharness.js` document cases and writes a conformance
//! results file.

use std::path::{Path, PathBuf};
use std::process::{Command, ExitCode};
use zip_wpt_harness::{RunOptions, Shard, list_scopes, run_suite_with};

const HELP: &str = "\
Zip WPT browser harness (testharness.js cases)

Usage:
  zip-wpt-harness DIRECTORY [OPTIONS]

Arguments:
  DIRECTORY          Suite-relative directory to run, such as dom

Options:
  --suite DIR        WPT checkout (default: tests/wpt)
  --list             List the scopes of DIRECTORY: its direct subfolders, and
                     DIRECTORY/ when it holds test files directly
  --json             With --list, print the scopes as a JSON array
  --direct           Run only the test files directly in DIRECTORY
  --out FILE         Write the results file to FILE (default: stdout)
  --revision PIN     Suite pin for the results file (default: git HEAD)
  --filter PART      Run only files whose path contains PART (repeatable)
  --jobs N           Run N files at the same time (default: one per core)
  --timeout SECS     Stop one file after SECS seconds (default: 300)
  --shards N         Split the directories into N shards of about equal size
  --shard K          Run shard K of the split (zero-based, needs --shards)
  --details          Print the test counts and first failure of every file
  --failures         Print the first failure of each failed file to stderr
  --serve            Serve DIRECTORY and wait, instead of running it
  -h, --help         Print this help
  -V, --version      Print the version

The harness serves the checkout over loopback HTTP and HTTPS, loads each
document test over the server of its scheme, runs testharness.js and the test
scripts through the engine, and records one result per test file. Compare the
run with the expectations:

  cargo run -p zip-wpt-harness -- dom --out target/wpt.dom.results
  cargo run -p zip-conformance -- compare \\\
    --expectations FILE --results target/wpt.dom.results
";

struct Options {
    suite: PathBuf,
    directory: String,
    out: Option<PathBuf>,
    revision: Option<String>,
    filters: Vec<String>,
    jobs: usize,
    timeout: Option<u64>,
    shards: Option<usize>,
    shard: Option<usize>,
    details: bool,
    failures: bool,
    serve: bool,
    list: bool,
    json: bool,
    direct: bool,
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
            println!("zip-wpt-harness {}", env!("CARGO_PKG_VERSION"));
            ExitCode::SUCCESS
        }
        Ok(Invocation::Run(options)) => match run(&options) {
            Ok(()) => ExitCode::SUCCESS,
            Err(message) => {
                eprintln!("zip-wpt-harness: {message}");
                ExitCode::from(1)
            }
        },
        Err(message) => {
            eprintln!("zip-wpt-harness: {message}\nTry 'zip-wpt-harness --help'.");
            ExitCode::from(2)
        }
    }
}

fn parse(args: &[String]) -> Result<Invocation, String> {
    let mut suite = PathBuf::from("tests/wpt");
    let mut directory = None;
    let mut out = None;
    let mut revision = None;
    let mut filters = Vec::new();
    let mut jobs = std::thread::available_parallelism().map_or(4, |count| count.get());
    let mut timeout = None;
    let mut shards = None;
    let mut shard = None;
    let mut details = false;
    let mut failures = false;
    let mut serve = false;
    let mut list = false;
    let mut json = false;
    let mut direct = false;
    let mut index = 0;

    while index < args.len() {
        match args[index].as_str() {
            "-h" | "--help" => return Ok(Invocation::Help),
            "-V" | "--version" => return Ok(Invocation::Version),
            "--suite" => {
                suite = PathBuf::from(value(args, index, "--suite")?);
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
            "--filter" => {
                filters.push(value(args, index, "--filter")?.to_owned());
                index += 2;
            }
            "--jobs" => {
                jobs = value(args, index, "--jobs")?
                    .parse()
                    .map_err(|_| "--jobs needs a positive number".to_owned())?;
                if jobs == 0 {
                    return Err("--jobs needs a positive number".to_owned());
                }
                index += 2;
            }
            "--timeout" => {
                let seconds = value(args, index, "--timeout")?
                    .parse()
                    .map_err(|_| "--timeout needs a positive number".to_owned())?;
                if seconds == 0 {
                    return Err("--timeout needs a positive number".to_owned());
                }
                timeout = Some(seconds);
                index += 2;
            }
            "--shards" => {
                shards = Some(
                    value(args, index, "--shards")?
                        .parse()
                        .map_err(|_| "--shards needs a positive number".to_owned())?,
                );
                index += 2;
            }
            "--shard" => {
                shard = Some(
                    value(args, index, "--shard")?
                        .parse()
                        .map_err(|_| "--shard needs a zero-based number".to_owned())?,
                );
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
            "--serve" => {
                serve = true;
                index += 1;
            }
            "--list" => {
                list = true;
                index += 1;
            }
            "--json" => {
                json = true;
                index += 1;
            }
            "--direct" => {
                direct = true;
                index += 1;
            }
            argument if argument.starts_with('-') => {
                return Err(format!("unexpected argument: {argument}"));
            }
            argument => {
                if directory.is_some() {
                    return Err(format!("unexpected argument: {argument}"));
                }
                directory = Some(argument.to_owned());
                index += 1;
            }
        }
    }

    match (shards, shard) {
        (Some(0), _) => return Err("--shards needs a positive number".to_owned()),
        (Some(count), Some(index)) if index >= count => {
            return Err(format!("--shard {index} is outside a split of {count}"));
        }
        (Some(_), None) => return Err("--shards requires --shard K".to_owned()),
        (None, Some(_)) => return Err("--shard requires --shards N".to_owned()),
        _ => {}
    }
    let directory = match directory {
        Some(directory) => directory,
        // `--serve` needs no directory: it serves the whole checkout.
        None if serve => String::new(),
        None => return Err("missing DIRECTORY argument".to_owned()),
    };
    Ok(Invocation::Run(Options {
        suite,
        directory,
        out,
        revision,
        filters,
        jobs,
        timeout,
        shards,
        shard,
        details,
        failures,
        serve,
        list,
        json,
        direct,
    }))
}

fn value<'a>(args: &'a [String], index: usize, option: &str) -> Result<&'a str, String> {
    args.get(index + 1)
        .map(String::as_str)
        .ok_or_else(|| format!("{option} requires a value"))
}

fn run(options: &Options) -> Result<(), String> {
    if options.serve {
        return serve(&options.suite);
    }
    if options.list {
        let scopes =
            list_scopes(&options.suite, &options.directory).map_err(|error| error.to_string())?;
        if options.json {
            print!("{}", json_array(&scopes));
        } else {
            for scope in scopes {
                println!("{scope}");
            }
        }
        return Ok(());
    }
    let revision = match &options.revision {
        Some(revision) => revision.clone(),
        None => read_revision(&options.suite)?,
    };
    let mut run_options = RunOptions {
        filters: options.filters.clone(),
        jobs: options.jobs,
        direct: options.direct,
        ..RunOptions::default()
    };
    if let Some(timeout) = options.timeout {
        run_options.file_time_limit = timeout;
    }
    if let (Some(count), Some(index)) = (options.shards, options.shard) {
        run_options.shard = Some(Shard { index, count });
    }
    let summary = run_suite_with(&options.suite, &options.directory, &revision, &run_options)
        .map_err(|error| error.to_string())?;

    eprintln!(
        "wpt at {}: {} files, {} passed, {} failed, {} skipped; {} tests: {} passed, {} failed, {} timed out",
        summary.revision,
        summary.outcomes.len(),
        summary.passed_files(),
        summary.failed_files(),
        summary.skipped_files(),
        summary.passed_tests() + summary.failed_tests() + summary.timed_out_tests(),
        summary.passed_tests(),
        summary.failed_tests(),
        summary.timed_out_tests()
    );
    if options.details {
        eprint!("{}", summary.details());
    }
    if options.failures {
        eprint!("{}", summary.failures());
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

/// Formats scope paths as a JSON array, with no escaping needed for these
/// names, which hold only path characters.
fn json_array(scopes: &[String]) -> String {
    let items: Vec<String> = scopes.iter().map(|scope| format!("\"{scope}\"")).collect();
    format!("[{}]\n", items.join(","))
}

/// Serves the checkout until the process is stopped.
///
/// The origins go to stdout, so a person or a client can point at them.
fn serve(suite: &Path) -> Result<(), String> {
    let server = zip_wpt_harness::HarnessServer::start(suite)?;
    println!("origin {}", server.origin());
    println!("second origin {}", server.second_origin());
    println!("https origin {}", server.https_origin());
    loop {
        std::thread::sleep(std::time::Duration::from_secs(3600));
    }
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
