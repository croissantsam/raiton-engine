use super::super::state::PortTarget;
use super::super::thread::{InboxEvent, current_threaded};
use super::timers::clear_worker_timers;
use super::*;

pub(super) fn post_failure(scope: &mut PinScope<'_, '_>) {
    let Some(message) = string(scope, "DataCloneError: The object could not be cloned.") else {
        return;
    };
    let error = v8::Exception::error(scope, message);
    scope.throw_exception(error);
}

/// Runs `__zipWorkerLoadScript`: returns the source of one worker resource.
pub(crate) fn worker_load_script(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let url = arguments.get(0).to_rust_string_lossy(scope);
    let page = arguments.get(1).to_rust_string_lossy(scope);
    let policy = arguments.get(2).to_rust_string_lossy(scope);
    let policy = if policy.is_empty() {
        "strict-origin-when-cross-origin"
    } else {
        policy.as_str()
    };
    let credentials = crate::js_modules::host(scope)
        .and_then(|host| {
            let key = string(scope, "__zipWorkerCredentials")?;
            let value = host.get(scope, key.into())?;
            Some(value.to_rust_string_lossy(scope))
        })
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| "same-origin".to_owned());
    let destination = arguments.get(3).to_rust_string_lossy(scope);
    let destination = if destination.is_empty() {
        "worker".to_owned()
    } else {
        destination
    };
    let mode = arguments.get(4).to_rust_string_lossy(scope);
    let mode = if mode.is_empty() {
        "same-origin".to_owned()
    } else {
        mode
    };
    let storage = super::super::install::worker_storage_access(scope);
    if let Some((text, _, _, _)) = load_worker_script(
        &url,
        (!page.is_empty()).then_some(page.as_str()),
        policy,
        &credentials,
        &destination,
        &mode,
        &storage,
    ) && let Some(value) = string(scope, &text)
    {
        return_value.set(value.into());
    }
}

/// Returns the URL of the worker script when the realm records one.
pub(crate) fn fallback_url(scope: &mut PinScope<'_, '_>) -> String {
    crate::js_modules::host(scope)
        .and_then(|host| {
            let key = string(scope, "__zipWorkerUrl")?;
            let value = host.get(scope, key.into())?;
            (!value.is_undefined()).then(|| value.to_rust_string_lossy(scope))
        })
        .unwrap_or_default()
}

/// Runs `__zipWorkerPostMessage` of a worker: queues a message for the page.
pub(super) fn read_ports(scope: &mut PinScope<'_, '_>, value: Local<'_, Value>) -> Vec<PortTarget> {
    let Ok(list) = Local::<v8::Array>::try_from(value) else {
        return Vec::new();
    };
    let mut ports = Vec::new();
    for index in 0..list.length() {
        if let Some(item) = list.get_index(scope, index) {
            if let Some(descriptor) = port_descriptor_of(scope, item) {
                ports.push(PortTarget::Endpoint(descriptor));
            } else {
                ports.push(PortTarget::Local(Global::new(scope, item)));
            }
        }
    }
    ports
}

/// Reads the encoded endpoint descriptor of a port marker object.
fn port_descriptor_of(scope: &mut PinScope<'_, '_>, value: Local<'_, Value>) -> Option<u32> {
    let object = Local::<v8::Object>::try_from(value).ok()?;
    let key = string(scope, "__zipPortId")?;
    let id = object.get(scope, key.into())?.number_value(scope)?;
    if !id.is_finite() || id <= 0.0 {
        return None;
    }
    let side = string(scope, "__zipPortSide")
        .and_then(|key| object.get(scope, key.into()))
        .and_then(|value| value.number_value(scope))
        .filter(|value| *value == 1.0)
        .map_or(0u8, |_| 1u8);
    Some(super::port::encode_port(id as u32, side))
}

