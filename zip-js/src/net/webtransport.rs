//! The WebTransport host bridge of `zip-js`.
//!
//! The page calls `__zipWebTransportStart` once to open a session and
//! `__zipWebTransportCommand` for every stream, datagram and close operation.
//! The session task of the host reports events back; the realm takes them on
//! [`ScriptRealm::pump`](crate::ScriptRealm::pump) and calls the JavaScript
//! `__zipWebTransportEvent` hook of the realm that owns the session.

use super::*;
use std::cell::RefCell;
use std::collections::HashMap;

/// The realm root that started each open WebTransport session.
static SESSION_REALMS: crate::realm_local::RealmLocal<RefCell<HashMap<u64, NodeId>>> =
    crate::realm_local::RealmLocal::new(Default::default);

/// Starts one session on the network of the realm.
pub(crate) fn start(request: WebTransportRequest) -> Result<u64, NetError> {
    crate::network()
        .ok_or(NetError::Unavailable)?
        .webtransport_start(request)
}

/// Sends one command to a session of the network of the realm.
pub(crate) fn command(id: u64, command: WebTransportCommand) -> Result<(), NetError> {
    crate::network()
        .ok_or(NetError::Unavailable)?
        .webtransport_command(id, command)
}

/// Takes the WebTransport events that arrived since the last call.
pub(crate) fn take_events() -> Vec<(u64, WebTransportEvent)> {
    let Some(network) = crate::network() else {
        return Vec::new();
    };
    let mut events = Vec::new();
    network.take_webtransport_events(&mut events);
    events
}

/// Remembers the realm root of one session started in the current realm.
fn remember(scope: &mut PinScope<'_, '_>, id: u64) {
    if let Some(root) = crate::realm::current_realm_root(scope) {
        SESSION_REALMS.with(|cell| {
            cell.borrow_mut().insert(id, root);
        });
    }
}

/// Reports one event to the realm that owns the session.
pub(crate) fn deliver(scope: &mut PinScope<'_, '_>, id: u64, event: WebTransportEvent) {
    let root = SESSION_REALMS.with(|cell| cell.borrow().get(&id).copied());
    if let Some(root) = root
        && crate::realm::current_realm_root(scope) != Some(root)
        && let Some(context) = crate::realm::context_of_realm_root(scope, root)
    {
        let scope = &mut v8::ContextScope::new(scope, context);
        deliver_in_realm(scope, id, event);
        return;
    }
    deliver_in_realm(scope, id, event);
}

/// Reports one event to the `__zipWebTransportEvent` hook of the realm.
pub(crate) fn deliver_in_realm(scope: &mut PinScope<'_, '_>, id: u64, event: WebTransportEvent) {
    let global = scope.get_current_context().global(scope);
    let Some(function) = crate::js_modules::lookup(scope, "__zipWebTransportEvent")
        .and_then(|value| v8::Local::<v8::Function>::try_from(value).ok())
    else {
        return;
    };
    let (kind, first, second, text_one, text_two) = match event {
        WebTransportEvent::Ready {
            status,
            protocol,
            headers,
            max_datagram_size,
        } => (
            1,
            i32::from(status),
            max_datagram_size as i32,
            protocol,
            flatten_headers(&headers),
        ),
        WebTransportEvent::KeyingMaterial {
            request,
            data,
            error,
        } => (
            13,
            request as i32,
            i32::from(error.is_some()),
            latin1(&data),
            error.unwrap_or_default(),
        ),
        WebTransportEvent::ConnectFailed { status, headers } => (
            2,
            i32::from(status),
            0,
            flatten_headers(&headers),
            String::new(),
        ),
        WebTransportEvent::ConnectError(message) => (3, 0, 0, message, String::new()),
        WebTransportEvent::Stream {
            id,
            readable,
            writable,
        } => (
            4,
            id as i32,
            i32::from(readable) | (i32::from(writable) << 1),
            String::new(),
            String::new(),
        ),
        WebTransportEvent::StreamOpened { id, error } => (
            14,
            id as i32,
            i32::from(error.is_some()),
            error.unwrap_or_default(),
            String::new(),
        ),
        WebTransportEvent::Data { id, data } => (5, id as i32, 0, latin1(&data), String::new()),
        WebTransportEvent::Finish { id } => (6, id as i32, 0, String::new(), String::new()),
        WebTransportEvent::Reset { id, error_code } => (
            7,
            id as i32,
            error_code.unwrap_or(0) as i32,
            if error_code.is_some() { "1" } else { "" }.to_owned(),
            String::new(),
        ),
        WebTransportEvent::StopSending { id, error_code } => (
            8,
            id as i32,
            error_code as i32,
            String::new(),
            String::new(),
        ),
        WebTransportEvent::Datagram(data) => (9, 0, 0, latin1(&data), String::new()),
        WebTransportEvent::Draining => (10, 0, 0, String::new(), String::new()),
        WebTransportEvent::Closed { code, reason } => (
            11,
            code.map_or(-1, |code| code as i32),
            0,
            reason,
            String::new(),
        ),
        WebTransportEvent::Error(message) => (12, 0, 0, message, String::new()),
    };
    let id_value = v8::Number::new(scope, id as f64);
    let kind_value = Integer::new(scope, kind);
    let first_value = Integer::new(scope, first);
    let second_value = Integer::new(scope, second);
    let Some(text_one_value) = v8::String::new(scope, &text_one) else {
        return;
    };
    let Some(text_two_value) = v8::String::new(scope, &text_two) else {
        return;
    };
    let arguments = [
        id_value.into(),
        kind_value.into(),
        first_value.into(),
        second_value.into(),
        text_one_value.into(),
        text_two_value.into(),
    ];
    function.call(scope, global.into(), &arguments);
}

