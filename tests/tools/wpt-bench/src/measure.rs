//! Measurement of one manifest file in one browser.
//!
//! Every child process runs under `/usr/bin/time` when the machine has it, so
//! the peak resident set size comes from the operating system. Zip is its own
//! child through the internal `--zip-worker` mode, which loads the page with
//! the embedding API, renders it and prints the [`Metrics`] counters. Chromium
//! runs headless on the same URL of the same local WPT server and dumps the DOM
//! after its scripts ran.
//!
//! Each browser and file is measured `runs` times. The record keeps the median
//! wall time, peak memory and Zip counters, plus the minimum and maximum wall
//! time. The WPT verdict is recorded next to the figures: for Zip it comes from
//! `zip-wpt-harness` over the same pinned checkout, and for Chromium from the
//! `testharness.js` result table in the dumped DOM.

use crate::manifest::{Entry, Manifest};
use std::collections::{BTreeMap, HashMap};
use std::fs::{self, File};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};
use zip_engine::{
    ContextConfig, DocumentLifecycle, Engine, EngineConfig, EngineEvent, Page, PageConfig,
    PageMetrics, ViewportSize,
};
use zip_wpt_harness::{RunOptions, run_suite_with};

/// Counter that keeps the temporary files of two runs apart.
static SEQUENCE: AtomicU64 = AtomicU64::new(0);

/// One browser that the benchmark can measure.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Browser {
    /// The Zip engine, loaded in the `--zip-worker` child process.
    Zip,
    /// Chromium in headless mode.
    Chromium,
}

impl Browser {
    /// Returns the browser name used in the results file.
    #[must_use]
    pub fn name(self) -> &'static str {
        match self {
            Self::Zip => "zip",
            Self::Chromium => "chromium",
        }
    }

    /// Parses a browser name from a comma-separated list.
    #[must_use]
    pub fn from_name(name: &str) -> Option<Self> {
        match name.trim() {
            "zip" => Some(Self::Zip),
            "chromium" => Some(Self::Chromium),
            _ => None,
        }
    }
}

/// Binary paths of the browsers that need one.
#[derive(Clone, Debug, Default)]
pub struct BrowserPaths {
    /// Path of the Chromium binary, when one was found.
    pub chromium: Option<PathBuf>,
}

/// Timing and memory counters of one browser run.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Metrics {
    /// Wall time from navigation start to the document reaching `complete`.
    pub navigation_us: u64,
    /// Time spent parsing the document.
    pub parse_us: u64,
    /// Time spent loading resources, computing style and laying out the page.
    pub style_layout_us: u64,
    /// Time spent painting the page.
    pub paint_us: u64,
    /// Decoded image pixels held by the image cache, in bytes.
    pub decoded_images_bytes: u64,
    /// Resource bytes kept by the page cache, in bytes.
    pub cached_resources_bytes: u64,
    /// Resident set size of the worker at the end of the run, in bytes.
    pub rss_bytes: u64,
}

/// One measurement of one manifest file in one browser.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Measurement {
    /// Browser that was measured.
    pub browser: Browser,
    /// Manifest entry that was loaded.
    pub entry: Entry,
    /// `ok`, `fail` or `unavailable`.
    pub status: String,
    /// WPT verdict of the file: `pass`, `fail`, `skip` or `unknown`.
    pub wpt: String,
    /// Number of runs that were aggregated.
    pub runs: u32,
    /// Median wall time of the browser process, in milliseconds.
    pub wall_ms: u64,
    /// Shortest wall time of the runs, in milliseconds.
    pub wall_min_ms: u64,
    /// Longest wall time of the runs, in milliseconds.
    pub wall_max_ms: u64,
    /// Median peak resident set size, when the OS reported it.
    pub peak_rss_bytes: Option<u64>,
    /// Median Zip counters, when the worker reported them.
    pub metrics: Option<Metrics>,
    /// Error text, or empty on success.
    pub detail: String,
}

/// One run of one browser before the runs are aggregated.
struct Sample {
    status: String,
    wall_ms: u64,
    peak_rss_bytes: Option<u64>,
    metrics: Option<Metrics>,
    wpt: String,
    detail: String,
}

