//! Command-line parsing of the reftest runner.

use std::path::{Path, PathBuf};

use zip_wpt_reftest::{Chrome, DEFAULT_SCOPE};

use super::{Invocation, Options};

pub(super) const HELP: &str = "\
Zip WPT reftest runner

Usage:
  zip-wpt-reftest [OPTIONS]

Options:
  --suite DIR          WPT checkout (default: tests/wpt)
  --filter PATH        Scope under the suite root, a directory or one file
                       (default: css)
  --cases FILE         Run the cases listed in FILE, one path per line
                       relative to the suite root (the smoke gate)
  --out FILE           Write the results file to FILE (default: stdout)
  --revision PIN       Suite pin for the results file (default: git HEAD)
  --chromium PATH      Render the reference page with Chromium; `auto` finds
                       the browser on this machine
  --references DIR     Directory of the cached screenshots
                       (default: target/reftest-references)
  --refresh            Take the screenshots again instead of using the cache
  --verify-passes      Replay every passing case with Chromium, then list the
                       passes it confirms and the ones it disproves
  --jobs N             Workers that render the cases in parallel, one Chromium
                       profile each (default: one per core)
  --fail-causes        Print the failures by directory and first difference,
                       as a table on stderr
  --summary            Print one line per directory, with its counts
  --details            Print one line per case to stderr
  -h, --help           Print this help
  -V, --version        Print the version

The runner reads each HTML file under the scope, keeps the files that carry a
<link rel=\"match\"> or <link rel=\"mismatch\"> reference, and writes one result
per case file. Exit code 0 means the run finished; the comparison with the
expectations decides pass or fail.

A case is a skip when the comparison means nothing: a page has a module script
or a script that does not finish, needs a resource the harness cannot read,
holds an element the engine cannot paint, or holds text, or both pages paint
one color. Two blank images are equal, so they never count as a pass.

  cargo run -p zip-conformance -- compare \\
    --expectations tests/zip-expectations/wpt.reftest.expectations --results FILE
";

pub(super) fn parse(args: &[String]) -> Result<Invocation, String> {
    let mut suite = PathBuf::from("tests/wpt");
    let mut filter = DEFAULT_SCOPE.to_owned();
    let mut cases = None;
    let mut out = None;
    let mut revision = None;
    let mut chromium = None;
    let mut references = PathBuf::from("target/reftest-references");
    let mut refresh = false;
    let mut verify_passes = false;
    let mut jobs = std::thread::available_parallelism().map_or(4, |count| count.get());
    let mut fail_causes = false;
    let mut summary = false;
    let mut details = false;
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
                filter = value(args, index, "--filter")?.to_owned();
                index += 2;
            }
            "--cases" => {
                cases = Some(PathBuf::from(value(args, index, "--cases")?));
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
            "--chromium" => {
                chromium = Some(value(args, index, "--chromium")?.to_owned());
                index += 2;
            }
            "--references" => {
                references = PathBuf::from(value(args, index, "--references")?);
                index += 2;
            }
            "--refresh" => {
                refresh = true;
                index += 1;
            }
            "--verify-passes" => {
                verify_passes = true;
                index += 1;
            }
            "--jobs" => {
                let value = value(args, index, "--jobs")?;
                jobs = value
                    .parse::<usize>()
                    .map_err(|_| format!("--jobs needs a number, got {value}"))?;
                if jobs == 0 {
                    return Err("--jobs needs at least one worker".to_owned());
                }
                index += 2;
            }
            "--fail-causes" => {
                fail_causes = true;
                index += 1;
            }
            "--summary" => {
                summary = true;
                index += 1;
            }
            "--details" => {
                details = true;
                index += 1;
            }
            argument => return Err(format!("unexpected argument: {argument}")),
        }
    }

    Ok(Invocation::Run(Box::new(Options {
        suite,
        filter,
        cases,
        out,
        revision,
        chromium,
        references,
        refresh,
        verify_passes,
        jobs,
        fail_causes,
        summary,
        details,
    })))
}

fn value<'args>(args: &'args [String], index: usize, option: &str) -> Result<&'args str, String> {
    args.get(index + 1)
        .map(String::as_str)
        .ok_or_else(|| format!("{option} requires a value"))
}

/// Reads a case list, one suite-relative path per line; `#` starts a comment.
pub(super) fn read_cases(path: &Path) -> Result<Vec<String>, String> {
    let text = std::fs::read_to_string(path)
        .map_err(|error| format!("cannot read {}: {error}", path.display()))?;
    Ok(text
        .lines()
        .map(|line| line.split('#').next().unwrap_or("").trim())
        .filter(|line| !line.is_empty())
        .map(str::to_owned)
        .collect())
}

/// Builds the Chromium reference from the command line, when one is given.
pub(super) fn build_chrome(
    path: &Option<String>,
    references: &Path,
    refresh: bool,
) -> Result<Option<Chrome>, String> {
    match path {
        Some(path) if path == "auto" => {
            let binary = Chrome::detect().ok_or("no Chromium binary found on this machine")?;
            eprintln!("chromium reference: {}", binary.display());
            Ok(Some(Chrome::new(binary, references, refresh)))
        }
        Some(path) => Ok(Some(Chrome::new(PathBuf::from(path), references, refresh))),
        None => Ok(None),
    }
}
