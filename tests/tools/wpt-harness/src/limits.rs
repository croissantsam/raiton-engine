//! Short wall-clock limit for files that wait on a capability the harness lacks.
//!
//! A test file that waits for a worker, a popup, a second origin, the top
//! layer or layout never settles, so it runs to the file limit on every run
//! and holds the run. The listed paths live in `short-limits.txt`, one
//! suite-relative path per line, grouped by the missing capability. A listed
//! file is stopped after [`SHORT_LIMIT_SECS`] instead of the run limit. Remove
//! an entry when the capability arrives.

use std::collections::HashSet;
use std::sync::LazyLock;

/// Seconds a listed file may run before the harness stops it.
const SHORT_LIMIT_SECS: u64 = 5;

/// The suite-relative paths that never settle yet.
static PATHS: LazyLock<HashSet<&'static str>> = LazyLock::new(|| {
    include_str!("short-limits.txt")
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty() && !line.starts_with('#'))
        .collect()
});

/// Returns the short limit of `path` when it is a known never-settling file.
pub(crate) fn short_limit(path: &str) -> Option<u64> {
    PATHS.contains(path).then_some(SHORT_LIMIT_SECS)
}
