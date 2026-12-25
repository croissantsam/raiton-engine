//! A small ICE agent for `RTCIceTransport`.
//!
//! The agent opens one UDP socket per transport on the IPv4 loopback address,
//! forms a host candidate, and runs STUN Binding checks between two transports
//! that share the process. It covers what the `webrtc-ice/` suite exercises:
//! host candidate gathering, gathering state, start and role handling, remote
//! candidate parsing by the caller, connectivity checks, role conflict
//! resolution, the selected candidate pair and `stop()`.
//!
//! The limits are deliberate: one IPv4 host candidate, no STUN or TURN server
//! gathering (no server-reflexive or relay candidate), no peer-reflexive
//! candidate and no media transport. The worker thread runs on real time and
//! polls every few milliseconds.

mod agent;
mod stun;

use std::collections::{HashMap, VecDeque};
use std::net::UdpSocket;
use std::sync::{Arc, Mutex};

/// One ICE candidate.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Candidate {
    /// The foundation of the candidate.
    pub foundation: String,
    /// The component identifier: `1` for RTP, `2` for RTCP.
    pub component: u16,
    /// The transport protocol, such as `udp`.
    pub protocol: String,
    /// The candidate priority.
    pub priority: u32,
    /// The connection address.
    pub address: String,
    /// The connection port.
    pub port: u16,
    /// The candidate type: `host`, `srflx`, `prflx` or `relay`.
    pub kind: String,
    /// The related address, for a derived candidate.
    pub related_address: Option<String>,
    /// The related port, for a derived candidate.
    pub related_port: Option<u16>,
    /// The candidate attribute line, without the leading `a=`.
    pub candidate: String,
}

/// The local or remote ICE credentials of one transport.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Parameters {
    /// The username fragment.
    pub username_fragment: String,
    /// The password.
    pub password: String,
}

/// One event a transport reports to its page object.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Event {
    /// A local candidate was gathered, or `None` when gathering ended.
    Candidate {
        /// The transport identifier.
        transport: u64,
        /// The candidate, or `None` for the end-of-candidates signal.
        candidate: Option<Candidate>,
    },
    /// The gathering state changed to the named value.
    GatheringState {
        /// The transport identifier.
        transport: u64,
        /// The new gathering state.
        state: &'static str,
    },
    /// The transport state changed to the named value.
    State {
        /// The transport identifier.
        transport: u64,
        /// The new transport state.
        state: &'static str,
    },
    /// A candidate pair was selected for sending.
    SelectedPair {
        /// The transport identifier.
        transport: u64,
        /// The local candidate of the pair.
        local: Candidate,
        /// The remote candidate of the pair.
        remote: Candidate,
    },
    /// The transport reported an error.
    Error {
        /// The transport identifier.
        transport: u64,
        /// The error text.
        message: String,
    },
}

/// The ICE transports of one realm.
///
/// The sockets and the checks advance on [`IceNetwork::poll`], which the page
/// pump calls on the thread that runs the page scripts.
pub struct IceNetwork {
    /// State shared by the methods of the network.
    pub(super) inner: Arc<Inner>,
}

/// State shared by the methods of the network.
pub(super) struct Inner {
    /// The transports, by identifier.
    pub(super) state: Mutex<State>,
    /// Events that no page took yet, bounded to [`MAX_EVENTS`].
    pub(super) events: Mutex<VecDeque<Event>>,
}

/// All transports of one network.
pub(super) struct State {
    /// The next transport identifier.
    pub(super) next_id: u64,
    /// The transports, by identifier.
    pub(super) transports: HashMap<u64, Transport>,
}

