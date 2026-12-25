//! Runs the WPT benchmark manifest in Zip and Chromium and writes one results
//! file.

use std::path::PathBuf;
use std::process::ExitCode;
use std::time::Duration;
use zip_engine::ViewportSize;
use zip_wpt_bench::{
    Browser, BrowserPaths, Manifest, Measurement, measure_manifest, read_manifest, zip_worker,
};
use zip_wpt_harness::HarnessServer;

const HELP: &str = "\
Zip WPT benchmark (time and memory over WPT files)

Usage:
  zip-wpt-bench [OPTIONS]

Options:
  --manifest FILE      Benchmark manifest
                       (default: tests/tools/wpt-bench/wpt-manifest.txt)
  --suite DIR          WPT checkout (default: tests/wpt)
  --out FILE           Write the results file to FILE
                       (default: target/wpt-bench.results)
  --browsers LIST      Comma list of zip,chromium (default: zip,chromium)
  --chromium PATH      Chromium binary (default: find it on this machine)
  --runs N             Runs per browser and file, aggregated by median
                       (default: 3)
  --viewport WxH       Viewport for every browser (default: 1280x720)
  --timeout SECS       Stop one browser run after SECS seconds (default: 60)
  -h, --help           Print this help
  -V, --version        Print the version

The benchmark starts one local WPT harness server over the pinned checkout and
loads the same manifest file at the same URL in every browser. It records the
median wall time, peak resident memory and, for Zip, the page metrics counters.
Next to them it records the WPT verdict: for Zip from zip-wpt-harness, for
Chromium from the testharness.js result table in the dumped DOM.

  cargo run -p zip-wpt-bench
  cargo run -p zip-wpt-bench -- --browsers zip,chromium --out target/bench.tsv
";

/// Options of one benchmark run.
struct Options {
    manifest: PathBuf,
    suite: PathBuf,
    out: PathBuf,
    browsers: Vec<Browser>,
    paths: BrowserPaths,
    viewport: ViewportSize,
    timeout: Duration,
    runs: u32,
}

enum Invocation {
    Help,
    Version,
    Run(Box<Options>),
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if let Some((url, options)) = parse_worker_invocation(&args) {
        return run_worker(&url, &options);
    }
    match parse(&args) {
        Ok(Invocation::Help) => {
            print!("{HELP}");
            ExitCode::SUCCESS
        }
        Ok(Invocation::Version) => {
            println!("zip-wpt-bench {}", env!("CARGO_PKG_VERSION"));
            ExitCode::SUCCESS
        }
        Ok(Invocation::Run(options)) => match run(&options) {
            Ok(()) => ExitCode::SUCCESS,
            Err(message) => {
                eprintln!("zip-wpt-bench: {message}");
                ExitCode::from(1)
            }
        },
        Err(message) => {
            eprintln!("zip-wpt-bench: {message}\nTry 'zip-wpt-bench --help'.");
            ExitCode::from(2)
        }
    }
}

/// Parses the internal `--zip-worker URL` mode, which measures one page in Zip.
fn parse_worker_invocation(args: &[String]) -> Option<(String, Options)> {
    if args.first().map(String::as_str) != Some("--zip-worker") {
        return None;
    }
    let url = args.get(1)?.clone();
    let mut viewport = ViewportSize::new(1280, 720);
    let mut timeout = 60;
    let mut index = 2;
    while index < args.len() {
        match args[index].as_str() {
            "--viewport" => {
                if let Some(value) = args.get(index + 1) {
                    viewport = parse_viewport(value).ok()?;
                }
                index += 2;
            }
            "--timeout" => {
                if let Some(value) = args.get(index + 1) {
                    timeout = value.parse().ok()?;
                }
                index += 2;
            }
            _ => return None,
        }
    }
    let options = Options {
        manifest: PathBuf::new(),
        suite: PathBuf::new(),
        out: PathBuf::new(),
        browsers: Vec::new(),
        paths: BrowserPaths::default(),
        viewport,
        timeout: Duration::from_secs(timeout),
        runs: 1,
    };
    Some((url, options))
}

/// Runs one page in Zip and prints the counters for the parent process.
fn run_worker(url: &str, options: &Options) -> ExitCode {
    let result = zip_worker(url, options.viewport, options.timeout);
    zip_wpt_bench::print_worker_output(result);
    ExitCode::SUCCESS
}

