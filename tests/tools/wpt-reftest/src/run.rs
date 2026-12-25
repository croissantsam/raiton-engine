//! Runs a list of discovered reftest files and builds one case per file.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};

use html5lib_parser::{ParseOptions, parse_into};

use super::chromium::Chrome;
use super::compare::compare_case;
use super::links::reftest_link;
use super::paths::{is_svg_path, relative_path, resolve};
use super::resources::{inline_stylesheets, xhtml_self_closing};
use super::tree::Probe;
use crate::{Case, NO_REFERENCE, Outcome, RunError, RunSummary};

/// Runs one list of discovered files, in parallel when `jobs` is above one.
pub(super) fn run_files(
    suite: &Path,
    revision: &str,
    files: Vec<PathBuf>,
    chrome: Option<&Chrome>,
    jobs: usize,
) -> Result<RunSummary, RunError> {
    let workers = jobs.max(1).min(files.len().max(1));
    let mut cases = Vec::new();
    if workers <= 1 {
        for file in &files {
            if let Some(case) = run_file(suite, file, chrome)? {
                cases.push(case);
            }
        }
    } else {
        // One shared queue of files, so a slow case does not hold up a share.
        // Each worker keeps the cases it finishes with the index of its file,
        // and the merge puts them back in the serial order.
        let next = AtomicUsize::new(0);
        let mut ordered: Vec<Option<Case>> = Vec::new();
        ordered.resize_with(files.len(), || None);
        std::thread::scope(|scope| -> Result<(), RunError> {
            let mut handles = Vec::new();
            for index in 0..workers {
                let worker = chrome.map(|chrome| chrome.worker(index));
                let files = &files;
                let next = &next;
                handles.push(
                    scope.spawn(move || -> Result<Vec<(usize, Case)>, RunError> {
                        let mut share = Vec::new();
                        loop {
                            let at = next.fetch_add(1, Ordering::Relaxed);
                            let Some(file) = files.get(at) else {
                                break;
                            };
                            if let Some(case) = run_file(suite, file, worker.as_ref())? {
                                share.push((at, case));
                            }
                        }
                        Ok(share)
                    }),
                );
            }
            for handle in handles {
                let share = handle.join().map_err(|_| RunError::WorkerPanicked)?;
                for (at, case) in share? {
                    ordered[at] = Some(case);
                }
            }
            Ok(())
        })?;
        cases.extend(ordered.into_iter().flatten());
    }

    Ok(RunSummary {
        revision: revision.to_owned(),
        cases,
    })
}

/// Runs one discovered file, or returns `None` when it is not a reftest.
fn run_file(suite: &Path, file: &Path, chrome: Option<&Chrome>) -> Result<Option<Case>, RunError> {
    let Some(path) = relative_path(suite, file) else {
        return Ok(None);
    };
    let bytes = fs::read(file).map_err(|source| RunError::ReadFile {
        path: file.to_path_buf(),
        source,
    })?;
    let text = String::from_utf8_lossy(&bytes);
    let text = xhtml_self_closing(&path, &text);
    let is_svg = is_svg_path(&path);
    let probe = if is_svg {
        Probe::from_xml(text.as_ref()).unwrap_or_default()
    } else {
        parse_into(Probe::new(), text.as_ref(), ParseOptions::default())
    };
    let Some(link) = reftest_link(&probe) else {
        return Ok(None);
    };
    let Some(reference) =
        resolve(&path, &link.href).filter(|reference| suite.join(reference).is_file())
    else {
        return Ok(Some(Case {
            path,
            reference: None,
            outcome: Outcome::Skip(NO_REFERENCE.to_owned()),
        }));
    };
    // A local stylesheet becomes a `style` element, so a page whose only
    // resource is one of those reaches the comparison. A page without one
    // keeps the probe the parser already built.
    let rewritten = inline_stylesheets(suite, &path, text.as_ref(), is_svg);
    let (test, test_probe) = if rewritten.as_str() == text.as_ref() {
        (text.into_owned(), probe)
    } else {
        let probe = if is_svg {
            Probe::from_xml(&rewritten).unwrap_or_default()
        } else {
            parse_into(Probe::new(), &rewritten, ParseOptions::default())
        };
        (rewritten, probe)
    };
    let outcome = compare_case(suite, &path, &reference, &test, &test_probe, &link, chrome);
    Ok(Some(Case {
        path,
        reference: Some(reference),
        outcome,
    }))
}