/// Finds a browser binary among the candidate paths of this platform.
#[must_use]
pub fn detect_browser(candidates: &[&str]) -> Option<PathBuf> {
    candidates
        .iter()
        .map(PathBuf::from)
        .find(|path| path.is_file())
}

/// Finds a Chromium binary, or `None` when this machine has none.
#[must_use]
pub fn detect_chromium() -> Option<PathBuf> {
    detect_browser(&[
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Chromium.app/Contents/MacOS/Chromium",
        "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        "/usr/bin/chromium",
        "/usr/bin/chromium-browser",
        "/usr/bin/google-chrome",
    ])
}

/// Runs the manifest files in the selected browsers over one origin.
///
/// `origin` is the first HTTP origin of the running WPT harness server. A file
/// whose path carries `.https.` uses `https_origin` instead, like the WPT
/// harness does. Browsers run one after another, so two browsers never share
/// the CPU or the memory of the machine. Every browser and file is measured
/// `runs` times; the record holds the medians.
///
/// # Errors
///
/// Returns a message when the current executable cannot be found or when a
/// temporary directory of a browser cannot be created.
#[allow(clippy::too_many_arguments)]
pub fn measure_manifest(
    manifest: &Manifest,
    suite: &Path,
    revision: &str,
    origin: &str,
    https_origin: &str,
    viewport: ViewportSize,
    browsers: &[Browser],
    paths: &BrowserPaths,
    timeout: Duration,
    runs: u32,
) -> Result<Vec<Measurement>, String> {
    let runs = runs.max(1);
    let outcomes = collect_zip_outcomes(suite, revision, &manifest.entries);
    let mut results = Vec::new();
    for entry in &manifest.entries {
        let base = if entry.path.contains(".https.") {
            https_origin
        } else {
            origin
        };
        let url = format!("{base}/{}", entry.path);
        for browser in browsers {
            results.push(match browser {
                Browser::Zip => {
                    let wpt = outcomes
                        .get(&entry.path)
                        .cloned()
                        .unwrap_or_else(|| "unknown".to_owned());
                    measure_zip(entry, &url, viewport, timeout, runs, wpt)?
                }
                Browser::Chromium => match &paths.chromium {
                    Some(binary) => measure_chromium(entry, binary, &url, viewport, timeout, runs)?,
                    None => unavailable(
                        entry,
                        Browser::Chromium,
                        "no Chromium binary on this machine",
                    ),
                },
            });
        }
    }
    Ok(results)
}

/// Collects the WPT verdict of Zip for every manifest file.
///
/// The files of one top-level area run in one `zip-wpt-harness` run over one
/// server. A file with no outcome stays `unknown`.
fn collect_zip_outcomes(
    suite: &Path,
    revision: &str,
    entries: &[Entry],
) -> HashMap<String, String> {
    let mut outcomes = HashMap::new();
    let mut by_area: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for entry in entries {
        let area = entry.path.split('/').next().unwrap_or("").to_owned();
        by_area.entry(area).or_default().push(entry.path.clone());
    }
    for (area, filters) in by_area {
        let options = RunOptions {
            filters,
            jobs: 1,
            ..RunOptions::default()
        };
        let Ok(summary) = run_suite_with(suite, &area, revision, &options) else {
            continue;
        };
        for outcome in summary.outcomes {
            let status = match outcome.status {
                zip_conformance::ObservedStatus::Pass => "pass",
                zip_conformance::ObservedStatus::Fail => "fail",
                zip_conformance::ObservedStatus::Skip => "skip",
            };
            outcomes.insert(outcome.path, status.to_owned());
        }
    }
    outcomes
}

/// Builds the record of a browser that this machine does not have.
fn unavailable(entry: &Entry, browser: Browser, reason: &str) -> Measurement {
    Measurement {
        browser,
        entry: entry.clone(),
        status: "unavailable".to_owned(),
        wpt: "unknown".to_owned(),
        runs: 0,
        wall_ms: 0,
        wall_min_ms: 0,
        wall_max_ms: 0,
        peak_rss_bytes: None,
        metrics: None,
        detail: reason.to_owned(),
    }
}

