//! Host-facing types of the WebRTC ICE module.

/// One ICE candidate as the host carries it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct IceCandidate {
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
    /// The username fragment the candidate belongs to.
    pub username_fragment: Option<String>,
    /// The candidate attribute line, without the leading `a=`.
    pub candidate: String,
}

/// The ICE credentials of one side of a transport.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct IceParameters {
    /// The username fragment.
    pub username_fragment: String,
    /// The password.
    pub password: String,
    /// Whether the peer is an ICE Lite implementation.
    pub ice_lite: bool,
}

/// One event a host reports for an ICE transport.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum IceEvent {
    /// A local candidate was gathered, or `None` at the end of gathering.
    Candidate {
        /// The transport identifier.
        transport: u64,
        /// The gathered candidate, or `None` for end-of-candidates.
        candidate: Option<IceCandidate>,
    },
    /// The gathering state changed.
    GatheringState {
        /// The transport identifier.
        transport: u64,
        /// The new gathering state.
        state: String,
    },
    /// The transport state changed.
    State {
        /// The transport identifier.
        transport: u64,
        /// The new transport state.
        state: String,
    },
    /// A candidate pair was selected for sending.
    SelectedPair {
        /// The transport identifier.
        transport: u64,
        /// The local candidate of the pair.
        local: IceCandidate,
        /// The remote candidate of the pair.
        remote: IceCandidate,
    },
    /// The transport reported an error.
    Error {
        /// The transport identifier.
        transport: u64,
        /// The error text.
        message: String,
    },
}

/// The transport under `RTCIceTransport`.
///
/// The host owns the sockets and the checks. The realm owns the objects and
/// the events. `zip-js` opens no socket, so every control call reaches the
/// host through this trait and every event comes back through
/// [`IceBridge::take_event`] on [`ScriptRealm::pump`](crate::ScriptRealm::pump).
pub trait IceBridge {
    /// Creates one transport and returns its identifier.
    fn create(&self) -> u64;
    /// Starts gathering for one transport, with `"all"` or `"relay"` policy.
    fn gather(&self, id: u64, policy: &str);
    /// Starts the connectivity checks of one transport.
    fn start(&self, id: u64, local: IceParameters, remote: IceParameters, role: &str);
    /// Adds one remote candidate and returns whether it was accepted.
    fn add_remote_candidate(&self, id: u64, candidate: IceCandidate) -> bool;
    /// Stops one transport.
    fn stop(&self, id: u64);
    /// Advances the sockets and the checks of every transport.
    fn poll(&self) {}
    /// Takes the next event that arrived since the last call.
    fn take_event(&self) -> Option<IceEvent>;
}
