//! Worker messages that the session loop turns into page events.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use tokio::sync::mpsc;

use super::messages::{StreamHandles, WorkerMsg, emit};
use super::stream::{spawn_reader, spawn_writer};
use super::types::WebTransportEvent;

/// Handles one worker message; returns true when the session loop must end.
#[allow(clippy::too_many_arguments)]
pub(super) fn handle_message(
    message: WorkerMsg,
    events: &Arc<Mutex<Vec<WebTransportEvent>>>,
    streams: &mut HashMap<u32, StreamHandles>,
    connection: &quinn::Connection,
    worker_tx: &mpsc::UnboundedSender<WorkerMsg>,
    closed: &mut bool,
    close_sent: Option<&(u32, String)>,
) -> bool {
    match message {
        WorkerMsg::IncomingBi { id, send, recv } => {
            let writer = spawn_writer(send, 0, worker_tx.clone());
            let reader = spawn_reader(recv, id, worker_tx.clone());
            streams.insert(
                id,
                StreamHandles {
                    writer: Some(writer),
                    reader: Some(reader),
                },
            );
            emit(
                events,
                WebTransportEvent::Stream {
                    id,
                    readable: true,
                    writable: true,
                },
            );
        }
        WorkerMsg::IncomingUni { id, recv } => {
            let reader = spawn_reader(recv, id, worker_tx.clone());
            streams.insert(
                id,
                StreamHandles {
                    writer: None,
                    reader: Some(reader),
                },
            );
            emit(
                events,
                WebTransportEvent::Stream {
                    id,
                    readable: true,
                    writable: false,
                },
            );
        }
        WorkerMsg::Data { id, data } => emit(events, WebTransportEvent::Data { id, data }),
        WorkerMsg::RecvEnd { id, error } => match error {
            Some(code) => emit(
                events,
                WebTransportEvent::Reset {
                    id,
                    error_code: Some(code),
                },
            ),
            None => emit(events, WebTransportEvent::Finish { id }),
        },
        WorkerMsg::StopSending { id, error_code } => {
            emit(events, WebTransportEvent::StopSending { id, error_code })
        }
        WorkerMsg::CapsuleClose { code, reason } => {
            if !*closed {
                emit(
                    events,
                    WebTransportEvent::Closed {
                        code: Some(code),
                        reason,
                    },
                );
                *closed = true;
            }
        }
        WorkerMsg::CapsuleDrain => emit(events, WebTransportEvent::Draining),
        WorkerMsg::Datagram(data) => emit(events, WebTransportEvent::Datagram(data)),
        WorkerMsg::SessionEnd => {
            // The session stream ends on a clean close, either
            // after a close capsule of the peer or with a bare FIN
            // while the connection stays open. When the connection
            // itself is already closing, the end is abrupt.
            if !*closed {
                if let Some((code, reason)) = close_sent.cloned() {
                    emit(
                        events,
                        WebTransportEvent::Closed {
                            code: Some(code),
                            reason,
                        },
                    );
                } else if let Some(error) = connection.close_reason() {
                    emit(events, WebTransportEvent::Error(error.to_string()));
                    emit(
                        events,
                        WebTransportEvent::Closed {
                            code: None,
                            reason: String::new(),
                        },
                    );
                } else {
                    emit(
                        events,
                        WebTransportEvent::Closed {
                            code: None,
                            reason: String::new(),
                        },
                    );
                }
                *closed = true;
            }
        }
        WorkerMsg::ConnectionClosed(reason) => {
            if !*closed {
                if let Some((code, close_reason)) = close_sent.cloned() {
                    emit(
                        events,
                        WebTransportEvent::Closed {
                            code: Some(code),
                            reason: close_reason,
                        },
                    );
                } else {
                    emit(events, WebTransportEvent::Error(reason.unwrap_or_default()));
                    emit(
                        events,
                        WebTransportEvent::Closed {
                            code: None,
                            reason: String::new(),
                        },
                    );
                }
            }
            return true;
        }
    }
    false
}