/// Creates the marker object that stands for a remote port in a message.
pub(crate) fn port_marker<'s>(
    scope: &mut PinScope<'s, '_>,
    descriptor: u32,
) -> Option<Local<'s, v8::Object>> {
    let marker = v8::Object::new(scope);
    let (endpoint, side) = super::port::decode_port(descriptor);
    let key = string(scope, "__zipPortId")?;
    marker.set(
        scope,
        key.into(),
        v8::Number::new(scope, f64::from(endpoint)).into(),
    );
    let side_key = string(scope, "__zipPortSide")?;
    marker.set(
        scope,
        side_key.into(),
        v8::Number::new(scope, f64::from(side)).into(),
    );
    Some(marker)
}

fn endpoint_ids(ports: &[PortTarget]) -> Vec<u32> {
    ports
        .iter()
        .filter_map(|port| match port {
            PortTarget::Endpoint(id) => Some(*id),
            PortTarget::Local(_) => None,
        })
        .collect()
}

fn detach_transfer_list(scope: &mut PinScope<'_, '_>, value: Local<'_, Value>) {
    let Ok(list) = Local::<v8::Array>::try_from(value) else {
        return;
    };
    let length = list.length();
    for index in 0..length {
        let Some(item) = list.get_index(scope, index) else {
            continue;
        };
        if let Ok(buffer) = Local::<v8::ArrayBuffer>::try_from(item) {
            let _ = buffer.detach(None);
        }
    }
}

pub(crate) fn worker_post_message(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(worker) = current_worker_id(scope) else {
        return;
    };
    let closed = STATE.with(|cell| {
        cell.borrow()
            .workers
            .get(&worker)
            .is_none_or(|entry| entry.terminated)
    });
    if closed {
        return;
    }
    let ports = read_ports(scope, arguments.get(2));
    let data = match serialize_message(scope, arguments.get(0)) {
        Encoded::Ok(data) => data,
        Encoded::CloneError => {
            post_failure(scope);
            return;
        }
        Encoded::Thrown => return,
    };
    detach_transfer_list(scope, arguments.get(1));
    let client = arguments
        .get(3)
        .number_value(scope)
        .filter(|value| value.is_finite() && *value > 0.0)
        .map(|value| value as u64);
    if let Some(thread) = current_threaded() {
        if thread.terminated.load(std::sync::atomic::Ordering::SeqCst) {
            return;
        }
        if std::env::var_os("ZIP_WORKER_DEBUG").is_some() {
            eprintln!(
                "worker_post_message worker={} data={}",
                thread.local_id,
                String::from_utf8_lossy(&data)
            );
        }
        let ports = endpoint_ids(&ports);
        super::port::bind_to_creator(&thread, &ports);
        thread.creator_inbox.push(InboxEvent::Message {
            worker: thread.local_id,
            client,
            data,
            ports,
        });
        return;
    }
    STATE.with(|cell| {
        cell.borrow_mut().to_page.push_back(PageEvent::Message {
            worker,
            client,
            data,
            ports,
        });
    });
}

/// Runs `__zipWorkerErrorToPage`: queues an unhandled worker error for the page.
pub(crate) fn worker_error_to_page(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(worker) = current_worker_id(scope) else {
        return;
    };
    let open = STATE.with(|cell| {
        cell.borrow()
            .workers
            .get(&worker)
            .is_some_and(|entry| !entry.terminated)
    });
    if !open {
        return;
    }
    let message = arguments.get(0).to_rust_string_lossy(scope);
    let filename = arguments.get(1).to_rust_string_lossy(scope);
    let lineno = arguments.get(2).number_value(scope).unwrap_or(0.0).max(0.0) as u32;
    let colno = arguments.get(3).number_value(scope).unwrap_or(0.0).max(0.0) as u32;
    if let Some(thread) = current_threaded() {
        if thread.terminated.load(std::sync::atomic::Ordering::SeqCst) {
            return;
        }
        thread.creator_inbox.push(InboxEvent::Error {
            worker: thread.local_id,
            message,
            filename,
            lineno,
            colno,
        });
        return;
    }
    STATE.with(|cell| {
        cell.borrow_mut().to_page.push_back(PageEvent::Error {
            worker,
            message,
            filename,
            lineno,
            colno,
        });
    });
}

