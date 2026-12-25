//! Commands from the host that the session loop turns into stream and QUIC work.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use quinn::{SendStream, VarInt};
use tokio::sync::mpsc;

use super::messages::{RecvOp, SendOp, StreamHandles, WorkerMsg, emit};
use super::stream::{spawn_reader, spawn_writer};
use super::types::{WebTransportCommand, WebTransportEvent};
use super::wire::{
    CAPSULE_CLOSE, FRAME_DATA, FRAME_WEBTRANSPORT_STREAM, STREAM_WEBTRANSPORT, encode_frame,
    put_varint, webtransport_http_code,
};

/// Handles one command from the host.
#[allow(clippy::too_many_arguments)]
pub(super) async fn handle_command(
    command: WebTransportCommand,
    connection: &quinn::Connection,
    connect_send: &mut SendStream,
    session_stream: u64,
    events: &Arc<Mutex<Vec<WebTransportEvent>>>,
    streams: &mut HashMap<u32, StreamHandles>,
    worker_tx: &mpsc::UnboundedSender<WorkerMsg>,
    closed: &mut bool,
    close_sent: &mut Option<(u32, String)>,
) {
    match command {
        WebTransportCommand::OpenBidi(id) => {
            if *closed {
                emit(
                    events,
                    WebTransportEvent::StreamOpened {
                        id,
                        error: Some(String::from("the session is closed")),
                    },
                );
                return;
            }
            match connection.open_bi().await {
                Ok((mut send, recv)) => {
                    let mut prefix = Vec::new();
                    put_varint(&mut prefix, FRAME_WEBTRANSPORT_STREAM);
                    put_varint(&mut prefix, session_stream);
                    if send.write_all(&prefix).await.is_ok() {
                        let writer = spawn_writer(send, id, worker_tx.clone());
                        let reader = spawn_reader(recv, id, worker_tx.clone());
                        streams.insert(
                            id,
                            StreamHandles {
                                writer: Some(writer),
                                reader: Some(reader),
                            },
                        );
                        emit(events, WebTransportEvent::StreamOpened { id, error: None });
                    } else {
                        emit(
                            events,
                            WebTransportEvent::StreamOpened {
                                id,
                                error: Some(String::from("the stream could not be opened")),
                            },
                        );
                    }
                }
                Err(error) => emit(
                    events,
                    WebTransportEvent::StreamOpened {
                        id,
                        error: Some(error.to_string()),
                    },
                ),
            }
        }
        WebTransportCommand::OpenUni(id) => {
            if *closed {
                emit(
                    events,
                    WebTransportEvent::StreamOpened {
                        id,
                        error: Some(String::from("the session is closed")),
                    },
                );
                return;
            }
            match connection.open_uni().await {
                Ok(mut send) => {
                    let mut prefix = Vec::new();
                    put_varint(&mut prefix, STREAM_WEBTRANSPORT);
                    put_varint(&mut prefix, session_stream);
                    if send.write_all(&prefix).await.is_ok() {
                        let writer = spawn_writer(send, id, worker_tx.clone());
                        streams.insert(
                            id,
                            StreamHandles {
                                writer: Some(writer),
                                reader: None,
                            },
                        );
                        emit(events, WebTransportEvent::StreamOpened { id, error: None });
                    } else {
                        emit(
                            events,
                            WebTransportEvent::StreamOpened {
                                id,
                                error: Some(String::from("the stream could not be opened")),
                            },
                        );
                    }
                }
                Err(error) => emit(
                    events,
                    WebTransportEvent::StreamOpened {
                        id,
                        error: Some(error.to_string()),
                    },
                ),
            }
        }
        WebTransportCommand::Write { id, data } => {
            if let Some(writer) = streams.get(&id).and_then(|handles| handles.writer.as_ref()) {
                let _ = writer.send(SendOp::Write(data));
            }
        }
        WebTransportCommand::Finish(id) => {
            if let Some(writer) = streams.get(&id).and_then(|handles| handles.writer.as_ref()) {
                let _ = writer.send(SendOp::Finish);
            }
        }
        WebTransportCommand::Reset { id, code } => {
            if let Some(mut handles) = streams.remove(&id) {
                if let Some(writer) = handles.writer.take() {
                    let _ = writer.send(SendOp::Reset(webtransport_http_code(code)));
                }
                if let Some(reader) = handles.reader.take() {
                    streams.insert(
                        id,
                        StreamHandles {
                            writer: None,
                            reader: Some(reader),
                        },
                    );
                }
            }
        }
        WebTransportCommand::Stop { id, code } => {
            if let Some(reader) = streams.get(&id).and_then(|handles| handles.reader.as_ref()) {
                let _ = reader.send(RecvOp::Stop(code));
            }
        }
        WebTransportCommand::Datagram(data) => {
            let mut payload = Vec::with_capacity(data.len() + 8);
            put_varint(&mut payload, session_stream / 4);
            payload.extend_from_slice(&data);
            let _ = connection.send_datagram(payload.into());
        }
        WebTransportCommand::ExportKeyingMaterial {
            request,
            label,
            context,
            length,
        } => {
            let mut output = vec![0u8; length as usize];
            match connection.export_keying_material(&mut output, &label, &context) {
                Ok(()) => emit(
                    events,
                    WebTransportEvent::KeyingMaterial {
                        request,
                        data: output,
                        error: None,
                    },
                ),
                Err(_) => emit(
                    events,
                    WebTransportEvent::KeyingMaterial {
                        request,
                        data: Vec::new(),
                        error: Some(String::from("TLS exporter failed")),
                    },
                ),
            }
        }
        WebTransportCommand::Close { code, reason } => {
            if close_sent.is_none() {
                let mut capsule = Vec::new();
                put_varint(&mut capsule, CAPSULE_CLOSE);
                put_varint(&mut capsule, (4 + reason.len()) as u64);
                capsule.extend_from_slice(&code.to_be_bytes());
                capsule.extend_from_slice(reason.as_bytes());
                let _ = connect_send
                    .write_all(&encode_frame(FRAME_DATA, &capsule))
                    .await;
                let _ = connect_send.finish();
                *close_sent = Some((code, reason));
                emit(
                    events,
                    WebTransportEvent::Closed {
                        code: Some(code),
                        reason: String::new(),
                    },
                );
                *closed = true;
                // Keep the session open briefly so the peer can answer the
                // close capsule before the connection ends.
                let connection = connection.clone();
                tokio::spawn(async move {
                    tokio::time::sleep(Duration::from_millis(100)).await;
                    connection.close(VarInt::from_u32(0), b"");
                });
            }
        }
    }
}
