//! Request transfer and wire preparation for the page network.

use super::{Job, Shared};
use std::sync::mpsc::Receiver;
use std::sync::{Arc, Mutex};
use zip_js::{CredentialsMode, NetError, Request, RequestCache, RequestId, Response, ResponsePart};
use zip_net::{
    CacheMode, CancelToken, Client, CredentialsRequestMode, FetchMetadata, Fetched, HttpRequest,
    RedirectPolicy, RequestMode, ResponseProgress, Url,
};

/// Runs the requests of one network on one worker thread.
///
/// A cancelled request is dropped before it starts and after it finishes, so a
/// page that stopped it never reads its response. Its error still enters the
/// finished queue, so each started request is counted once when a realm takes
/// it. A cancel of a request on the wire closes its socket through the stop
/// token, so a worker blocked in a read returns at once.
pub(super) fn worker(
    jobs: Arc<Mutex<Receiver<Job>>>,
    shared: Arc<Shared>,
    base: Option<Url>,
    client: Arc<Client>,
) {
    loop {
        let job = {
            let Ok(receiver) = jobs.lock() else {
                return;
            };
            match receiver.recv() {
                Ok(job) => job,
                Err(_) => return,
            }
        };
        if shared.is_cancelled(job.id) {
            shared.push(job.id, cancelled_error());
            continue;
        }
        let token = CancelToken::new();
        shared.set_token(job.id, token.clone());
        if shared.is_cancelled(job.id) {
            token.cancel();
        }
        let result = if job.request.stream_progress {
            send_progress(
                &client,
                base.as_ref(),
                &job.request,
                &shared,
                job.id,
                &token,
                job.gpc,
            )
        } else {
            send(&client, base.as_ref(), &job.request, &token, job.gpc)
        };
        shared.remove_token(job.id);
        if shared.is_cancelled(job.id) {
            shared.push(job.id, cancelled_error());
            continue;
        }
        shared.push(job.id, result);
    }
}

/// The result of a page request that stopped before its response arrived.
fn cancelled_error() -> Result<Response, NetError> {
    Err(NetError::Failed("the request was cancelled".to_owned()))
}

/// Sends one page request through the HTTP client.
pub(super) fn send(
    client: &Client,
    base: Option<&Url>,
    request: &Request,
    cancel: &CancelToken,
    gpc: bool,
) -> Result<Response, NetError> {
    let (http, policy, referrer) = prepare(base, request, gpc)?;
    let page_origin = page_origin_of(base, request);
    let fetched = client
        .send_referring_from_cancellable(
            http,
            policy,
            page_origin.as_deref(),
            referrer,
            &request.referrer_policy,
            cancel,
        )
        .map_err(|error| NetError::Failed(error.to_string()))?;
    // A 504 from an `only-if-cached` request is a network error for the page.
    if request.cache == RequestCache::OnlyIfCached && fetched.response.status == 504 {
        return Err(NetError::Failed(
            "only-if-cached has no response".to_owned(),
        ));
    }
    Ok(response_of(fetched))
}

/// Sends one page request and reports its response pieces as they arrive.
fn send_progress(
    client: &Client,
    base: Option<&Url>,
    request: &Request,
    shared: &Shared,
    id: RequestId,
    cancel: &CancelToken,
    gpc: bool,
) -> Result<Response, NetError> {
    let (http, policy, referrer) = prepare(base, request, gpc)?;
    let page_origin = page_origin_of(base, request);
    let mut sink = |progress: ResponseProgress| {
        if shared.is_cancelled(id) {
            return;
        }
        let part = match progress {
            ResponseProgress::Head {
                status,
                status_text,
                headers,
                url,
                redirected,
                url_list,
            } => ResponsePart::Head {
                status,
                status_text,
                headers,
                url,
                redirected,
                url_list,
            },
            ResponseProgress::Chunk(bytes) => ResponsePart::Chunk(bytes),
        };
        shared.push_part(id, part);
    };
    let fetched = client
        .send_referring_progress_from_cancellable(
            http,
            policy,
            page_origin.as_deref(),
            referrer,
            &request.referrer_policy,
            &mut sink,
            cancel,
        )
        .map_err(|error| NetError::Failed(error.to_string()))?;
    if request.cache == RequestCache::OnlyIfCached && fetched.response.status == 504 {
        return Err(NetError::Failed(
            "only-if-cached has no response".to_owned(),
        ));
    }
    Ok(response_of(fetched))
}

/// Returns the origin of the page that made a request.
///
/// The script passes its own origin, so a `data:` frame, a frame of another
/// host or a worker does not look like the page that holds it. A request from
/// a host without that value falls back to the origin of the base URL.
fn page_origin_of(base: Option<&Url>, request: &Request) -> Option<String> {
    if !request.page_url.is_empty() {
        if request.page_url == "null" {
            return Some("null".to_owned());
        }
        if request.page_url.len() >= 5 && request.page_url[..5].eq_ignore_ascii_case("data:") {
            return Some("null".to_owned());
        }
        if let Ok(url) = Url::parse(&request.page_url) {
            if let Some(origin) = url.origin() {
                return Some(origin);
            }
            if url.scheme() == "blob" {
                return Some("null".to_owned());
            }
        }
    }
    base.and_then(Url::origin)
}

