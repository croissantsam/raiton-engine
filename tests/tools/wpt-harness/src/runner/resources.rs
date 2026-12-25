//! Resolves subresources and frame and script sources of a page.

use super::*;
use crate::runner::frame_driver::error_document;
use crate::runner::frame_driver::with_frame_driver;
use crate::runner::support::combined_header;
use crate::runner::support::determine_nosniff;
use crate::runner::support::is_loopback_authority;

/// The absolute URL and path of a suite resource the runner loads.
pub(super) struct ResourceTarget {
    /// The absolute URL, with the query string.
    pub(super) url: String,
    /// The path on the suite server, without the query string.
    pub(super) path: String,
}

/// Resolves a suite URL or a path relative to the test file.
///
/// A path that leaves the suite, an empty path and a path with a backslash
/// give `None`. Only loopback origins are accepted.
pub(super) fn resolve_resource(origin: &str, base: &Path, url: &str) -> Option<ResourceTarget> {
    let origin_scheme = origin
        .split_once("://")
        .map(|(scheme, _)| scheme)
        .unwrap_or("");
    let origin_authority = origin
        .split_once("://")
        .map(|(_, rest)| rest.split('/').next().unwrap_or(""))
        .unwrap_or("");
    let origin_port = origin_authority
        .rsplit_once(':')
        .map(|(_, port)| port)
        .unwrap_or("");
    let (request_origin, rest) = if let Some((scheme, rest)) = url.split_once("://") {
        if scheme != "http" && scheme != "https" {
            return None;
        }
        let (authority, path) = rest.split_once('/')?;
        if !is_loopback_authority(authority) {
            return None;
        }
        let authority =
            if !authority.contains(':') && !origin_port.is_empty() && scheme == origin_scheme {
                format!("{authority}:{origin_port}")
            } else {
                authority.to_owned()
            };
        (format!("{scheme}://{authority}"), format!("/{path}"))
    } else {
        (origin.to_owned(), url.to_owned())
    };
    let (path, query) = match rest.split_once('?') {
        Some((path, query)) => (path, Some(query.split('#').next().unwrap_or(""))),
        None => (rest.split('#').next().unwrap_or(""), None),
    };
    if path.contains('\\') {
        return None;
    }
    let trailing_slash = path.ends_with('/');
    let mut segments: Vec<&str> = Vec::new();
    if !path.starts_with('/') {
        segments.extend(base.iter().filter_map(|segment| segment.to_str()));
    }
    for segment in path.trim_start_matches('/').split('/') {
        match segment {
            "" | "." => {}
            ".." => {
                segments.pop()?;
            }
            name => segments.push(name),
        }
    }
    if segments.is_empty() {
        return None;
    }
    // A directory URL keeps its trailing slash: a frame at `/path/` asks for
    // the directory, and its cookies have the `/path/` path.
    let mut path = format!("/{}", segments.join("/"));
    if trailing_slash {
        path.push('/');
    }
    let mut url = format!("{request_origin}{path}");
    if let Some(query) = query {
        url.push('?');
        url.push_str(query);
    }
    Some(ResourceTarget { url, path })
}

