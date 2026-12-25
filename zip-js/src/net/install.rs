use super::*;

/// Installs the network classes, `fetch` and the request bridge into a realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/net/js/stream/preamble.js")?;
    crate::js_modules::run(scope, "src/net/js/intro.js")?;
    let global = scope.get_current_context().global(scope);
    crate::js_modules::set_function(scope, "__zipFetchStart", fetch_start);
    crate::js_modules::set_function(scope, "__zipFetchCancel", fetch_cancel);
    crate::js_modules::set_function(scope, "__zipFetchSync", fetch_sync);
    crate::js_modules::set_function(scope, "__zipWebSocketEcho", websocket_echo_host);
    crate::js_modules::set_function(scope, "__zipWebTransportStart", start_host);
    crate::js_modules::set_function(scope, "__zipWebTransportCommand", command_host);
    let _ = global;
    crate::js_modules::set_function(scope, "__zipAdvanceNetworkTime", advance_network_time);
    let _ = crate::js_modules::run_with_host(
        scope,
        "(function (zipHost) { var key = Symbol.for('zip.window.state'); var state = globalThis[key]; if (!state || typeof state !== 'object') { state = {}; Object.defineProperty(globalThis, key, { value: state, writable: true, configurable: true }); } state.advanceNetworkTime = zipHost.__zipAdvanceNetworkTime; })",
    );
    Ok(())
}

/// Runs `__zipAdvanceNetworkTime`: passes a page clock step to the host.
pub(crate) fn advance_network_time(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(raw) = arguments.get(0).number_value(scope) else {
        return;
    };
    if raw.is_finite() && raw > 0.0 {
        advance_time(raw as u64);
    }
}

/// Runs `__zipFetchCancel`: stops one request of the page.
///
/// The identifier comes from `__zipFetchStart`. One the host already answered,
/// or one no host gave, is ignored.
pub(crate) fn fetch_cancel(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(raw) = arguments.get(0).uint32_value(scope) else {
        return;
    };
    cancel(RequestId::new(u64::from(raw)));
}

/// Runs `__zipFetchStart`: starts one page request and returns its identifier.
///
/// The body arrives as one code point per byte. A host with no network, or one
/// that refuses the request, gives `-1`, and the promise of the script rejects.
pub(crate) fn fetch_start(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let request = read_request(scope, &arguments);
    let identifier = match start(request) {
        Ok(id) => {
            if let Some(worker) = crate::worker::current_worker_id(scope) {
                REQUEST_WORKERS.with(|cell| {
                    cell.borrow_mut().insert(id.get(), worker);
                });
            } else if let Some(root) = crate::realm::current_realm_root(scope) {
                REQUEST_REALMS.with(|cell| {
                    cell.borrow_mut().insert(id.get(), root);
                });
            }
            id.get() as i32
        }
        Err(_) => -1,
    };
    return_value.set(Integer::new(scope, identifier).into());
}

/// Runs `__zipFetchSync`: sends one page request and waits for its response.
///
/// The answer is `null` when the request failed, and the script turns that into
/// a `NetworkError`. Otherwise it is `[true, status, statusText, headers, body,
/// url]`, in the form [`settle`] uses.
pub(crate) fn fetch_sync(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let request = read_request(scope, &arguments);
    let Ok(response) = send_blocking(request) else {
        return_value.set(v8::null(scope).into());
        return;
    };
    let answer = v8::Array::new(scope, 6);
    let status = Integer::new(scope, i32::from(response.status));
    let Some(status_text) = v8::String::new(scope, &response.status_text) else {
        return;
    };
    let Some(headers) = v8::String::new(scope, &flatten_headers(&response.headers)) else {
        return;
    };
    let Some(body) = v8::String::new(scope, &latin1(&response.body)) else {
        return;
    };
    let Some(url) = v8::String::new(scope, &response.url) else {
        return;
    };
    answer.set_index(scope, 0, v8::Boolean::new(scope, true).into());
    answer.set_index(scope, 1, status.into());
    answer.set_index(scope, 2, status_text.into());
    answer.set_index(scope, 3, headers.into());
    answer.set_index(scope, 4, body.into());
    answer.set_index(scope, 5, url.into());
    return_value.set(answer.into());
}

/// Runs `__zipWebSocketEcho`: opens a WebSocket, sends one message and returns
/// the reply text, or `null` when the exchange fails.
pub(crate) fn websocket_echo_host(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let url = arguments.get(0).to_rust_string_lossy(scope);
    let message = arguments.get(1).to_rust_string_lossy(scope);
    match websocket_echo(&url, &message) {
        Some(reply) => {
            if let Some(text) = v8::String::new(scope, &reply) {
                return_value.set(text.into());
            }
        }
        None => return_value.set(v8::null(scope).into()),
    }
}

/// Reads the arguments both bridges share as one [`Request`].
///
/// `XMLHttpRequest` passes only the first four, so its redirect mode, referrer,
/// cache mode, credentials mode and request mode read as their defaults.
pub(crate) fn read_request(
    scope: &mut PinScope<'_, '_>,
    arguments: &FunctionCallbackArguments<'_>,
) -> Request {
    let method = arguments.get(0).to_rust_string_lossy(scope);
    let url = arguments.get(1).to_rust_string_lossy(scope);
    let headers = arguments.get(2).to_rust_string_lossy(scope);
    let body_value = arguments.get(3);
    let body = if body_value.is_null_or_undefined() {
        Vec::new()
    } else {
        body_value
            .to_rust_string_lossy(scope)
            .chars()
            .map(|character| character as u32 as u8)
            .collect()
    };
    let destination_value = arguments.get(13);
    let destination = if destination_value.is_string() {
        destination_value.to_rust_string_lossy(scope)
    } else {
        String::new()
    };
    let site_value = arguments.get(14);
    let site_hint = if site_value.is_string() {
        site_value.to_rust_string_lossy(scope)
    } else {
        String::new()
    };
    let storage_access = StorageAccess {
        top_level_origin: arguments.get(15).to_rust_string_lossy(scope),
        document_origin: arguments.get(16).to_rust_string_lossy(scope),
        has_access: arguments.get(17).is_true(),
    };
    Request {
        method,
        url,
        headers: parse_headers(&headers),
        body,
        redirect: RedirectMode::parse(&arguments.get(4).to_rust_string_lossy(scope)),
        referrer: arguments.get(5).to_rust_string_lossy(scope),
        page_url: arguments.get(12).to_rust_string_lossy(scope),
        referrer_policy: arguments.get(6).to_rust_string_lossy(scope),
        cache: RequestCache::parse(&arguments.get(7).to_rust_string_lossy(scope)),
        credentials: CredentialsMode::parse(&arguments.get(8).to_rust_string_lossy(scope)),
        mode: RequestMode::parse(&arguments.get(9).to_rust_string_lossy(scope)),
        destination,
        site_hint,
        force_preflight: arguments.get(10).is_true(),
        stream_progress: arguments.get(11).is_true(),
        storage_access,
    }
}

/// Reads the host form of a header list: `name`, NUL, `value`, newline.
pub(crate) fn parse_headers(flat: &str) -> Vec<(String, String)> {
    let mut headers = Vec::new();
    for row in flat.split('\n') {
        if row.is_empty() {
            continue;
        }
        if let Some((name, value)) = row.split_once('\0') {
            headers.push((name.to_owned(), value.to_owned()));
        }
    }
    headers
}
