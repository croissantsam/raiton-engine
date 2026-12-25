//! Tasks that accept and service the streams and datagrams of a session.

use std::sync::Arc;
use std::sync::atomic::{AtomicU32, Ordering};

use quinn::{RecvStream, SendStream, VarInt};
use tokio::sync::mpsc;

use super::messages::{RecvOp, SendOp, WorkerMsg};
use super::wire::{
    CAPSULE_CLOSE, CAPSULE_DRAIN, FRAME_DATA, MAX_FRAME, STREAM_WEBTRANSPORT, read_varint,
    read_varint_slice, webtransport_code,
};

/// Spawns the task that accepts server-initiated bidirectional streams.
pub(super) fn spawn_accept_bi(
    connection: quinn::Connection,
    session_stream: u64,
    incoming: Arc<AtomicU32>,
    tx: mpsc::UnboundedSender<WorkerMsg>,
) {
    tokio::spawn(async move {
        while let Ok((send, mut recv)) = connection.accept_bi().await {
            let Some(0x41) = read_varint(&mut recv).await.ok().flatten() else {
                continue;
            };
            let Some(session) = read_varint(&mut recv).await.ok().flatten() else {
                continue;
            };
            if session != session_stream {
                continue;
            }
            let id = incoming.fetch_add(1, Ordering::Relaxed);
            let _ = tx.send(WorkerMsg::IncomingBi { id, send, recv });
        }
    });
}

/// Spawns the task that accepts server-initiated unidirectional streams.
pub(super) fn spawn_accept_uni(
    connection: quinn::Connection,
    session_stream: u64,
    incoming: Arc<AtomicU32>,
    tx: mpsc::UnboundedSender<WorkerMsg>,
) {
    tokio::spawn(async move {
        while let Ok(mut recv) = connection.accept_uni().await {
            let Some(kind) = read_varint(&mut recv).await.ok().flatten() else {
                continue;
            };
            if kind != STREAM_WEBTRANSPORT {
                continue;
            }
            let Some(session) = read_varint(&mut recv).await.ok().flatten() else {
                continue;
            };
            if session != session_stream {
                continue;
            }
            let id = incoming.fetch_add(1, Ordering::Relaxed);
            let _ = tx.send(WorkerMsg::IncomingUni { id, recv });
        }
    });
}

/// Spawns the task that reads datagrams of the session.
pub(super) fn spawn_datagrams(
    connection: quinn::Connection,
    session_stream: u64,
    tx: mpsc::UnboundedSender<WorkerMsg>,
) {
    tokio::spawn(async move {
        loop {
            let Ok(datagram) = connection.read_datagram().await else {
                break;
            };
            let Some((quarter, used)) = read_varint_slice(&datagram) else {
                continue;
            };
            if quarter != session_stream / 4 {
                continue;
            }
            let _ = tx.send(WorkerMsg::Datagram(datagram[used..].to_vec()));
        }
    });
}

/// Spawns the task that reads HTTP/3 frames and capsules of the session stream.
pub(super) fn spawn_session_reader(mut recv: RecvStream, tx: mpsc::UnboundedSender<WorkerMsg>) {
    tokio::spawn(async move {
        let mut capsule_buffer: Vec<u8> = Vec::new();
        loop {
            let Some(kind) = read_varint(&mut recv).await.ok().flatten() else {
                break;
            };
            let Some(length) = read_varint(&mut recv).await.ok().flatten() else {
                break;
            };
            let Ok(length) = usize::try_from(length) else {
                break;
            };
            if length > MAX_FRAME {
                break;
            }
            let mut payload = vec![0u8; length];
            if recv.read_exact(&mut payload).await.is_err() {
                break;
            }
            if kind != FRAME_DATA {
                continue;
            }
            capsule_buffer.extend_from_slice(&payload);
            parse_capsules(&mut capsule_buffer, &tx);
        }
        let _ = tx.send(WorkerMsg::SessionEnd);
    });
}

