//! Session connection, HTTP/3 handshake and CONNECT request.

use std::net::SocketAddr;
use std::sync::atomic::AtomicU32;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use quinn::{Endpoint, VarInt};
use rustls::ClientConfig as RustlsConfig;
use tokio::sync::mpsc;

use super::control::{open_control, read_response_headers};
use super::messages::{WorkerMsg, emit};
use super::session_loop::serve_loop;
use super::stream::{spawn_accept_bi, spawn_accept_uni, spawn_datagrams, spawn_session_reader};
use super::types::{WebTransportCommand, WebTransportEvent, WebTransportOptions};
use super::wire::{
    FRAME_HEADERS, INCOMING_ID_BASE, encode_frame, encode_headers, encode_protocols, header_value,
    negotiate_protocol, varint_len,
};
use crate::Url;

/// The task of one session: connect, handshake, then serve commands and events.
pub(super) async fn run_session(
    tls: Arc<RustlsConfig>,
    address: SocketAddr,
    server_name: String,
    url: Url,
    options: WebTransportOptions,
    events: Arc<Mutex<Vec<WebTransportEvent>>>,
    mut commands: mpsc::UnboundedReceiver<WebTransportCommand>,
) {
    let mut tls = (*tls).clone();
    tls.alpn_protocols = vec![b"h3".to_vec()];
    let crypto = match quinn::crypto::rustls::QuicClientConfig::try_from(tls) {
        Ok(crypto) => crypto,
        Err(error) => {
            emit(&events, WebTransportEvent::ConnectError(error.to_string()));
            return;
        }
    };
    let mut config = quinn::ClientConfig::new(Arc::new(crypto));
    let mut transport = quinn::TransportConfig::default();
    if let Ok(idle) = Duration::from_secs(30).try_into() {
        transport.max_idle_timeout(Some(idle));
    }
    transport.datagram_receive_buffer_size(Some(1 << 20));
    transport.datagram_send_buffer_size(1 << 20);
    if let Some(limit) = options.anticipated_bidi
        && limit > 100
    {
        transport.max_concurrent_bidi_streams(VarInt::from_u32(limit));
    }
    if let Some(limit) = options.anticipated_uni
        && limit > 100
    {
        transport.max_concurrent_uni_streams(VarInt::from_u32(limit));
    }
    config.transport_config(Arc::new(transport));
    let endpoint = match Endpoint::client(SocketAddr::from(([0, 0, 0, 0], 0))) {
        Ok(endpoint) => endpoint,
        Err(error) => {
            emit(&events, WebTransportEvent::ConnectError(error.to_string()));
            return;
        }
    };
    let connecting = match endpoint.connect_with(config, address, &server_name) {
        Ok(connecting) => connecting,
        Err(error) => {
            emit(&events, WebTransportEvent::ConnectError(error.to_string()));
            return;
        }
    };
    let connection = match tokio::time::timeout(Duration::from_secs(10), connecting).await {
        Ok(Ok(connection)) => connection,
        Ok(Err(error)) => {
            emit(&events, WebTransportEvent::ConnectError(error.to_string()));
            return;
        }
        Err(_) => {
            emit(
                &events,
                WebTransportEvent::ConnectError("the connection timed out".to_owned()),
            );
            return;
        }
    };
    serve(connection, url, options, events, &mut commands).await;
}

/// Runs the HTTP/3 handshake and then the event loop of one session.
async fn serve(
    connection: quinn::Connection,
    url: Url,
    options: WebTransportOptions,
    events: Arc<Mutex<Vec<WebTransportEvent>>>,
    commands: &mut mpsc::UnboundedReceiver<WebTransportCommand>,
) {
    let control = match open_control(&connection).await {
        Ok(streams) => streams,
        Err(error) => {
            emit(&events, WebTransportEvent::ConnectError(error));
            return;
        }
    };
    let (mut connect_send, mut connect_recv) = match connection.open_bi().await {
        Ok(streams) => streams,
        Err(error) => {
            emit(&events, WebTransportEvent::ConnectError(error.to_string()));
            return;
        }
    };
    let session_stream = u64::from(connect_send.id());
    let mut path = url.path().to_owned();
    if let Some(query) = url.query() {
        path.push('?');
        path.push_str(query);
    }
    let host = url.host().unwrap_or_default().to_owned();
    let port = url.port().unwrap_or(443);
    let authority = format!("{host}:{port}");
    let mut fields = vec![
        (":method", "CONNECT".to_owned()),
        (":protocol", "webtransport".to_owned()),
        (":scheme", "https".to_owned()),
        (":path", path),
        (":authority", authority),
        ("origin", options.origin.clone()),
    ];
    if !options.protocols.is_empty() {
        fields.push((
            "wt-available-protocols",
            encode_protocols(&options.protocols),
        ));
    }
    for (name, value) in &options.headers {
        fields.push((name.as_str(), value.clone()));
    }
    let borrowed: Vec<(&str, &str)> = fields
        .iter()
        .map(|(name, value)| (*name, value.as_str()))
        .collect();
    let block = match encode_headers(&borrowed) {
        Ok(block) => block,
        Err(error) => {
            emit(&events, WebTransportEvent::ConnectError(error));
            return;
        }
    };
    if let Err(error) = connect_send
        .write_all(&encode_frame(FRAME_HEADERS, &block))
        .await
    {
        emit(&events, WebTransportEvent::ConnectError(error.to_string()));
        return;
    }
    let response = match read_response_headers(&mut connect_recv).await {
        Ok(headers) => headers,
        Err(error) => {
            emit(&events, WebTransportEvent::ConnectError(error));
            return;
        }
    };
    let status: u16 = header_value(&response, ":status")
        .and_then(|value| value.parse().ok())
        .unwrap_or(0);
    if !(200..=299).contains(&status) {
        emit(
            &events,
            WebTransportEvent::ConnectFailed {
                status,
                headers: response,
            },
        );
        connection.close(VarInt::from_u32(0), b"");
        return;
    }
    let protocol = negotiate_protocol(&options.protocols, header_value(&response, "wt-protocol"));
    // The datagram on the wire carries the quarter stream identifier before
    // the page payload, so the page limit is the transport limit minus that
    // prefix.
    let prefix = varint_len(session_stream / 4);
    let max_datagram_size = connection.max_datagram_size().map_or(0, |size| {
        size.saturating_sub(prefix).min(usize::from(u16::MAX)) as u32
    });
    emit(
        &events,
        WebTransportEvent::Ready {
            status,
            protocol,
            headers: response,
            max_datagram_size,
        },
    );

    let (worker_tx, worker_rx) = mpsc::unbounded_channel();
    let incoming = Arc::new(AtomicU32::new(INCOMING_ID_BASE));
    spawn_accept_bi(
        connection.clone(),
        session_stream,
        Arc::clone(&incoming),
        worker_tx.clone(),
    );
    spawn_accept_uni(
        connection.clone(),
        session_stream,
        incoming,
        worker_tx.clone(),
    );
    spawn_datagrams(connection.clone(), session_stream, worker_tx.clone());
    spawn_session_reader(connect_recv, worker_tx.clone());
    {
        let connection = connection.clone();
        let tx = worker_tx.clone();
        tokio::spawn(async move {
            let reason = connection.closed().await.to_string();
            let _ = tx.send(WorkerMsg::ConnectionClosed(Some(reason)));
        });
    }

    serve_loop(
        connection,
        connect_send,
        session_stream,
        events,
        commands,
        worker_rx,
        worker_tx,
    )
    .await;
    let _ = control.0;
    let _ = control.1;
}
