use super::*;

/// The realm root that started each request still waiting for its answer.
pub(crate) static REQUEST_REALMS: crate::realm_local::RealmLocal<RefCell<HashMap<u64, NodeId>>> =
    crate::realm_local::RealmLocal::new(Default::default);
/// The worker that started each request still waiting for its answer.
pub(crate) static REQUEST_WORKERS: crate::realm_local::RealmLocal<RefCell<HashMap<u64, u64>>> =
    crate::realm_local::RealmLocal::new(Default::default);

/// Drops the request maps of the realm that closes.
pub(crate) fn clear() {
    REQUEST_REALMS.clear_active();
    REQUEST_WORKERS.clear_active();
}

/// Opens a WebSocket through the network of the realm and exchanges one
/// message.
pub(crate) fn websocket_echo(url: &str, message: &str) -> Option<String> {
    crate::network().and_then(|network| network.websocket_echo(url, message))
}

/// Starts a request on the network of the realm.
///
/// # Errors
///
/// Returns [`NetError::Unavailable`] when the host set no network.
pub fn start(request: Request) -> Result<RequestId, NetError> {
    crate::network()
        .map(|network| network.start(request))
        .ok_or(NetError::Unavailable)
}

/// Takes the responses that arrived since the last call.
pub(crate) fn take_finished() -> Vec<(RequestId, Result<Response, NetError>)> {
    let Some(network) = crate::network() else {
        return Vec::new();
    };
    let mut finished = Vec::new();
    network.take_finished(&mut finished);
    finished
}

/// Takes the response pieces that arrived since the last call.
pub(crate) fn take_parts() -> Vec<(RequestId, ResponsePart)> {
    let Some(network) = crate::network() else {
        return Vec::new();
    };
    let mut parts = Vec::new();
    network.take_parts(&mut parts);
    parts
}

/// Stops one request on the network of the realm.
///
/// The `AbortSignal` of `fetch` calls it through `__zipFetchCancel`. A response
/// that arrives after the stop is dropped, so the promise a page abandoned is
/// never settled.
pub fn cancel(id: RequestId) {
    if let Some(network) = crate::network() {
        network.cancel(id);
    }
}

/// Sends one request and waits for the response on this thread.
///
/// This is the path of a synchronous `XMLHttpRequest`: the standard makes the
/// page wait, so the realm waits with it. A host with no network, or one that
/// implements no blocking send, gives [`NetError::Unavailable`] and the script
/// throws `NetworkError`.
pub fn send_blocking(request: Request) -> Result<Response, NetError> {
    match crate::network() {
        Some(network) => network.send_blocking(request),
        None => Err(NetError::Unavailable),
    }
}

/// Tells the network of the realm that the page clock moved on.
///
/// The harness calls this when it fires a delayed timer, with the delay the
/// timer asked for. A host with no network, or one that keeps no clock, does
/// nothing.
pub(crate) fn advance_time(millis: u64) {
    if let Some(network) = crate::network() {
        network.advance_time(millis);
    }
}

/// Settles the promise of one finished request.
///
/// The call reaches `__zipNetSettle` of the realm, which owns the promise
/// table. A realm without that function, or a value V8 refuses, is ignored: the
/// promise then stays pending, as a response that never arrives.
pub(crate) fn settle(
    scope: &mut PinScope<'_, '_>,
    id: RequestId,
    result: Result<Response, NetError>,
) {
    let worker = REQUEST_WORKERS.with(|cell| cell.borrow_mut().remove(&id.get()));
    if let Some(worker) = worker {
        crate::worker::with_worker_context(scope, worker, |scope| {
            settle_in_realm(scope, id, result)
        });
        return;
    }
    let root = REQUEST_REALMS.with(|cell| cell.borrow_mut().remove(&id.get()));
    if let Some(root) = root
        && crate::realm::current_realm_root(scope) != Some(root)
        && let Some(context) = crate::realm::context_of_realm_root(scope, root)
    {
        let scope = &mut v8::ContextScope::new(scope, context);
        settle_in_realm(scope, id, result);
        return;
    }
    settle_in_realm(scope, id, result);
}