/// Measures one manifest file in Zip `runs` times and aggregates the records.
fn measure_zip(
    entry: &Entry,
    url: &str,
    viewport: ViewportSize,
    timeout: Duration,
    runs: u32,
    wpt: String,
) -> Result<Measurement, String> {
    let mut samples = Vec::with_capacity(runs as usize);
    for _ in 0..runs {
        samples.push(zip_sample(url, viewport, timeout)?);
    }
    Ok(aggregate(Browser::Zip, entry, samples, wpt))
}

/// Runs the current executable in `--zip-worker` mode under the OS time tool.
fn zip_sample(url: &str, viewport: ViewportSize, timeout: Duration) -> Result<Sample, String> {
    let binary = std::env::current_exe()
        .map_err(|error| format!("cannot find the benchmark binary: {error}"))?;
    let size = format!("{}x{}", viewport.width(), viewport.height());
    let args = vec![
        "--zip-worker".to_owned(),
        url.to_owned(),
        "--viewport".to_owned(),
        size,
        "--timeout".to_owned(),
        timeout.as_secs().max(1).to_string(),
    ];
    let run = run_timed(&binary, &args, timeout + Duration::from_secs(5))?;
    let (ok, metrics, detail) = parse_worker_output(&run.stdout);
    let status = if run.timed_out {
        "fail".to_owned()
    } else if ok && run.success {
        "ok".to_owned()
    } else {
        "fail".to_owned()
    };
    let detail = if run.timed_out {
        "the browser process timed out".to_owned()
    } else if !run.success && detail.is_empty() {
        first_line(&run.stderr)
    } else {
        detail
    };
    Ok(Sample {
        status,
        wall_ms: run.wall_ms,
        peak_rss_bytes: run.peak_rss_bytes,
        metrics: ok.then_some(metrics),
        wpt: "unknown".to_owned(),
        detail,
    })
}

/// Measures one manifest file in Chromium `runs` times and aggregates.
fn measure_chromium(
    entry: &Entry,
    binary: &Path,
    url: &str,
    viewport: ViewportSize,
    timeout: Duration,
    runs: u32,
) -> Result<Measurement, String> {
    let mut samples = Vec::with_capacity(runs as usize);
    for _ in 0..runs {
        samples.push(chromium_sample(binary, url, viewport, timeout)?);
    }
    let wpt = samples
        .iter()
        .map(|sample| sample.wpt.clone())
        .find(|verdict| verdict != "unknown")
        .unwrap_or_else(|| "unknown".to_owned());
    Ok(aggregate(Browser::Chromium, entry, samples, wpt))
}

/// Runs Chromium headless once and reads the WPT verdict from the DOM.
fn chromium_sample(
    binary: &Path,
    url: &str,
    viewport: ViewportSize,
    timeout: Duration,
) -> Result<Sample, String> {
    let profile = temporary_dir("chrome")?;
    let args = vec![
        "--headless=new".to_owned(),
        "--disable-gpu".to_owned(),
        "--hide-scrollbars".to_owned(),
        "--no-first-run".to_owned(),
        "--no-default-browser-check".to_owned(),
        "--disable-extensions".to_owned(),
        "--force-device-scale-factor=1".to_owned(),
        format!("--window-size={},{}", viewport.width(), viewport.height()),
        format!("--user-data-dir={}", profile.display()),
        "--host-resolver-rules=MAP web-platform.test 127.0.0.1,MAP *.web-platform.test 127.0.0.1,MAP not-web-platform.test 127.0.0.1".to_owned(),
        "--virtual-time-budget=3000".to_owned(),
        "--dump-dom".to_owned(),
        url.to_owned(),
    ];
    let run = run_timed(binary, &args, timeout);
    let _ = fs::remove_dir_all(&profile);
    let run = run?;
    let ok = run.success && !run.timed_out && run.stdout.to_ascii_lowercase().contains("<html");
    let detail = describe(&run, ok);
    Ok(Sample {
        status: if ok { "ok" } else { "fail" }.to_owned(),
        wall_ms: run.wall_ms,
        peak_rss_bytes: run.peak_rss_bytes,
        metrics: None,
        wpt: chromium_wpt_verdict(&run.stdout),
        detail,
    })
}

