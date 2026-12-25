//! Mixed content and secure context rules.
//!
//! A secure context may not request a blockable resource over an insecure
//! scheme. Optionally blockable resources (images, audio and video) are
//! upgraded to HTTPS instead, or to WSS for WebSockets. These rules are shared
//! by every request path of the engine.

use crate::Url;

/// What a mixed-content check decides for one request.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum MixedContentAction {
    /// The request goes out unchanged.
    Allow,
    /// The request goes out with a secure scheme (`https:` or `wss:`).
    Upgrade,
    /// The request must not be sent.
    Block,
}

/// Reports whether a URL is potentially trustworthy for a secure context.
///
/// `https:` and `wss:` are trustworthy, and so are loopback hosts over `http:`
/// and `ws:`. The caller resolves inherited origins (`about:blank`, `data:`,
/// same-origin `blob:`) before it asks.
#[must_use]
pub fn is_potentially_trustworthy_url(text: &str) -> bool {
    let Ok(url) = Url::parse(text) else {
        return false;
    };
    match url.scheme() {
        "https" | "wss" => true,
        "http" | "ws" => matches!(
            url.host(),
            Some("localhost" | "127.0.0.1" | "[::1]" | "localhost.")
        ),
        _ => false,
    }
}

/// Reports whether a request destination is optionally blockable.
///
/// Optionally blockable requests are upgraded when they are mixed content; all
/// other destinations are blocked.
#[must_use]
pub fn is_optionally_blockable(destination: &str) -> bool {
    matches!(
        destination.to_ascii_lowercase().as_str(),
        "image" | "img" | "img-tag" | "audio" | "audio-tag" | "video" | "video-tag" | "track"
    )
}

/// Decides one mixed-content request.
///
/// `source_secure` is the secure-context bit of the environment that starts the
/// request, `target` its URL, `destination` its destination name, and
/// `upgrade_all` whether `upgrade-insecure-requests` applies. A request from a
/// secure context to an insecure target is upgraded when it is optionally
/// blockable or `upgrade_all` is true, and blocked otherwise. `ws:` is upgraded
/// to `wss:` only when `upgrade_all` is true.
#[must_use]
pub fn mixed_content_action(
    source_secure: bool,
    target: &str,
    destination: &str,
    upgrade_all: bool,
) -> MixedContentAction {
    if !source_secure {
        return MixedContentAction::Allow;
    }
    let Ok(url) = Url::parse(target) else {
        return MixedContentAction::Allow;
    };
    match url.scheme() {
        "http" => {
            if upgrade_all || is_optionally_blockable(destination) {
                MixedContentAction::Upgrade
            } else {
                MixedContentAction::Block
            }
        }
        "ws" => {
            if upgrade_all {
                MixedContentAction::Upgrade
            } else {
                MixedContentAction::Block
            }
        }
        _ => MixedContentAction::Allow,
    }
}