/// Parses every complete capsule in `buffer` and reports the ones it knows.
pub(super) fn parse_capsules(buffer: &mut Vec<u8>, tx: &mpsc::UnboundedSender<WorkerMsg>) {
    loop {
        let Some((kind, used)) = read_varint_slice(buffer) else {
            return;
        };
        let Some((length, more)) = read_varint_slice(&buffer[used..]) else {
            return;
        };
        let Ok(length) = usize::try_from(length) else {
            return;
        };
        let header = used + more;
        if buffer.len() < header + length {
            return;
        }
        let payload = buffer[header..header + length].to_vec();
        buffer.drain(..header + length);
        match kind {
            CAPSULE_CLOSE if payload.len() >= 4 => {
                let code = u32::from_be_bytes([payload[0], payload[1], payload[2], payload[3]]);
                let reason = String::from_utf8_lossy(&payload[4..]).into_owned();
                let _ = tx.send(WorkerMsg::CapsuleClose { code, reason });
            }
            CAPSULE_DRAIN => {
                let _ = tx.send(WorkerMsg::CapsuleDrain);
            }
            _ => {}
        }
    }
}

/// Spawns the writer task of one stream.
pub(super) fn spawn_writer(
    mut send: SendStream,
    id: u32,
    tx: mpsc::UnboundedSender<WorkerMsg>,
) -> mpsc::UnboundedSender<SendOp> {
    let (ops, mut rx) = mpsc::unbounded_channel::<SendOp>();
    tokio::spawn(async move {
        let mut finished = false;
        loop {
            tokio::select! {
                op = rx.recv() => match op {
                    Some(SendOp::Write(data)) => {
                        if finished {
                            continue;
                        }
                        if let Err(error) = send.write_all(&data).await {
                            if let quinn::WriteError::Stopped(code) = error {
                                let _ = tx.send(WorkerMsg::StopSending {
                                    id,
                                    error_code: webtransport_code(code.into_inner()),
                                });
                            }
                            break;
                        }
                    }
                    Some(SendOp::Finish) => {
                        if !finished {
                            finished = true;
                            let _ = send.finish();
                        }
                    }
                    Some(SendOp::Reset(code)) => {
                        if let Ok(value) = VarInt::from_u64(code) {
                            let _ = send.reset(value);
                        }
                        break;
                    }
                    None => break,
                },
                stopped = send.stopped() => {
                    match stopped {
                        Ok(Some(code)) => {
                            let _ = tx.send(WorkerMsg::StopSending {
                                id,
                                error_code: webtransport_code(code.into_inner()),
                            });
                        }
                        Ok(None) => {}
                        Err(_) => {}
                    }
                    break;
                }
            }
        }
    });
    ops
}

/// Spawns the reader task of one stream.
pub(super) fn spawn_reader(
    mut recv: RecvStream,
    id: u32,
    tx: mpsc::UnboundedSender<WorkerMsg>,
) -> mpsc::UnboundedSender<RecvOp> {
    let (ops, mut rx) = mpsc::unbounded_channel::<RecvOp>();
    tokio::spawn(async move {
        loop {
            tokio::select! {
                op = rx.recv() => match op {
                    Some(RecvOp::Stop(code)) => {
                        let _ = recv.stop(VarInt::from_u32(code));
                        let _ = tx.send(WorkerMsg::RecvEnd { id, error: None });
                        break;
                    }
                    None => break,
                },
                chunk = recv.read_chunk(64 * 1024, true) => match chunk {
                    Ok(Some(chunk)) => {
                        let _ = tx.send(WorkerMsg::Data { id, data: chunk.bytes.to_vec() });
                    }
                    Ok(None) => {
                        let _ = tx.send(WorkerMsg::RecvEnd { id, error: None });
                        break;
                    }
                    Err(error) => {
                        let code = match error {
                            quinn::ReadError::Reset(code) => Some(webtransport_code(code.into_inner())),
                            _ => None,
                        };
                        let _ = tx.send(WorkerMsg::RecvEnd { id, error: code });
                        break;
                    }
                },
            }
        }
    });
    ops
}
