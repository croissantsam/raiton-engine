//! Network document loading and subresources off the calling thread.
//!
//! A navigation to an `http:` or `https:` URL hands one [`fetch_document`]
//! call to a worker thread. The worker fetches the document, inlines the
//! linked stylesheets it finds, prefetches the images of the resulting
//! document into [`ResourceCache`], and returns a parsed document. The engine
//! applies the result when the host polls events.

use crate::error::EngineError;
use crate::ids::{NavigationId, PageId};
use crate::net::SharedNetwork;
use crate::url::content_type_charset;
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use zip_dom::Document;
use zip_js::{
    CredentialsMode, FrameLoader, FrameRequest, FrameSource, Network, RedirectMode, Request,
    RequestCache, RequestMode, Response, ScriptLoader, ScriptRequest, ScriptSource,
};
use zip_net::{Url, decode_html_with_charset};

/// The document one network navigation loaded.
pub(crate) struct LoadedDocument {
    pub(crate) url: Arc<str>,
    pub(crate) document: Document,
    /// Wall time of the document parse, in microseconds.
    pub(crate) parse_us: u64,
}

/// The result of one network navigation that a worker thread finished.
pub(crate) struct FinishedFetch {
    pub(crate) page: PageId,
    pub(crate) navigation: NavigationId,
    pub(crate) url: Arc<str>,
    pub(crate) result: Result<LoadedDocument, EngineError>,
}

/// A cache of network resource bytes shared by pages and navigation workers.
///
/// The loader closure of a page reads and fills the cache, and a navigation
/// worker prefetches the document images into it before the first render.
#[derive(Clone)]
pub(crate) struct ResourceCache {
    inner: Arc<ResourceCacheInner>,
}

struct ResourceCacheInner {
    network: SharedNetwork,
    entries: Mutex<HashMap<String, Option<Vec<u8>>>>,
}

impl ResourceCache {
    /// Creates a cache over `network`.
    pub(crate) fn new(network: SharedNetwork) -> Self {
        Self {
            inner: Arc::new(ResourceCacheInner {
                network,
                entries: Mutex::new(HashMap::new()),
            }),
        }
    }

    /// Returns the resource loader closure of a page.
    #[allow(clippy::type_complexity)]
    pub(crate) fn loader(&self) -> Box<dyn Fn(&str) -> Option<Vec<u8>> + Send + Sync + 'static> {
        let cache = self.clone();
        Box::new(move |url: &str| cache.load(url))
    }

    /// Returns the bytes of one resource URL, from the cache or the network.
    fn load(&self, url: &str) -> Option<Vec<u8>> {
        if let Ok(entries) = self.inner.entries.lock()
            && let Some(hit) = entries.get(url)
        {
            return hit.clone();
        }
        let bytes = fetch_resource(&self.inner.network, url);
        if let Ok(mut entries) = self.inner.entries.lock()
            && entries.len() < 256
        {
            entries.insert(url.to_owned(), bytes.clone());
        }
        bytes
    }

    /// Fetches one `http:` or `https:` resource through the shared network.
    fn fetch_page_resource(&self, url: &str) -> Option<Vec<u8>> {
        fetch_resource(&self.inner.network, url)
    }

    /// Replaces every `<link rel="stylesheet">` with a `<style>` element that
    /// holds the text of the fetched sheet.
    fn inline_stylesheets(&self, document: &mut Document, base_url: &str) {
        let mut links = Vec::new();
        let mut stack = vec![document.root()];
        while let Some(node) = stack.pop() {
            if let Some(element) = document
                .node(node)
                .and_then(|node| node.data().as_element())
            {
                if element.name().eq_ignore_ascii_case("link") {
                    let rel = attribute_value(element, "rel").unwrap_or_default();
                    let is_stylesheet = rel
                        .split_whitespace()
                        .any(|token| token.eq_ignore_ascii_case("stylesheet"));
                    if is_stylesheet
                        && let Some(href) = attribute_value(element, "href")
                        && !href.trim().is_empty()
                    {
                        links.push((node, href.to_owned()));
                    }
                }
            }
            if let Some(current) = document.node(node) {
                stack.extend(current.children().iter().copied());
            }
        }
        for (link, href) in links {
            let Some(url) = resolve_url(base_url, href.trim()) else {
                continue;
            };
            let Some(bytes) = self.fetch_page_resource(&url) else {
                continue;
            };
            let css = String::from_utf8_lossy(&bytes).into_owned();
            let parent = document.node(link).and_then(|node| node.parent());
            let style = document.create_element("style");
            let text = document.create_text(&css);
            let _ = document.append_child(style, text);
            if let Some(parent) = parent {
                let _ = document.replace_child(parent, style, link);
            } else {
                let _ = document.append_child(document.root(), style);
            }
        }
    }

    /// Fetches the images that the document names into the cache.
    fn prefetch_images(&self, document: &Document, base_url: &str) {
        let mut urls = Vec::new();
        let mut stack = vec![document.root()];
        while let Some(node) = stack.pop() {
            let Some(current) = document.node(node) else {
                continue;
            };
            if let Some(element) = current.data().as_element() {
                if element.name().eq_ignore_ascii_case("img")
                    && let Some(src) = attribute_value(element, "src")
                    && !src.trim().is_empty()
                {
                    urls.push(src.trim().to_owned());
                }
                if let Some(style) = attribute_value(element, "style") {
                    urls.extend(css_urls(style));
                }
                if element.name().eq_ignore_ascii_case("style") {
                    let mut text = String::new();
                    for child in current.children() {
                        if let Some(data) =
                            document.node(*child).and_then(|node| node.data().as_text())
                        {
                            text.push_str(data);
                        }
                    }
                    urls.extend(css_urls(&text));
                }
            }
            stack.extend(current.children().iter().copied());
        }
        for raw in urls {
            if let Some(url) = resolve_url(base_url, &raw)
                && is_http(&url)
            {
                let _ = self.load(&url);
            }
        }
    }
}

