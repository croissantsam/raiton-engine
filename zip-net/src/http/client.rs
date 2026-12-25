use super::*;

impl Client {
    /// Creates a client with a 30 second timeout, 20 redirects and a 64 MiB
    /// body limit.
    pub fn new() -> Self {
        Self {
            timeout: Duration::from_secs(30),
            max_redirects: 20,
            max_body_bytes: 64 * 1024 * 1024,
            cookies: Arc::new(Mutex::new(CookieJar::new())),
            storage_access: Arc::new(Mutex::new(StorageAccessPolicy::default())),
            hsts: Arc::new(Mutex::new(HstsStore::new())),
            cache: Arc::new(Mutex::new(HttpCache::new())),
            preflight: Arc::new(Mutex::new(PreflightCache::new())),
            tls: tls_client_config(default_roots()).ok().map(Arc::new),
            hosts: Vec::new(),
        }
    }

    /// Sets the connect, read and write timeout.
    pub fn with_timeout(mut self, timeout: Duration) -> Self {
        self.timeout = timeout;
        self
    }

    /// Sets how many redirects one request may follow.
    pub fn with_redirect_limit(mut self, limit: usize) -> Self {
        self.max_redirects = limit;
        self
    }

    /// Sets the largest response body the client accepts.
    pub fn with_body_limit(mut self, limit: usize) -> Self {
        self.max_body_bytes = limit;
        self
    }

    /// Trusts one extra root certificate, given as DER, beside the Mozilla
    /// root store.
    ///
    /// A host that embeds Zip with its own test authority uses this to make
    /// its certificates verify.
    ///
    /// # Errors
    ///
    /// Returns [`HttpError::Tls`] when the certificate does not parse.
    pub fn with_root_certificate(mut self, der: &[u8]) -> Result<Self, HttpError> {
        let mut roots = default_roots();
        roots
            .add(CertificateDer::from(der.to_vec()))
            .map_err(|error| {
                HttpError::Tls(format!("cannot trust the root certificate: {error}"))
            })?;
        self.tls = Some(Arc::new(tls_client_config(roots)?));
        Ok(self)
    }

    /// Resolves `host` and its subdomains to `address`, before DNS.
    ///
    /// A test server whose names have no resolver entry uses this to reach
    /// its loopback listener with the names the suite expects.
    pub fn with_host_suffix(mut self, host: &str, address: IpAddr) -> Self {
        self.hosts.push(HostMapping {
            suffix: host.trim_matches('.').to_ascii_lowercase(),
            address,
        });
        self
    }

