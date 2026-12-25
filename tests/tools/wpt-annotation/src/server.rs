//! A small loopback Web Annotation Protocol server for the diagnostic tool.
//!
//! The server speaks HTTPS with the WPT test certificate, so the page's SHOULD
//! case for HTTPS passes and the engine client trusts the connection through
//! the suite CA. It answers the container, the two pages and the annotation
//! paths the `server-manual.html` page checks, with the CORS fields the page
//! lists. It is a fixed test fixture, not an annotation implementation: the
//! store is bounded to 256 annotations, the request head to 64 KiB and the
//! body to 256 KiB, and it answers only on loopback.

use rustls::ServerConnection;
use rustls::StreamOwned;
use rustls::pki_types::pem::PemObject;
use rustls::pki_types::{CertificateDer, PrivateKeyDer};
use std::collections::BTreeMap;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::Duration;

/// Host name the engine maps to loopback and the WPT certificate names.
const HOST: &str = "web-platform.test";
/// Most annotations the store keeps.
const MAX_ANNOTATIONS: usize = 256;
/// Most bytes of one request head.
const MAX_HEAD: usize = 64 * 1024;
/// Most bytes of one request body.
const MAX_BODY: usize = 256 * 1024;

/// One running annotation server on a loopback port.
pub(crate) struct AnnotationServer {
    port: u16,
    stop: Arc<AtomicBool>,
    thread: Option<JoinHandle<()>>,
}

impl AnnotationServer {
    /// Starts the server with the certificate of the suite checkout.
    ///
    /// # Errors
    ///
    /// Returns a message when the certificate, key or loopback port fails.
    pub(crate) fn start(suite: &Path) -> Result<Self, String> {
        let config = Arc::new(load_tls_config(suite)?);
        let listener = TcpListener::bind(("127.0.0.1", 0))
            .map_err(|error| format!("cannot bind the annotation server: {error}"))?;
        let port = listener
            .local_addr()
            .map_err(|error| format!("cannot read the annotation server address: {error}"))?
            .port();
        listener
            .set_nonblocking(true)
            .map_err(|error| format!("cannot poll the annotation server listener: {error}"))?;
        let state = Arc::new(Mutex::new(Store::new(origin(port))));
        let stop = Arc::new(AtomicBool::new(false));
        let flag = Arc::clone(&stop);
        let thread = thread::spawn(move || {
            while !flag.load(Ordering::Relaxed) {
                match listener.accept() {
                    Ok((stream, _)) => {
                        if stream.set_nonblocking(false).is_ok() {
                            serve(stream, &config, &state);
                        }
                    }
                    Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                        thread::sleep(Duration::from_millis(5));
                    }
                    Err(_) => break,
                }
            }
        });
        Ok(Self {
            port,
            stop,
            thread: Some(thread),
        })
    }

    /// Returns the URL of the annotation container.
    pub(crate) fn container_url(&self) -> String {
        format!("{}/container/", origin(self.port))
    }

    /// Returns the URL of the starting annotation.
    pub(crate) fn annotation_url(&self) -> String {
        format!("{}/annotations/1", origin(self.port))
    }
}

impl Drop for AnnotationServer {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

/// Returns the origin the page uses to reach the server.
fn origin(port: u16) -> String {
    format!("https://{HOST}:{port}")
}

/// Loads the WPT test certificate and key into a TLS server configuration.
#[allow(deprecated)]
fn load_tls_config(suite: &Path) -> Result<rustls::ServerConfig, String> {
    let cert_path = suite.join("tools/certs/web-platform.test.pem");
    let key_path = suite.join("tools/certs/web-platform.test.key");
    let certificate = CertificateDer::from_pem_file(&cert_path)
        .map_err(|error| format!("cannot load {}: {error}", cert_path.display()))?;
    let key = PrivateKeyDer::from_pem_file(&key_path)
        .map_err(|error| format!("cannot load {}: {error}", key_path.display()))?;
    let provider = Arc::new(rustls::crypto::ring::default_provider());
    let builder = rustls::ServerConfig::builder_with_provider(provider)
        .with_safe_default_protocol_versions()
        .map_err(|error| format!("cannot configure TLS: {error}"))?
        .with_no_client_auth();
    builder
        .with_single_cert(vec![certificate], key)
        .map_err(|error| format!("cannot use the TLS certificate: {error}"))
}

/// Serves one TLS connection.
fn serve(stream: TcpStream, config: &Arc<rustls::ServerConfig>, state: &Arc<Mutex<Store>>) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(5)));
    let Ok(connection) = ServerConnection::new(Arc::clone(config)) else {
        return;
    };
    let mut stream = StreamOwned::new(connection, stream);
    let Some(request) = read_request(&mut stream) else {
        return;
    };
    let reply = {
        let Ok(mut store) = state.lock() else {
            return;
        };
        respond(&mut store, &request)
    };
    let _ = stream.write_all(&reply);
    let _ = stream.flush();
}

