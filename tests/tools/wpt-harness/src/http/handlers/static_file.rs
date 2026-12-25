//! Serves one static file with its headers, its sidecar and its substitutions.

use super::super::{Ports, Request};
use super::pipe::{parse_pipe, trickle_millis};
use super::reply::{content_type, not_found, query_value, reason_phrase, status_code};
use super::substitute::substitute_values;
use std::collections::HashMap;
use std::path::Path;
use std::time::Duration;

/// Serves one file with its headers, its sidecar and its substitutions.
pub(super) fn static_file(file: &Path, request: &Request, ports: Ports) -> Vec<u8> {
    let Ok(mut body) = std::fs::read(file) else {
        return not_found();
    };
    let mut headers: Vec<(String, String)> = Vec::new();
    let mut variables: HashMap<String, String> = HashMap::new();
    if let Some(sidecar) = sidecar_headers(file) {
        for (name, value) in sidecar {
            let value = if value.contains("{{") {
                substitute_values(&value, request, ports, &mut variables)
            } else {
                value
            };
            headers.push((name, value));
        }
    }
    // A `pipe=header(name,value)|...` query adds fields to a static reply, as
    // the WPT server does for a case that needs CORS headers on a file. A
    // `pipe=status(code)` sets the status of the reply.
    let mut pipe_status: Option<u16> = None;
    if let Some(pipe) = query_value(request.query(), "pipe") {
        for (function, arguments) in parse_pipe(&pipe) {
            match function.as_str() {
                "header" if arguments.len() >= 2 => {
                    let name = arguments[0].trim().to_owned();
                    let value = arguments[1].trim().to_owned();
                    let append = arguments
                        .get(2)
                        .is_some_and(|flag| flag.eq_ignore_ascii_case("true") || flag == "1");
                    if !append {
                        headers.retain(|(field, _)| !field.eq_ignore_ascii_case(&name));
                    }
                    headers.push((name, value));
                }
                "status" => {
                    if let Some(status) = arguments.first().and_then(|code| status_code(code)) {
                        pipe_status = Some(status);
                    }
                }
                _ => {}
            }
        }
    }
    // A `.sub.` resource holds `{{...}}` placeholders the WPT server fills in
    // with the host, the ports and the location of the run.
    let pipe_sub = query_value(request.query(), "pipe")
        .is_some_and(|value| value.split(',').any(|part| part.trim() == "sub"));
    if pipe_sub
        || file
            .file_name()
            .and_then(|name| name.to_str())
            .is_some_and(|name| name.contains(".sub."))
    {
        let text = String::from_utf8_lossy(&body).into_owned();
        body = substitute_values(&text, request, ports, &mut variables).into_bytes();
    }
    let (status, reason) = match pipe_status
        .or_else(|| query_value(request.query(), "status").and_then(|value| status_code(&value)))
    {
        Some(status) => (status, reason_phrase(status)),
        None => (200, "OK"),
    };
    if let Some(millis) = query_value(request.query(), "delay")
        .and_then(|value| value.parse::<u64>().ok())
        .filter(|millis| *millis <= 10_000)
    {
        std::thread::sleep(Duration::from_millis(millis));
    }
    // A `trickle(delay)` pipe holds a static reply back as the WPT server does;
    // the harness runs the delay on its compressed clock.
    if let Some(pipe) = query_value(request.query(), "pipe") {
        if let Some(millis) = trickle_millis(&pipe) {
            let scaled = (millis / 10).min(500);
            if scaled > 0 {
                std::thread::sleep(Duration::from_millis(scaled));
            }
        }
    }
    if !headers
        .iter()
        .any(|(name, _)| name.eq_ignore_ascii_case("content-type"))
    {
        headers.push(("Content-Type".to_owned(), content_type(file).to_owned()));
    }
    // A sidecar may state a length on purpose, wrong for the body: a case
    // checks that the client notices. A shorter length cuts the body, because
    // no client reads past `Content-Length`: the bytes on the wire are the same
    // either way, and the harness reads the document to the end of the stream.
    // `fetch/content-length/content-length.html` relies on that cut.
    if !headers
        .iter()
        .any(|(name, _)| name.eq_ignore_ascii_case("content-length"))
    {
        headers.push(("Content-Length".to_owned(), body.len().to_string()));
    } else if let Some(length) = headers
        .iter()
        .find(|(name, _)| name.eq_ignore_ascii_case("content-length"))
        .and_then(|(_, value)| value.parse::<usize>().ok())
        && length < body.len()
    {
        body.truncate(length);
    }
    headers.push(("Connection".to_owned(), "close".to_owned()));
    let mut reply = format!("HTTP/1.1 {status} {reason}\r\n");
    for (name, value) in &headers {
        reply.push_str(&format!("{name}: {value}\r\n"));
    }
    reply.push_str("\r\n");
    let mut bytes = reply.into_bytes();
    bytes.extend_from_slice(&body);
    bytes
}

/// Reads the `NAME.headers` sidecar of a resource, when it has one.
pub(super) fn sidecar_headers(file: &Path) -> Option<Vec<(String, String)>> {
    let mut sidecar = format!("{}.headers", file.display());
    if !Path::new(&sidecar).exists() {
        sidecar = format!("{}.sub.headers", file.display());
    }
    let text = std::fs::read_to_string(sidecar).ok()?;
    let mut headers = Vec::new();
    for line in text.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        if let Some((name, value)) = line.split_once(':') {
            headers.push((name.trim().to_owned(), value.trim().to_owned()));
        }
    }
    Some(headers)
}