/// Loads the document of a frame over the suite server, or returns `None`.
///
/// A frame is a second document, so a browser sends a request for it. The old
/// path read the file from disk and handed its bytes to the frame as HTML: the
/// status line and the field lines became text, so `contentDocument` was never
/// `null`. A frame URL is either absolute on the suite server or relative to
/// the test file; a path that leaves the suite, a reply that is not `2xx`, a
/// malformed reply, and `X-Frame-Options: DENY` all give no document.
pub(super) fn frame_source(
    origin: &str,
    base: &Path,
    request: &FrameRequest,
    network: &SharedNetwork,
) -> Option<FrameSource> {
    let url = request.url.trim();
    // A `srcdoc` frame or an empty source is not a request: zip-js builds that
    // document from its own text.
    if url.is_empty() || url.starts_with("about:") || url.starts_with("data:") {
        return None;
    }
    if url.to_ascii_lowercase().starts_with("javascript:") {
        return None;
    }
    let target = resolve_resource(origin, base, url)?;
    let storage = (!request.storage_access.top_level_origin.is_empty()).then(|| {
        zip_net::StorageAccessContext {
            top_level_origin: request.storage_access.top_level_origin.clone(),
            document_origin: request.storage_access.document_origin.clone(),
            has_access: request.storage_access.has_access,
        }
    });
    let response = if request.method.eq_ignore_ascii_case("POST") {
        network.fetch_frame_submission(
            &target.url,
            request.referrer.as_deref(),
            &request.referrer_policy,
            request.content_type.as_deref(),
            &request.body,
        )?
    } else {
        network.fetch_frame_navigation_with_storage(
            &target.url,
            request.referrer.as_deref(),
            &request.referrer_policy,
            request.required_csp.as_deref(),
            &request.destination,
            request.user_activated,
            storage.as_ref(),
        )?
    };
    if std::env::var_os("ZIP_HARNESS_DEBUG").is_some() {
        eprintln!("frame {}: status {}", target.url, response.status);
    }
    let header = |name: &str| combined_header(&response.headers, name);
    if !(200..300).contains(&response.status) {
        // A browser shows an error document for a 4xx or 5xx reply: the frame
        // navigates, fires `load`, and its location keeps the address it asked
        // for. A reply the client rejects still gives no document.
        if (400..600).contains(&response.status) {
            return Some(FrameSource {
                text: error_document(),
                content_type: None,
                referrer_policy: None,
                refresh: None,
                content_security_policy: Vec::new(),
                content_security_policy_report_only: Vec::new(),
                x_frame_options: Vec::new(),
                allow_csp_from: None,
                reporting_endpoints: None,
                report_to: None,
                permissions_policy: None,
                url: target.url.clone(),
                url_list: vec![target.url],
            });
        }
        return None;
    }
    // The driver is a script in the document of a frame. A script, a style
    // sheet or any other resource is served byte for byte: a marker added to a
    // `.js` file makes it start with `<script>`, so the frame runs nothing at
    // all, and its own copy of `testdriver.js` never installs the driver.
    let content_type = header("content-type").and_then(|value| zip_net::extract_mime_type(&value));
    let html = String::from_utf8_lossy(&response.body).into_owned();
    let document = match content_type.as_deref() {
        Some(field) => field
            .split(';')
            .next()
            .unwrap_or("")
            .trim()
            .eq_ignore_ascii_case("text/html"),
        None => {
            let name = target.path.rsplit('/').next().unwrap_or("");
            let trimmed = html.trim_start().to_ascii_lowercase();
            trimmed.starts_with("<!doctype html")
                || trimmed.starts_with("<html")
                || trimmed.starts_with("<head")
                || trimmed.starts_with("<body")
                || !name.contains('.')
                || name.ends_with(".html")
                || name.ends_with(".htm")
        }
    };
    // The driver is for the cookie cases, whose frames load `testdriver.js` or
    // the cookie helper. Adding it to every frame leaves its script text in the
    // `textContent` of the frame body, which a case that reads the body sees.
    let needs_driver = [
        "testdriver",
        "test_driver",
        "setTestContextUsingRootWindow",
        "cookie-test.js",
    ]
    .iter()
    .any(|needle| html.contains(needle));
    let text = if document && needs_driver {
        with_frame_driver(&html, &target.path)
    } else {
        html
    };
    let content_security_policy = response
        .headers
        .iter()
        .filter(|(name, _)| name.eq_ignore_ascii_case("content-security-policy"))
        .map(|(_, value)| value.clone())
        .collect();
    let content_security_policy_report_only = response
        .headers
        .iter()
        .filter(|(name, _)| name.eq_ignore_ascii_case("content-security-policy-report-only"))
        .map(|(_, value)| value.clone())
        .collect();
    let x_frame_options = response
        .headers
        .iter()
        .filter(|(name, _)| name.eq_ignore_ascii_case("x-frame-options"))
        .map(|(_, value)| value.clone())
        .collect();
    Some(FrameSource {
        text,
        content_type,
        referrer_policy: header("referrer-policy"),
        refresh: header("refresh"),
        content_security_policy,
        content_security_policy_report_only,
        x_frame_options,
        allow_csp_from: header("allow-csp-from"),
        reporting_endpoints: header("reporting-endpoints"),
        report_to: header("report-to"),
        permissions_policy: header("permissions-policy"),
        url: response.url,
        url_list: response.url_list,
    })
}

/// Loads an external script with its response type, or returns `None`.
///
/// The script gets the bytes of an `ok` reply and the fields that decide
/// whether a MIME type blocks it. A reply that is not `2xx` gives no script.
pub(super) fn script_source(
    origin: &str,
    base: &Path,
    request: &ScriptRequest,
    network: &SharedNetwork,
) -> Option<ScriptSource> {
    let url = request.url.trim();
    if url.is_empty() || url.starts_with("about:") || url.starts_with("data:") {
        return None;
    }
    let target = resolve_resource(origin, base, url)?;
    let storage = (!request.storage_access.top_level_origin.is_empty()).then(|| {
        zip_net::StorageAccessContext {
            top_level_origin: request.storage_access.top_level_origin.clone(),
            document_origin: request.storage_access.document_origin.clone(),
            has_access: request.storage_access.has_access,
        }
    });
    let response = network.fetch_script_referring(
        &target.url,
        request.client.as_deref(),
        request.referrer.as_deref(),
        &request.referrer_policy,
        &request.credentials,
        &request.destination,
        &request.mode,
        storage.as_ref(),
    )?;
    if std::env::var_os("ZIP_HARNESS_DEBUG").is_some() {
        eprintln!("script {}: status {}", target.url, response.status);
    }
    if !(200..300).contains(&response.status) {
        return None;
    }
    let header = |name: &str| combined_header(&response.headers, name);
    let allow_origin = header("access-control-allow-origin");
    let csp = header("content-security-policy");
    Some(ScriptSource {
        text: zip_engine::decode_script_body(&response.body, request.charset.as_deref()),
        content_type: header("content-type").and_then(|value| zip_net::extract_mime_type(&value)),
        referrer_policy: header("referrer-policy"),
        nosniff: determine_nosniff(&response.headers),
        url: response.url,
        url_list: response.url_list,
        allow_origin,
        csp,
        service_worker_allowed: header("service-worker-allowed"),
    })
}