/// Runs `__zipWorkerClose` of a worker: stops its tasks but keeps its queue.
pub(crate) fn worker_close(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(worker) = current_worker_id(scope) else {
        return;
    };
    if let Some(thread) = current_threaded() {
        thread
            .closed
            .store(true, std::sync::atomic::Ordering::SeqCst);
        STATE.with(|cell| {
            if let Some(entry) = cell.borrow_mut().workers.get_mut(&worker) {
                entry.closed = true;
            }
        });
        thread.creator_inbox.push(InboxEvent::ClearTimers {
            worker: thread.local_id,
        });
        crate::worker::locks_release_owner(scope, worker);
        STATE.with(|cell| {
            cell.borrow_mut()
                .timers
                .retain(|_, timer| timer.worker != worker);
        });
        return;
    }
    STATE.with(|cell| {
        if let Some(entry) = cell.borrow_mut().workers.get_mut(&worker) {
            entry.closed = true;
        }
    });
    crate::worker::locks_release_owner(scope, worker);
    clear_worker_timers(scope, worker);
}

/// Runs `__zipWorkerPostToWorker` on the page: queues a message for a worker.
pub(crate) fn worker_post_to_worker(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(raw) = arguments.get(0).number_value(scope) else {
        return;
    };
    if !raw.is_finite() || raw <= 0.0 {
        return;
    }
    let worker = raw as u64;
    let (open, thread) = STATE.with(|cell| {
        let state = cell.borrow();
        let entry = state.workers.get(&worker);
        (
            entry.is_some_and(|entry| !entry.closed && !entry.terminated),
            entry.and_then(|entry| entry.thread.clone()),
        )
    });
    if !open {
        return;
    }
    let ports = read_ports(scope, arguments.get(3));
    let data = match serialize_message(scope, arguments.get(1)) {
        Encoded::Ok(data) => data,
        Encoded::CloneError => {
            post_failure(scope);
            return;
        }
        Encoded::Thrown => return,
    };
    detach_transfer_list(scope, arguments.get(2));
    let client = arguments
        .get(4)
        .number_value(scope)
        .filter(|value| value.is_finite() && *value > 0.0)
        .map(|value| value as u64)
        .unwrap_or(0);
    if let Some(thread) = thread {
        if thread.terminated.load(std::sync::atomic::Ordering::SeqCst) {
            return;
        }
        let ports = endpoint_ids(&ports);
        super::port::bind_incoming(&thread, &ports);
        thread.inbox.push(InboxEvent::ToSelf {
            client: (client > 0).then_some(client),
            data,
            ports,
        });
        return;
    }
    STATE.with(|cell| {
        cell.borrow_mut()
            .to_worker
            .push_back((worker, client, data, ports));
    });
}

/// Runs `__zipDetachBuffer`: detaches one transferred ArrayBuffer.
pub(crate) fn worker_detach_buffer(
    _scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    if let Ok(buffer) = Local::<v8::ArrayBuffer>::try_from(arguments.get(0)) {
        let _ = buffer.detach(None);
    }
}

/// Reports whether a worker runs on its own OS thread.
pub(crate) fn worker_is_threaded(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(raw) = arguments.get(0).number_value(scope) else {
        return;
    };
    if !raw.is_finite() || raw <= 0.0 {
        return;
    }
    let worker = raw as u64;
    let threaded = STATE.with(|cell| {
        cell.borrow()
            .workers
            .get(&worker)
            .is_some_and(|entry| entry.thread.is_some())
    });
    return_value.set(v8::Boolean::new(scope, threaded).into());
}