/// One parsed HTTP request.
struct Request {
    method: String,
    path: String,
    body: Vec<u8>,
}

/// Reads one request head and its declared body, or returns `None`.
fn read_request(stream: &mut impl Read) -> Option<Request> {
    let mut bytes = Vec::new();
    let mut buffer = [0u8; 4096];
    let head_end = loop {
        let read = stream.read(&mut buffer).ok()?;
        if read == 0 {
            return None;
        }
        bytes.extend_from_slice(&buffer[..read]);
        if let Some(at) = find_head_end(&bytes) {
            break at;
        }
        if bytes.len() > MAX_HEAD {
            return None;
        }
    };
    let head = String::from_utf8_lossy(&bytes[..head_end]).into_owned();
    let body_start = head_end + 4;
    let mut lines = head.split("\r\n");
    let request_line = lines.next()?;
    let mut parts = request_line.split(' ');
    let method = parts.next()?.to_owned();
    let target = parts.next()?;
    let path = target.split('?').next().unwrap_or(target).to_owned();
    let mut length = 0usize;
    for line in lines {
        if let Some((name, value)) = line.split_once(':')
            && name.trim().eq_ignore_ascii_case("content-length")
        {
            length = value.trim().parse().ok()?;
        }
    }
    if length > MAX_BODY {
        return None;
    }
    let mut body = bytes[body_start..].to_vec();
    while body.len() < length {
        let read = stream.read(&mut buffer).ok()?;
        if read == 0 {
            break;
        }
        body.extend_from_slice(&buffer[..read]);
    }
    body.truncate(length);
    Some(Request { method, path, body })
}

/// Finds the end of the request head, or returns `None`.
fn find_head_end(bytes: &[u8]) -> Option<usize> {
    bytes.windows(4).position(|window| window == b"\r\n\r\n")
}

/// The state the server keeps between requests.
struct Store {
    origin: String,
    annotations: BTreeMap<String, Vec<u8>>,
    next_id: u64,
}

impl Store {
    /// Creates a store with the starting annotation.
    fn new(origin: String) -> Self {
        let mut annotations = BTreeMap::new();
        annotations.insert("/annotations/1".to_owned(), initial_annotation(&origin));
        Self {
            origin,
            annotations,
            next_id: 1,
        }
    }
}

/// Answers one request with the full HTTP reply bytes.
fn respond(store: &mut Store, request: &Request) -> Vec<u8> {
    let mut headers: Vec<(String, String)> = Vec::new();
    if request.method == "OPTIONS" {
        headers.push(("Allow".to_owned(), allow_all().to_owned()));
        headers.push(("Vary".to_owned(), "Accept, Prefer".to_owned()));
        return reply(200, &headers, &[]);
    }
    match request.path.as_str() {
        "/container/" => container(store, request, &mut headers),
        "/container/pages/1" => page(
            store,
            "/container/pages/1",
            Some("/container/pages/2"),
            None,
            true,
            &mut headers,
        ),
        "/container/pages/2" => page(
            store,
            "/container/pages/2",
            None,
            Some("/container/pages/1"),
            false,
            &mut headers,
        ),
        path if path.starts_with("/container/annotations/") => {
            stored_annotation(store, path, request, &mut headers)
        }
        path if path == "/annotations/1" => {
            headers.push(("Allow".to_owned(), "GET, HEAD, OPTIONS".to_owned()));
            headers.push((
                "Link".to_owned(),
                "<http://www.w3.org/ns/ldp#Resource>; rel=\"type\"".to_owned(),
            ));
            headers.push(("ETag".to_owned(), "\"annotation-1\"".to_owned()));
            headers.push(("Vary".to_owned(), "Accept, Prefer".to_owned()));
            let body = store.annotations.get(path).cloned().unwrap_or_default();
            ld_json(&mut headers);
            reply_with_method(request, 200, &headers, &body)
        }
        _ => reply(404, &headers, b"not found"),
    }
}

