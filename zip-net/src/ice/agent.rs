//! The state machine of the ICE network: reads the sockets and runs the checks.

use super::stun::{self, Role};
use super::{Event, Inner, MAX_EVENTS, MAX_PENDING, Pending, State, Transport};
use std::net::SocketAddr;

/// Most passes over the transports in one poll.
const ROUNDS: usize = 8;

/// Runs the checks until nothing moves, so a loopback pair connects in one poll.
pub(super) fn step(inner: &Inner, state: &mut State) {
    for _ in 0..ROUNDS {
        let mut progress = false;
        for (id, transport) in state.transports.iter_mut() {
            if transport.closed {
                continue;
            }
            progress |= drain(inner, *id, transport);
            progress |= send_checks(transport);
        }
        if !progress {
            break;
        }
    }
}

/// Queues one event, dropping the oldest when the queue is full.
pub(super) fn push(inner: &Inner, event: Event) {
    if let Ok(mut events) = inner.events.lock() {
        while events.len() >= MAX_EVENTS {
            events.pop_front();
        }
        events.push_back(event);
    }
}

/// Drains the socket of one transport and returns whether a packet arrived.
fn drain(inner: &Inner, id: u64, transport: &mut Transport) -> bool {
    let Some(socket) = transport.socket.take() else {
        return false;
    };
    let mut received = false;
    let mut buffer = [0u8; 1500];
    while let Ok((length, source)) = socket.recv_from(&mut buffer) {
        received = true;
        handle_packet(inner, id, transport, &socket, &buffer[..length], source);
    }
    transport.socket = Some(socket);
    received
}

/// Sends the connectivity checks of a transport when no check is in flight.
fn send_checks(transport: &mut Transport) -> bool {
    if !transport.started
        || transport.connected
        || !transport.pending.is_empty()
        || transport.remote_candidates.is_empty()
    {
        return false;
    }
    let Some(local) = transport.local_candidate.clone() else {
        return false;
    };
    let Some(socket) = transport.socket.take() else {
        return false;
    };
    let targets: Vec<_> = transport.remote_candidates.clone();
    let mut sent = false;
    for remote in targets {
        let tid = next_tid(transport);
        let message = stun::encode_request(
            tid,
            &format!(
                "{}:{}",
                transport.remote.username_fragment, transport.local.username_fragment
            ),
            local.priority,
            if transport.controlling {
                Role::Controlling
            } else {
                Role::Controlled
            },
            transport.tie_breaker,
            transport.controlling,
            &transport.remote.password,
        );
        if let Ok(address) = format!("{}:{}", remote.address, remote.port).parse::<SocketAddr>() {
            if socket.send_to(&message, address).is_ok() {
                sent = true;
            }
        }
        if transport.pending.len() >= MAX_PENDING {
            transport.pending.remove(0);
        }
        transport.pending.push(Pending {
            tid,
            remote,
            use_candidate: transport.controlling,
        });
    }
    transport.socket = Some(socket);
    sent
}

/// Handles one datagram that arrived on the socket of a transport.
fn handle_packet(
    inner: &Inner,
    id: u64,
    transport: &mut Transport,
    socket: &std::net::UdpSocket,
    raw: &[u8],
    source: SocketAddr,
) {
    let Some(message) = stun::decode(raw) else {
        return;
    };
    let source_address = source.ip().to_string();
    let remote = transport
        .remote_candidates
        .iter()
        .find(|candidate| candidate.address == source_address && candidate.port == source.port())
        .cloned();
    match message.kind {
        stun::KIND_REQUEST => {
            let Some(remote) = remote else {
                return;
            };
            let expected = format!(
                "{}:{}",
                transport.local.username_fragment, transport.remote.username_fragment
            );
            if message.username.as_deref() != Some(expected.as_str()) {
                return;
            }
            let our_role = if transport.controlling {
                Role::Controlling
            } else {
                Role::Controlled
            };
            if let Some((peer_role, peer_tie)) = message.role()
                && peer_role == our_role
                && peer_tie > transport.tie_breaker
            {
                transport.controlling = !transport.controlling;
            }
            let response = stun::encode_success(message.tid, &transport.local.password);
            let _ = socket.send_to(&response, source);
            if message.use_candidate && !transport.controlling {
                connect(inner, id, transport, remote);
            }
        }
        stun::KIND_RESPONSE => {
            let Some(index) = transport
                .pending
                .iter()
                .position(|pending| pending.tid == message.tid)
            else {
                return;
            };
            let pending = transport.pending.remove(index);
            if pending.use_candidate && transport.controlling {
                connect(inner, id, transport, pending.remote);
            }
        }
        _ => {
            if let Some(index) = transport
                .pending
                .iter()
                .position(|pending| pending.tid == message.tid)
            {
                transport.pending.remove(index);
            }
        }
    }
}

/// Selects a pair and reports the selected-pair and connected events.
fn connect(inner: &Inner, id: u64, transport: &mut Transport, remote: super::Candidate) {
    if transport.connected {
        return;
    }
    let Some(local) = transport.local_candidate.clone() else {
        return;
    };
    transport.connected = true;
    transport.pending.clear();
    transport.selected = Some((local.clone(), remote.clone()));
    push(
        inner,
        Event::SelectedPair {
            transport: id,
            local,
            remote,
        },
    );
    push(
        inner,
        Event::State {
            transport: id,
            state: "connected",
        },
    );
}

/// Returns a fresh 96-bit transaction identifier for the next check.
fn next_tid(transport: &mut Transport) -> [u8; 12] {
    transport.next_tid = transport.next_tid.wrapping_add(1);
    let mut tid = [0u8; 12];
    tid[4..12].copy_from_slice(&transport.next_tid.to_be_bytes());
    tid
}