/// Fetches one document and its subresources through `resources`.
pub(crate) fn fetch_document(
    resources: &ResourceCache,
    url: &str,
) -> Result<LoadedDocument, EngineError> {
    let network = &resources.inner.network;
    let response = send_get(network, url)?;
    let charset = content_type_charset(&response.headers);
    let decoded = decode_html_with_charset(&response.body, charset).map_err(|_| {
        EngineError::NetworkError {
            url: url.to_owned(),
            message: "cannot decode the document".to_owned(),
        }
    })?;
    let final_url = if response.url.is_empty() {
        url.to_owned()
    } else {
        response.url
    };
    let parse_started = std::time::Instant::now();
    let mut document = zip_dom::parse_document(&decoded.text);
    let parse_us = crate::page::elapsed_us(parse_started.elapsed());
    resources.inline_stylesheets(&mut document, &final_url);
    resources.prefetch_images(&document, &final_url);
    Ok(LoadedDocument {
        url: Arc::from(final_url),
        document,
        parse_us,
    })
}

/// Sends one `GET` through `network` and returns the response.
fn send_get(network: &SharedNetwork, url: &str) -> Result<Response, EngineError> {
    let request = Request {
        method: "GET".to_owned(),
        url: url.to_owned(),
        headers: Vec::new(),
        body: Vec::new(),
        redirect: RedirectMode::Follow,
        referrer: String::new(),
        page_url: String::new(),
        referrer_policy: String::new(),
        cache: RequestCache::Default,
        credentials: CredentialsMode::SameOrigin,
        mode: RequestMode::NoCors,
        destination: "document".to_owned(),
        site_hint: String::new(),
        force_preflight: false,
        stream_progress: false,
        storage_access: zip_js::StorageAccess::default(),
    };
    network
        .send_blocking(request)
        .map_err(|error| EngineError::NetworkError {
            url: url.to_owned(),
            message: error.to_string(),
        })
}

/// Fetches one resource URL through `network`, when it is `http:` or `https:`.
fn fetch_resource(network: &SharedNetwork, url: &str) -> Option<Vec<u8>> {
    if !is_http(url) {
        return None;
    }
    network.fetch_frame(url).map(|response| response.body)
}

/// Reports whether `url` uses the `http` or `https` scheme.
fn is_http(url: &str) -> bool {
    Url::parse(url)
        .ok()
        .is_some_and(|url| matches!(url.scheme(), "http" | "https"))
}

/// Resolves `raw` against `base`.
fn resolve_url(base: &str, raw: &str) -> Option<String> {
    if raw.starts_with("data:") || raw.starts_with('#') {
        return None;
    }
    Url::parse_with_base(Some(base), raw)
        .ok()
        .map(|url| url.as_str().to_owned())
}

/// Returns one attribute value of an element, ignoring ASCII case.
fn attribute_value<'a>(element: &'a zip_dom::Element, name: &str) -> Option<&'a str> {
    element
        .attributes()
        .iter()
        .find(|attribute| attribute.name().eq_ignore_ascii_case(name))
        .map(|attribute| attribute.value())
}

