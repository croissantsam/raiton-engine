//! Native runner for the WPT html5lib HTML parser cases.
//!
//! The WPT checkout holds the html5lib tree construction corpus in
//! `html/syntax/parsing/resources/*.dat`. WPT itself drives those files through
//! a browser and a JavaScript harness; Zip has no JavaScript yet, so this crate
//! reads the same files, parses the input with `html5lib-parser` and compares the tree
//! with the expected dump from the file.
//!
//! The file format is the one described in
//! `html/syntax/parsing/resources/README.md`, and the dump rules are the ones in
//! `html/syntax/parsing/resources/test.js`. WPT is never modified.
//!
//! Results are written in the `zip-conformance` results format at one record
//! per `.dat` file, which is the granularity WPT uses for its own variants.
//!
//! This crate has no `unsafe` and is not part of the engine.

#![forbid(unsafe_code)]

mod dat;
mod runner;
mod script;
mod serialize;

pub use dat::{Case, Scripting, parse_dat};
pub use runner::{
    CASE_DIRECTORY, CaseFailure, Difference, FileOutcome, RunError, RunSummary, run_suite,
};
pub use script::PageScripts;
pub use serialize::serialize_document;
