use super::*;

impl Client {
    /// Applies the `Strict-Transport-Security` fields of one response.
    ///
    /// Only a response received over verified TLS can set HSTS state. The
    /// header of a plain `http:` response, of a cache hit or of a `data:` URL
    /// never changes the store.
    pub(super) fn store_hsts(&self, url: &Url, headers: &[(String, String)]) {
        if url.scheme() != "https" {
            return;
        }
        let Some(host) = url.host() else {
            return;
        };
        let Ok(mut store) = self.hsts.lock() else {
            return;
        };
        for (name, value) in headers {
            if name.eq_ignore_ascii_case("strict-transport-security") {
                store.apply(host, value);
            }
        }
    }

    /// Rewrites an `http:` request to its known HSTS host as `https:`.
    ///
    /// The upgrade keeps a non-default port as written and drops the default
    /// HTTP port. A cross-site child-frame navigation is not upgraded, as the
    /// tentative `hsts/` case asks; a top-level navigation and a same-site
    /// frame still are.
    pub(super) fn upgrade_hsts(&self, request: &mut HttpRequest) {
        if request.url().scheme() != "http" {
            return;
        }
        let Some(host) = request.url().host().map(str::to_owned) else {
            return;
        };
        if third_party_frame(request, &host) {
            return;
        }
        let known = self
            .hsts
            .lock()
            .map(|store| store.contains(&host))
            .unwrap_or(false);
        if !known {
            return;
        }
        let mut url = request.url().clone();
        url.set_protocol("https");
        if url.scheme() == "https" {
            request.set_url(url);
            request.redirect_metadata();
        }
    }

    /// Sends one request, without following a redirect.
    ///
    /// The request gains the `Cookie` field of its own URL, and every
    /// `Set-Cookie` field of the response goes into the jar of the page.
    pub(super) fn send_once(
        &self,
        request: &HttpRequest,
        with_cookies: bool,
        cancel: Option<&CancelToken>,
    ) -> Result<HttpResponse, HttpError> {
        self.send_raw(request, with_cookies, cancel)
    }

    /// Validates a stale cache entry after the page got its stored response.
    ///
    /// The client is synchronous, so the validation finishes before the caller
    /// receives the stale response. Its answer replaces the stored one for the
    /// next request, and its error is ignored, as `stale-while-revalidate`
    /// asks.
    pub(super) fn revalidate_stale(&self, request: &HttpRequest, page_origin: Option<&str>) {
        let conditional = self.cache().conditional(request);
        let with_cookies = credentials_allowed(&conditional, page_origin);
        let Ok(response) = self.send_once(&conditional, with_cookies, None) else {
            return;
        };
        if response.status == 304 {
            self.cache().validated(&conditional, &response);
        } else {
            self.cache().store(request, &response);
        }
    }

    /// Sends the `OPTIONS` probe of a CORS preflight with no cookie of the
    /// page and no cookie stored from the answer.
    pub(super) fn send_preflight(&self, request: &HttpRequest) -> Result<HttpResponse, HttpError> {
        self.send_raw(request, false, None)
    }

    /// Sends one request, with or without the cookies of the page.
    pub(super) fn send_raw(
        &self,
        request: &HttpRequest,
        with_cookies: bool,
        cancel: Option<&CancelToken>,
    ) -> Result<HttpResponse, HttpError> {
        let mut retried = false;
        loop {
            let (mut reader, url) = self.exchange(request, with_cookies, cancel)?;
            let response = response::read(&mut reader, request.method(), self.max_body_bytes)?;
            self.store_cookies(with_cookies, request, &url, &response.headers);
            self.store_hsts(&url, &response.headers);
            if response.status == 421 && !retried {
                retried = true;
                continue;
            }
            return Ok(response);
        }
    }