/// Builds the HTTP request of one page request.
fn prepare<'a>(
    base: Option<&Url>,
    request: &'a Request,
    gpc: bool,
) -> Result<(HttpRequest, RedirectPolicy, Option<&'a str>), NetError> {
    let url = match base {
        Some(base) => base
            .join(&request.url)
            .map_err(|error| NetError::Failed(error.to_string()))?,
        None => Url::parse(&request.url).map_err(|_| NetError::UnsupportedUrl)?,
    };
    let mut http = HttpRequest::new(&request.method, url.as_str())
        .map_err(|error| NetError::Failed(error.to_string()))?;
    let has = |wanted: &str| {
        request
            .headers
            .iter()
            .any(|(name, _)| name.eq_ignore_ascii_case(wanted))
    };
    for (name, value) in &request.headers {
        http = http.with_header(name, value);
    }
    // A browser names itself and its language on every request. The page never
    // sees these, and a page cannot set them.
    if !has("user-agent") {
        http = http.with_header("User-Agent", "Zip");
    }
    // Global Privacy Control is a signal of the user, so the page cannot set
    // it either: the network adds it from the page value.
    if gpc && !has("sec-gpc") {
        http = http.with_header("Sec-GPC", "1");
    }
    // A method with a body sends a length of zero when the page gave no body,
    // so the server reads an empty request as one with an empty body.
    if !has("content-length")
        && request.body.is_empty()
        && matches!(request.method.as_str(), "POST" | "PUT" | "PATCH")
    {
        http = http.with_header("Content-Length", "0");
    }
    // A cache mode the page asked for reaches the wire as the request headers
    // the standard names, unless the page set those headers itself.
    match request.cache {
        RequestCache::NoCache => {
            if !has("cache-control") {
                http = http.with_header("Cache-Control", "max-age=0");
            }
        }
        RequestCache::NoStore | RequestCache::Reload => {
            if !has("cache-control") {
                http = http.with_header("Cache-Control", "no-cache");
            }
            if !has("pragma") {
                http = http.with_header("Pragma", "no-cache");
            }
        }
        _ => {}
    }
    http = http.with_cache(match request.cache {
        RequestCache::NoStore => CacheMode::NoStore,
        RequestCache::Reload => CacheMode::Reload,
        RequestCache::NoCache => CacheMode::NoCache,
        RequestCache::ForceCache => CacheMode::ForceCache,
        RequestCache::OnlyIfCached => CacheMode::OnlyIfCached,
        RequestCache::Default => CacheMode::Default,
    });
    if !request.body.is_empty() {
        http = http.with_body(request.body.clone());
    }
    // The credentials mode is part of the cache key, so a request without
    // credentials never reads the stored response of one that carries them.
    http = http.with_credentials(match request.credentials {
        CredentialsMode::Omit => CredentialsRequestMode::Omit,
        CredentialsMode::Include => CredentialsRequestMode::Include,
        CredentialsMode::SameOrigin => CredentialsRequestMode::SameOrigin,
    });
    http = http.with_mode(match request.mode {
        zip_js::RequestMode::SameOrigin => RequestMode::SameOrigin,
        zip_js::RequestMode::Cors => RequestMode::Cors,
        zip_js::RequestMode::NoCors => RequestMode::NoCors,
    });
    http = http.with_force_preflight(request.force_preflight);
    http = http.with_destination(&request.destination);
    // The `Sec-Fetch-*` fields name the page that made the request and what
    // the response is for. A navigation has no client site, and a request
    // with no known page origin sends no metadata.
    let metadata = if request.destination == "document" {
        Some(FetchMetadata::for_request(
            None,
            url.as_str(),
            "document",
            true,
        ))
    } else {
        page_origin_of(base, request).map(|origin| {
            let mut metadata =
                FetchMetadata::for_request(Some(origin), url.as_str(), &request.destination, false);
            if !request.site_hint.is_empty() {
                metadata.site = request.site_hint.clone();
            }
            metadata
        })
    };
    if let Some(metadata) = metadata {
        http = http.with_fetch_metadata(metadata);
    }
    // The document context picks the cookie partition the request reads and
    // writes: the unpartitioned jar or the partitioned jar of a third party.
    if !request.storage_access.top_level_origin.is_empty() {
        http = http.with_storage_access(zip_net::StorageAccessContext {
            top_level_origin: request.storage_access.top_level_origin.clone(),
            document_origin: request.storage_access.document_origin.clone(),
            has_access: request.storage_access.has_access,
        });
    }
    // A page that asked for `manual` or `error` decides itself, so the client
    // stops at the first redirect and hands it over.
    let policy = if request.stops_at_redirect() {
        RedirectPolicy::Stop
    } else {
        RedirectPolicy::Follow
    };
    let referrer = (!request.referrer.is_empty()).then_some(request.referrer.as_str());
    Ok((http, policy, referrer))
}

/// Builds one response for the realm from a fetched response.
fn response_of(fetched: Fetched) -> Response {
    Response {
        status: fetched.response.status,
        status_text: fetched.response.status_text,
        headers: fetched.response.headers,
        body: fetched.response.body,
        url: fetched.url.as_str().to_owned(),
        redirected: fetched.redirected,
        url_list: fetched.url_list,
    }
}
