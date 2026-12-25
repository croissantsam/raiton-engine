//! Native runner for the WPT `url/` cases.
//!
//! The WPT checkout holds the URL cases as JSON under `url/resources`. WPT
//! itself drives them through a browser and `testharness.js`; this crate reads
//! the same files, parses each case with the `whatwg-url-parser` brick and compares
//! the normalized components.
//!
//! One record is written per JSON file, in the `zip-conformance` results
//! format. A file passes only when every case in it passes.
//!
//! This crate has no `unsafe` and is not part of the engine.

#![forbid(unsafe_code)]

mod json;
mod runner;

pub use json::{Json, JsonError, parse as parse_json};
pub use runner::{DATA_DIRECTORY, Failure, FileOutcome, RunError, RunSummary, run_suite};