    /// Sends one request and reports its head and body pieces to a sink.
    pub(super) fn send_raw_observed(
        &self,
        request: &HttpRequest,
        with_cookies: bool,
        chain: ResponseChain<'_>,
        decide: &mut dyn FnMut(&HttpResponse) -> Result<ObserveHead, HttpError>,
        emit: &mut dyn FnMut(ResponseProgress),
        cancel: Option<&CancelToken>,
    ) -> Result<HttpResponse, HttpError> {
        let mut retried = false;
        loop {
            let (mut reader, url) = self.exchange(request, with_cookies, cancel)?;
            let mut head = response::read_head_response(&mut reader)?;
            // A `Set-Cookie` field never combines with another, so each one is a
            // cookie of its own, stored against the URL that answered.
            self.store_cookies(with_cookies, request, &url, &head.headers);
            self.store_hsts(&url, &head.headers);
            if head.status == 421 && !retried {
                retried = true;
                continue;
            }
            let body = match decide(&head)? {
                ObserveHead::Skip => response::read_body_plain(
                    &mut reader,
                    &head,
                    request.method(),
                    self.max_body_bytes,
                )?,
                ObserveHead::Emit { headers } => {
                    response::check_body_framing(&head, request.method())?;
                    emit(ResponseProgress::Head {
                        status: head.status,
                        status_text: head.status_text.clone(),
                        headers,
                        url: url.as_str().to_owned(),
                        redirected: chain.redirected,
                        url_list: chain.urls.to_vec(),
                    });
                    response::read_body_observed(
                        &mut reader,
                        &head,
                        request.method(),
                        self.max_body_bytes,
                        &mut |piece| emit(ResponseProgress::Chunk(piece.to_vec())),
                    )?
                }
            };
            head.body = body;
            return Ok(head);
        }
    }

    /// Opens one connection, sends `request` and returns its reader and URL.
    pub(super) fn exchange(
        &self,
        request: &HttpRequest,
        with_cookies: bool,
        cancel: Option<&CancelToken>,
    ) -> Result<(BufReader<Connection>, Url), HttpError> {
        let mut request = request.clone();
        let url = request.url();
        let https = match url.scheme() {
            "http" => false,
            "https" => true,
            _ => return Err(HttpError::UnsupportedScheme),
        };
        let host = url.host().ok_or(HttpError::UnsupportedScheme)?.to_owned();
        let port = url.port().unwrap_or(if https { 443 } else { 80 });
        // A page cannot set `Cookie` itself, so a value that is already there
        // came from the jar of a redirect hop: keep the one the jar sends.
        if with_cookies && request.header("cookie").is_none() {
            let partitions = match request.storage_access() {
                Some(context) => {
                    let target = url.origin().unwrap_or_else(|| "null".to_owned());
                    Some(self.partitions_for(context, &target))
                }
                None => None,
            };
            let sent = self.cookies.lock().ok().and_then(|jar| match partitions {
                Some(partitions) => {
                    let refs: Vec<&str> = partitions.iter().map(String::as_str).collect();
                    jar.header_for_partitions(url, &refs)
                }
                None => jar.header_for(url),
            });
            if let Some(value) = sent {
                request = request.with_header("Cookie", &value);
            }
        }
        let url = request.url().clone();
        let stream = connect(&host, port, self.timeout, &self.hosts)?;
        if let Some(token) = cancel {
            token.attach(&stream).map_err(|_| HttpError::Cancelled)?;
        }
        stream
            .set_read_timeout(Some(self.timeout))
            .map_err(io_error)?;
        stream
            .set_write_timeout(Some(self.timeout))
            .map_err(io_error)?;
        let mut stream = if https {
            let config = self.tls.as_ref().ok_or_else(|| {
                HttpError::Tls("the TLS configuration is not available".to_owned())
            })?;
            let server_name = ServerName::try_from(host.clone())
                .map_err(|_| HttpError::Tls(format!("invalid TLS server name: {host}")))?;
            let connection = ClientConnection::new(Arc::clone(config), server_name)
                .map_err(|error| HttpError::Tls(error.to_string()))?;
            Connection::Tls(Box::new(StreamOwned::new(connection, stream)))
        } else {
            Connection::Plain(stream)
        };
        let bytes = request.serialize()?;
        stream.write_all(&bytes).map_err(io_error)?;
        stream.flush().map_err(io_error)?;
        Ok((BufReader::new(stream), url))
    }

