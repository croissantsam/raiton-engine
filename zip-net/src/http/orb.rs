//! Opaque response blocking (ORB) for a cross-origin `no-cors` response.
//!
//! A script, an image or a `fetch()` may read a cross-origin response without
//! CORS. ORB refuses the response unless its MIME type is one that such a
//! request legitimately reads: JavaScript, CSS, SVG, or an unknown type that
//! does not look like HTML, XML or JSON. The rules follow the Fetch standard
//! and the WPT `fetch/corb/` and `fetch/orb/` cases.

use super::*;

/// What ORB does with one response head.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Decision {
    /// The response may reach the page.
    Allow,
    /// The response is a network error.
    Block,
    /// A script response with a protected type needs a check of its body.
    SniffScript,
}

/// Decides the ORB outcome of a response before its head goes out.
pub(super) fn decide(
    request: &HttpRequest,
    response: &HttpResponse,
    page_origin: Option<&str>,
) -> Decision {
    if request.mode() != RequestMode::NoCors {
        return Decision::Allow;
    }
    let Some(page_origin) = page_origin else {
        return Decision::Allow;
    };
    if request.url().origin().as_deref() == Some(page_origin) {
        return Decision::Allow;
    }
    let Some(essence) = essence(response) else {
        return Decision::Allow;
    };
    if safelisted(&essence) {
        return Decision::Allow;
    }
    if never_sniffed(&essence) {
        return Decision::Block;
    }
    let nosniff = response
        .combined_header("x-content-type-options")
        .is_some_and(|value| {
            value
                .split(',')
                .any(|token| token.trim().eq_ignore_ascii_case("nosniff"))
        });
    if protected(&essence) {
        if request.destination().eq_ignore_ascii_case("script") && !nosniff {
            return Decision::SniffScript;
        }
        return Decision::Block;
    }
    if nosniff && essence == "text/plain" && !request.destination().eq_ignore_ascii_case("script") {
        return Decision::Block;
    }
    Decision::Allow
}

/// Applies ORB to a response that is already fully read.
pub(super) fn check(
    request: &HttpRequest,
    response: &HttpResponse,
    page_origin: Option<&str>,
) -> Result<(), HttpError> {
    match decide(request, response, page_origin) {
        Decision::Allow => Ok(()),
        Decision::Block => Err(HttpError::OpaqueBlocked),
        Decision::SniffScript => {
            if script_body_allowed(&response.body) {
                Ok(())
            } else {
                Err(HttpError::OpaqueBlocked)
            }
        }
    }
}

/// Reports whether a script body may pass after its type needed a sniff.
///
/// A body that starts like a comment or a statement is JavaScript enough. A
/// body that starts with markup or a JSON container is not.
pub(super) fn script_body_allowed(body: &[u8]) -> bool {
    let mut prefix = &body[..body.len().min(1024)];
    if let Some(rest) = prefix.strip_prefix(&[0xef, 0xbb, 0xbf]) {
        prefix = rest;
    }
    while let Some((first, rest)) = prefix.split_first() {
        if first.is_ascii_whitespace() {
            prefix = rest;
        } else {
            break;
        }
    }
    if prefix.starts_with(b"<!--") {
        return true;
    }
    !matches!(prefix.first(), Some(b'<') | Some(b'{') | Some(b'['))
}

/// Returns the lowercase essence of the response `Content-Type`, if valid.
fn essence(response: &HttpResponse) -> Option<String> {
    let value = response.combined_header("content-type")?;
    let serialized = crate::mime::extract_mime_type(&value)?;
    Some(
        serialized
            .split(';')
            .next()
            .unwrap_or(&serialized)
            .trim()
            .to_ascii_lowercase(),
    )
}

/// Reports whether the essence is an opaque-safelisted MIME type.
fn safelisted(essence: &str) -> bool {
    matches!(
        essence,
        "text/css"
            | "image/svg+xml"
            | "application/ecmascript"
            | "application/javascript"
            | "application/x-ecmascript"
            | "application/x-javascript"
            | "text/ecmascript"
            | "text/javascript"
            | "text/javascript1.0"
            | "text/javascript1.1"
            | "text/javascript1.2"
            | "text/javascript1.3"
            | "text/javascript1.4"
            | "text/javascript1.5"
            | "text/jscript"
            | "text/livescript"
            | "text/x-ecmascript"
            | "text/x-javascript"
    )
}

/// Reports whether the essence is an opaque-blocklisted-never-sniffed type.
fn never_sniffed(essence: &str) -> bool {
    matches!(
        essence,
        "application/dash+xml"
            | "application/gzip"
            | "application/msexcel"
            | "application/mspowerpoint"
            | "application/msword"
            | "application/msword-template"
            | "application/pdf"
            | "application/vnd.apple.mpegurl"
            | "application/vnd.ces-quickpoint"
            | "application/vnd.ces-quicksheet"
            | "application/vnd.ces-quickword"
            | "application/vnd.ms-excel"
            | "application/vnd.ms-excel.sheet.macroenabled.12"
            | "application/vnd.ms-powerpoint"
            | "application/vnd.ms-powerpoint.presentation.macroenabled.12"
            | "application/vnd.ms-word"
            | "application/vnd.ms-word.document.12"
            | "application/vnd.ms-word.document.macroenabled.12"
            | "application/vnd.msword"
            | "application/vnd.openxmlformats-officedocument.presentationml.presentation"
            | "application/vnd.openxmlformats-officedocument.presentationml.template"
            | "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            | "application/vnd.openxmlformats-officedocument.spreadsheetml.template"
            | "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            | "application/vnd.openxmlformats-officedocument.wordprocessingml.template"
            | "application/vnd.presentation-openxml"
            | "application/vnd.presentation-openxmlm"
            | "application/vnd.spreadsheet-openxml"
            | "application/vnd.wordprocessing-openxml"
            | "application/x-gzip"
            | "application/x-protobuf"
            | "application/x-protobuffer"
            | "application/zip"
            | "audio/mpegurl"
            | "multipart/byteranges"
            | "multipart/signed"
            | "text/event-stream"
            | "text/csv"
            | "text/vtt"
    )
}

/// Reports whether the essence is an HTML, JSON or XML MIME type.
fn protected(essence: &str) -> bool {
    if matches!(
        essence,
        "text/html" | "text/json" | "application/json" | "text/xml" | "application/xml"
    ) {
        return true;
    }
    let Some((_, subtype)) = essence.split_once('/') else {
        return false;
    };
    subtype.ends_with("+json") || subtype.ends_with("+xml")
}