/// One ICE transport.
pub(super) struct Transport {
    /// The UDP socket of the local host candidate, once gathered.
    pub(super) socket: Option<UdpSocket>,
    /// The local candidate, once gathered.
    pub(super) local_candidate: Option<Candidate>,
    /// The remote candidates the page added.
    pub(super) remote_candidates: Vec<Candidate>,
    /// The local credentials.
    pub(super) local: Parameters,
    /// The remote credentials.
    pub(super) remote: Parameters,
    /// Whether the page started the transport.
    pub(super) started: bool,
    /// Whether a pair is selected and checks completed.
    pub(super) connected: bool,
    /// Whether the page stopped the transport.
    pub(super) closed: bool,
    /// Whether `gather` already ran.
    pub(super) gathered: bool,
    /// Whether the local credentials belong to an earlier `start`.
    pub(super) has_remote: bool,
    /// Whether this side is controlling.
    pub(super) controlling: bool,
    /// The role tie-breaker.
    pub(super) tie_breaker: u64,
    /// The outstanding checks, keyed by transaction identifier.
    pub(super) pending: Vec<Pending>,
    /// The next transaction counter.
    pub(super) next_tid: u64,
    /// The selected pair, once connected.
    pub(super) selected: Option<(Candidate, Candidate)>,
}

/// One outgoing check that waits for its response.
pub(super) struct Pending {
    /// The transaction identifier.
    pub(super) tid: [u8; 12],
    /// The remote candidate the check was sent to.
    pub(super) remote: Candidate,
    /// Whether the check carried `USE-CANDIDATE`.
    pub(super) use_candidate: bool,
}

/// Most events a network keeps before the page takes them.
const MAX_EVENTS: usize = 1024;
/// Most remote candidates one transport keeps.
pub(super) const MAX_REMOTE_CANDIDATES: usize = 16;
/// Most outstanding checks one transport keeps.
pub(super) const MAX_PENDING: usize = 32;

impl IceNetwork {
    /// Creates a network with no transport and no worker thread.
    #[must_use]
    pub fn new() -> Self {
        Self {
            inner: Arc::new(Inner {
                state: Mutex::new(State {
                    next_id: 1,
                    transports: HashMap::new(),
                }),
                events: Mutex::new(VecDeque::new()),
            }),
        }
    }

    /// Creates one transport and returns its identifier.
    pub fn create(&self) -> u64 {
        let Ok(mut state) = self.inner.state.lock() else {
            return 0;
        };
        let id = state.next_id;
        state.next_id = state.next_id.wrapping_add(1).max(1);
        state.transports.insert(
            id,
            Transport {
                socket: None,
                local_candidate: None,
                remote_candidates: Vec::new(),
                local: Parameters::default(),
                remote: Parameters::default(),
                started: false,
                connected: false,
                closed: false,
                gathered: false,
                has_remote: false,
                controlling: false,
                tie_breaker: 0,
                pending: Vec::new(),
                next_tid: 0,
                selected: None,
            },
        );
        id
    }

    /// Starts gathering for one transport.
    ///
    /// `policy` is `"all"` or `"relay"`. With `"relay"` and no TURN server the
    /// transport gathers no candidate and immediately reports completion.
    pub fn gather(&self, id: u64, policy: &str) {
        let Ok(mut state) = self.inner.state.lock() else {
            return;
        };
        let Some(transport) = state.transports.get_mut(&id) else {
            return;
        };
        if transport.closed || transport.gathered {
            return;
        }
        transport.gathered = true;
        if policy == "relay" {
            agent::push(
                &self.inner,
                Event::Candidate {
                    transport: id,
                    candidate: None,
                },
            );
            agent::push(
                &self.inner,
                Event::GatheringState {
                    transport: id,
                    state: "complete",
                },
            );
            return;
        }
        let candidate = match bind_host_candidate() {
            Ok((socket, candidate)) => {
                transport.socket = Some(socket);
                transport.local_candidate = Some(candidate.clone());
                Some(candidate)
            }
            Err(message) => {
                agent::push(
                    &self.inner,
                    Event::Error {
                        transport: id,
                        message,
                    },
                );
                None
            }
        };
        agent::push(
            &self.inner,
            Event::Candidate {
                transport: id,
                candidate,
            },
        );
        agent::push(
            &self.inner,
            Event::Candidate {
                transport: id,
                candidate: None,
            },
        );
        agent::push(
            &self.inner,
            Event::GatheringState {
                transport: id,
                state: "complete",
            },
        );
    }