    /// Sends one text message on a WebSocket and returns the first text reply.
    ///
    /// The connection opens, handshakes, sends one masked text frame and reads
    /// one unmasked text frame. `None` means the connection or the handshake
    /// failed. A page uses this for a request that does not need full duplex
    /// framing.
    #[must_use]
    pub fn websocket_echo(&self, url: &str, message: &str) -> Option<String> {
        let parsed = Url::parse(url).ok()?;
        let secure = match parsed.scheme() {
            "ws" => false,
            "wss" => true,
            _ => return None,
        };
        let host = parsed.host()?.to_owned();
        let port = parsed.port().unwrap_or(if secure { 443 } else { 80 });
        let text = parsed.as_str();
        let after_scheme = text.split_once("://")?.1;
        let target = after_scheme
            .find('/')
            .map_or("/", |index| &after_scheme[index..]);
        let target = target.split('#').next().unwrap_or("/");
        let stream = connect(&host, port, self.timeout, &self.hosts).ok()?;
        stream.set_read_timeout(Some(self.timeout)).ok()?;
        stream.set_write_timeout(Some(self.timeout)).ok()?;
        let mut stream = if secure {
            let config = self.tls.as_ref()?;
            let server_name = ServerName::try_from(host.clone()).ok()?;
            let connection = ClientConnection::new(Arc::clone(config), server_name).ok()?;
            Connection::Tls(Box::new(StreamOwned::new(connection, stream)))
        } else {
            Connection::Plain(stream)
        };
        let key = "dGhlIHNhbXBsZSBub25jZQ==";
        let handshake = format!(
            "GET {target} HTTP/1.1\r\nHost: {host}:{port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n"
        );
        stream.write_all(handshake.as_bytes()).ok()?;
        stream.flush().ok()?;
        let mut head = Vec::new();
        let mut byte = [0u8; 1];
        while !head.ends_with(b"\r\n\r\n") {
            stream.read_exact(&mut byte).ok()?;
            head.push(byte[0]);
            if head.len() > 32 * 1024 {
                return None;
            }
        }
        let head = String::from_utf8_lossy(&head);
        let status_line = head.lines().next()?;
        if !status_line.contains(" 101 ") {
            return None;
        }
        let payload = message.as_bytes();
        let mut frame = vec![0x81u8];
        let mask = [0x12u8, 0x34, 0x56, 0x78];
        if payload.len() < 126 {
            frame.push(0x80 | payload.len() as u8);
        } else {
            frame.push(0x80 | 126);
            frame.extend_from_slice(&(payload.len() as u16).to_be_bytes());
        }
        frame.extend_from_slice(&mask);
        for (index, value) in payload.iter().enumerate() {
            frame.push(value ^ mask[index % 4]);
        }
        stream.write_all(&frame).ok()?;
        stream.flush().ok()?;
        let mut reply = [0u8; 2];
        stream.read_exact(&mut reply).ok()?;
        let opcode = reply[0] & 0x0f;
        let mut length = u64::from(reply[1] & 0x7f);
        if length == 126 {
            let mut extended = [0u8; 2];
            stream.read_exact(&mut extended).ok()?;
            length = u64::from(u16::from_be_bytes(extended));
        } else if length == 127 {
            let mut extended = [0u8; 8];
            stream.read_exact(&mut extended).ok()?;
            length = u64::from_be_bytes(extended);
        }
        if length > 1024 * 1024 {
            return None;
        }
        let mut data = vec![0u8; length as usize];
        stream.read_exact(&mut data).ok()?;
        if opcode != 1 {
            return None;
        }
        String::from_utf8(data).ok()
    }

    /// Stores the `Set-Cookie` fields of one response in the jar of the page.
    pub(super) fn store_cookies(
        &self,
        with_cookies: bool,
        request: &HttpRequest,
        url: &Url,
        headers: &[(String, String)],
    ) {
        if !with_cookies {
            return;
        }
        let partitions = request.storage_access().map(|context| {
            let target = url.origin().unwrap_or_else(|| "null".to_owned());
            (
                self.partition_for(context, &target),
                Self::partitioned_key(context, &target),
            )
        });
        for (name, value) in headers {
            if name.eq_ignore_ascii_case("set-cookie") {
                if let Ok(mut jar) = self.cookies.lock() {
                    match partitions.as_ref() {
                        Some((partition, partitioned)) => {
                            jar.store_in_context(url, &cookie_text(value), partition, partitioned);
                        }
                        None => {
                            jar.store(url, &cookie_text(value));
                        }
                    }
                }
            }
        }
    }

