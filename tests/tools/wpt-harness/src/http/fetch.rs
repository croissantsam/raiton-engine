//! The tiny loopback client that fetches one path from the server.

use super::HOST;
use rustls::pki_types::CertificateDer;
use rustls::pki_types::ServerName;
use rustls::{ClientConfig, ClientConnection, RootCertStore, StreamOwned};
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::sync::Arc;
use std::time::Duration;

/// A response body and its headers, as returned by a loopback fetch.
pub(super) type BodyWithHeaders = (Vec<u8>, Vec<(String, String)>);

/// The `Sec-Fetch-*` fields of a top-level navigation, as a browser sends
/// them for the test document.
const NAVIGATION_HEADERS: &str = "Sec-Fetch-Mode: navigate\r\nSec-Fetch-Site: none\r\nSec-Fetch-Dest: document\r\nSec-Fetch-User: ?1\r\n";

/// Fetches one HTTPS URL from the loopback server and returns its body and
/// response headers, trusting the CA certificate of the harness.
#[allow(deprecated)]
pub(super) fn fetch_https_with_headers(
    url: &str,
    port: u16,
    ca_der: &[u8],
) -> Result<BodyWithHeaders, String> {
    let rest = url.strip_prefix("https://").unwrap_or(url);
    let (authority, path) = match rest.find('/') {
        Some(index) => (&rest[..index], &rest[index..]),
        None => (rest, "/"),
    };
    let mut roots = RootCertStore::empty();
    roots
        .add(CertificateDer::from(ca_der.to_vec()))
        .map_err(|error| format!("cannot trust the test root: {error}"))?;
    let provider = Arc::new(rustls::crypto::ring::default_provider());
    let config = ClientConfig::builder_with_provider(provider)
        .with_safe_default_protocol_versions()
        .map_err(|error| format!("cannot configure TLS: {error}"))?
        .with_root_certificates(roots)
        .with_no_client_auth();
    let address = SocketAddr::from(([127, 0, 0, 1], port));
    let tcp = TcpStream::connect_timeout(&address, Duration::from_secs(10))
        .map_err(|error| format!("cannot connect to the server: {error}"))?;
    tcp.set_read_timeout(Some(Duration::from_secs(30)))
        .map_err(|error| format!("cannot configure the client: {error}"))?;
    let name = ServerName::try_from(HOST.to_owned())
        .map_err(|error| format!("bad server name: {error}"))?;
    let connection = ClientConnection::new(Arc::new(config), name)
        .map_err(|error| format!("cannot start TLS: {error}"))?;
    let mut stream = StreamOwned::new(connection, tcp);
    let request = format!(
        "GET {path} HTTP/1.1\r\nHost: {authority}\r\nConnection: close\r\n{NAVIGATION_HEADERS}\r\n"
    );
    stream
        .write_all(request.as_bytes())
        .map_err(|error| format!("cannot send the request: {error}"))?;
    let mut response = Vec::new();
    stream
        .read_to_end(&mut response)
        .map_err(|error| format!("cannot read the response: {error}"))?;
    parse_response(&response, path)
}

/// Splits one HTTP response into its body and field lines.
fn parse_response(response: &[u8], path: &str) -> Result<BodyWithHeaders, String> {
    let header_end = response
        .windows(4)
        .position(|window| window == b"\r\n\r\n")
        .ok_or_else(|| "malformed HTTP response".to_owned())?;
    let head = String::from_utf8_lossy(&response[..header_end]);
    if !head.starts_with("HTTP/1.1 200") {
        return Err(format!(
            "the server answered {} for {path}",
            head.lines().next().unwrap_or("")
        ));
    }
    let mut headers = Vec::new();
    for line in head.lines().skip(1) {
        if let Some((name, value)) = line.split_once(':') {
            headers.push((name.trim().to_owned(), value.trim_start().to_owned()));
        }
    }
    Ok((response[header_end + 4..].to_vec(), headers))
}

/// Fetches one HTTP URL and returns its body and response headers.
pub(super) fn fetch_with_headers(url: &str) -> Result<BodyWithHeaders, String> {
    let without_scheme = url
        .strip_prefix("http://")
        .ok_or_else(|| format!("unsupported URL {url}"))?;
    let (authority, path) = match without_scheme.find('/') {
        Some(index) => (&without_scheme[..index], &without_scheme[index..]),
        None => (without_scheme, "/"),
    };
    let address: SocketAddr = authority
        .parse()
        .map_err(|error| format!("bad server address {authority}: {error}"))?;
    let mut stream = TcpStream::connect_timeout(&address, Duration::from_secs(10))
        .map_err(|error| format!("cannot connect to the server: {error}"))?;
    stream
        .set_read_timeout(Some(Duration::from_secs(30)))
        .map_err(|error| format!("cannot configure the client: {error}"))?;
    // The Fetch Metadata standard sends these fields only over a potentially
    // trustworthy scheme, so the plain `http:` load carries none.
    let request = format!("GET {path} HTTP/1.1\r\nHost: {authority}\r\nConnection: close\r\n\r\n");
    stream
        .write_all(request.as_bytes())
        .map_err(|error| format!("cannot send the request: {error}"))?;

    let mut response = Vec::new();
    stream
        .read_to_end(&mut response)
        .map_err(|error| format!("cannot read the response: {error}"))?;
    parse_response(&response, path)
}
