//! Fetching frame documents through the page client.

use super::HttpNetwork;
use zip_js::Response;
use zip_net::{
    CredentialsRequestMode, FetchMetadata, HttpRequest, RedirectPolicy, RequestMode,
    StorageAccessContext, Url,
};

impl HttpNetwork {
    /// Fetches one frame document with the client of the page.
    ///
    /// A frame navigation is a request of the page, so the jar of the page
    /// reads the cookies it sends and keeps the ones the reply sets. The chain
    /// of redirects is followed, as a browser does for a frame. `None` means
    /// the URL does not parse or the request failed.
    #[must_use]
    pub fn fetch_frame(&self, url: &str) -> Option<Response> {
        self.fetch_frame_referring(url, None, "")
    }

    /// Fetches one frame document with a referrer and its policy.
    ///
    /// `referrer` is the URL of the document that started the navigation and
    /// `referrer_policy` its policy; the client writes the `Referer` field of
    /// every hop from them, as for a page request.
    #[must_use]
    pub fn fetch_frame_referring(
        &self,
        url: &str,
        referrer: Option<&str>,
        referrer_policy: &str,
    ) -> Option<Response> {
        self.fetch_frame_inner(url, referrer, referrer_policy, None, None, None)
    }

    /// Fetches one script with a referrer, its policy and a credentials mode.
    #[must_use]
    #[allow(clippy::too_many_arguments)]
    pub fn fetch_script_referring(
        &self,
        url: &str,
        client: Option<&str>,
        referrer: Option<&str>,
        referrer_policy: &str,
        credentials: &str,
        destination: &str,
        mode: &str,
        storage: Option<&StorageAccessContext>,
    ) -> Option<Response> {
        let url = Url::parse(url).ok()?;
        let mut request = HttpRequest::get(url.as_str()).ok()?;
        request = request.with_mode(match mode {
            "cors" => RequestMode::Cors,
            "same-origin" => RequestMode::SameOrigin,
            _ => RequestMode::NoCors,
        });
        request = request.with_credentials(match credentials {
            "omit" => CredentialsRequestMode::Omit,
            "include" => CredentialsRequestMode::Include,
            _ => CredentialsRequestMode::SameOrigin,
        });
        let page = page_origin(client);
        let destination = if destination.is_empty() {
            "script"
        } else {
            destination
        };
        let metadata = FetchMetadata::for_request(page.clone(), url.as_str(), destination, false);
        request = request.with_fetch_metadata(metadata);
        if let Some(storage) = storage {
            request = request.with_storage_access(storage.clone());
        }
        if self.global_privacy_control() {
            request = request.with_header("Sec-GPC", "1");
        }
        let fetched = self
            .client
            .send_referring_from(
                request,
                RedirectPolicy::Follow,
                page.as_deref(),
                referrer,
                referrer_policy,
            )
            .ok()?;
        Some(Response {
            status: fetched.response.status,
            status_text: fetched.response.status_text,
            headers: fetched.response.headers,
            body: fetched.response.body,
            url: fetched.url.as_str().to_owned(),
            redirected: fetched.redirected,
            url_list: fetched.url_list,
        })
    }

    /// Fetches one frame document with an optional `Sec-Required-CSP` field.
    ///
    /// The request is a navigation: it carries `Sec-Fetch-Mode: navigate` and
    /// `Sec-Fetch-Dest: document`, and `Sec-Fetch-Site: none` when no document
    /// started it.
    #[must_use]
    pub fn fetch_frame_required_csp(
        &self,
        url: &str,
        referrer: Option<&str>,
        referrer_policy: &str,
        required_csp: Option<&str>,
    ) -> Option<Response> {
        self.fetch_frame_navigation(
            url,
            referrer,
            referrer_policy,
            required_csp,
            "document",
            false,
        )
    }

    /// Fetches one navigable frame resource for an element named by
    /// `destination`, such as `iframe`, `frame`, `object` or `embed`.
    ///
    /// `user_activated` is true when a user gesture started the navigation,
    /// which adds `Sec-Fetch-User: ?1`.
    #[must_use]
    pub fn fetch_frame_navigation(
        &self,
        url: &str,
        referrer: Option<&str>,
        referrer_policy: &str,
        required_csp: Option<&str>,
        destination: &str,
        user_activated: bool,
    ) -> Option<Response> {
        let mut metadata =
            FetchMetadata::for_request(page_origin(referrer), url, destination, true);
        metadata.user = user_activated;
        self.fetch_frame_inner(
            url,
            referrer,
            referrer_policy,
            required_csp,
            Some(metadata),
            None,
        )
    }