/// Runs `__zipWebTransportStart`: opens one session and returns its
/// identifier, or `-1` when the host cannot open it.
pub(crate) fn start_host(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let url = arguments.get(0).to_rust_string_lossy(scope);
    let protocols_text = arguments.get(1).to_rust_string_lossy(scope);
    let origin = arguments.get(2).to_rust_string_lossy(scope);
    let hashes_text = arguments.get(3).to_rust_string_lossy(scope);
    let headers_text = arguments.get(4).to_rust_string_lossy(scope);
    let anticipated_uni = arguments
        .get(5)
        .int32_value(scope)
        .and_then(|value| u32::try_from(value).ok())
        .filter(|value| *value > 0);
    let anticipated_bidi = arguments
        .get(6)
        .int32_value(scope)
        .and_then(|value| u32::try_from(value).ok())
        .filter(|value| *value > 0);
    let protocols = protocols_text
        .split('\u{1}')
        .filter(|item| !item.is_empty())
        .map(str::to_owned)
        .collect();
    let mut hashes = Vec::new();
    for item in hashes_text.split(',') {
        if item.len() % 2 == 0 && !item.is_empty() {
            let mut digest = Vec::with_capacity(item.len() / 2);
            let bytes = item.as_bytes();
            let mut index = 0;
            let mut valid = true;
            while index < bytes.len() {
                let high = (bytes[index] as char).to_digit(16);
                let low = (bytes[index + 1] as char).to_digit(16);
                if let (Some(high), Some(low)) = (high, low) {
                    digest.push((high * 16 + low) as u8);
                } else {
                    valid = false;
                    break;
                }
                index += 2;
            }
            if valid {
                hashes.push(digest);
            }
        }
    }
    let mut headers = Vec::new();
    for line in headers_text.split('\n') {
        if let Some((name, value)) = line.split_once('\t')
            && !name.is_empty()
        {
            headers.push((name.to_owned(), value.to_owned()));
        }
    }
    let request = WebTransportRequest {
        url,
        protocols,
        origin,
        server_certificate_hashes: hashes,
        headers,
        anticipated_bidi,
        anticipated_uni,
    };
    match start(request) {
        Ok(id) => {
            remember(scope, id);
            return_value.set(Integer::new(scope, id as i32).into());
        }
        Err(_) => return_value.set(Integer::new(scope, -1).into()),
    }
}

/// Runs `__zipWebTransportCommand`: sends one command to a session.
///
/// The first argument is the session identifier and the second the operation:
/// `0` open bidi, `1` open uni, `2` write, `3` finish, `4` reset, `5` stop,
/// `6` datagram, `7` close.
pub(crate) fn command_host(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(raw_id) = arguments.get(0).number_value(scope) else {
        return;
    };
    if !raw_id.is_finite() || raw_id < 0.0 {
        return;
    }
    let id = raw_id as u64;
    let operation = arguments.get(1).int32_value(scope).unwrap_or(-1);
    let first = arguments.get(2).number_value(scope).unwrap_or(0.0);
    let second = arguments.get(3).number_value(scope).unwrap_or(0.0);
    let request = match operation {
        0 => WebTransportCommand::OpenBidi(first as u32),
        1 => WebTransportCommand::OpenUni(first as u32),
        2 => {
            let data = arguments
                .get(4)
                .to_rust_string_lossy(scope)
                .chars()
                .map(|character| character as u32 as u8)
                .collect();
            WebTransportCommand::Write {
                id: first as u32,
                data,
            }
        }
        3 => WebTransportCommand::Finish(first as u32),
        4 => WebTransportCommand::Reset {
            id: first as u32,
            code: second as u32,
        },
        5 => WebTransportCommand::Stop {
            id: first as u32,
            code: second as u32,
        },
        6 => {
            let data = arguments
                .get(4)
                .to_rust_string_lossy(scope)
                .chars()
                .map(|character| character as u32 as u8)
                .collect();
            WebTransportCommand::Datagram(data)
        }
        7 => {
            let reason = arguments.get(4).to_rust_string_lossy(scope);
            WebTransportCommand::Close {
                code: first as u32,
                reason,
            }
        }
        8 => {
            let label = arguments
                .get(4)
                .to_rust_string_lossy(scope)
                .chars()
                .map(|character| character as u32 as u8)
                .collect();
            let context = arguments
                .get(5)
                .to_rust_string_lossy(scope)
                .chars()
                .map(|character| character as u32 as u8)
                .collect();
            WebTransportCommand::ExportKeyingMaterial {
                request: first as u32,
                label,
                context,
                length: second as u32,
            }
        }
        _ => return,
    };
    let _ = command(id, request);
}
