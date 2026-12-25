//! Opt-in diagnostic for the `annotation-protocol/` manual server page.
//!
//! The page `annotation-protocol/server/server-manual.html` asks a person to
//! type a container URL and an annotation URL and click Go, then it checks
//! that server over XHR. This tool starts a bounded local Web Annotation
//! Protocol server on loopback, loads the page through the harness, fills the
//! two fields, clicks the button and prints the report. It is a diagnostic of
//! Zip's XHR and CORS path, not a conformance run: it writes no results file,
//! changes no expectation line and never moves the score of the area.

mod server;

use server::AnnotationServer;
use std::path::PathBuf;
use std::process::ExitCode;
use zip_conformance::ObservedStatus;
use zip_wpt_harness::run_diagnostic_page;

const HELP: &str = "\
Zip annotation-protocol diagnostic

Usage:
  zip-wpt-annotation [OPTIONS]

Options:
  --suite DIR        WPT checkout (default: tests/wpt)
  --page PATH        Suite-relative page to drive
                     (default: annotation-protocol/server/server-manual.html)
  --timeout SECS     Wall-clock limit of the page (default: 30)
  -h, --help         Print this help
  -V, --version      Print the version

The tool starts a local annotation server over HTTPS with the WPT test
certificate, fills the page's two URL fields with the local container and
annotation URLs, clicks Go and prints the report of the page. The result is a
diagnostic only: it is never written to an expectation or results file.
";

/// The options of one diagnostic run.
struct Options {
    suite: PathBuf,
    page: String,
    timeout: u64,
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
            println!("zip-wpt-annotation {}", env!("CARGO_PKG_VERSION"));
            ExitCode::SUCCESS
        }
        Ok(Invocation::Run(options)) => run(&options),
        Err(message) => {
            eprintln!("zip-wpt-annotation: {message}\nTry 'zip-wpt-annotation --help'.");
            ExitCode::from(2)
        }
    }
}

fn parse(args: &[String]) -> Result<Invocation, String> {
    let mut suite = PathBuf::from("tests/wpt");
    let mut page = "annotation-protocol/server/server-manual.html".to_owned();
    let mut timeout = 30u64;
    let mut index = 0;
    while index < args.len() {
        match args[index].as_str() {
            "-h" | "--help" => return Ok(Invocation::Help),
            "-V" | "--version" => return Ok(Invocation::Version),
            "--suite" => {
                suite = PathBuf::from(value(args, index, "--suite")?);
                index += 2;
            }
            "--page" => {
                page = value(args, index, "--page")?.to_owned();
                index += 2;
            }
            "--timeout" => {
                timeout = value(args, index, "--timeout")?
                    .parse()
                    .map_err(|_| "--timeout needs a number of seconds".to_owned())?;
                index += 2;
            }
            other => return Err(format!("unknown argument {other}")),
        }
    }
    Ok(Invocation::Run(Options {
        suite,
        page,
        timeout,
    }))
}

fn value<'a>(args: &'a [String], index: usize, flag: &str) -> Result<&'a str, String> {
    args.get(index + 1)
        .map(String::as_str)
        .ok_or_else(|| format!("{flag} needs a value"))
}

fn run(options: &Options) -> ExitCode {
    let server = match AnnotationServer::start(&options.suite) {
        Ok(server) => server,
        Err(message) => {
            eprintln!("zip-wpt-annotation: {message}");
            return ExitCode::from(1);
        }
    };
    let container = server.container_url();
    let annotation = server.annotation_url();
    eprintln!("zip-wpt-annotation: container {container}");
    eprintln!("zip-wpt-annotation: annotation {annotation}");
    let script = fill_form(&container, &annotation);
    let result = match run_diagnostic_page(&options.suite, &options.page, &script, options.timeout)
    {
        Ok(result) => result,
        Err(error) => {
            eprintln!("zip-wpt-annotation: {error}");
            return ExitCode::from(1);
        }
    };
    let outcome = &result.outcome;
    println!(
        "annotation-protocol diagnostic: {} tests, {} passed, {} failed, {} timed out",
        outcome.tests, outcome.passed, outcome.failed, outcome.timeouts
    );
    if let Some(detail) = &outcome.detail {
        println!("detail: {detail}");
    }
    if let Some(first) = &outcome.first_failure {
        println!("first failure: {first}");
    }
    for failure in &result.failures {
        println!("failure: {failure}");
    }
    let dirty = outcome.status != ObservedStatus::Pass || outcome.tests == 0;
    if dirty {
        return ExitCode::from(1);
    }
    ExitCode::SUCCESS
}

/// Builds the script that fills the page's fields and clicks Go.
fn fill_form(container: &str, annotation: &str) -> String {
    format!(
        "(function () {{\n\
           var uri = document.getElementById('uri');\n\
           var annotation = document.getElementById('annotation');\n\
           var button = document.getElementById('endpoint-submit-button');\n\
           if (!uri || !annotation || !button) {{\n\
             throw new Error('annotation-protocol diagnostic: form controls not found');\n\
           }}\n\
           uri.value = '{}';\n\
           annotation.value = '{}';\n\
           button.click();\n\
         }})();",
        escape(container),
        escape(annotation)
    )
}

/// Escapes one URL for a single-quoted JavaScript string literal.
fn escape(value: &str) -> String {
    value
        .replace('\\', "\\\\")
        .replace('\'', "\\'")
        .replace('\n', "\\n")
        .replace('\r', "\\r")
}