/// Reads the WPT verdict of Chromium from the `testharness.js` result table.
///
/// A failing, timed-out or not-run test row makes the file fail. A file with
/// at least one passing row and no failing row passes. A page that rendered no
/// result rows is `unknown`.
fn chromium_wpt_verdict(dom: &str) -> String {
    let count = |needle: &str| dom.matches(needle).count();
    if count("class=\"overall-fail\"") > 0
        || count("class=\"overall-timeout\"") > 0
        || count("class=\"overall-notrun\"") > 0
    {
        return "fail".to_owned();
    }
    if count("class=\"overall-pass\"") > 0 {
        return "pass".to_owned();
    }
    "unknown".to_owned()
}

/// Aggregates the samples of one browser and file into one record.
fn aggregate(browser: Browser, entry: &Entry, samples: Vec<Sample>, wpt: String) -> Measurement {
    let runs = u32::try_from(samples.len()).unwrap_or(u32::MAX);
    if !samples.is_empty() && samples.iter().all(|sample| sample.status == "unavailable") {
        return unavailable(entry, browser, "the browser is unavailable");
    }
    let status = if samples.iter().any(|sample| sample.status != "ok") {
        "fail".to_owned()
    } else {
        "ok".to_owned()
    };
    let mut walls: Vec<u64> = samples.iter().map(|sample| sample.wall_ms).collect();
    let wall_ms = median(&mut walls).unwrap_or(0);
    let wall_min_ms = samples
        .iter()
        .map(|sample| sample.wall_ms)
        .min()
        .unwrap_or(0);
    let wall_max_ms = samples
        .iter()
        .map(|sample| sample.wall_ms)
        .max()
        .unwrap_or(0);
    let mut peaks: Vec<u64> = samples
        .iter()
        .filter_map(|sample| sample.peak_rss_bytes)
        .collect();
    let peak_rss_bytes = median(&mut peaks);
    let metrics = median_metrics(
        samples
            .iter()
            .filter_map(|sample| sample.metrics)
            .collect::<Vec<_>>()
            .as_slice(),
    );
    let detail = samples
        .iter()
        .find(|sample| !sample.detail.is_empty())
        .map(|sample| sample.detail.clone())
        .unwrap_or_default();
    Measurement {
        browser,
        entry: entry.clone(),
        status,
        wpt,
        runs,
        wall_ms,
        wall_min_ms,
        wall_max_ms,
        peak_rss_bytes,
        metrics,
        detail,
    }
}

/// Returns the lower median of a list of values, or `None` when it is empty.
fn median(values: &mut [u64]) -> Option<u64> {
    if values.is_empty() {
        return None;
    }
    values.sort_unstable();
    values.get((values.len() - 1) / 2).copied()
}

/// Returns the field-wise median of the Zip counters of several runs.
fn median_metrics(samples: &[Metrics]) -> Option<Metrics> {
    if samples.is_empty() {
        return None;
    }
    let field = |extract: fn(&Metrics) -> u64| -> u64 {
        let mut values: Vec<u64> = samples.iter().map(extract).collect();
        median(&mut values).unwrap_or(0)
    };
    Some(Metrics {
        navigation_us: field(|metrics| metrics.navigation_us),
        parse_us: field(|metrics| metrics.parse_us),
        style_layout_us: field(|metrics| metrics.style_layout_us),
        paint_us: field(|metrics| metrics.paint_us),
        decoded_images_bytes: field(|metrics| metrics.decoded_images_bytes),
        cached_resources_bytes: field(|metrics| metrics.cached_resources_bytes),
        rss_bytes: field(|metrics| metrics.rss_bytes),
    })
}

/// Returns the first non-empty line of a tool message, for the detail column.
fn describe(run: &Timed, ok: bool) -> String {
    if ok {
        return String::new();
    }
    if run.timed_out {
        return "the browser process timed out".to_owned();
    }
    first_line(&run.stderr)
}