/// Answers the container path for GET, HEAD and POST.
fn container(store: &mut Store, request: &Request, headers: &mut Vec<(String, String)>) -> Vec<u8> {
    let container_url = format!("{}/container/", store.origin);
    headers.push(("Allow".to_owned(), "GET, HEAD, OPTIONS, POST".to_owned()));
    headers.push((
        "Link".to_owned(),
        "<http://www.w3.org/ns/ldp#BasicContainer>; rel=\"type\", \
         <http://www.w3.org/ns/ldp#AnnotationCollection>; rel=\"type\", \
         <http://www.w3.org/TR/annotation-protocol/>; \
         rel=\"http://www.w3.org/ns/ldp#constrainedBy\""
            .to_owned(),
    ));
    headers.push(("ETag".to_owned(), "\"container-1\"".to_owned()));
    headers.push(("Vary".to_owned(), "Accept, Prefer".to_owned()));
    headers.push(("Content-Location".to_owned(), container_url.clone()));
    match request.method.as_str() {
        "GET" | "HEAD" => {
            let total = store.annotations.len();
            let body = format!(
                "{{\"@context\":\"http://www.w3.org/ns/anno.jsonld\",\"id\":\"{container_url}\",\
                 \"type\":[\"BasicContainer\",\"AnnotationCollection\"],\"total\":{total},\
                 \"first\":\"{}/container/pages/1\",\"last\":\"{}/container/pages/2\"}}",
                store.origin, store.origin
            );
            ld_json(headers);
            reply_with_method(request, 200, headers, body.as_bytes())
        }
        "POST" => {
            if store.annotations.len() >= MAX_ANNOTATIONS {
                return reply(409, headers, b"store is full");
            }
            let id = store.next_id;
            store.next_id += 1;
            let path = format!("/container/annotations/{id}");
            let url = format!("{}{path}", store.origin);
            let Some(body) = insert_id(&request.body, &url) else {
                return reply(400, headers, b"body must be a JSON object");
            };
            store.annotations.insert(path, body.clone());
            headers.push(("Location".to_owned(), url));
            ld_json(headers);
            reply(201, headers, &body)
        }
        _ => reply(405, headers, b"method not allowed"),
    }
}

/// Answers a page path for GET and HEAD.
fn page(
    store: &Store,
    path: &str,
    next: Option<&str>,
    prev: Option<&str>,
    with_items: bool,
    headers: &mut Vec<(String, String)>,
) -> Vec<u8> {
    let url = format!("{}{path}", store.origin);
    let container_url = format!("{}/container/", store.origin);
    headers.push(("Allow".to_owned(), "GET, HEAD, OPTIONS".to_owned()));
    headers.push((
        "Link".to_owned(),
        "<http://www.w3.org/ns/ldp#Page>; rel=\"type\"".to_owned(),
    ));
    headers.push(("ETag".to_owned(), format!("\"page-{}\"", url.len())));
    headers.push(("Vary".to_owned(), "Accept, Prefer".to_owned()));
    let mut body = format!(
        "{{\"@context\":\"http://www.w3.org/ns/anno.jsonld\",\"id\":\"{url}\",\
         \"type\":\"AnnotationPage\",\"partOf\":\"{container_url}\""
    );
    if let Some(next) = next {
        body.push_str(&format!(",\"next\":\"{}{next}\"", store.origin));
    }
    if let Some(prev) = prev {
        body.push_str(&format!(",\"prev\":\"{}{prev}\"", store.origin));
    }
    if with_items {
        let item = String::from_utf8_lossy(
            store
                .annotations
                .get("/annotations/1")
                .map_or(&[][..], Vec::as_slice),
        )
        .into_owned();
        body.push_str(&format!(",\"items\":[{item}]"));
    }
    body.push('}');
    ld_json(headers);
    reply(200, headers, body.as_bytes())
}

