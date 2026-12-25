//! HTTPS upgrades of a main-frame `http:` navigation.
//!
//! The Fetch standard upgrades a main-frame `http:` navigation to `https:`
//! and falls back to the original URL when the secure request fails before a
//! response arrives. The rule keeps the port as written: a non-default port
//! stays, and a default HTTP port becomes the default HTTPS port, as the HSTS
//! rewrite already does.

use super::*;

/// Rewrites one main-frame `http:` navigation to `https:`.
///
/// Returns the URL before the rewrite when the request was upgraded, so the
/// caller can fall back to it on a transport failure. A request that is not a
/// main-frame navigation, or that is already `https:`, returns `None`.
pub(super) fn upgrade_navigation(request: &mut HttpRequest) -> Option<Url> {
    if request.url().scheme() != "http" || !is_main_frame_navigation(request) {
        return None;
    }
    let original = request.url().clone();
    let mut url = original.clone();
    url.set_protocol("https");
    if url.scheme() != "https" {
        return None;
    }
    request.set_url(url);
    request.redirect_metadata();
    Some(original)
}

/// Reports whether a request is a main-frame navigation.
///
/// The engine marks a top-level navigation with destination `document`. A
/// popup runs as a hidden frame but requests destination `document` too. The
/// method must be `GET` or `HEAD`; a form submission is left as written.
fn is_main_frame_navigation(request: &HttpRequest) -> bool {
    if !matches!(
        request.method().to_ascii_uppercase().as_str(),
        "GET" | "HEAD"
    ) {
        return false;
    }
    let Some(metadata) = request.fetch_metadata() else {
        return false;
    };
    let destination = if request.destination().is_empty() {
        metadata.destination.as_str()
    } else {
        request.destination()
    };
    destination.eq_ignore_ascii_case("document") && (metadata.navigate || metadata.origin.is_none())
}

/// Reports whether an error means the upgraded request failed before a
/// response arrived, so the navigation falls back to the original `http:` URL.
///
/// An HTTP error response is a response, not a failure: it never falls back.
pub(super) fn is_transport_failure(error: &HttpError) -> bool {
    matches!(error, HttpError::Tls(_) | HttpError::Io(_))
}