/// Loads one page in Zip, renders it and returns the counters.
///
/// This is the body of the `--zip-worker` mode. It navigates to `url` through
/// the engine network, waits for the document lifecycle `complete` within
/// `timeout`, renders the viewport once, and reads [`PageMetrics`].
///
/// # Errors
///
/// Returns a message when the engine cannot start, the navigation fails or
/// times out, or the page renders no image.
pub fn zip_worker(url: &str, viewport: ViewportSize, timeout: Duration) -> Result<Metrics, String> {
    let mut engine = Engine::new(EngineConfig::default());
    let context = engine
        .create_context(ContextConfig::default())
        .map_err(|error| error.to_string())?;
    let page = engine
        .create_page(context, PageConfig { viewport })
        .map_err(|error| error.to_string())?;
    engine
        .navigate(page, url)
        .map_err(|error| error.to_string())?;
    let deadline = Instant::now() + timeout;
    loop {
        while let Some(event) = engine.next_event() {
            if let EngineEvent::NavigationFailed { message, .. } = event {
                return Err(message);
            }
        }
        let Some(current) = engine.page(page) else {
            return Err("the page closed during navigation".to_owned());
        };
        if let Some(error) = current.navigation_error() {
            return Err(error.to_owned());
        }
        if current.lifecycle() == DocumentLifecycle::Complete {
            break;
        }
        if Instant::now() >= deadline {
            return Err(format!(
                "navigation timed out after {} s",
                timeout.as_secs()
            ));
        }
        std::thread::sleep(Duration::from_millis(2));
    }
    if engine.page(page).and_then(Page::render).is_none() {
        return Err("the page rendered no image".to_owned());
    }
    let metrics = engine.page(page).map(Page::metrics).unwrap_or_default();
    Ok(Metrics {
        rss_bytes: current_rss_bytes().unwrap_or(0),
        ..from_page_metrics(metrics)
    })
}

/// Converts the engine counters to the benchmark counters.
fn from_page_metrics(metrics: PageMetrics) -> Metrics {
    Metrics {
        navigation_us: metrics.navigation_us,
        parse_us: metrics.parse_us,
        style_layout_us: metrics.style_layout_us,
        paint_us: metrics.paint_us,
        decoded_images_bytes: metrics.decoded_images_bytes,
        cached_resources_bytes: metrics.cached_resources_bytes,
        rss_bytes: 0,
    }
}

/// Returns the current resident set size of this process, in bytes.
fn current_rss_bytes() -> Option<u64> {
    let pid = std::process::id().to_string();
    let output = Command::new("ps")
        .args(["-o", "rss=", "-p", &pid])
        .output()
        .ok()?;
    let kilobytes: u64 = String::from_utf8_lossy(&output.stdout)
        .trim()
        .parse()
        .ok()?;
    Some(kilobytes.saturating_mul(1024))
}

/// One finished child run and what the operating system reported.
struct Timed {
    success: bool,
    stdout: String,
    stderr: String,
    wall_ms: u64,
    peak_rss_bytes: Option<u64>,
    timed_out: bool,
}

/// Runs one child process with a wall-clock limit and optional OS accounting.
fn run_timed(binary: &Path, args: &[String], timeout: Duration) -> Result<Timed, String> {
    let directory = temporary_dir("run")?;
    let stdout_path = directory.join("stdout");
    let stderr_path = directory.join("stderr");
    let stdout_file = File::create(&stdout_path)
        .map_err(|error| format!("cannot create the stdout file: {error}"))?;
    let stderr_file = File::create(&stderr_path)
        .map_err(|error| format!("cannot create the stderr file: {error}"))?;
    let time_tool = Path::new("/usr/bin/time");
    let mut command = if time_tool.is_file() {
        let mut command = Command::new(time_tool);
        command.arg(if cfg!(target_os = "macos") {
            "-l"
        } else {
            "-v"
        });
        command.arg(binary);
        command
    } else {
        Command::new(binary)
    };
    command
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::from(stdout_file))
        .stderr(Stdio::from(stderr_file));
    let started = Instant::now();
    let mut child = command
        .spawn()
        .map_err(|error| format!("cannot run {}: {error}", binary.display()))?;
    let mut timed_out = false;
    let mut success = false;
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                success = status.success();
                break;
            }
            Ok(None) => {
                if started.elapsed() >= timeout {
                    let _ = child.kill();
                    let _ = child.wait();
                    timed_out = true;
                    break;
                }
                std::thread::sleep(Duration::from_millis(10));
            }
            Err(error) => {
                let _ = fs::remove_dir_all(&directory);
                return Err(format!("cannot wait for {}: {error}", binary.display()));
            }
        }
    }
    let wall_ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX);
    let stdout = fs::read_to_string(&stdout_path).unwrap_or_default();
    let stderr = fs::read_to_string(&stderr_path).unwrap_or_default();
    let _ = fs::remove_dir_all(&directory);
    Ok(Timed {
        success,
        peak_rss_bytes: parse_peak_rss(&stderr),
        stderr,
        stdout,
        wall_ms,
        timed_out,
    })
}