    /// Fetches one navigable frame resource with the storage access context of
    /// the document that started the navigation.
    #[must_use]
    #[allow(clippy::too_many_arguments)]
    pub fn fetch_frame_navigation_with_storage(
        &self,
        url: &str,
        referrer: Option<&str>,
        referrer_policy: &str,
        required_csp: Option<&str>,
        destination: &str,
        user_activated: bool,
        storage: Option<&StorageAccessContext>,
    ) -> Option<Response> {
        let mut metadata =
            FetchMetadata::for_request(page_origin(referrer), url, destination, true);
        metadata.user = user_activated;
        self.fetch_frame_inner(
            url,
            referrer,
            referrer_policy,
            required_csp,
            Some(metadata),
            storage,
        )
    }

    /// Sends one frame document request with optional metadata.
    fn fetch_frame_inner(
        &self,
        url: &str,
        referrer: Option<&str>,
        referrer_policy: &str,
        required_csp: Option<&str>,
        metadata: Option<FetchMetadata>,
        storage: Option<&StorageAccessContext>,
    ) -> Option<Response> {
        let url = Url::parse(url).ok()?;
        let mut request = HttpRequest::get(url.as_str()).ok()?;
        if let Some(csp) = required_csp
            && !csp.is_empty()
        {
            request = request.with_header("Sec-Required-CSP", csp);
        }
        if let Some(metadata) = metadata {
            request = request.with_fetch_metadata(metadata);
        }
        if let Some(storage) = storage {
            request = request.with_storage_access(storage.clone());
        }
        if self.global_privacy_control() {
            request = request.with_header("Sec-GPC", "1");
        }
        let fetched = self
            .client
            .send_referring_from(
                request,
                RedirectPolicy::Follow,
                None,
                referrer,
                referrer_policy,
            )
            .ok()?;
        Some(Response {
            status: fetched.response.status,
            status_text: fetched.response.status_text,
            headers: fetched.response.headers,
            body: fetched.response.body,
            url: fetched.url.as_str().to_owned(),
            redirected: fetched.redirected,
            url_list: fetched.url_list,
        })
    }

    /// Fetches one frame document with a `POST` body and content type.
    ///
    /// The body is sent to the URL after redirect rules run. `referrer` and
    /// `referrer_policy` affect the `Referer` field as for a `GET` frame.
    #[must_use]
    pub fn fetch_frame_submission(
        &self,
        url: &str,
        referrer: Option<&str>,
        referrer_policy: &str,
        content_type: Option<&str>,
        body: &[u8],
    ) -> Option<Response> {
        let url = Url::parse(url).ok()?;
        let mut request = HttpRequest::post(url.as_str(), body.to_vec()).ok()?;
        if let Some(content_type) = content_type {
            request = request.with_header("Content-Type", content_type);
        }
        let metadata =
            FetchMetadata::for_request(page_origin(referrer), url.as_str(), "document", true);
        request = request.with_fetch_metadata(metadata);
        if self.global_privacy_control() {
            request = request.with_header("Sec-GPC", "1");
        }
        let fetched = self
            .client
            .send_referring_from(
                request,
                RedirectPolicy::Follow,
                None,
                referrer,
                referrer_policy,
            )
            .ok()?;
        Some(Response {
            status: fetched.response.status,
            status_text: fetched.response.status_text,
            headers: fetched.response.headers,
            body: fetched.response.body,
            url: fetched.url.as_str().to_owned(),
            redirected: fetched.redirected,
            url_list: fetched.url_list,
        })
    }
}

/// Returns the serialized origin of the document at `referrer`.
///
/// No referrer gives `None`, and an opaque origin such as `data:` gives
/// `null`, as the site check expects.
fn page_origin(referrer: Option<&str>) -> Option<String> {
    let page = referrer?;
    if page == "null" {
        return Some("null".to_owned());
    }
    let url = Url::parse(page).ok()?;
    url.origin()
        .or_else(|| (url.scheme() == "data").then(|| "null".to_owned()))
}
