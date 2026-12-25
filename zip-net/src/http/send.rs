use super::*;

impl Client {
    /// Sends one request and reports its pieces to an optional sink.
    #[allow(clippy::too_many_arguments)]
    pub(super) fn send_referring_inner(
        &self,
        mut request: HttpRequest,
        policy: RedirectPolicy,
        page: Option<&str>,
        referrer: Option<&str>,
        referrer_policy: &str,
        mut progress: Option<&mut dyn FnMut(ResponseProgress)>,
        cancel: Option<&CancelToken>,
    ) -> Result<Fetched, HttpError> {
        if cancel.is_some_and(CancelToken::is_cancelled) {
            return Err(HttpError::Cancelled);
        }
        self.upgrade_hsts(&mut request);
        // A main-frame `http:` navigation becomes `https:` on the same port.
        // The original URL is kept so a transport failure can fall back to it.
        let mut upgrade_fallback = upgrade_navigation(&mut request);
        let mut current = referrer.map(str::to_owned);
        let page_origin = page.map(|page| {
            Url::parse(page)
                .ok()
                .and_then(|url| {
                    url.origin()
                        .or_else(|| (url.scheme() == "data").then(|| "null".to_owned()))
                })
                .unwrap_or_else(|| page.to_owned())
        });
        let mut referrer_policy = ReferrerPolicy::parse(referrer_policy);
        apply_referrer(&mut request, &mut current, referrer_policy);
        apply_origin(&mut request, page_origin.as_deref(), false, false);
        // A `data:` URL needs no socket: the client decodes it and answers as
        // the user agent that owns the bytes. `fetch/api/basic/scheme-data`
        // checks the status, the content type and the body.
        if request.url().scheme() == "data" {
            let response = data_response(&request, self.max_body_bytes)?;
            return Ok(Fetched::new(response, request.url().clone()));
        }
        let cors_mode = request.mode() == RequestMode::Cors;
        if cors_mode {
            check_url_credentials(&request)?;
            if let Some(page) = page_origin.as_deref() {
                if cors_applies(&request, page) {
                    let origin = request_origin(&request, page);
                    self.preflight(&request, &origin)?;
                }
            }
        }
        // A page that stops at the first redirect decides what its response
        // means, and a stored entry is the end of a chain, so neither the
        // cache nor a second hop takes part.
        if policy == RedirectPolicy::Stop {
            let with_cookies = credentials_allowed(&request, page_origin.as_deref());
            let response = self.send_once(&request, with_cookies, cancel)?;
            check_corp(&request, &response, page_origin.as_deref())?;
            orb::check(&request, &response, page_origin.as_deref())?;
            if cors_mode {
                if let Some(page) = page_origin.as_deref() {
                    if cors_applies(&request, page) {
                        let origin = request_origin(&request, page);
                        if let Err(error) =
                            cors_check(&response, &origin, include_credentials(&request))
                        {
                            self.clear_preflight(&request, &origin);
                            return Err(error);
                        }
                    }
                }
            }
            self.cache().invalidated_by(&request, &response);
            return Ok(finish(
                Fetched::new(response, request.url().clone()),
                &request,
                page_origin.as_deref(),
            ));
        }
        let mut stale = false;
        let mut completing = None;
        let cache_mode = request.cache();
        // `only-if-cached` answers from the cache alone: a stored entry serves
        // the request, and anything else is a `504` with no socket opened.
        let only_if_cached = cache_mode == CacheMode::OnlyIfCached
            || request.header("cache-control").is_some_and(|value| {
                value
                    .split(',')
                    .any(|directive| directive.trim().eq_ignore_ascii_case("only-if-cached"))
            });
        let cache_ok = cacheable(&request);
        let read_cache =
            cache_ok && cache_mode != CacheMode::NoStore && cache_mode != CacheMode::Reload;
        let write_cache = cache_ok && cache_mode != CacheMode::NoStore && !only_if_cached;
        // `only-if-cached` follows stored redirects without a socket, and
        // refuses a redirect that leaves the origin of the request.
        if only_if_cached {
            let start = request.clone();
            let mut chain = request.clone();
            let mut urls = vec![chain.url().as_str().to_owned()];
            let mut hops = 0;
            loop {
                let looked = self.cache().lookup(&chain);
                let response = match looked {
                    CacheLookup::Fresh(response) | CacheLookup::StaleWhileRevalidate(response) => {
                        *response
                    }
                    CacheLookup::Stale => match self.cache().stored(&chain) {
                        Some(response) => response,
                        None => {
                            return Ok(finish(
                                Fetched::new(gateway_timeout(), start.url().clone()),
                                &start,
                                page_origin.as_deref(),
                            ));
                        }
                    },
                    CacheLookup::Miss => {
                        return Ok(finish(
                            Fetched::new(gateway_timeout(), start.url().clone()),
                            &start,
                            page_origin.as_deref(),
                        ));
                    }
                };
                check_corp(&chain, &response, page_origin.as_deref())?;
                let Some(mut next) = redirect(&chain, &response)? else {
                    return Ok(finish(
                        Fetched {
                            response,
                            url: chain.url().clone(),
                            redirected: hops > 0,
                            url_list: urls,
                        },
                        &chain,
                        page_origin.as_deref(),
                    ));
                };
                self.upgrade_hsts(&mut next);
                hops += 1;
                if hops > self.max_redirects {
                    return Err(HttpError::TooManyRedirects);
                }
                if next.url().origin() != chain.url().origin()
                    || next.url().origin() != start.url().origin()
                {
                    return Err(HttpError::InvalidRequest(
                        "only-if-cached redirect crosses origins",
                    ));
                }
                urls.push(next.url().as_str().to_owned());
                chain = next;
            }
        }
        if read_cache {
            // The guard of the lookup must drop before the cache is asked
            // again: a second lock of the same mutex on one thread waits
            // forever.
            let looked_up = self.cache().lookup(&request);
            match looked_up {
                CacheLookup::Fresh(response) => {
                    let stored = *response;
                    check_corp(&request, &stored, page_origin.as_deref())?;
                    return Ok(finish(
                        Fetched::new(stored, request.url().clone()),
                        &request,
                        page_origin.as_deref(),
                    ));
                }
                CacheLookup::StaleWhileRevalidate(response) => {
                    let stored = *response;
                    check_corp(&request, &stored, page_origin.as_deref())?;
                    self.revalidate_stale(&request, page_origin.as_deref());
                    return Ok(finish(
                        Fetched::new(stored, request.url().clone()),
                        &request,
                        page_origin.as_deref(),
                    ));
                }
                CacheLookup::Stale => {
                    if cache_mode == CacheMode::ForceCache || cache_mode == CacheMode::OnlyIfCached
                    {
                        let served = self.cache().stored(&request);
                        if let Some(response) = served {
                            check_corp(&request, &response, page_origin.as_deref())?;
                            return Ok(finish(
                                Fetched::new(response, request.url().clone()),
                                &request,
                                page_origin.as_deref(),
                            ));
                        }
                    } else {
                        stale = true;
                    }
                }
                CacheLookup::Miss => {
                    completing = self.cache().completion_range(&request);
                }
            }
        }
        if only_if_cached {
            return Ok(finish(
                Fetched::new(gateway_timeout(), request.url().clone()),
                &request,
                page_origin.as_deref(),
            ));
        }
        if stale {
            request = self.cache().conditional(&request);
        }
        // A partial entry that starts at byte zero asks for its missing tail.
        if let Some(range) = completing {
            request = request.with_header("Range", &range);
        }
        let mut hops = 0;
        let mut redirected = false;
        let mut urls = Vec::new();
        // The standard taints the origin of a request whose redirect chain
        // leaves the origin of the document and then crosses again, so the
        // `Origin` field of the hops after it is `null`.
        let mut tainted = false;
        let response = loop {
            if cancel.is_some_and(CancelToken::is_cancelled) {
                return Err(HttpError::Cancelled);
            }
            urls.push(request.url().as_str().to_owned());
            if cors_mode && hops > 0 {
                if let Some(page) = page_origin.as_deref() {
                    if cors_applies(&request, page) {
                        let origin = request_origin(&request, page);
                        if let Err(error) = self.preflight(&request, &origin) {
                            self.clear_preflight(&request, &origin);
                            return Err(error);
                        }
                    }
                }
            }
            // An HTTPS-upgraded hop that fails before a response retries its
            // original `http:` URL once, then continues its chain from there.
            let mut fallback = upgrade_fallback.take();
            let mut attempts = 0;
            let response = loop {
                let with_cookies = credentials_allowed(&request, page_origin.as_deref());
                let sent = match progress.as_mut() {
                    Some(sink) => self.send_once_with_progress(
                        &request,
                        page_origin.as_deref(),
                        cors_mode,
                        stale,
                        ResponseChain {
                            redirected,
                            urls: &urls,
                        },
                        &mut **sink,
                        cancel,
                    ),
                    None => self.send_once(&request, with_cookies, cancel),
                };
                match sent {
                    Ok(response) => break response,
                    Err(error) => {
                        if attempts == 0
                            && let Some(original) = fallback.take()
                            && is_transport_failure(&error)
                            && !cancel.is_some_and(CancelToken::is_cancelled)
                        {
                            attempts += 1;
                            request.set_url(original);
                            request.redirect_metadata();
                            apply_referrer(&mut request, &mut current, referrer_policy);
                            apply_origin(&mut request, page_origin.as_deref(), tainted, hops > 0);
                            if let Some(last) = urls.last_mut() {
                                *last = request.url().as_str().to_owned();
                            }
                            continue;
                        }
                        if cors_mode {
                            if let Some(page) = page_origin.as_deref() {
                                if cors_applies(&request, page) {
                                    let origin = request_origin(&request, page);
                                    self.clear_preflight(&request, &origin);
                                }
                            }
                        }
                        return Err(error);
                    }
                }
            };
            check_corp(&request, &response, page_origin.as_deref())?;
            if cors_mode {
                if let Some(page) = page_origin.as_deref() {
                    if cors_applies(&request, page) {
                        let origin = request_origin(&request, page);
                        if let Err(error) =
                            cors_check(&response, &origin, include_credentials(&request))
                        {
                            self.clear_preflight(&request, &origin);
                            return Err(error);
                        }
                    }
                }
            }
            let Some(mut next) = redirect(&request, &response)? else {
                break response;
            };
            self.upgrade_hsts(&mut next);
            // Each `http:` navigation target of the chain is upgraded too, and
            // keeps its original URL for its own fallback.
            upgrade_fallback = upgrade_navigation(&mut next);
            check_mixed_redirect(&request, &next, page_origin.as_deref())?;
            // A CORS redirect may only name a URL with user information when
            // the hop before and the page share its origin; any other hop to
            // such a URL is a network error.
            if cors_mode && (next.url().username().is_some() || next.url().password().is_some()) {
                let target = next.url().origin();
                let same_with_current = target.as_deref() == request.url().origin().as_deref();
                let same_with_page =
                    page_origin.is_some() && target.as_deref() == page_origin.as_deref();
                if !(same_with_current && same_with_page) {
                    return Err(HttpError::Cors);
                }
            }
            hops += 1;
            redirected = true;
            if hops > self.max_redirects {
                return Err(HttpError::TooManyRedirects);
            }
            // A redirect response may name the policy of the hops after it.
            if let Some(field) = response.header("referrer-policy") {
                referrer_policy = ReferrerPolicy::parse(field);
            }
            let crossed = next.url().origin() != request.url().origin();
            if write_cache {
                self.cache().store(&request, &response);
            }
            if crossed && request.url().origin().as_deref() != page_origin.as_deref() {
                tainted = true;
            }
            request = next;
            apply_referrer(&mut request, &mut current, referrer_policy);
            apply_origin(&mut request, page_origin.as_deref(), tainted, true);
        };
        let url = request.url().clone();
        if !write_cache {
            if !cache_ok {
                // An unsafe method changes what the cache holds, even though
                // the request itself neither reads nor writes an entry.
                self.cache().invalidated_by(&request, &response);
            }
            return Ok(finish(
                Fetched {
                    response,
                    url,
                    redirected,
                    url_list: urls,
                },
                &request,
                page_origin.as_deref(),
            ));
        }
        // A page never sees a `304`: it is the validation of a stored response.
        if stale && response.status == 304 {
            if let Some(stored) = self.cache().validated(&request, &response) {
                check_corp(&request, &stored, page_origin.as_deref())?;
                return Ok(finish(
                    Fetched {
                        response: stored,
                        url,
                        redirected,
                        url_list: urls,
                    },
                    &request,
                    page_origin.as_deref(),
                ));
            }
            // The entry left the cache, so the validator means nothing here:
            // ask once more without it rather than hand the page a `304`.
            let mut plain = request.clone();
            plain.remove_header("if-none-match");
            plain.remove_header("if-modified-since");
            let with_cookies = credentials_allowed(&plain, page_origin.as_deref());
            let response = self.send_once(&plain, with_cookies, cancel)?;
            check_corp(&plain, &response, page_origin.as_deref())?;
            if cors_mode {
                if let Some(page) = page_origin.as_deref() {
                    if cors_applies(&plain, page) {
                        let origin = request_origin(&plain, page);
                        cors_check(&response, &origin, include_credentials(&plain))?;
                    }
                }
            }
            self.cache().store(&plain, &response);
            return Ok(finish(
                Fetched {
                    response,
                    url,
                    redirected,
                    url_list: urls,
                },
                &request,
                page_origin.as_deref(),
            ));
        }
        self.cache().store(&request, &response);
        Ok(finish(
            Fetched {
                response,
                url,
                redirected,
                url_list: urls,
            },
            &request,
            page_origin.as_deref(),
        ))
    }
}
