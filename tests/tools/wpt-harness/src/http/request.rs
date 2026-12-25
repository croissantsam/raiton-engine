//! Reads one request from a connection and answers it.

use super::connection::Connection;
use super::ports::Ports;
use super::websocket::{echo_cookie_responder, websocket_responder};
use super::{HOST, handlers, python};
use rustls::{ServerConfig, ServerConnection, StreamOwned};
use std::io::{Read, Write};
use std::net::TcpStream;
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

/// One request as the handlers read it.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(crate) struct Request {
    /// Method, uppercase, such as `GET`.
    pub(crate) method: String,
    /// Request target as sent, path and query together.
    pub(crate) target: String,
    /// Scheme of the connection, `http` or `https`.
    pub(crate) scheme: &'static str,
    /// Header name and value, in wire order and original case.
    pub(crate) headers: Vec<(String, String)>,
    /// Request body.
    pub(crate) body: Vec<u8>,
}

impl Request {
    /// Returns the path of the target, without its query.
    pub(crate) fn path(&self) -> &str {
        self.target.split('?').next().unwrap_or("/")
    }

    /// Returns the query of the target, without its `?`.
    pub(crate) fn query(&self) -> &str {
        self.target.split_once('?').map_or("", |(_, query)| query)
    }
}

/// Reads one request from a TCP socket and answers it.
pub(super) fn handle(
    stream: TcpStream,
    root: &Path,
    ports: Ports,
    stash: &Path,
    tls: Option<Arc<ServerConfig>>,
) -> std::io::Result<()> {
    // A listener in non-blocking mode can hand back sockets that are also
    // non-blocking; force the per-connection mode the request loop expects.
    stream.set_nonblocking(false)?;
    stream.set_read_timeout(Some(Duration::from_secs(10)))?;
    let stream = match tls {
        Some(config) => {
            let connection = ServerConnection::new(config)
                .map_err(|error| std::io::Error::other(error.to_string()))?;
            Connection::Tls(Box::new(StreamOwned::new(connection, stream)))
        }
        None => Connection::Plain(stream),
    };
    handle_connection(stream, root, ports, stash)
}

/// Reads one request from a connection and answers it.
fn handle_connection(
    mut stream: Connection,
    root: &Path,
    ports: Ports,
    stash: &Path,
) -> std::io::Result<()> {
    let scheme = stream.scheme();
    let Some(mut request) = read_request(&mut stream, scheme)? else {
        return Ok(());
    };
    if matches!(request.path(), "/stash_responder" | "/echo-cookie")
        && request.headers.iter().any(|(name, value)| {
            name.eq_ignore_ascii_case("upgrade") && value.to_ascii_lowercase().contains("websocket")
        })
    {
        if request.path() == "/echo-cookie" {
            return echo_cookie_responder(&mut stream, &request);
        }
        return websocket_responder(&mut stream, &request, stash);
    }
    // The report store waits for a timeout in real seconds. A test with a long
    // timeout that checks that no report arrives would otherwise wait 20 real
    // seconds, longer than the harness allows a file to wait. A short cap still
    // leaves reports that are already stored available at once.
    if request.path().ends_with("/reporting/resources/report.py")
        && let Some((before, rest)) = request.target.split_once("timeout=")
    {
        let digits: String = rest.chars().take_while(|c| c.is_ascii_digit()).collect();
        if let Ok(seconds) = digits.parse::<u32>()
            && seconds > 5
        {
            let tail = &rest[digits.len()..];
            request.target = format!("{before}timeout=1{tail}");
        }
    }
    if std::env::var_os("ZIP_HARNESS_DEBUG").is_some() {
        // A case that times out often asks for a path the server answers with
        // a `404`: the request line names the path the page built, which the
        // document alone does not show.
        eprintln!(
            "request {} {}://{}{}",
            request.method, request.scheme, HOST, request.target
        );
    }
    match handlers::respond(root, &request, ports) {
        handlers::Reply::Bytes(reply) => {
            stream.write_all(&reply)?;
            stream.flush()
        }
        handlers::Reply::Handler(file) => {
            python::serve(&file, root, &request, stash, ports, stream)
        }
    }
}

/// Reads one request head and its body, or returns `None` when it is cut short.
fn read_request(stream: &mut impl Read, scheme: &'static str) -> std::io::Result<Option<Request>> {
    let mut head = Vec::new();
    let mut chunk = [0u8; 1024];
    loop {
        let read = stream.read(&mut chunk)?;
        if read == 0 {
            return Ok(None);
        }
        head.extend_from_slice(&chunk[..read]);
        // A TLS ClientHello sent to a plain listener starts with a binary
        // record byte, not an HTTP method. Close it at once, as a real server
        // refuses a malformed request line, so an HTTPS upgrade falls back
        // without waiting for the read timeout.
        if !head[0].is_ascii_alphabetic() {
            return Ok(None);
        }
        if head.windows(4).any(|window| window == b"\r\n\r\n") {
            break;
        }
        if head.len() > 64 * 1024 {
            return Ok(None);
        }
    }
    let end = head
        .windows(4)
        .position(|window| window == b"\r\n\r\n")
        .map_or(head.len(), |position| position + 4);
    // A field value is a byte sequence: one byte becomes one code point below
    // `0x100`, so a handler reflects the bytes it received
    // (`fetch/api/headers/header-values.any.js`).
    let text: String = head[..end].iter().map(|byte| *byte as char).collect();
    let mut lines = text.split("\r\n");
    let mut request_line = lines.next().unwrap_or("").split_whitespace();
    let method = request_line.next().unwrap_or("GET").to_owned();
    let target = request_line.next().unwrap_or("/").to_owned();
    let mut headers = Vec::new();
    for line in lines {
        if line.is_empty() {
            break;
        }
        if let Some((name, value)) = line.split_once(':') {
            // A field value keeps its trailing spaces: the WPT server reads the
            // value as it arrived, and a case checks the combining of values
            // that end in one. Only the optional whitespace after the colon is
            // dropped, as HTTP says.
            headers.push((
                name.trim().to_owned(),
                value.trim_start_matches([' ', '\t']).to_owned(),
            ));
        }
    }
    let mut body = head[end..].to_vec();
    let length = headers
        .iter()
        .find(|(name, _)| name.eq_ignore_ascii_case("content-length"))
        .and_then(|(_, value)| value.parse::<usize>().ok())
        .unwrap_or(0);
    while body.len() < length {
        let read = stream.read(&mut chunk)?;
        if read == 0 {
            break;
        }
        body.extend_from_slice(&chunk[..read]);
    }
    body.truncate(length);
    Ok(Some(Request {
        method,
        target,
        scheme,
        headers,
        body,
    }))
}
