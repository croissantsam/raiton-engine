//! Event and command loop of one running WebTransport session.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use tokio::sync::mpsc;

use super::messages::{StreamHandles, WorkerMsg};
use super::session_commands::handle_command;
use super::session_events::handle_message;
use super::types::{WebTransportCommand, WebTransportEvent};

/// Runs the event loop of one session after its handshake completed.
pub(super) async fn serve_loop(
    connection: quinn::Connection,
    mut connect_send: quinn::SendStream,
    session_stream: u64,
    events: Arc<Mutex<Vec<WebTransportEvent>>>,
    commands: &mut mpsc::UnboundedReceiver<WebTransportCommand>,
    mut worker_rx: mpsc::UnboundedReceiver<WorkerMsg>,
    worker_tx: mpsc::UnboundedSender<WorkerMsg>,
) {
    let mut streams: HashMap<u32, StreamHandles> = HashMap::new();
    let mut closed = false;
    let mut close_sent: Option<(u32, String)> = None;
    loop {
        enum Step {
            Command(Option<WebTransportCommand>),
            Message(Option<WorkerMsg>),
        }
        let step = tokio::select! {
            command = commands.recv() => Step::Command(command),
            message = worker_rx.recv() => Step::Message(message),
        };
        match step {
            Step::Command(None) | Step::Message(None) => break,
            Step::Command(Some(command)) => {
                handle_command(
                    command,
                    &connection,
                    &mut connect_send,
                    session_stream,
                    &events,
                    &mut streams,
                    &worker_tx,
                    &mut closed,
                    &mut close_sent,
                )
                .await;
            }
            Step::Message(Some(message)) => {
                if handle_message(
                    message,
                    &events,
                    &mut streams,
                    &connection,
                    &worker_tx,
                    &mut closed,
                    close_sent.as_ref(),
                ) {
                    break;
                }
            }
        }
    }
    let _ = connect_send;
}
