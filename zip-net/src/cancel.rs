//! A stop token for one request that is already on the wire.

use std::net::{Shutdown, TcpStream};
use std::sync::{Arc, Mutex};

/// A shared token that stops one request in flight.
///
/// The token holds a clone of the open socket of the request. A cancel closes
/// that socket, so a worker blocked in a read wakes up at once and the server
/// sees the connection close.
#[derive(Clone, Default)]
pub struct CancelToken {
    state: Arc<Mutex<CancelState>>,
}

#[derive(Default)]
struct CancelState {
    cancelled: bool,
    stream: Option<TcpStream>,
}

impl CancelToken {
    /// Creates a token that no one has cancelled yet.
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    /// Marks the request cancelled and closes its open socket.
    pub fn cancel(&self) {
        let mut state = self.state.lock().unwrap_or_else(|error| error.into_inner());
        state.cancelled = true;
        if let Some(stream) = state.stream.take() {
            let _ = stream.shutdown(Shutdown::Both);
        }
    }

    /// Reports whether someone cancelled the request.
    #[must_use]
    pub fn is_cancelled(&self) -> bool {
        self.state
            .lock()
            .map(|state| state.cancelled)
            .unwrap_or(true)
    }

    /// Keeps a clone of the socket so a later cancel closes it.
    pub(crate) fn attach(&self, stream: &TcpStream) -> Result<(), std::io::Error> {
        let clone = stream.try_clone()?;
        let mut state = self.state.lock().unwrap_or_else(|error| error.into_inner());
        if state.cancelled {
            let _ = clone.shutdown(Shutdown::Both);
            return Err(std::io::Error::other("the request was cancelled"));
        }
        state.stream = Some(clone);
        Ok(())
    }
}