    /// Sends one request and reports its head and body pieces as they arrive.
    ///
    /// A redirect response, a validation reply of `304` and a response the
    /// CORS protocol refuses report no piece to the sink.
    #[allow(clippy::too_many_arguments)]
    pub(super) fn send_once_with_progress(
        &self,
        request: &HttpRequest,
        page_origin: Option<&str>,
        cors_mode: bool,
        stale: bool,
        chain: ResponseChain<'_>,
        sink: &mut dyn FnMut(ResponseProgress),
        cancel: Option<&CancelToken>,
    ) -> Result<HttpResponse, HttpError> {
        let with_cookies = credentials_allowed(request, page_origin);
        let mut script_sniff = false;
        let mut decide = |head: &HttpResponse| -> Result<ObserveHead, HttpError> {
            check_corp(request, head, page_origin)?;
            if redirect(request, head)?.is_some() {
                return Ok(ObserveHead::Skip);
            }
            match orb::decide(request, head, page_origin) {
                orb::Decision::Allow => {}
                orb::Decision::Block => return Err(HttpError::OpaqueBlocked),
                orb::Decision::SniffScript => script_sniff = true,
            }
            if cors_mode {
                if let Some(page) = page_origin {
                    if cors_applies(request, page) {
                        let origin = request_origin(request, page);
                        cors_check(head, &origin, include_credentials(request))?;
                    }
                }
            }
            if stale && head.status == 304 {
                return Ok(ObserveHead::Skip);
            }
            let headers = visible_headers(&head.headers, request, page_origin);
            Ok(ObserveHead::Emit { headers })
        };
        let response =
            self.send_raw_observed(request, with_cookies, chain, &mut decide, sink, cancel)?;
        if script_sniff && !orb::script_body_allowed(&response.body) {
            return Err(HttpError::OpaqueBlocked);
        }
        Ok(response)
    }

    /// Sends the `OPTIONS` probe of a CORS request when it needs one, unless
    /// the preflight cache already holds its answer.
    pub(super) fn preflight(&self, request: &HttpRequest, origin: &str) -> Result<(), HttpError> {
        let headers = cors_unsafe_headers(request);
        let safe_method = matches!(
            request.method().to_ascii_uppercase().as_str(),
            "GET" | "HEAD" | "POST"
        );
        if safe_method && !request.force_preflight() && headers.is_empty() {
            return Ok(());
        }
        let url = request.url().as_str().to_owned();
        let method = request.method().to_owned();
        let include = include_credentials(request);
        let cached = self
            .preflight
            .lock()
            .map(|mut cache| cache.contains(origin, &url, &method, &headers, include))
            .unwrap_or(false);
        if cached {
            return Ok(());
        }
        let mut probe = HttpRequest::new("OPTIONS", &url)?;
        probe = probe
            .with_header("Origin", origin)
            .with_header("Accept", "*/*")
            .with_header("Access-Control-Request-Method", &method)
            .with_credentials(CredentialsRequestMode::Omit);
        if let Some(user_agent) = request.header("user-agent") {
            probe = probe.with_header("User-Agent", user_agent);
        } else {
            probe = probe.with_header("User-Agent", "Zip");
        }
        if let Some(referer) = request.header("referer") {
            probe = probe.with_header("Referer", referer);
        }
        if let Some(language) = request.header("accept-language") {
            probe = probe.with_header("Accept-Language", language);
        }
        if let Some(metadata) = request.fetch_metadata() {
            probe = probe.with_fetch_metadata(metadata.clone());
        }
        if !headers.is_empty() {
            probe = probe.with_header("Access-Control-Request-Headers", &headers.join(","));
        }
        let response = self.send_preflight(&probe)?;
        let max_age = check_preflight(&response, origin, include, &method, &headers)?;
        if max_age > 0 {
            if let Ok(mut cache) = self.preflight.lock() {
                cache.store(origin, &url, &method, &headers, include, max_age);
            }
        }
        Ok(())
    }

    /// Drops the cached preflight answers of one origin and URL after a
    /// network error, as the standard asks.
    pub(super) fn clear_preflight(&self, request: &HttpRequest, origin: &str) {
        if let Ok(mut cache) = self.preflight.lock() {
            cache.clear(origin, request.url().as_str());
        }
    }
}

/// Reports whether a request is a child-frame navigation that crosses sites.
///
/// The scheme is ignored in the site comparison, because an HSTS upgrade
/// changes `http:` to `https:` and must not turn a same-site frame into a
/// third-party one. A top-level navigation has no embedding origin and is
/// never third-party here.
fn third_party_frame(request: &HttpRequest, host: &str) -> bool {
    let Some(metadata) = request.fetch_metadata() else {
        return false;
    };
    let destination = if request.destination().is_empty() {
        metadata.destination.as_str()
    } else {
        request.destination()
    };
    if !matches!(
        destination.to_ascii_lowercase().as_str(),
        "document" | "iframe" | "frame" | "object" | "embed"
    ) {
        return false;
    }
    if metadata.site != "cross-site" {
        return false;
    }
    let Some(origin) = metadata.origin.as_deref() else {
        return false;
    };
    if origin == "null" {
        return true;
    }
    let Ok(origin_url) = Url::parse(origin) else {
        return true;
    };
    match origin_url.host() {
        Some(embedder) => !same_site_hosts(embedder, host),
        None => true,
    }
}