fn parse(args: &[String]) -> Result<Invocation, String> {
    let mut manifest = PathBuf::from("tests/tools/wpt-bench/wpt-manifest.txt");
    let mut suite = PathBuf::from("tests/wpt");
    let mut out = PathBuf::from("target/wpt-bench.results");
    let mut browsers = vec![Browser::Zip, Browser::Chromium];
    let mut chromium: Option<PathBuf> = None;
    let mut viewport = ViewportSize::new(1280, 720);
    let mut timeout = 60;
    let mut runs: u32 = 3;
    let mut index = 0;

    while index < args.len() {
        match args[index].as_str() {
            "-h" | "--help" => return Ok(Invocation::Help),
            "-V" | "--version" => return Ok(Invocation::Version),
            "--manifest" => {
                manifest = PathBuf::from(value(args, index, "--manifest")?);
                index += 2;
            }
            "--suite" => {
                suite = PathBuf::from(value(args, index, "--suite")?);
                index += 2;
            }
            "--out" => {
                out = PathBuf::from(value(args, index, "--out")?);
                index += 2;
            }
            "--browsers" => {
                let list = value(args, index, "--browsers")?;
                browsers = list
                    .split(',')
                    .map(|name| {
                        Browser::from_name(name).ok_or_else(|| format!("unknown browser: {name}"))
                    })
                    .collect::<Result<Vec<_>, _>>()?;
                if browsers.is_empty() {
                    return Err("--browsers runs no browser".to_owned());
                }
                index += 2;
            }
            "--chromium" => {
                chromium = Some(PathBuf::from(value(args, index, "--chromium")?));
                index += 2;
            }
            "--viewport" => {
                viewport = parse_viewport(value(args, index, "--viewport")?)?;
                index += 2;
            }
            "--timeout" => {
                let seconds: u64 = value(args, index, "--timeout")?
                    .parse()
                    .map_err(|_| "--timeout needs a positive number".to_owned())?;
                if seconds == 0 {
                    return Err("--timeout needs a positive number".to_owned());
                }
                timeout = seconds;
                index += 2;
            }
            "--runs" => {
                runs = value(args, index, "--runs")?
                    .parse()
                    .map_err(|_| "--runs needs a positive number".to_owned())?;
                if runs == 0 {
                    return Err("--runs needs a positive number".to_owned());
                }
                index += 2;
            }
            argument if argument.starts_with('-') => {
                return Err(format!("unexpected argument: {argument}"));
            }
            argument => return Err(format!("unexpected argument: {argument}")),
        }
    }

    let paths = BrowserPaths {
        chromium: chromium.or_else(zip_wpt_bench::measure::detect_chromium),
    };
    Ok(Invocation::Run(Box::new(Options {
        manifest,
        suite,
        out,
        browsers,
        paths,
        viewport,
        timeout: Duration::from_secs(timeout),
        runs,
    })))
}

fn value<'a>(args: &'a [String], index: usize, option: &str) -> Result<&'a str, String> {
    args.get(index + 1)
        .map(String::as_str)
        .ok_or_else(|| format!("{option} requires a value"))
}

fn parse_viewport(value: &str) -> Result<ViewportSize, String> {
    let (width, height) = value
        .split_once('x')
        .ok_or_else(|| format!("invalid viewport: {value}; expected WIDTHxHEIGHT"))?;
    let width: u32 = width
        .parse()
        .map_err(|_| format!("invalid viewport width: {width}"))?;
    let height: u32 = height
        .parse()
        .map_err(|_| format!("invalid viewport height: {height}"))?;
    if width == 0 || height == 0 {
        return Err("viewport width and height must be non-zero".to_owned());
    }
    Ok(ViewportSize::new(width, height))
}