    /// Lends the cache of the page.
    ///
    /// A poisoned lock is taken back: the cache holds no invariant that a panic
    /// elsewhere could break, so a stale entry is worse than a lost one.
    pub(super) fn cache(&self) -> std::sync::MutexGuard<'_, HttpCache> {
        self.cache.lock().unwrap_or_else(|error| error.into_inner())
    }

    /// Moves the clock of the cache forward by `millis` milliseconds.
    ///
    /// A test harness that fires a delayed timer at once advances the page
    /// clock by the delay, so the age of a stored response grows with it. A
    /// host with a real clock only ignores the call.
    pub fn advance_time(&self, millis: u64) {
        self.cache().advance_time(millis);
        if let Ok(mut preflight) = self.preflight.lock() {
            preflight.advance_time(millis);
        }
        if let Ok(mut hsts) = self.hsts.lock() {
            hsts.advance_time(millis);
        }
    }

    /// Returns the cookies the jar sends for `url`.
    ///
    /// The form is the one `document.cookie` has: `name=value` pairs separated
    /// by `; `, without the `HttpOnly` cookies a script may not read.
    #[must_use]
    pub fn cookies_for(&self, url: &str) -> String {
        let Ok(url) = Url::parse(url) else {
            return String::new();
        };
        self.cookies
            .lock()
            .map(|jar| jar.cookie_string(&url))
            .unwrap_or_default()
    }

    /// Stores one `Set-Cookie` field that a page script wrote against `url`.
    ///
    /// The page binding of `document.cookie` writes through it. A script cannot
    /// overwrite an `HttpOnly` cookie, so such a field changes nothing.
    pub fn store_cookie(&self, url: &str, field: &str) {
        let Ok(url) = Url::parse(url) else {
            return;
        };
        if let Ok(mut jar) = self.cookies.lock() {
            jar.store_from_script(&url, field);
        }
    }

    /// Records the storage access rule of one `(origin, embedding_origin)` pair.
    ///
    /// The test driver `set_storage_access` command writes through it. A rule
    /// matches a serialized origin or `*`; no rule blocks third-party cookies.
    pub fn set_storage_access(&self, origin: &str, embedding_origin: &str, blocked: bool) {
        if let Ok(mut policy) = self.storage_access.lock() {
            policy.set(origin, embedding_origin, blocked);
        }
    }

    /// Returns the cookie partition of the cookies of `target_origin` for one
    /// document context.
    pub(super) fn partition_for(
        &self,
        context: &StorageAccessContext,
        target_origin: &str,
    ) -> String {
        self.storage_access
            .lock()
            .map(|policy| policy.partition_for(context, target_origin))
            .unwrap_or_default()
    }

    /// Returns the partition key of cookies marked `Partitioned`.
    pub(super) fn partitioned_key(context: &StorageAccessContext, target_origin: &str) -> String {
        let top = if context.top_level_origin.is_empty() {
            target_origin
        } else {
            context.top_level_origin.as_str()
        };
        format!("{top}\u{1f}{target_origin}")
    }

    /// Returns the jars a document context reaches for `url`.
    pub(super) fn partitions_for(
        &self,
        context: &StorageAccessContext,
        target_origin: &str,
    ) -> Vec<String> {
        let partitioned = Self::partitioned_key(context, target_origin);
        let partition = self.partition_for(context, target_origin);
        if partition.is_empty() {
            vec![partitioned, String::new()]
        } else if partition == partitioned {
            vec![partition]
        } else {
            vec![partition, partitioned]
        }
    }

    /// Returns the cookies a document reads through `document.cookie` for
    /// `url`, from the jar its storage access context reaches.
    #[must_use]
    pub fn cookies_for_document(
        &self,
        url: &str,
        top_level_origin: &str,
        document_origin: &str,
        has_access: bool,
    ) -> String {
        let Ok(url) = Url::parse(url) else {
            return String::new();
        };
        let context = StorageAccessContext {
            top_level_origin: top_level_origin.to_owned(),
            document_origin: document_origin.to_owned(),
            has_access,
        };
        let target = url.origin().unwrap_or_else(|| "null".to_owned());
        let partitions = self.partitions_for(&context, &target);
        let refs: Vec<&str> = partitions.iter().map(String::as_str).collect();
        self.cookies
            .lock()
            .map(|jar| jar.cookie_string_for_partitions(&url, &refs))
            .unwrap_or_default()
    }

    /// Stores one `Set-Cookie` field that a page script wrote, in the jar its
    /// storage access context reaches.
    pub fn store_cookie_for_document(
        &self,
        url: &str,
        field: &str,
        top_level_origin: &str,
        document_origin: &str,
        has_access: bool,
    ) {
        let Ok(url) = Url::parse(url) else {
            return;
        };
        let context = StorageAccessContext {
            top_level_origin: top_level_origin.to_owned(),
            document_origin: document_origin.to_owned(),
            has_access,
        };
        let target = url.origin().unwrap_or_else(|| "null".to_owned());
        let partition = self.partition_for(&context, &target);
        let partitioned = Self::partitioned_key(&context, &target);
        if let Ok(mut jar) = self.cookies.lock() {
            jar.store_from_script_context(&url, field, &partition, &partitioned);
        }
    }

    /// Sends `request` and reads the response, following redirects.
    ///
    /// A `301`, `302` or `303` turns a `POST` into a body-less `GET`; `307` and
    /// `308` keep the method and the body. `303` also turns any other method
    /// except `HEAD` into `GET`, as the Fetch standard says. An `Authorization`
    /// header is dropped when a redirect leaves the origin.
    ///
    /// A `GET` reads and writes the cache of the page. A fresh entry answers
    /// the request with no socket; a stale one sends a conditional request, and
    /// a `304 Not Modified` hands the page the stored response instead.
    ///
    /// # Errors
    ///
    /// Every failure is an [`HttpError`]: a scheme other than `http`, a
    /// request that is not HTTP, a connection failure, bytes that are not an
    /// HTTP/1.1 response, a body over the limit, or too long a redirect chain.
    pub fn send(&self, request: HttpRequest) -> Result<HttpResponse, HttpError> {
        self.send_with(request, RedirectPolicy::Follow)
            .map(|fetched| fetched.response)
    }

    /// Sends `request` and reports the URL that answered.
    ///
    /// [`RedirectPolicy::Stop`] returns the first redirect as it came, with no
    /// hop followed and no cache entry: the page decides what the response
    /// means. [`RedirectPolicy::Follow`] behaves like [`Client::send`] and
    /// reports the last URL of the chain.
    ///
    /// # Errors
    ///
    /// Every failure is an [`HttpError`], as for [`Client::send`].
    pub fn send_with(
        &self,
        request: HttpRequest,
        policy: RedirectPolicy,
    ) -> Result<Fetched, HttpError> {
        self.send_referring(request, policy, None, "")
    }

    /// Sends `request` with a referrer, as a page does.
    ///
    /// `referrer` is the URL of the document that made the request, and
    /// `referrer_policy` its `referrerPolicy`, such as
    /// `strict-origin-when-cross-origin`. The client writes the `Referer`
    /// field of every hop from them, and takes the policy of a redirect
    /// response when the response carries one.
    ///
    /// # Errors
    ///
    /// Every failure is an [`HttpError`], as for [`Client::send`].
    pub fn send_referring(
        &self,
        request: HttpRequest,
        policy: RedirectPolicy,
        referrer: Option<&str>,
        referrer_policy: &str,
    ) -> Result<Fetched, HttpError> {
        self.send_referring_from(request, policy, referrer, referrer, referrer_policy)
    }

    /// Sends `request` with a page origin and a referrer that may differ.
    ///
    /// `page` is the URL of the document that made the request. It decides
    /// the origin checks and the `Origin` field, even when `referrer` is
    /// empty or names another origin. `referrer` is the URL that `Referer`
    /// carries, or `None` for no field.
    ///
    /// # Errors
    ///
    /// Every failure is an [`HttpError`], as for [`Client::send`].
    pub fn send_referring_from(
        &self,
        request: HttpRequest,
        policy: RedirectPolicy,
        page: Option<&str>,
        referrer: Option<&str>,
        referrer_policy: &str,
    ) -> Result<Fetched, HttpError> {
        self.send_referring_inner(request, policy, page, referrer, referrer_policy, None, None)
    }

    /// Sends `request` with a page origin and a token that can stop it.
    ///
    /// A cancel closes the open socket of the request, so a worker blocked in
    /// a read returns at once.
    ///
    /// # Errors
    ///
    /// Every failure is an [`HttpError`], as for [`Client::send`], and
    /// [`HttpError::Cancelled`] when the token was cancelled.
    pub fn send_referring_from_cancellable(
        &self,
        request: HttpRequest,
        policy: RedirectPolicy,
        page: Option<&str>,
        referrer: Option<&str>,
        referrer_policy: &str,
        cancel: &CancelToken,
    ) -> Result<Fetched, HttpError> {
        self.send_referring_inner(
            request,
            policy,
            page,
            referrer,
            referrer_policy,
            None,
            Some(cancel),
        )
    }

    /// Sends `request` and reports its head and body pieces as they arrive.
    ///
    /// The sink receives the head of the final response before its body, then
    /// each piece of the body, with the headers a cross-origin CORS response
    /// exposes to the page. A response from the cache, from a `data:` URL or
    /// from a request that stops at a redirect reports no piece, and the
    /// returned [`Fetched`] carries the whole body either way.
    ///
    /// # Errors
    ///
    /// Every failure is an [`HttpError`], as for [`Client::send`].
    pub fn send_referring_progress(
        &self,
        request: HttpRequest,
        policy: RedirectPolicy,
        referrer: Option<&str>,
        referrer_policy: &str,
        sink: &mut dyn FnMut(ResponseProgress),
    ) -> Result<Fetched, HttpError> {
        self.send_referring_progress_from(
            request,
            policy,
            referrer,
            referrer,
            referrer_policy,
            sink,
        )
    }

    /// Sends `request` with a page origin and a referrer that may differ.
    ///
    /// # Errors
    ///
    /// Every failure is an [`HttpError`], as for [`Client::send`].
    pub fn send_referring_progress_from(
        &self,
        request: HttpRequest,
        policy: RedirectPolicy,
        page: Option<&str>,
        referrer: Option<&str>,
        referrer_policy: &str,
        sink: &mut dyn FnMut(ResponseProgress),
    ) -> Result<Fetched, HttpError> {
        self.send_referring_inner(
            request,
            policy,
            page,
            referrer,
            referrer_policy,
            Some(sink),
            None,
        )
    }

    /// Sends `request`, reports its pieces and can be stopped by a token.
    ///
    /// # Errors
    ///
    /// Every failure is an [`HttpError`], as for [`Client::send`], and
    /// [`HttpError::Cancelled`] when the token was cancelled.
    #[allow(clippy::too_many_arguments)]
    pub fn send_referring_progress_from_cancellable(
        &self,
        request: HttpRequest,
        policy: RedirectPolicy,
        page: Option<&str>,
        referrer: Option<&str>,
        referrer_policy: &str,
        sink: &mut dyn FnMut(ResponseProgress),
        cancel: &CancelToken,
    ) -> Result<Fetched, HttpError> {
        self.send_referring_inner(
            request,
            policy,
            page,
            referrer,
            referrer_policy,
            Some(sink),
            Some(cancel),
        )
    }
}
