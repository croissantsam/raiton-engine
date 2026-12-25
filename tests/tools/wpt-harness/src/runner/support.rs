//! Header, no-sniff, loopback and time-limit helpers.

use super::*;
use std::cell::Cell;

/// Returns every value of one header, joined as the Fetch standard joins a
/// header list: with a comma and a space, in wire order.
pub(super) fn combined_header(headers: &[(String, String)], name: &str) -> Option<String> {
    let values: Vec<&str> = headers
        .iter()
        .filter(|(field, _)| field.eq_ignore_ascii_case(name))
        .map(|(_, value)| value.as_str())
        .collect();
    (!values.is_empty()).then(|| values.join(", "))
}

/// Reports whether a response asks for `nosniff`, as "determine nosniff"
/// does: only the first item of the comma-separated value counts.
pub(super) fn determine_nosniff(headers: &[(String, String)]) -> bool {
    combined_header(headers, "x-content-type-options").is_some_and(|value| {
        value
            .split(',')
            .next()
            .unwrap_or("")
            .trim_matches(['\t', '\n', '\r', ' '])
            .eq_ignore_ascii_case("nosniff")
    })
}

/// Reports whether `authority` names this machine, with or without a port.
pub(super) fn is_loopback_authority(authority: &str) -> bool {
    let host = authority.split(':').next().unwrap_or("");
    matches!(
        host,
        "127.0.0.1" | "localhost" | "web-platform.test" | "not-web-platform.test"
    ) || host.ends_with(".web-platform.test")
        || host.ends_with(".not-web-platform.test")
}

/// The longest time one test file may run before the harness stops it.
///
/// A slow script file can take about three minutes alone and longer while
/// other builds share the machine, so the limit leaves room above that.
/// Default limit for one file, in seconds.
pub(super) const DEFAULT_FILE_TIME_LIMIT: u64 = 300;

thread_local! {
    /// Wall-clock limit for the file this worker thread runs, in seconds. The
    /// worker sets it before it starts one file, so each file can have its own
    /// limit while the workers run side by side.
    static FILE_TIME_LIMIT_SECS: Cell<u64> = const { Cell::new(DEFAULT_FILE_TIME_LIMIT) };
}

/// Sets the wall-clock limit for the file the current worker thread runs.
pub(super) fn set_file_time_limit(seconds: u64) {
    FILE_TIME_LIMIT_SECS.with(|limit| limit.set(seconds));
}

/// Returns the wall-clock limit for the current file.
pub(super) fn file_time_limit() -> Duration {
    Duration::from_secs(FILE_TIME_LIMIT_SECS.with(Cell::get))
}

/// Reads the image files that the `img` elements of a document name.
///
/// The canvas tests draw images from the page into a canvas at once, with no
/// wait for a load event. A browser has the bytes before the document is
/// complete, so the runner fetches them from the suite server and hands them
/// to the realm before `load` runs. A `data:` source and an absolute URL are
/// not files of the server and are left out.
pub(super) fn preload_images(
    server: &Server,
    path: &str,
    sources: &[String],
) -> Vec<(String, Option<Vec<u8>>)> {
    let mut images = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for source in sources {
        if !seen.insert(source) {
            continue;
        }
        if source.trim_start().starts_with("data:") {
            continue;
        }
        let Some(resolved) = crate::scripts::resolve(path, source) else {
            continue;
        };
        images.push((source.clone(), server.get(&resolved).ok()));
    }
    images
}
