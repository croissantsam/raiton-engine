//! Loopback HTTP and HTTPS server for one WPT checkout, and the matching tiny
//! client.
//!
//! The server serves files below the checkout root and refuses any path that
//! could escape it. It answers like the WPT server for the parts the cases use:
//! a static file, a `.headers` sidecar, a `.asis` reply that goes on the wire
//! byte for byte, a `*.py` handler, and the `{{...}}` substitutions of a
//! `.sub.` resource.
//!
//! It listens on two loopback HTTP ports and two loopback HTTPS ports, so a
//! test that asks for a second origin or a secure origin gets one: two ports
//! of one host are two origins, and a scheme is part of an origin.
//!
//! The client fetches one path over the first HTTP port, so the harness loads
//! test files and their scripts through HTTP, never through the file system.

mod codec;
mod connection;
mod fetch;
mod handlers;
mod listen;
mod ports;
mod python;
mod request;
mod server;
mod websocket;

use std::path::{Path, PathBuf};

pub(crate) use connection::Connection;
pub(crate) use ports::{ALT_HOST, HOST, Ports};
pub(crate) use request::Request;
pub use server::HarnessServer;
pub(crate) use server::Server;

/// Maps a request path to a file below `root`, or returns `None`.
fn resolve(root: &Path, path: &str) -> Option<PathBuf> {
    let relative = path.trim_start_matches('/');
    if relative.is_empty() || relative.contains('\\') {
        return None;
    }
    let mut file = root.to_path_buf();
    for segment in relative.split('/') {
        if segment.is_empty() || segment == "." || segment == ".." {
            return None;
        }
        file.push(segment);
    }
    if file.is_file() { Some(file) } else { None }
}

/// Decodes `%XX` escapes in a request path.
fn percent_decode(path: &str) -> String {
    let bytes = path.as_bytes();
    let mut decoded = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' && index + 2 < bytes.len() {
            let high = (bytes[index + 1] as char).to_digit(16);
            let low = (bytes[index + 2] as char).to_digit(16);
            if let (Some(high), Some(low)) = (high, low) {
                decoded.push((high * 16 + low) as u8);
                index += 3;
                continue;
            }
        }
        decoded.push(bytes[index]);
        index += 1;
    }
    String::from_utf8_lossy(&decoded).into_owned()
}
