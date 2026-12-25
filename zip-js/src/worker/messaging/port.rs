//! Message ports that cross a worker thread boundary.
//!
//! Each transferred port is an endpoint with two sides. A side belongs to one
//! realm, and the endpoint registry remembers the inbox of each side so a
//! message posted on one side reaches the realm of the other side on its own
//! thread even when the sender is busy.

use std::collections::HashMap;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, LazyLock, Mutex};

use v8::{FunctionCallbackArguments, PinScope, ReturnValue, Value};

use super::super::state::PortTarget;
use super::super::thread::{
    InboxEvent, RealmInbox, ThreadedWorker, current_threaded, deliver_port_event, realm_inbox,
};
use super::serialize::{Encoded, serialize_message};

/// A port endpoint with the inbox that serves each of its two sides.
struct Endpoint {
    inboxes: Mutex<[Option<Arc<RealmInbox>>; 2]>,
}

impl Endpoint {
    fn new() -> Self {
        Self {
            inboxes: Mutex::new([None, None]),
        }
    }
}

struct EndpointRegistry {
    next: AtomicU32,
    endpoints: Mutex<HashMap<u32, Arc<Endpoint>>>,
}

static REGISTRY: LazyLock<EndpointRegistry> = LazyLock::new(|| EndpointRegistry {
    next: AtomicU32::new(1),
    endpoints: Mutex::new(HashMap::new()),
});

/// Encodes an endpoint and a side into one port descriptor.
pub(super) fn encode_port(endpoint: u32, side: u8) -> u32 {
    endpoint.wrapping_mul(2).wrapping_add(u32::from(side & 1))
}

/// Decodes an endpoint and a side from one port descriptor.
pub(super) fn decode_port(descriptor: u32) -> (u32, u8) {
    (descriptor >> 1, (descriptor & 1) as u8)
}

fn endpoint_of(endpoint: u32) -> Option<Arc<Endpoint>> {
    REGISTRY
        .endpoints
        .lock()
        .ok()
        .and_then(|endpoints| endpoints.get(&endpoint).cloned())
}

fn bind_side_inbox(endpoint: u32, side: u8, inbox: Arc<RealmInbox>) {
    let Some(entry) = endpoint_of(endpoint) else {
        return;
    };
    if let Ok(mut inboxes) = entry.inboxes.lock() {
        inboxes[usize::from(side & 1)] = Some(inbox);
    }
}

fn current_inbox() -> Arc<RealmInbox> {
    match current_threaded() {
        Some(thread) => thread.inbox.clone(),
        None => realm_inbox(),
    }
}

/// Binds every transferred port side to the target worker thread inbox.
pub(super) fn bind_incoming(thread: &Arc<ThreadedWorker>, ports: &[u32]) {
    for descriptor in ports {
        let (endpoint, side) = decode_port(*descriptor);
        bind_side_inbox(endpoint, side, thread.inbox.clone());
    }
}

/// Binds every transferred port side to the creator realm inbox.
pub(super) fn bind_to_creator(thread: &Arc<ThreadedWorker>, ports: &[u32]) {
    for descriptor in ports {
        let (endpoint, side) = decode_port(*descriptor);
        bind_side_inbox(endpoint, side, thread.creator_inbox.clone());
    }
}

/// Delivers one port message in the realm that owns the target side.
pub(crate) fn deliver_port_message(
    scope: &mut PinScope<'_, '_>,
    endpoint: u32,
    side: u8,
    data: Vec<u8>,
    ports: Vec<u32>,
) {
    deliver_port_event(scope, endpoint, side, data, ports);
}

/// Runs `__zipPortNew`: creates a port endpoint and returns its identifier.
pub(crate) fn port_new(
    _scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let endpoint = REGISTRY.next.fetch_add(1, Ordering::Relaxed);
    if let Ok(mut endpoints) = REGISTRY.endpoints.lock() {
        endpoints.insert(endpoint, Arc::new(Endpoint::new()));
    }
    return_value.set(v8::Number::new(_scope, f64::from(endpoint)).into());
}

/// Runs `__zipPortBind`: binds one port side to an inbox.
pub(crate) fn port_bind(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(endpoint) = arguments.get(0).number_value(scope) else {
        return;
    };
    if !endpoint.is_finite() || endpoint <= 0.0 {
        return;
    }
    let side = arguments
        .get(1)
        .number_value(scope)
        .filter(|side| *side == 1.0)
        .map_or(0u8, |_| 1u8);
    bind_side_inbox(endpoint as u32, side, current_inbox());
}

/// Runs `__zipPortPost`: sends one message to the other side of a port.
pub(crate) fn port_post(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(endpoint) = arguments.get(0).number_value(scope) else {
        return;
    };
    if !endpoint.is_finite() || endpoint <= 0.0 {
        return;
    }
    let endpoint = endpoint as u32;
    let side = arguments
        .get(1)
        .number_value(scope)
        .filter(|side| *side == 1.0)
        .map_or(0u8, |_| 1u8);
    let ports: Vec<u32> = super::messages::read_ports(scope, arguments.get(3))
        .into_iter()
        .filter_map(|port| match port {
            PortTarget::Endpoint(descriptor) => Some(descriptor),
            PortTarget::Local(_) => None,
        })
        .collect();
    let data = match serialize_message(scope, arguments.get(2)) {
        Encoded::Ok(data) => data,
        Encoded::CloneError => {
            super::messages::post_failure(scope);
            return;
        }
        Encoded::Thrown => return,
    };
    let target_side = 1 - side;
    let Some(entry) = endpoint_of(endpoint) else {
        return;
    };
    let target_inbox = entry
        .inboxes
        .lock()
        .ok()
        .and_then(|inboxes| inboxes[usize::from(target_side)].clone());
    let Some(target_inbox) = target_inbox else {
        return;
    };
    for descriptor in &ports {
        let (carried_endpoint, carried_side) = decode_port(*descriptor);
        bind_side_inbox(carried_endpoint, carried_side, target_inbox.clone());
    }
    target_inbox.push(InboxEvent::PortMessage {
        endpoint,
        side: target_side,
        data,
        ports,
    });
}