/// Answers one created annotation path for GET, HEAD, PUT and DELETE.
fn stored_annotation(
    store: &mut Store,
    path: &str,
    request: &Request,
    headers: &mut Vec<(String, String)>,
) -> Vec<u8> {
    headers.push((
        "Link".to_owned(),
        "<http://www.w3.org/ns/ldp#Resource>; rel=\"type\"".to_owned(),
    ));
    headers.push(("ETag".to_owned(), "\"annotation-stored\"".to_owned()));
    headers.push(("Vary".to_owned(), "Accept, Prefer".to_owned()));
    match request.method.as_str() {
        "GET" | "HEAD" => {
            let Some(body) = store.annotations.get(path) else {
                return reply(404, headers, b"not found");
            };
            let body = body.clone();
            ld_json(headers);
            reply_with_method(request, 200, headers, &body)
        }
        "PUT" => {
            if !request.body.starts_with(b"{") {
                return reply(400, headers, b"body must be a JSON object");
            }
            store
                .annotations
                .insert(path.to_owned(), request.body.clone());
            ld_json(headers);
            reply(200, headers, &request.body)
        }
        "DELETE" => {
            store.annotations.remove(path);
            reply(204, headers, &[])
        }
        _ => reply(405, headers, b"method not allowed"),
    }
}

/// Adds the content type of a JSON-LD reply.
fn ld_json(headers: &mut Vec<(String, String)>) {
    headers.push(("Content-Type".to_owned(), "application/ld+json".to_owned()));
}

/// Returns the methods the container and annotation allow.
fn allow_all() -> &'static str {
    "GET, HEAD, OPTIONS, POST, PUT, DELETE"
}

/// Inserts an `id` member at the front of a JSON object body.
fn insert_id(body: &[u8], url: &str) -> Option<Vec<u8>> {
    let text = std::str::from_utf8(body).ok()?.trim();
    let rest = text.strip_prefix('{')?;
    let mut output = format!("{{\"id\":\"{url}\",");
    output.push_str(rest);
    Some(output.into_bytes())
}

/// Returns the starting annotation as JSON-LD.
fn initial_annotation(origin: &str) -> Vec<u8> {
    format!(
        "{{\"@context\":\"http://www.w3.org/ns/anno.jsonld\",\
         \"id\":\"{origin}/annotations/1\",\"type\":\"Annotation\",\
         \"body\":{{\"type\":\"TextualBody\",\"value\":\"Zip diagnostic annotation\"}},\
         \"target\":\"https://example.test/\"}}"
    )
    .into_bytes()
}

/// Returns the reply bytes with no body for HEAD.
fn reply_with_method(
    request: &Request,
    status: u16,
    headers: &[(String, String)],
    body: &[u8],
) -> Vec<u8> {
    if request.method == "HEAD" {
        build(status, headers, body.len(), None)
    } else {
        reply(status, headers, body)
    }
}

/// Builds a reply with the CORS fields the page lists.
fn reply(status: u16, headers: &[(String, String)], body: &[u8]) -> Vec<u8> {
    build(status, headers, body.len(), Some(body))
}

/// Builds the reply bytes; `body` is `None` for a HEAD reply.
fn build(status: u16, headers: &[(String, String)], length: usize, body: Option<&[u8]>) -> Vec<u8> {
    let mut output = format!("HTTP/1.1 {status} {}\r\n", reason(status));
    for (name, value) in headers {
        output.push_str(&format!("{name}: {value}\r\n"));
    }
    output.push_str("Access-Control-Allow-Origin: *\r\n");
    output.push_str("Access-Control-Allow-Methods: GET, HEAD, OPTIONS, POST, PUT, DELETE\r\n");
    output.push_str("Access-Control-Allow-Headers: Content-Type, Prefer\r\n");
    output.push_str(
        "Access-Control-Expose-Headers: ETag, Allow, Vary, Link, Content-Type, \
         Location, Content-Location, Prefer\r\n",
    );
    output.push_str(&format!("Content-Length: {length}\r\n"));
    output.push_str("Connection: close\r\n\r\n");
    let mut bytes = output.into_bytes();
    if let Some(body) = body {
        bytes.extend_from_slice(body);
    }
    bytes
}

/// Returns the reason phrase of one status code.
fn reason(status: u16) -> &'static str {
    match status {
        200 => "OK",
        201 => "Created",
        204 => "No Content",
        400 => "Bad Request",
        404 => "Not Found",
        405 => "Method Not Allowed",
        409 => "Conflict",
        _ => "Error",
    }
}
