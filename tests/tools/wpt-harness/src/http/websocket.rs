//! The `/stash_responder` WebSocket responder of the server.

use super::codec::{Uint20, base64_encode, pickle_string, sha1, unpickle_string};
use super::{Connection, Request, percent_decode};
use std::io::{Read, Write};
use std::path::Path;

/// Writes the WebSocket handshake response. Returns `false` when the request
/// has no `Sec-WebSocket-Key` header.
fn websocket_handshake(stream: &mut Connection, request: &Request) -> std::io::Result<bool> {
    let Some(key) = request
        .headers
        .iter()
        .find(|(name, _)| name.eq_ignore_ascii_case("sec-websocket-key"))
        .map(|(_, value)| value.trim().to_owned())
    else {
        return Ok(false);
    };
    let accept = base64_encode(&sha1(
        format!("{key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11").as_bytes(),
    ));
    let handshake = format!(
        "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: {accept}\r\n\r\n"
    );
    stream.write_all(handshake.as_bytes())?;
    stream.flush()?;
    Ok(true)
}

/// Answers one `/echo-cookie` WebSocket with the request `Cookie` header, or
/// `(none)`, as `websockets/handlers/echo-cookie_wsh.py`.
pub(super) fn echo_cookie_responder(
    stream: &mut Connection,
    request: &Request,
) -> std::io::Result<()> {
    if !websocket_handshake(stream, request)? {
        return Ok(());
    }
    let body = request
        .headers
        .iter()
        .find(|(name, _)| name.eq_ignore_ascii_case("cookie"))
        .map(|(_, value)| value.as_str())
        .unwrap_or("(none)");
    let payload = body.as_bytes();
    if payload.len() > 64 * 1024 {
        return Ok(());
    }
    let mut frame = vec![0x81u8];
    if payload.len() < 126 {
        frame.push(payload.len() as u8);
    } else {
        frame.push(126);
        frame.extend_from_slice(&(payload.len() as u16).to_be_bytes());
    }
    frame.extend_from_slice(payload);
    stream.write_all(&frame)?;
    stream.flush()?;
    Ok(())
}

/// Answers one `/stash_responder` WebSocket: handshake, one echo message and
/// the matching stash action, as `websockets/handlers/stash_responder_wsh.py`.
pub(super) fn websocket_responder(
    stream: &mut Connection,
    request: &Request,
    stash: &Path,
) -> std::io::Result<()> {
    if !websocket_handshake(stream, request)? {
        return Ok(());
    }
    let mut header = [0u8; 2];
    stream.read_exact(&mut header)?;
    let mut length = u64::from(header[1] & 0x7f);
    if length == 126 {
        let mut extended = [0u8; 2];
        stream.read_exact(&mut extended)?;
        length = u64::from(u16::from_be_bytes(extended));
    } else if length == 127 {
        let mut extended = [0u8; 8];
        stream.read_exact(&mut extended)?;
        length = u64::from_be_bytes(extended);
    }
    let mut mask = [0u8; 4];
    if header[1] & 0x80 != 0 {
        stream.read_exact(&mut mask)?;
    }
    if length > 64 * 1024 {
        return Ok(());
    }
    let mut payload = vec![0u8; length as usize];
    stream.read_exact(&mut payload)?;
    if header[1] & 0x80 != 0 {
        for (index, value) in payload.iter_mut().enumerate() {
            *value ^= mask[index % 4];
        }
    }
    let message = String::from_utf8_lossy(&payload).into_owned();
    let query = request.query();
    let lookup = |name: &str| -> Option<String> {
        query.split('&').find_map(|part| {
            let (key, value) = part.split_once('=')?;
            if key == name {
                Some(percent_decode(&value.replace('+', " ")))
            } else {
                None
            }
        })
    };
    let key = lookup("key").unwrap_or_default();
    let path = lookup("path").unwrap_or_else(|| request.path().to_owned());
    let action = lookup("action").unwrap_or_default();
    let slot = stash.join(format!(
        "{:x}",
        Uint20(sha1(format!("{path}|{key}").as_bytes()))
    ));
    let mut result: Option<String> = None;
    let mut status = "success";
    if message == "echo" {
        match action.as_str() {
            "put" => {
                let value = lookup("value").unwrap_or_default();
                let _ = std::fs::write(&slot, pickle_string(&value));
            }
            "purge" => {
                result = std::fs::read(&slot)
                    .ok()
                    .and_then(|raw| unpickle_string(&raw));
                let _ = std::fs::remove_file(&slot);
            }
            "check-scheme" => {
                if request.scheme == "https" {
                    let _ = std::fs::write(&slot, pickle_string("upgraded"));
                }
            }
            "take" => {
                result = std::fs::read(&slot)
                    .ok()
                    .and_then(|raw| unpickle_string(&raw));
                let _ = std::fs::remove_file(&slot);
                if result.is_none() {
                    status = "allowed";
                } else {
                    status = "blocked";
                }
            }
            _ => {}
        }
    }
    let result_json = match result {
        Some(value) => format!("\"{value}\""),
        None => "null".to_owned(),
    };
    let body = format!("{{\"status\": \"{status}\", \"result\": {result_json}}}");
    let mut frame = vec![0x81u8];
    if body.len() < 126 {
        frame.push(body.len() as u8);
    } else {
        frame.push(126);
        frame.extend_from_slice(&(body.len() as u16).to_be_bytes());
    }
    frame.extend_from_slice(body.as_bytes());
    stream.write_all(&frame)?;
    stream.flush()?;
    Ok(())
}
