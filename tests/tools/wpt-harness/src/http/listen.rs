//! Binds loopback ports and accepts connections for the server.

use super::ports::Ports;
use super::request::handle;
use rustls::ServerConfig;
use std::net::{SocketAddr, TcpListener};
use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::Duration;

/// Binds one free loopback port in non-blocking mode.
pub(super) fn listen() -> Result<(TcpListener, SocketAddr), String> {
    // A few cases read `location.port` and cut or append a fixed-width port
    // string, so use a four-digit port when one is free. Fall back to a
    // system-chosen port when none is.
    static NEXT: std::sync::atomic::AtomicU16 = std::sync::atomic::AtomicU16::new(0);
    let start = 1000u32
        + ((u32::from(std::process::id() as u16).wrapping_mul(37)
            + u32::from(NEXT.fetch_add(1, Ordering::Relaxed)).wrapping_mul(131))
            % 8000);
    let mut listener = None;
    for offset in 0..600u32 {
        let port = (1000 + (start + offset) % 8000) as u16;
        if let Ok(bound) = TcpListener::bind(("127.0.0.1", port)) {
            listener = Some(bound);
            break;
        }
    }
    let listener = match listener {
        Some(listener) => listener,
        None => TcpListener::bind(("127.0.0.1", 0))
            .map_err(|error| format!("cannot bind loopback server: {error}"))?,
    };
    let address = listener
        .local_addr()
        .map_err(|error| format!("cannot read server address: {error}"))?;
    listener
        .set_nonblocking(true)
        .map_err(|error| format!("cannot configure the server: {error}"))?;
    Ok((listener, address))
}

/// Accepts connections until `stop` is set.
pub(super) fn serve(
    listener: &TcpListener,
    root: &Path,
    ports: Ports,
    stash: &Path,
    stop: &AtomicBool,
    tls: Option<Arc<ServerConfig>>,
) {
    while !stop.load(Ordering::Relaxed) {
        match listener.accept() {
            Ok((stream, _)) => {
                // One connection can wait for a report or another slow handler;
                // a second request of the same page must still be served at once.
                let root = root.to_path_buf();
                let stash = stash.to_path_buf();
                let tls = tls.clone();
                thread::spawn(move || {
                    let _ = handle(stream, &root, ports, &stash, tls);
                });
            }
            Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                thread::sleep(Duration::from_millis(1));
            }
            Err(_) => break,
        }
    }
}
