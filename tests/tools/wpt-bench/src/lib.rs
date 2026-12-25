//! WPT benchmark harness for Zip and Chromium.
//!
//! One pinned WPT checkout is served by one local WPT harness server. Every
//! browser loads the same manifest files from that server. For every file the
//! harness records the wall time and the peak resident memory of the browser
//! process, and Zip also reports the timing and memory counters of
//! [`zip_engine::PageMetrics`].
//!
//! The manifest is versioned next to this crate in `wpt-manifest.txt`. It
//! lists WPT test files that Zip passes at the pinned revision, grouped by
//! workload class and area. The benchmark measures the cost of loading and
//! rendering those files; the WPT verdict of Zip comes from `zip-wpt-harness`.

#![forbid(unsafe_code)]

pub mod manifest;
pub mod measure;

pub use manifest::{Entry, Manifest, ManifestError, parse_manifest, read_manifest};
pub use measure::{
    Browser, BrowserPaths, Measurement, Metrics, detect_browser, measure_manifest,
    print_worker_output, zip_worker,
};
