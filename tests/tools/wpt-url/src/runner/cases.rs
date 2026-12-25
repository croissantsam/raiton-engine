//! Runs every kind of URL case file.

use super::checks::{check_case, check_setter_case, check_toascii_case};
use super::{Failure, RunError};
use crate::json::Json;
use std::path::Path;
use whatwg_url_parser::{Encoding, Url};

/// Runs the cases of `urltestdata.json`.
pub(super) fn run_url_cases(
    path: &Path,
    json: &Json,
) -> Result<(usize, usize, Vec<Failure>), RunError> {
    let entries = match json {
        Json::Array(entries) => entries,
        _ => {
            return Err(RunError::Format {
                path: path.to_path_buf(),
                message: "expected an array".to_owned(),
            });
        }
    };
    let mut cases = 0;
    let mut failed = 0;
    let mut failures = Vec::new();
    for (index, entry) in entries.iter().enumerate() {
        let Json::Object(_) = entry else {
            continue;
        };
        cases += 1;
        let input = entry
            .get("input")
            .and_then(Json::as_str)
            .unwrap_or_default()
            .to_owned();
        let base = match entry.get("base") {
            Some(Json::String(text)) => Some(text.clone()),
            _ => None,
        };
        if let Some(detail) = check_case(entry) {
            failed += 1;
            failures.push(Failure {
                path: "url/urltestdata.json".to_owned(),
                index,
                input,
                base,
                detail,
            });
        }
    }
    Ok((cases, failed, failures))
}

/// Runs the domain to ASCII cases of `toascii.json`.
pub(super) fn run_toascii_cases(
    path: &Path,
    json: &Json,
) -> Result<(usize, usize, Vec<Failure>), RunError> {
    let entries = match json {
        Json::Array(entries) => entries,
        _ => {
            return Err(RunError::Format {
                path: path.to_path_buf(),
                message: "expected an array".to_owned(),
            });
        }
    };
    let mut cases = 0;
    let mut failed = 0;
    let mut failures = Vec::new();
    for (index, entry) in entries.iter().enumerate() {
        let Json::Object(_) = entry else {
            continue;
        };
        cases += 1;
        let input = entry
            .get("input")
            .and_then(Json::as_str)
            .unwrap_or_default()
            .to_owned();
        if let Some(detail) = check_toascii_case(entry) {
            failed += 1;
            failures.push(Failure {
                path: "url/toascii.json".to_owned(),
                index,
                input,
                base: None,
                detail,
            });
        }
    }
    Ok((cases, failed, failures))
}

/// Runs the percent-encoding cases, which encode a query with the encoding
/// of the page that holds the URL. The fragment always uses UTF-8.
pub(super) fn run_percent_encoding_cases(
    path: &Path,
    json: &Json,
) -> Result<(usize, usize, Vec<Failure>), RunError> {
    let entries = match json {
        Json::Array(entries) => entries,
        _ => {
            return Err(RunError::Format {
                path: path.to_path_buf(),
                message: "expected an array".to_owned(),
            });
        }
    };
    let mut cases = 0;
    let mut failed = 0;
    let mut failures = Vec::new();
    for (index, entry) in entries.iter().enumerate() {
        let Json::Object(_) = entry else {
            continue;
        };
        let input = entry
            .get("input")
            .and_then(Json::as_str)
            .unwrap_or_default();
        let Some(Json::Object(outputs)) = entry.get("output") else {
            continue;
        };
        let utf8 = outputs
            .iter()
            .find(|(name, _)| name == "utf-8")
            .and_then(|(_, value)| value.as_str());
        for (name, value) in outputs {
            let Some(want) = value.as_str() else {
                continue;
            };
            let Some(encoding) = encoding_by_name(name) else {
                continue;
            };
            cases += 1;
            let reference = format!("?{input}#{input}");
            let detail = match Url::parse_with_base_and_encoding(
                Some("https://example.net/"),
                &reference,
                encoding,
            ) {
                Ok(url) => {
                    let query = url.query().unwrap_or_default();
                    let fragment = url.fragment().unwrap_or_default();
                    if query != want {
                        Some(format!("{name} query: expected `{want}` got `{query}`"))
                    } else if Some(fragment) != utf8 {
                        Some(format!(
                            "{name} fragment: expected `{}` got `{fragment}`",
                            utf8.unwrap_or_default()
                        ))
                    } else {
                        None
                    }
                }
                Err(error) => Some(format!("{name}: unexpected error: {error}")),
            };
            if let Some(detail) = detail {
                failed += 1;
                failures.push(Failure {
                    path: "url/percent-encoding.json".to_owned(),
                    index,
                    input: input.to_owned(),
                    base: Some("https://example.net/".to_owned()),
                    detail,
                });
            }
        }
    }
    Ok((cases, failed, failures))
}

/// Returns the encoding that a name in `percent-encoding.json` means.
fn encoding_by_name(name: &str) -> Option<&'static Encoding> {
    Some(match name {
        "big5" => encoding_rs::BIG5,
        "euc-kr" => encoding_rs::EUC_KR,
        "gb18030" => encoding_rs::GB18030,
        "iso-2022-jp" => encoding_rs::ISO_2022_JP,
        "iso-8859-2" => encoding_rs::ISO_8859_2,
        "shift_jis" => encoding_rs::SHIFT_JIS,
        "utf-8" => encoding_rs::UTF_8,
        "windows-1252" => encoding_rs::WINDOWS_1252,
        _ => return None,
    })
}

/// Runs the setter cases of `setters_tests.json`.
pub(super) fn run_setter_cases(
    path: &Path,
    json: &Json,
) -> Result<(usize, usize, Vec<Failure>), RunError> {
    let entries = match json {
        Json::Object(entries) => entries,
        _ => {
            return Err(RunError::Format {
                path: path.to_path_buf(),
                message: "expected an object".to_owned(),
            });
        }
    };
    let mut cases = 0;
    let mut failed = 0;
    let mut failures = Vec::new();
    for (setter, group) in entries {
        if setter == "comment" {
            continue;
        }
        for entry in group.as_array() {
            let Json::Object(_) = entry else {
                continue;
            };
            if let Some(detail) = check_setter_case(setter, entry) {
                failed += 1;
                failures.push(Failure {
                    path: "url/setters_tests.json".to_owned(),
                    index: cases,
                    input: entry
                        .get("new_value")
                        .and_then(Json::as_str)
                        .unwrap_or_default()
                        .to_owned(),
                    base: entry.get("href").and_then(Json::as_str).map(str::to_owned),
                    detail,
                });
            }
            cases += 1;
        }
    }
    Ok((cases, failed, failures))
}
