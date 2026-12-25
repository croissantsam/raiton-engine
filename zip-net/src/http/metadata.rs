//! The `Sec-Fetch-*` request metadata fields.
//!
//! A browser tells each server how a request was started: the site of the
//! document that made it, the mode of the request, what the response is for
//! and whether the user started it. The Fetch Metadata standard names the
//! fields `Sec-Fetch-Site`, `Sec-Fetch-Mode`, `Sec-Fetch-Dest` and
//! `Sec-Fetch-User`.

use super::cors_check::same_site_hosts;
use super::{CredentialsRequestMode, RequestMode};
use whatwg_url_parser::Url;

/// The `Sec-Fetch-*` fields that one request carries.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct FetchMetadata {
    /// The serialized origin of the document that made the request, or `null`
    /// for an opaque origin. `None` is a request with no client, such as a
    /// top-level navigation.
    pub origin: Option<String>,
    /// The value of `Sec-Fetch-Site`: `none`, `same-origin`, `same-site` or
    /// `cross-site`.
    pub site: String,
    /// The value of `Sec-Fetch-Dest`, such as `empty`, `image` or `script`.
    /// An empty string sends `empty`.
    pub destination: String,
    /// Whether the request is a user navigation, which adds
    /// `Sec-Fetch-User: ?1`.
    pub user: bool,
    /// Whether the request is a navigation, which sends
    /// `Sec-Fetch-Mode: navigate`.
    pub navigate: bool,
}

impl FetchMetadata {
    /// Builds the metadata of a request to `target` from `origin`.
    ///
    /// `None` as `origin` names a request with no client, such as a top-level
    /// navigation, and gives the site `none`.
    #[must_use]
    pub fn for_request(
        origin: Option<String>,
        target: &str,
        destination: &str,
        navigate: bool,
    ) -> Self {
        let site = fetch_site(origin.as_deref(), target);
        Self {
            origin,
            site: site.to_owned(),
            destination: destination.to_owned(),
            user: false,
            navigate,
        }
    }

    /// Updates the site after a redirect to `target`.
    ///
    /// The Fetch Metadata standard reads the site over every URL of the
    /// chain: a URL outside the origin lowers `same-origin` to `same-site` or
    /// `cross-site`, a URL outside the site lowers it to `cross-site`, and no
    /// hop ever raises it again. A site of `none` stays `none`.
    pub(super) fn redirect_to(&mut self, target: &Url) {
        if self.site.is_empty() || self.site == "none" || self.site == "cross-site" {
            return;
        }
        let Some(origin) = self.origin.as_deref() else {
            return;
        };
        match fetch_site(Some(origin), target.as_str()) {
            "same-origin" => {}
            "same-site" => {
                if self.site == "same-origin" {
                    self.site = "same-site".to_owned();
                }
            }
            _ => self.site = "cross-site".to_owned(),
        }
    }

    /// Returns the `Sec-Fetch-Dest` value.
    fn destination(&self) -> &str {
        if self.destination.is_empty() {
            "empty"
        } else {
            &self.destination
        }
    }

    /// Writes the `Sec-Fetch-*` field lines of one request.
    pub(super) fn write(
        &self,
        head: &mut Vec<u8>,
        mode: RequestMode,
        credentials: CredentialsRequestMode,
    ) {
        let mode = if self.navigate {
            "navigate"
        } else {
            match mode {
                RequestMode::SameOrigin => "same-origin",
                RequestMode::Cors => "cors",
                RequestMode::NoCors => "no-cors",
            }
        };
        let site = if self.site.is_empty() {
            "none"
        } else {
            &self.site
        };
        head.extend_from_slice(b"Sec-Fetch-Site: ");
        head.extend_from_slice(site.as_bytes());
        head.extend_from_slice(b"\r\n");
        head.extend_from_slice(b"Sec-Fetch-Mode: ");
        head.extend_from_slice(mode.as_bytes());
        head.extend_from_slice(b"\r\n");
        head.extend_from_slice(b"Sec-Fetch-Dest: ");
        head.extend_from_slice(self.destination().as_bytes());
        head.extend_from_slice(b"\r\n");
        // A cross-site request that carries credentials can have no storage
        // access without a grant, so it says so on every hop.
        if site == "cross-site" && credentials != CredentialsRequestMode::Omit {
            head.extend_from_slice(b"Sec-Fetch-Storage-Access: none\r\n");
        }
        if self.user {
            head.extend_from_slice(b"Sec-Fetch-User: ?1\r\n");
        }
    }
}

/// Returns the `Sec-Fetch-Site` value of a request to `target` from `origin`.
///
/// `None` names a request with no client, such as a top-level navigation, and
/// gives `none`. An opaque origin gives `cross-site`. A request to another
/// host of the same registrable domain and scheme is `same-site`. There is no
/// public suffix list here, as in the `Cross-Origin-Resource-Policy` check.
fn fetch_site(origin: Option<&str>, target: &str) -> &'static str {
    let Some(origin) = origin else {
        return "none";
    };
    if origin == "null" {
        return "cross-site";
    }
    let Ok(page) = Url::parse(origin) else {
        return "cross-site";
    };
    let Ok(url) = Url::parse(target) else {
        return "cross-site";
    };
    if page.origin().is_some() && page.origin() == url.origin() {
        return "same-origin";
    }
    let (Some(left), Some(right)) = (page.host(), url.host()) else {
        return "cross-site";
    };
    if page.scheme() == url.scheme() && same_site_hosts(left, right) {
        "same-site"
    } else {
        "cross-site"
    }
}