    /// Starts connectivity checks for one transport.
    ///
    /// When the remote credentials differ from those of an earlier start, the
    /// remote candidates and the selected pair are flushed.
    pub fn start(&self, id: u64, local: Parameters, remote: Parameters, role: &str) {
        let Ok(mut state) = self.inner.state.lock() else {
            return;
        };
        let Some(transport) = state.transports.get_mut(&id) else {
            return;
        };
        if transport.closed {
            return;
        }
        let changed = transport.has_remote
            && (transport.remote.username_fragment != remote.username_fragment
                || transport.remote.password != remote.password);
        if changed {
            transport.remote_candidates.clear();
            transport.selected = None;
            transport.connected = false;
            transport.pending.clear();
        }
        transport.local = local;
        transport.remote = remote;
        transport.has_remote = true;
        transport.started = true;
        transport.controlling = role == "controlling";
        if transport.tie_breaker == 0 {
            transport.tie_breaker = next_tie_breaker();
        }
    }

    /// Advances the sockets and the checks of every transport.
    pub fn poll(&self) {
        let Ok(mut state) = self.inner.state.lock() else {
            return;
        };
        agent::step(&self.inner, &mut state);
    }

    /// Adds one remote candidate to a transport and starts checks if ready.
    ///
    /// Returns `false` when the transport does not exist or is closed.
    pub fn add_remote_candidate(&self, id: u64, candidate: Candidate) -> bool {
        let Ok(mut state) = self.inner.state.lock() else {
            return false;
        };
        let Some(transport) = state.transports.get_mut(&id) else {
            return false;
        };
        if transport.closed {
            return false;
        }
        let duplicate = transport.remote_candidates.iter().any(|existing| {
            existing.address == candidate.address && existing.port == candidate.port
        });
        if !duplicate && transport.remote_candidates.len() < MAX_REMOTE_CANDIDATES {
            transport.remote_candidates.push(candidate);
        }
        true
    }

    /// Stops one transport and releases its socket.
    pub fn stop(&self, id: u64) {
        let Ok(mut state) = self.inner.state.lock() else {
            return;
        };
        if let Some(transport) = state.transports.get_mut(&id) {
            transport.closed = true;
            transport.socket = None;
            transport.selected = None;
            transport.connected = false;
            transport.pending.clear();
        }
    }

    /// Moves the events that arrived since the last call into `into`.
    pub fn take_events(&self, into: &mut Vec<Event>) {
        if let Ok(mut events) = self.inner.events.lock() {
            while let Some(event) = events.pop_front() {
                into.push(event);
            }
        }
    }

    /// Takes the next event that arrived since the last call.
    pub fn take_event(&self) -> Option<Event> {
        self.inner
            .events
            .lock()
            .ok()
            .and_then(|mut events| events.pop_front())
    }
}

impl Default for IceNetwork {
    fn default() -> Self {
        Self::new()
    }
}

/// Binds one IPv4 loopback socket and forms its host candidate.
fn bind_host_candidate() -> Result<(UdpSocket, Candidate), String> {
    let socket = UdpSocket::bind("127.0.0.1:0")
        .map_err(|error| format!("the ICE socket failed: {error}"))?;
    if let Err(error) = socket.set_nonblocking(true) {
        return Err(format!("the ICE socket failed: {error}"));
    }
    let address = socket
        .local_addr()
        .map_err(|error| format!("the ICE socket failed: {error}"))?;
    let port = address.port();
    let candidate = Candidate {
        foundation: "1".to_owned(),
        component: 1,
        protocol: "udp".to_owned(),
        priority: 2_130_706_431,
        address: "127.0.0.1".to_owned(),
        port,
        kind: "host".to_owned(),
        related_address: None,
        related_port: None,
        candidate: format!("candidate:1 1 udp 2130706431 127.0.0.1 {port} typ host"),
    };
    Ok((socket, candidate))
}

/// Returns a fresh role tie-breaker.
fn next_tie_breaker() -> u64 {
    use std::time::{SystemTime, UNIX_EPOCH};
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos() as u64)
        .unwrap_or(0);
    nanos ^ (std::process::id() as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15)
}
