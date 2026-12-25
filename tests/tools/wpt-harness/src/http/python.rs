//! Runs one `*.py` WPT handler and returns the bytes it writes.
//!
//! The WPT server executes a handler as Python and lets it write a reply. The
//! harness does the same with `python3` and a small driver, because a handler
//! is data from the suite, not code of this crate. The driver gives the handler
//! the parts the cases use: `request.GET`, `request.headers`, the method, the
//! body, `request.client_address`, `request.url_parts`, a `response.writer`,
//! `response.status` and `response.headers`. The handler can import
//! `wptserve.handlers` for `json_handler`, and the stash accepts an optional
//! path with the key as wptserve does.
//!
//! A handler that writes raw bytes with `response.add_required_headers = False`
//! sends exactly those bytes. A handler that returns a body gets a status line,
//! its headers and a `Content-Length` built around it.

use super::{Connection, Ports, Request};
use std::io::Write;
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::{Duration, Instant};

/// The driver that gives a handler the WPT request and response objects.
const DRIVER: &str = include_str!("python/driver.py");

/// Serves one handler over `stream`, passing its output to the client as it
/// arrives.
///
/// A handler that owns its framing with `response.write_status_headers()`
/// streams each body piece while it works. A handler that returns a body writes
/// the whole reply at exit. A handler that is missing, throws, or runs longer
/// than the timeout writes a `500` reply when it wrote nothing, so one broken
/// case cannot stop a run.
pub(crate) fn serve(
    file: &Path,
    root: &Path,
    request: &Request,
    stash: &Path,
    ports: Ports,
    mut stream: Connection,
) -> std::io::Result<()> {
    let client_port = stream.peer_port();
    let server_port = stream.local_port();
    let mut child = match spawn(
        file,
        root,
        stash,
        client_port,
        server_port,
        request.scheme,
        ports,
    ) {
        Ok(child) => child,
        Err(message) => return write_failure(&mut stream, &message),
    };
    let input = request_input(request);
    if let Some(stdin) = child.stdin.as_mut() {
        if let Err(error) = stdin.write_all(&input) {
            let _ = child.kill();
            let _ = child.wait();
            return write_failure(
                &mut stream,
                &format!("cannot give the handler its request: {error}"),
            );
        }
    }
    drop(child.stdin.take());
    let Some(mut out) = child.stdout.take() else {
        let _ = child.kill();
        let _ = child.wait();
        return write_failure(&mut stream, "the handler has no output pipe");
    };
    let written = Arc::new(AtomicUsize::new(0));
    let counter = Arc::clone(&written);
    let reader = std::thread::spawn(move || -> (Connection, std::io::Result<()>) {
        let mut sink = stream;
        let mut buffer = [0u8; 8192];
        let outcome = loop {
            match std::io::Read::read(&mut out, &mut buffer) {
                Ok(0) => break Ok(()),
                Ok(read) => {
                    if let Err(error) = sink.write_all(&buffer[..read]) {
                        break Err(error);
                    }
                    if let Err(error) = sink.flush() {
                        break Err(error);
                    }
                    counter.fetch_add(read, Ordering::Relaxed);
                }
                Err(error) if error.kind() == std::io::ErrorKind::Interrupted => {}
                Err(error) => break Err(error),
            }
        };
        (sink, outcome)
    });
    let started = Instant::now();
    let exit;
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                exit = Some(status);
                break;
            }
            Ok(None) if started.elapsed() > Duration::from_secs(10) => {
                let _ = child.kill();
                let _ = child.wait();
                let _ = reader.join();
                return Err(std::io::Error::new(
                    std::io::ErrorKind::TimedOut,
                    "the handler took longer than 10 seconds",
                ));
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(5)),
            Err(error) => {
                let _ = child.kill();
                let _ = child.wait();
                let _ = reader.join();
                return Err(error);
            }
        }
    }
    let mut stream = match reader.join() {
        Ok((stream, _)) => stream,
        Err(_) => return Err(std::io::Error::other("the handler output writer stopped")),
    };
    let mut stderr = String::new();
    if let Some(mut pipe) = child.stderr.take() {
        let _ = std::io::Read::read_to_string(&mut pipe, &mut stderr);
    }
    if std::env::var_os("ZIP_HARNESS_DEBUG").is_some() {
        // A handler that answers the wrong bytes, or that throws, is invisible
        // from the page: the case only times out. One line per handler names
        // the file, the exit status and what it wrote.
        let status = exit.and_then(|status| status.code()).unwrap_or(-1);
        eprintln!(
            "handler {}: exit {status}, {} bytes, stderr `{}`",
            file.display(),
            written.load(Ordering::Relaxed),
            one_line(&stderr)
        );
    }
    if exit.is_some_and(|status| !status.success()) && written.load(Ordering::Relaxed) == 0 {
        return write_failure(
            &mut stream,
            &format!("the handler failed: {}", one_line(&stderr)),
        );
    }
    Ok(())
}

/// Starts `python3` with the driver and one handler.
fn spawn(
    file: &Path,
    root: &Path,
    stash: &Path,
    client_port: u16,
    server_port: u16,
    scheme: &str,
    ports: Ports,
) -> Result<std::process::Child, String> {
    Command::new("python3")
        .arg("-c")
        .arg(DRIVER)
        .arg(file)
        .arg(stash)
        .arg(client_port.to_string())
        .arg(server_port.to_string())
        .arg(root)
        .arg(scheme)
        .arg(ports.first.to_string())
        .arg(ports.second.to_string())
        .arg(ports.https_first.to_string())
        .arg(ports.https_second.to_string())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| format!("cannot start python3: {error}"))
}

/// Builds the bytes that carry one request to the driver.
fn request_input(request: &Request) -> Vec<u8> {
    // The driver reads the method, the target, the headers and the body, in
    // that order, all cut at a `\r\n` boundary.
    let mut input = format!("{}\r\n{}\r\n", request.method, request.target).into_bytes();
    for (name, value) in &request.headers {
        // A header value is a byte string: one code point below `0x100` is one
        // byte on the wire to the handler, as it arrived from the page.
        append_latin1(&mut input, name);
        input.extend_from_slice(b": ");
        append_latin1(&mut input, value);
        input.extend_from_slice(b"\r\n");
    }
    input.extend_from_slice(b"\r\n");
    input.extend_from_slice(&request.body);
    input
}

/// Writes the `500` reply of a handler that could not run.
fn write_failure(stream: &mut Connection, message: &str) -> std::io::Result<()> {
    let body = format!("the harness could not run the handler: {message}\n");
    let reply = format!(
        "HTTP/1.1 500 Internal Server Error\r\nContent-Type: text/plain\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    stream.write_all(reply.as_bytes())?;
    stream.flush()
}

/// Appends `text` to `out` with one code point below `0x100` as one byte.
fn append_latin1(out: &mut Vec<u8>, text: &str) {
    for character in text.chars() {
        out.push(u8::try_from(character as u32).unwrap_or(b'?'));
    }
}

/// Returns `text` as one short line for a log.
fn one_line(text: &str) -> String {
    const LIMIT: usize = 200;
    let mut out = String::with_capacity(text.len().min(LIMIT));
    for character in text.trim().chars() {
        if out.len() >= LIMIT {
            out.push_str("...");
            break;
        }
        out.push(if character.is_control() {
            ' '
        } else {
            character
        });
    }
    out
}
