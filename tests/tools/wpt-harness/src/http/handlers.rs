//! What the server answers for one path: a static file, a `.headers` sidecar,
//! a raw `.asis` reply, or a `*.py` handler.
//!
//! The rules follow the WPT server, so a case sees the bytes it expects. The
//! query helpers below are the only additions: `?status=`, `?delay=` and
//! `?pipe=header(...)|status(...)` change a static reply when a case needs a
//! status, a field or a pause and the suite holds no handler for it.

mod pipe;
mod reply;
mod static_file;
mod substitute;
mod worker;

use super::{Ports, Request, percent_decode, resolve};
use reply::not_found;
use static_file::static_file;
use std::path::{Path, PathBuf};
use worker::worker_wrapper;

/// What the server sends for one request.
pub(crate) enum Reply {
    /// The reply bytes, written at once.
    Bytes(Vec<u8>),
    /// A Python handler, whose output streams to the client as it arrives.
    Handler(PathBuf),
}

/// Answers one request with the reply to write on the wire.
pub(crate) fn respond(root: &Path, request: &Request, ports: Ports) -> Reply {
    let mut path = percent_decode(request.path());
    // The WPT server rewrites this legacy path to the webidl2 parser file.
    if path == "/resources/WebIDLParser.js" {
        path = "/resources/webidl2/lib/webidl2.js".to_owned();
    }
    // The suite server renders a directory listing for its root, and a case
    // reads `/` to get a non-empty document. A short page stands in for it.
    if path == "/" || path.is_empty() {
        let body = b"<!doctype html><title>WPT</title><p>WPT test root</p>";
        let head = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
            body.len()
        );
        let mut reply = head.into_bytes();
        reply.extend_from_slice(body);
        return Reply::Bytes(reply);
    }
    if path.ends_with(".any.worker.js") {
        return Reply::Bytes(worker_wrapper(root, &path));
    }
    // The WPT server rewrites the legacy parser path to the webidl2 bundle.
    let path = if path == "/resources/WebIDLParser.js" {
        "/resources/webidl2/lib/webidl2.js".to_owned()
    } else {
        path
    };
    let Some(file) = resolve(root, &path) else {
        return Reply::Bytes(not_found());
    };
    match file.extension().and_then(|extension| extension.to_str()) {
        // An `.asis` file is a reply already written: status line, headers and
        // body go out byte for byte, as the WPT server sends them.
        Some("asis") => Reply::Bytes(std::fs::read(&file).unwrap_or_else(|_| not_found())),
        Some("py") => Reply::Handler(file),
        _ => Reply::Bytes(static_file(&file, request, ports)),
    }
}
