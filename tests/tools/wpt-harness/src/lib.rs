//! Browser harness for the WPT `testharness.js` cases.
//!
//! The harness serves a pinned WPT directory over loopback HTTP and HTTPS,
//! loads each document test over the server of its scheme, runs
//! `testharness.js` and the test scripts through
//! [`zip_engine::Page::run_script`], and records one outcome per test file in
//! the `zip-conformance` results format.

#![forbid(unsafe_code)]

mod discover;
mod http;
mod limits;
pub mod runner;
mod scripts;

pub use http::HarnessServer;
pub use runner::{
    DiagnosticOutcome, FileOutcome, RunError, RunOptions, RunSummary, Shard, list_scopes,
    run_diagnostic_page, run_suite, run_suite_matching, run_suite_with,
};