/// Creates a temporary directory with a unique name for this process.
fn temporary_dir(tag: &str) -> Result<PathBuf, String> {
    let sequence = SEQUENCE.fetch_add(1, Ordering::Relaxed);
    let path =
        std::env::temp_dir().join(format!("zip-bench-{tag}-{}-{sequence}", std::process::id()));
    fs::create_dir_all(&path)
        .map_err(|error| format!("cannot create {}: {error}", path.display()))?;
    Ok(path)
}

/// Reads the peak resident set size that `/usr/bin/time` wrote to stderr.
fn parse_peak_rss(text: &str) -> Option<u64> {
    for line in text.lines() {
        let line = line.trim();
        if let Some(value) = line.strip_suffix("maximum resident set size")
            && let Ok(bytes) = value.trim().parse::<u64>()
        {
            return Some(bytes);
        }
        if let Some(value) = line.strip_prefix("Maximum resident set size (kbytes):")
            && let Ok(kilobytes) = value.trim().parse::<u64>()
        {
            return Some(kilobytes.saturating_mul(1024));
        }
    }
    None
}

/// Parses the `key=value` lines that a Zip worker prints.
fn parse_worker_output(stdout: &str) -> (bool, Metrics, String) {
    let mut ok = false;
    let mut metrics = Metrics::default();
    let mut detail = String::new();
    for line in stdout.lines() {
        let Some((key, value)) = line.trim().split_once('=') else {
            continue;
        };
        let number = || value.trim().parse::<u64>().unwrap_or(0);
        match key {
            "ok" => ok = value.trim() == "true",
            "error" => detail = value.trim().to_owned(),
            "navigation_us" => metrics.navigation_us = number(),
            "parse_us" => metrics.parse_us = number(),
            "style_layout_us" => metrics.style_layout_us = number(),
            "paint_us" => metrics.paint_us = number(),
            "decoded_images_bytes" => metrics.decoded_images_bytes = number(),
            "cached_resources_bytes" => metrics.cached_resources_bytes = number(),
            "rss_bytes" => metrics.rss_bytes = number(),
            _ => {}
        }
    }
    (ok, metrics, detail)
}

/// Prints the `key=value` lines of one Zip worker run to stdout.
pub fn print_worker_output(result: Result<Metrics, String>) {
    match result {
        Ok(metrics) => {
            println!("ok=true");
            println!("navigation_us={}", metrics.navigation_us);
            println!("parse_us={}", metrics.parse_us);
            println!("style_layout_us={}", metrics.style_layout_us);
            println!("paint_us={}", metrics.paint_us);
            println!("decoded_images_bytes={}", metrics.decoded_images_bytes);
            println!("cached_resources_bytes={}", metrics.cached_resources_bytes);
            println!("rss_bytes={}", metrics.rss_bytes);
        }
        Err(error) => {
            println!("ok=false");
            println!("error={}", error.replace('\n', " "));
        }
    }
}

/// Returns the first non-empty line of a tool message, shortened.
fn first_line(text: &str) -> String {
    text.lines()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .map(|line| line.chars().take(200).collect())
        .unwrap_or_default()
}
