use super::timers::clear_worker_timers;
use super::*;

/// Returns the shared object that holds the Web Locks state of the realm.
pub(crate) fn locks_bus(scope: &mut PinScope<'_, '_>) -> Option<Global<v8::Object>> {
    let existing = STATE.with(|cell| {
        cell.borrow()
            .locks_bus
            .as_ref()
            .map(|handle| Global::new(scope, Local::new(scope, handle)))
    });
    if existing.is_some() {
        return existing;
    }
    let bus = v8::Object::new(scope);
    let handle = Global::new(scope, bus);
    STATE.with(|cell| cell.borrow_mut().locks_bus = Some(Global::new(scope, bus)));
    Some(handle)
}

/// Returns the identifier of the agent that owns the current realm.
pub(crate) fn lock_owner(scope: &PinScope<'_, '_>) -> u64 {
    current_worker_id(scope).unwrap_or_else(crate::realm_local::active_realm_id)
}

/// Stores the function that releases the locks of one terminated agent.
pub(crate) fn locks_set_release(scope: &mut PinScope<'_, '_>, function: Local<'_, Function>) {
    STATE.with(|cell| cell.borrow_mut().locks_release = Some(Global::new(scope, function)));
}

/// Releases the locks held by one terminated worker and wakes the next waiters.
pub(crate) fn locks_release_owner(scope: &mut PinScope<'_, '_>, owner: u64) {
    let function = STATE.with(|cell| {
        cell.borrow()
            .locks_release
            .as_ref()
            .map(|handle| Local::new(scope, handle))
    });
    let Some(function) = function else {
        return;
    };
    let argument = v8::Number::new(scope, owner as f64).into();
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    function.call(&try_catch, v8::undefined(&try_catch).into(), &[argument]);
}

pub(crate) fn broadcast_register(scope: &mut PinScope<'_, '_>, name: &str) -> u64 {
    let context = scope.get_current_context();
    let handle = Global::new(scope, context);
    STATE.with(|cell| {
        let mut state = cell.borrow_mut();
        state.next_broadcast_id += 1;
        let id = state.next_broadcast_id;
        state.broadcast_channels.insert(
            id,
            crate::worker::state::BroadcastChannelState {
                name: name.to_owned(),
                context: handle,
                closed: false,
            },
        );
        id
    })
}

/// Posts one broadcast message, or returns `false` on a clone failure.
pub(crate) fn broadcast_send(
    scope: &mut PinScope<'_, '_>,
    id: u64,
    value: Local<'_, Value>,
) -> bool {
    let data = match serialize_message(scope, value) {
        Encoded::Ok(data) => data,
        _ => return false,
    };
    STATE.with(|cell| {
        let mut state = cell.borrow_mut();
        let Some(name) = state
            .broadcast_channels
            .get(&id)
            .map(|entry| entry.name.clone())
        else {
            return;
        };
        let targets: Vec<u64> = state
            .broadcast_channels
            .iter()
            .filter(|(other, entry)| **other != id && !entry.closed && entry.name == name)
            .map(|(other, _)| *other)
            .collect();
        for target in targets {
            state.broadcast_queue.push_back((target, data.clone()));
        }
    });
    true
}

/// Marks a broadcast channel closed.
pub(crate) fn broadcast_close(id: u64) {
    STATE.with(|cell| {
        if let Some(entry) = cell.borrow_mut().broadcast_channels.get_mut(&id) {
            entry.closed = true;
        }
    });
}

/// Delivers one queued broadcast message into the realm of its channel.
pub(crate) fn deliver_broadcast(scope: &mut PinScope<'_, '_>, channel: u64, data: Vec<u8>) {
    let context = STATE.with(|cell| {
        let state = cell.borrow();
        let entry = state.broadcast_channels.get(&channel)?;
        if entry.closed {
            return None;
        }
        Some(Local::new(scope, &entry.context))
    });
    let Some(context) = context else {
        return;
    };
    let scope = &mut v8::ContextScope::new(scope, context);
    let global = scope.get_current_context().global(scope);
    let Some(function) = crate::js_modules::lookup(scope, "__zipBroadcastDeliverEvent") else {
        return;
    };
    let Ok(function) = Local::<Function>::try_from(function) else {
        return;
    };
    let Some(value) = deserialize_message(scope, &data) else {
        return;
    };
    let id = v8::Number::new(scope, channel as f64).into();
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    function.call(&try_catch, global.into(), &[id, value]);
}

