//! The in-page frame driver and its helper markup.

/// Adds the driver commands of the harness to a frame document.
///
/// A cookie case calls `test_driver.delete_all_cookies()` from inside a frame.
/// The page realm gets those commands from `harness.js`, but a frame runs its
/// own realm, and `testdriver-vendor.js` is empty in the pinned checkout, so
/// every command of `testdriver.js` throws there. The script runs at the end
/// of the frame document, after the driver script of the page itself.
pub(super) fn with_frame_driver(html: &str, path: &str) -> String {
    let script = FRAME_DRIVER.replace("__ZIP_FRAME_PATH__", path);
    let tag = format!("<script>{script}</script>");
    for anchor in ["</body>", "</html>"] {
        if let Some(at) = last_ignore_case(html, anchor) {
            let mut out = String::with_capacity(html.len() + tag.len());
            out.push_str(&html[..at]);
            out.push_str(&tag);
            out.push_str(&html[at..]);
            return out;
        }
    }
    let mut out = html.to_owned();
    out.push_str(&tag);
    out
}

/// Builds the document a browser shows for a 4xx reply to a frame.
///
/// The frame still navigates and fires `load`, and its location is the address
/// it asked for; only a 5xx or a reply the client rejects gives no document.
pub(super) fn error_document() -> String {
    String::from(
        "<!doctype html><meta charset=utf-8><title>404 Not Found</title>\
         <body><p>The server cannot find this document.</p></body>",
    )
}

/// Returns the byte offset of the last `needle` in `haystack`, ignoring case.
pub(super) fn last_ignore_case(haystack: &str, needle: &str) -> Option<usize> {
    haystack
        .to_ascii_lowercase()
        .rfind(&needle.to_ascii_lowercase())
}

/// Fills the driver of a frame realm with the cookie commands the suite needs.
///
/// `__ZIP_FRAME_PATH__` becomes the path of the frame document, so a cookie
/// set with `path=/cookies` is cleared from the paths above it too.
pub(super) const FRAME_DRIVER: &str = include_str!("frame_driver.js");