/// Settles one request in the realm of the current context.
pub(crate) fn settle_in_realm(
    scope: &mut PinScope<'_, '_>,
    id: RequestId,
    result: Result<Response, NetError>,
) {
    let global = scope.get_current_context().global(scope);
    let Some(function) = crate::js_modules::lookup(scope, "__zipNetSettle")
        .and_then(|value| v8::Local::<v8::Function>::try_from(value).ok())
    else {
        return;
    };
    let (ok, status, status_text, headers, body, url, redirected, url_list) = match result {
        Ok(response) => (
            true,
            response.status as i32,
            response.status_text,
            flatten_headers(&response.headers),
            latin1(&response.body),
            response.url,
            response.redirected,
            response.url_list.join("\n"),
        ),
        Err(_) => (
            false,
            0,
            String::new(),
            String::new(),
            String::new(),
            String::new(),
            false,
            String::new(),
        ),
    };
    let id_value = Integer::new(scope, id.get() as i32);
    let status_value = Integer::new(scope, status);
    let Some(status_text) = v8::String::new(scope, &status_text) else {
        return;
    };
    let Some(headers_value) = v8::String::new(scope, &headers) else {
        return;
    };
    let Some(body_value) = v8::String::new(scope, &body) else {
        return;
    };
    let Some(url_value) = v8::String::new(scope, &url) else {
        return;
    };
    let Some(url_list_value) = v8::String::new(scope, &url_list) else {
        return;
    };
    let arguments = [
        id_value.into(),
        v8::Boolean::new(scope, ok).into(),
        status_value.into(),
        status_text.into(),
        headers_value.into(),
        body_value.into(),
        url_value.into(),
        v8::Boolean::new(scope, redirected).into(),
        url_list_value.into(),
    ];
    function.call(scope, global.into(), &arguments);
}

/// Reports one piece of a response to the realm.
///
/// The call reaches `__zipNetPart` of the realm, which gives the piece to the
/// request that owns the identifier when it asked for pieces.
pub(crate) fn part(scope: &mut PinScope<'_, '_>, id: RequestId, part: ResponsePart) {
    let worker = REQUEST_WORKERS.with(|cell| cell.borrow().get(&id.get()).copied());
    if let Some(worker) = worker {
        crate::worker::with_worker_context(scope, worker, |scope| part_in_realm(scope, id, part));
        return;
    }
    let root = REQUEST_REALMS.with(|cell| cell.borrow().get(&id.get()).copied());
    if let Some(root) = root
        && crate::realm::current_realm_root(scope) != Some(root)
        && let Some(context) = crate::realm::context_of_realm_root(scope, root)
    {
        let scope = &mut v8::ContextScope::new(scope, context);
        part_in_realm(scope, id, part);
        return;
    }
    part_in_realm(scope, id, part);
}

/// Reports one response piece in the realm of the current context.
pub(crate) fn part_in_realm(scope: &mut PinScope<'_, '_>, id: RequestId, part: ResponsePart) {
    let global = scope.get_current_context().global(scope);
    let Some(function) = crate::js_modules::lookup(scope, "__zipNetPart")
        .and_then(|value| v8::Local::<v8::Function>::try_from(value).ok())
    else {
        return;
    };
    let (kind, status, second, third, fourth, redirected, url_list) = match part {
        ResponsePart::Head {
            status,
            status_text,
            headers,
            url,
            redirected,
            url_list,
        } => (
            0,
            status as i32,
            status_text,
            flatten_headers(&headers),
            url,
            redirected,
            url_list.join("\n"),
        ),
        ResponsePart::Chunk(bytes) => (
            1,
            0,
            String::new(),
            latin1(&bytes),
            String::new(),
            false,
            String::new(),
        ),
    };
    let id_value = Integer::new(scope, id.get() as i32);
    let kind_value = Integer::new(scope, kind);
    let status_value = Integer::new(scope, status);
    let Some(second_value) = v8::String::new(scope, &second) else {
        return;
    };
    let Some(third_value) = v8::String::new(scope, &third) else {
        return;
    };
    let Some(fourth_value) = v8::String::new(scope, &fourth) else {
        return;
    };
    let Some(url_list_value) = v8::String::new(scope, &url_list) else {
        return;
    };
    let arguments = [
        id_value.into(),
        kind_value.into(),
        status_value.into(),
        second_value.into(),
        third_value.into(),
        fourth_value.into(),
        v8::Boolean::new(scope, redirected).into(),
        url_list_value.into(),
    ];
    function.call(scope, global.into(), &arguments);
}

/// Writes a header list in the host form: `name`, NUL, `value`, newline.
pub(crate) fn flatten_headers(headers: &[(String, String)]) -> String {
    let mut flat = String::new();
    for (name, value) in headers {
        flat.push_str(name);
        flat.push('\0');
        flat.push_str(value);
        flat.push('\n');
    }
    flat
}

/// Writes bytes as one code point per byte, so JavaScript reads them back.
pub(crate) fn latin1(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| *byte as char).collect()
}