/// Runs `__zipWorkerAddClient` on the page: registers one shared worker client
/// and fires its `connect` event in the worker realm.
pub(crate) fn worker_add_client(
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
    let exists = STATE.with(|cell| {
        cell.borrow()
            .workers
            .get(&worker)
            .is_some_and(|entry| !entry.terminated)
    });
    if !exists {
        return;
    }
    let client = STATE.with(|cell| {
        let mut state = cell.borrow_mut();
        state.next_client_id += 1;
        let client = state.next_client_id;
        state.shared_clients.insert(client, worker);
        client
    });
    let client_context = scope.get_current_context();
    STATE.with(|cell| {
        cell.borrow_mut()
            .client_contexts
            .insert(client, Global::new(scope, client_context));
    });
    crate::worker::state::with_worker_context(scope, worker, |scope| {
        let Some(host) = crate::js_modules::host(scope) else {
            return;
        };
        let Some(key) = string(scope, "__zipSharedWorkerConnect") else {
            return;
        };
        let Some(value) = host.get(scope, key.into()) else {
            return;
        };
        let Ok(function) = Local::<Function>::try_from(value) else {
            return;
        };
        let argument = Integer::new(scope, client as i32).into();
        let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
        let try_catch = try_catch.init();
        function.call(&try_catch, host.into(), &[argument]);
    });
    return_value.set(Integer::new(scope, client as i32).into());
}

/// Runs `__zipSharedWorkerLookup`: finds a shared worker by key in the state of
/// the page and its frames, and reports a mismatch with its options.
///
/// Returns `undefined` when no worker has the key; otherwise an array of the
/// worker id and `1` when the options differ, `0` when they match.
pub(crate) fn shared_worker_lookup(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let key = arguments.get(0).to_rust_string_lossy(scope);
    let is_module = arguments.get(1).boolean_value(scope);
    let credentials = arguments.get(2).to_rust_string_lossy(scope);
    let extended_lifetime = arguments.get(3).boolean_value(scope);
    let found = STATE.with(|cell| {
        cell.borrow().shared_registry.get(&key).map(|entry| {
            let mismatch = entry.is_module != is_module
                || entry.credentials != credentials
                || entry.extended_lifetime != extended_lifetime;
            (entry.id, mismatch)
        })
    });
    let Some((id, mismatch)) = found else {
        return;
    };
    let list = v8::Array::new(scope, 2);
    list.set_index(scope, 0, Integer::new(scope, id as i32).into());
    list.set_index(
        scope,
        1,
        Integer::new(scope, if mismatch { 1 } else { 0 }).into(),
    );
    return_value.set(list.into());
}

/// Runs `__zipSharedWorkerRegister`: records a new shared worker by its key.
pub(crate) fn shared_worker_register(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let key = arguments.get(0).to_rust_string_lossy(scope);
    let Some(raw) = arguments.get(1).number_value(scope) else {
        return;
    };
    if !raw.is_finite() || raw <= 0.0 {
        return;
    }
    let id = raw as u64;
    let is_module = arguments.get(2).boolean_value(scope);
    let credentials = arguments.get(3).to_rust_string_lossy(scope);
    let extended_lifetime = arguments.get(4).boolean_value(scope);
    STATE.with(|cell| {
        cell.borrow_mut().shared_registry.insert(
            key,
            crate::worker::state::SharedWorker {
                id,
                is_module,
                credentials,
                extended_lifetime,
            },
        );
    });
}

/// Runs `__zipWorkerTerminate` on the page: stops a worker and drops its queue.
pub(crate) fn worker_terminate(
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
    let target = STATE.with(|cell| {
        let mut state = cell.borrow_mut();
        let mut target = None;
        if let Some(entry) = state.workers.get_mut(&worker) {
            entry.closed = true;
            entry.terminated = true;
            target = entry.thread.clone();
        }
        state.to_worker.retain(|(id, _, _, _)| *id != worker);
        state
            .worker_timer_tokens
            .retain(|(owner, _), _| *owner != worker);
        state.timers.retain(|_, timer| timer.worker != worker);
        let removed: Vec<u64> = state
            .shared_clients
            .iter()
            .filter(|(_, owner)| **owner == worker)
            .map(|(client, _)| *client)
            .collect();
        state.shared_clients.retain(|_, owner| *owner != worker);
        for client in removed {
            state.client_contexts.remove(&client);
        }
        state.shared_registry.retain(|_, entry| entry.id != worker);
        state.to_page.retain(|event| match event {
            PageEvent::Message { worker: id, .. }
            | PageEvent::Error { worker: id, .. }
            | PageEvent::PlainError { worker: id } => *id != worker,
        });
        target
    });
    if let Some(thread) = target {
        thread.terminate();
    }
    crate::worker::locks_release_owner(scope, worker);
    clear_worker_timers(scope, worker);
}
