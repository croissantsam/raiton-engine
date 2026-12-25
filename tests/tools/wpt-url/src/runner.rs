//! Suite runner over the WPT url JSON files.
//!
//! One record is written per JSON file, because a file passes only when every
//! case in it passes.

use crate::json::{Json, parse as parse_json};
use std::path::Path;
use zip_conformance::ObservedStatus;

mod cases;
mod checks;
mod types;

use cases::{run_percent_encoding_cases, run_setter_cases, run_toascii_cases, run_url_cases};
pub use types::{Failure, FileOutcome, RunError, RunSummary};

/// Directory that holds the url cases inside the WPT checkout.
pub const DATA_DIRECTORY: &str = "url/resources";

/// Runs every url case file of a WPT checkout.
///
/// `revision` is written to the results file.
pub fn run_suite(suite: &Path, revision: &str) -> Result<RunSummary, RunError> {
    let directory = suite.join(DATA_DIRECTORY);
    let mut outcomes = Vec::new();
    let mut cases = 0;
    let mut failing_cases = 0;
    let mut failures = Vec::new();

    let url_tests = directory.join("urltestdata.json");
    let text = read(&url_tests)?;
    let json = parse_file(&url_tests, &text)?;
    let (total, failed, case_failures) = run_url_cases(&url_tests, &json)?;
    let status = if failed > 0 {
        ObservedStatus::Fail
    } else {
        ObservedStatus::Pass
    };
    outcomes.push(FileOutcome {
        path: "url/urltestdata.json".to_owned(),
        status,
        cases: total,
        failed,
        detail: None,
    });
    cases += total;
    failing_cases += failed;
    failures.extend(case_failures);

    let toascii = directory.join("toascii.json");
    let text = read(&toascii)?;
    let json = parse_file(&toascii, &text)?;
    let (total, failed, case_failures) = run_toascii_cases(&toascii, &json)?;
    let status = if failed > 0 {
        ObservedStatus::Fail
    } else {
        ObservedStatus::Pass
    };
    outcomes.push(FileOutcome {
        path: "url/toascii.json".to_owned(),
        status,
        cases: total,
        failed,
        detail: None,
    });
    cases += total;
    failing_cases += failed;
    failures.extend(case_failures);

    let setters = directory.join("setters_tests.json");
    let text = read(&setters)?;
    let json = parse_file(&setters, &text)?;
    let (total, failed, case_failures) = run_setter_cases(&setters, &json)?;
    let status = if failed > 0 {
        ObservedStatus::Fail
    } else {
        ObservedStatus::Pass
    };
    outcomes.push(FileOutcome {
        path: "url/setters_tests.json".to_owned(),
        status,
        cases: total,
        failed,
        detail: None,
    });
    cases += total;
    failing_cases += failed;
    failures.extend(case_failures);

    let percent = directory.join("percent-encoding.json");
    let text = read(&percent)?;
    let json = parse_file(&percent, &text)?;
    let (total, failed, case_failures) = run_percent_encoding_cases(&percent, &json)?;
    let status = if failed > 0 {
        ObservedStatus::Fail
    } else {
        ObservedStatus::Pass
    };
    outcomes.push(FileOutcome {
        path: "url/percent-encoding.json".to_owned(),
        status,
        cases: total,
        failed,
        detail: None,
    });
    cases += total;
    failing_cases += failed;
    failures.extend(case_failures);

    Ok(RunSummary {
        revision: revision.to_owned(),
        outcomes,
        cases,
        failing_cases,
        // Every case file runs, so no case is skipped.
        skipped_cases: 0,
        failures,
    })
}

fn read(path: &Path) -> Result<String, RunError> {
    std::fs::read_to_string(path).map_err(|error| RunError::Io {
        path: path.to_path_buf(),
        message: error.to_string(),
    })
}

fn parse_file(path: &Path, text: &str) -> Result<Json, RunError> {
    parse_json(text).map_err(|error| RunError::Format {
        path: path.to_path_buf(),
        message: error.to_string(),
    })
}
