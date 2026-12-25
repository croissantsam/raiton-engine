//! The mixed-content check of a redirect hop.
//!
//! A request from a secure context that redirects to an insecure URL is mixed
//! content. A blockable destination fails before the next hop leaves, so the
//! insecure server never sees the request. An optionally blockable destination
//! keeps its URL for now: the page rewrites it when it starts the request.

use super::*;

/// Refuses a redirect that turns a secure-context request into mixed content.
///
/// `page_origin` is the origin of the document that started the request. A
/// request with no client, a source that is not a secure context, and a target
/// that is potentially trustworthy pass unchanged.
///
/// # Errors
///
/// Returns [`HttpError::MixedContent`] when a blockable destination would
/// reach an insecure URL from a secure context.
pub(super) fn check_mixed_redirect(
    request: &HttpRequest,
    next: &HttpRequest,
    page_origin: Option<&str>,
) -> Result<(), HttpError> {
    let Some(origin) = page_origin else {
        return Ok(());
    };
    if !crate::is_potentially_trustworthy_url(origin) {
        return Ok(());
    }
    let target = next.url().as_str();
    if crate::is_potentially_trustworthy_url(target) {
        return Ok(());
    }
    let destination = request
        .fetch_metadata()
        .map_or("", |metadata| metadata.destination.as_str());
    // The upgrade-insecure-requests policy is applied by the page before the
    // request starts, so a redirect is only checked for a block here.
    match crate::mixed_content_action(true, target, destination, false) {
        crate::MixedContentAction::Block => Err(HttpError::MixedContent),
        crate::MixedContentAction::Allow | crate::MixedContentAction::Upgrade => Ok(()),
    }
}
