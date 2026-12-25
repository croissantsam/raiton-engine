//! Native runner for the WPT `conformance-checkers/` documents.
//!
//! The files are markup documents for conformance checkers, not browser tests.
//! The runner discovers the checkable files of the pinned checkout, classifies
//! each one by its path (`novalid`, `haswarn`, `hasinfo`, otherwise valid),
//! checks it with the `markup-validator` brick and compares the first
//! diagnostic with the expected message in `messages.json`.
//!
//! One record is written per file in the `zip-conformance` results format. A
//! file whose rule family the brick does not implement yet is a skip. No
//! server, no script realm and no engine code is used.
//!
//! This crate has no `unsafe` and is not part of the engine.

#![forbid(unsafe_code)]

mod json;
mod runner;

pub use json::{Json, JsonError, parse as parse_json};
pub use runner::{AREA_DIRECTORY, ENABLED_FAMILIES, FileOutcome, RunError, RunSummary, run_suite};
