//! The engine side of `RTCIceTransport`: the ICE agent of `zip-net` behind the
//! [`IceBridge`] trait that `zip-js` declares.
//!
//! One bridge belongs to one realm. The agent worker polls the UDP sockets on
//! its own thread and queues events; [`ScriptRealm::pump`](zip_js::ScriptRealm::pump)
//! takes one event per step and dispatches it to the transport object.

use std::sync::Arc;
use zip_js::{IceBridge, IceCandidate, IceEvent, IceParameters};
use zip_net::ice;

/// Per-realm ICE transports over [`zip_net::ice::IceNetwork`].
pub(crate) struct EngineIce {
    /// The shared agent network of this realm.
    network: Arc<ice::IceNetwork>,
}

impl EngineIce {
    /// Creates a bridge with no transport and no worker thread yet.
    pub(crate) fn new() -> Self {
        Self {
            network: Arc::new(ice::IceNetwork::new()),
        }
    }
}

impl IceBridge for EngineIce {
    fn create(&self) -> u64 {
        self.network.create()
    }

    fn gather(&self, id: u64, policy: &str) {
        self.network.gather(id, policy);
    }

    fn start(&self, id: u64, local: IceParameters, remote: IceParameters, role: &str) {
        self.network.start(
            id,
            ice::Parameters {
                username_fragment: local.username_fragment,
                password: local.password,
            },
            ice::Parameters {
                username_fragment: remote.username_fragment,
                password: remote.password,
            },
            role,
        );
    }

    fn add_remote_candidate(&self, id: u64, candidate: IceCandidate) -> bool {
        self.network.add_remote_candidate(
            id,
            ice::Candidate {
                foundation: candidate.foundation,
                component: candidate.component,
                protocol: candidate.protocol,
                priority: candidate.priority,
                address: candidate.address,
                port: candidate.port,
                kind: candidate.kind,
                related_address: candidate.related_address,
                related_port: candidate.related_port,
                candidate: candidate.candidate,
            },
        )
    }

    fn stop(&self, id: u64) {
        self.network.stop(id);
    }

    fn poll(&self) {
        self.network.poll();
    }

    fn take_event(&self) -> Option<IceEvent> {
        self.network.take_event().map(|event| match event {
            ice::Event::Candidate {
                transport,
                candidate,
            } => IceEvent::Candidate {
                transport,
                candidate: candidate.map(into_candidate),
            },
            ice::Event::GatheringState { transport, state } => IceEvent::GatheringState {
                transport,
                state: state.to_owned(),
            },
            ice::Event::State { transport, state } => IceEvent::State {
                transport,
                state: state.to_owned(),
            },
            ice::Event::SelectedPair {
                transport,
                local,
                remote,
            } => IceEvent::SelectedPair {
                transport,
                local: into_candidate(local),
                remote: into_candidate(remote),
            },
            ice::Event::Error { transport, message } => IceEvent::Error { transport, message },
        })
    }
}

/// Converts one candidate of the agent into the bridge form.
fn into_candidate(candidate: ice::Candidate) -> IceCandidate {
    IceCandidate {
        foundation: candidate.foundation,
        component: candidate.component,
        protocol: candidate.protocol,
        priority: candidate.priority,
        address: candidate.address,
        port: candidate.port,
        kind: candidate.kind,
        related_address: candidate.related_address,
        related_port: candidate.related_port,
        username_fragment: None,
        candidate: candidate.candidate,
    }
}