/// Returns every URL written in CSS `url()` functions, in source order.
fn css_urls(css: &str) -> Vec<String> {
    let lower = css.to_ascii_lowercase();
    let mut urls = Vec::new();
    let mut start = 0;
    while let Some(offset) = lower.get(start..).and_then(|rest| rest.find("url(")) {
        let open = start + offset + 4;
        let Some(rest) = css.get(open..) else {
            break;
        };
        let trimmed = rest.trim_start();
        let consumed = rest.len() - trimmed.len();
        let (url, length) = match trimmed.chars().next() {
            Some(quote @ ('\'' | '"')) => {
                let inner = &trimmed[1..];
                match inner.find(quote) {
                    Some(close) => (&inner[..close], 1 + close + 1),
                    None => (inner, 1 + inner.len()),
                }
            }
            _ => match trimmed.find(')') {
                Some(close) => (&trimmed[..close], close),
                None => (trimmed, trimmed.len()),
            },
        };
        let url = url.trim();
        if !url.is_empty() {
            urls.push(url.to_owned());
        }
        start = open + consumed + length + 1;
        if start >= css.len() {
            break;
        }
    }
    urls
}

/// Returns the first value of one response field.
fn header(response: &Response, name: &str) -> Option<String> {
    response
        .headers
        .iter()
        .find(|(field, _)| field.eq_ignore_ascii_case(name))
        .map(|(_, value)| value.clone())
}

/// Returns every value of one response field, in wire order.
fn headers(response: &Response, name: &str) -> Vec<String> {
    response
        .headers
        .iter()
        .filter(|(field, _)| field.eq_ignore_ascii_case(name))
        .map(|(_, value)| value.clone())
        .collect()
}

/// Returns the frame loader of a page backed by `network`.
pub(crate) fn frame_loader(network: SharedNetwork) -> FrameLoader {
    Box::new(move |request: &FrameRequest| {
        let response = if request.method.eq_ignore_ascii_case("POST") {
            network.fetch_frame_submission(
                &request.url,
                request.referrer.as_deref(),
                &request.referrer_policy,
                request.content_type.as_deref(),
                &request.body,
            )?
        } else {
            network.fetch_frame_navigation(
                &request.url,
                request.referrer.as_deref(),
                &request.referrer_policy,
                request.required_csp.as_deref(),
                &request.destination,
                request.user_activated,
            )?
        };
        let content_type = header(&response, "content-type");
        let charset = content_type.as_deref().and_then(charset_parameter);
        let text = decode_html_with_charset(&response.body, charset)
            .map(|decoded| decoded.text)
            .unwrap_or_else(|_| String::from_utf8_lossy(&response.body).into_owned());
        Some(FrameSource {
            text,
            referrer_policy: header(&response, "referrer-policy"),
            refresh: header(&response, "refresh"),
            content_security_policy: headers(&response, "content-security-policy"),
            content_security_policy_report_only: headers(
                &response,
                "content-security-policy-report-only",
            ),
            x_frame_options: headers(&response, "x-frame-options"),
            allow_csp_from: header(&response, "allow-csp-from"),
            reporting_endpoints: header(&response, "reporting-endpoints"),
            report_to: header(&response, "report-to"),
            permissions_policy: header(&response, "permissions-policy"),
            content_type,
            url: response.url,
            url_list: response.url_list,
        })
    })
}

/// Returns the script loader of a page backed by `network`.
pub(crate) fn script_loader(network: SharedNetwork) -> ScriptLoader {
    Box::new(move |request: &ScriptRequest| {
        let storage = (!request.storage_access.top_level_origin.is_empty()).then(|| {
            zip_net::StorageAccessContext {
                top_level_origin: request.storage_access.top_level_origin.clone(),
                document_origin: request.storage_access.document_origin.clone(),
                has_access: request.storage_access.has_access,
            }
        });
        let response = network.fetch_script_referring(
            &request.url,
            request.client.as_deref(),
            request.referrer.as_deref(),
            &request.referrer_policy,
            &request.credentials,
            &request.destination,
            &request.mode,
            storage.as_ref(),
        )?;
        let nosniff = header(&response, "x-content-type-options").is_some_and(|value| {
            value
                .split(',')
                .next()
                .unwrap_or("")
                .trim()
                .eq_ignore_ascii_case("nosniff")
        });
        let csp = header(&response, "content-security-policy");
        let allow_origin = header(&response, "access-control-allow-origin");
        let service_worker_allowed = header(&response, "service-worker-allowed");
        Some(ScriptSource {
            text: crate::decode_script_body(&response.body, request.charset.as_deref()),
            content_type: header(&response, "content-type"),
            nosniff,
            referrer_policy: header(&response, "referrer-policy"),
            url: response.url,
            url_list: response.url_list,
            allow_origin,
            csp,
            service_worker_allowed,
        })
    })
}

/// Returns the `charset` parameter of a media type, in lowercase.
fn charset_parameter(media_type: &str) -> Option<&str> {
    media_type.split(';').skip(1).find_map(|parameter| {
        let (name, value) = parameter.split_once('=')?;
        if !name.trim().eq_ignore_ascii_case("charset") {
            return None;
        }
        let value = value.trim().trim_matches(|character| character == '"');
        (!value.is_empty()).then_some(value)
    })
}
