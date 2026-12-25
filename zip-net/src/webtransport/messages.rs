//! Messages exchanged between the session loop and its tasks.

use std::sync::{Arc, Mutex};
use tokio::sync::mpsc;

use quinn::{RecvStream, SendStream};

use super::types::WebTransportEvent;

/// Pushes one event into the queue of the host.
pub(super) fn emit(events: &Arc<Mutex<Vec<WebTransportEvent>>>, event: WebTransportEvent) {
    if let Ok(mut queue) = events.lock() {
        queue.push(event);
    }
}

/// The messages the tasks of one session send back to its main loop.
pub(super) enum WorkerMsg {
    IncomingBi {
        id: u32,
        send: SendStream,
        recv: RecvStream,
    },
    IncomingUni {
        id: u32,
        recv: RecvStream,
    },
    Data {
        id: u32,
        data: Vec<u8>,
    },
    RecvEnd {
        id: u32,
        error: Option<u32>,
    },
    StopSending {
        id: u32,
        error_code: u32,
    },
    CapsuleClose {
        code: u32,
        reason: String,
    },
    CapsuleDrain,
    Datagram(Vec<u8>),
    SessionEnd,
    ConnectionClosed(Option<String>),
}

/// An operation for the writer task of one stream.
pub(super) enum SendOp {
    Write(Vec<u8>),
    Finish,
    Reset(u64),
}

/// An operation for the reader task of one stream.
pub(super) enum RecvOp {
    Stop(u32),
}

/// The writer and reader channels of one local stream.
#[derive(Default)]
pub(super) struct StreamHandles {
    pub(super) writer: Option<mpsc::UnboundedSender<SendOp>>,
    pub(super) reader: Option<mpsc::UnboundedSender<RecvOp>>,
}