fn run(options: &Options) -> Result<(), String> {
    let manifest = read_manifest(&options.manifest).map_err(|error| error.to_string())?;
    let missing = manifest.missing(&options.suite);
    if !missing.is_empty() {
        return Err(format!(
            "the manifest names {} file(s) absent from the suite, first: {}",
            missing.len(),
            missing[0]
        ));
    }
    report_environment(&manifest, &options.paths);
    let revision = manifest
        .wpt_revision
        .clone()
        .unwrap_or_else(|| "unknown".to_owned());
    let server = HarnessServer::start(&options.suite)?;
    let results = measure_manifest(
        &manifest,
        &options.suite,
        &revision,
        &server.origin(),
        &server.https_origin(),
        options.viewport,
        &options.browsers,
        &options.paths,
        options.timeout,
        options.runs,
    )?;
    let text = results_file(&manifest, &results);
    if let Some(parent) = options.out.parent()
        && !parent.as_os_str().is_empty()
    {
        std::fs::create_dir_all(parent)
            .map_err(|error| format!("cannot create {}: {error}", parent.display()))?;
    }
    std::fs::write(&options.out, &text)
        .map_err(|error| format!("cannot write {}: {error}", options.out.display()))?;
    report_summary(&results);
    eprintln!("results written to {}", options.out.display());
    Ok(())
}

/// Prints the WPT pin, the manifest and the browsers found on this machine.
fn report_environment(manifest: &Manifest, paths: &BrowserPaths) {
    if let Some(revision) = &manifest.wpt_revision {
        eprintln!("wpt pin: {revision}");
    }
    eprintln!("manifest: {} files", manifest.entries.len());
    match &paths.chromium {
        Some(path) => eprintln!("chromium: {}", path.display()),
        None => eprintln!("chromium: not found"),
    }
}

/// Builds the tab-separated results file.
fn results_file(manifest: &Manifest, results: &[Measurement]) -> String {
    let mut text = String::from("# zip-wpt-bench results v1\n");
    if let Some(revision) = &manifest.wpt_revision {
        text.push_str(&format!("# wpt-revision {revision}\n"));
    }
    text.push_str(
        "browser\tclass\tarea\tpath\tstatus\twpt\truns\twall_ms\twall_min_ms\t\
wall_max_ms\tpeak_rss_bytes\tnavigation_us\tparse_us\tstyle_layout_us\tpaint_us\t\
decoded_images_bytes\tcached_resources_bytes\tdetail\n",
    );
    for result in results {
        let number = |value: u64| value.to_string();
        let optional = |value: Option<u64>| value.map_or_else(|| "-".to_owned(), |v| v.to_string());
        let (navigation, parse, style_layout, paint, images, resources) = match result.metrics {
            Some(metrics) => (
                number(metrics.navigation_us),
                number(metrics.parse_us),
                number(metrics.style_layout_us),
                number(metrics.paint_us),
                number(metrics.decoded_images_bytes),
                number(metrics.cached_resources_bytes),
            ),
            None => (
                "-".to_owned(),
                "-".to_owned(),
                "-".to_owned(),
                "-".to_owned(),
                "-".to_owned(),
                "-".to_owned(),
            ),
        };
        let detail = result.detail.replace(['\t', '\n'], " ");
        text.push_str(&format!(
            "{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\n",
            result.browser.name(),
            result.entry.class,
            result.entry.area,
            result.entry.path,
            result.status,
            result.wpt,
            result.runs,
            result.wall_ms,
            result.wall_min_ms,
            result.wall_max_ms,
            optional(result.peak_rss_bytes),
            navigation,
            parse,
            style_layout,
            paint,
            images,
            resources,
            detail
        ));
    }
    text
}

/// Prints one summary line per browser.
fn report_summary(results: &[Measurement]) {
    for browser in [Browser::Zip, Browser::Chromium] {
        let rows: Vec<&Measurement> = results
            .iter()
            .filter(|result| result.browser == browser)
            .collect();
        if rows.is_empty() {
            continue;
        }
        let ok = rows.iter().filter(|row| row.status == "ok").count();
        let fail = rows.iter().filter(|row| row.status == "fail").count();
        let unavailable = rows
            .iter()
            .filter(|row| row.status == "unavailable")
            .count();
        let wpt_pass = rows.iter().filter(|row| row.wpt == "pass").count();
        let wpt_fail = rows.iter().filter(|row| row.wpt == "fail").count();
        let wpt_unknown = rows.iter().filter(|row| row.wpt == "unknown").count();
        eprintln!(
            "{}: {ok} ok, {fail} fail, {unavailable} unavailable; WPT pass {wpt_pass}, fail {wpt_fail}, unknown {wpt_unknown}",
            browser.name()
        );
    }
}
