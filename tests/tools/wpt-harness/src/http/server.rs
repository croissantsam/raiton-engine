//! The loopback server itself and its public handle.

use super::HOST;
use super::fetch::{BodyWithHeaders, fetch_https_with_headers, fetch_with_headers};
use super::listen::{listen, serve};
use super::ports::Ports;
use rustls::ServerConfig;
use rustls::pki_types::pem::PemObject;
use rustls::pki_types::{CertificateDer, PrivateKeyDer};
use std::net::{SocketAddr, TcpListener, TcpStream, UdpSocket};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread::{self, JoinHandle};
use std::time::Duration;

/// A loopback server that serves one directory tree.
pub(crate) struct Server {
    ports: Ports,
    /// The directory that holds the stash values of the handlers.
    stash: PathBuf,
    /// The CA certificate a client must trust to reach the HTTPS ports.
    ca_der: Vec<u8>,
    stop: Arc<AtomicBool>,
    threads: Vec<JoinHandle<()>>,
    /// The WebTransport over HTTP/3 server of the run, when it started.
    webtransport: Option<Child>,
}

impl Server {
    /// Starts the server on two HTTP and two HTTPS loopback ports.
    pub(crate) fn start(root: PathBuf) -> Result<Self, String> {
        let (first_listener, first_address) = listen()?;
        let (second_listener, second_address) = listen()?;
        let (https_first_listener, https_first_address) = listen()?;
        let (https_second_listener, https_second_address) = listen()?;
        let webtransport_port = UdpSocket::bind("127.0.0.1:0")
            .and_then(|socket| socket.local_addr())
            .map_err(|error| format!("cannot bind the WebTransport port: {error}"))?
            .port();
        let ports = Ports {
            first: first_address.port(),
            second: second_address.port(),
            https_first: https_first_address.port(),
            https_second: https_second_address.port(),
            webtransport_h3: webtransport_port,
        };
        let webtransport = start_webtransport(&root, webtransport_port);
        let tls_config = Arc::new(load_tls_config(&root)?);
        let ca_path = root.join("tools/certs/cacert.pem");
        let ca = CertificateDer::from_pem_file(&ca_path)
            .map_err(|error| format!("cannot load {}: {error}", ca_path.display()))?;
        let ca_der = ca.as_ref().to_vec();
        // A handler keeps a value between two requests in the stash, and each
        // handler runs in a new process: the value lives in this directory,
        // named after the first port so two servers cannot share one.
        let stash = std::env::temp_dir().join(format!("zip-wpt-stash-{}", ports.first));
        std::fs::create_dir_all(&stash)
            .map_err(|error| format!("cannot create the handler stash: {error}"))?;
        let stop = Arc::new(AtomicBool::new(false));
        let mut threads = Vec::with_capacity(4);
        let plain: [(TcpListener, bool); 2] = [(first_listener, false), (second_listener, false)];
        let secure: [(TcpListener, bool); 2] =
            [(https_first_listener, true), (https_second_listener, true)];
        for (listener, https) in plain.into_iter().chain(secure) {
            let flag = Arc::clone(&stop);
            let root = root.clone();
            let stash = stash.clone();
            let tls = https.then(|| Arc::clone(&tls_config));
            threads.push(thread::spawn(move || {
                serve(&listener, &root, ports, &stash, &flag, tls)
            }));
        }
        Ok(Self {
            ports,
            stash,
            ca_der,
            stop,
            threads,
            webtransport,
        })
    }

    /// Fetches `path`, a suite-relative file path, over loopback HTTP.
    pub(crate) fn get(&self, path: &str) -> Result<Vec<u8>, String> {
        self.get_with_headers(path).map(|(body, _)| body)
    }

    /// Fetches `path` and returns its body and response headers.
    ///
    /// A `.https.` path is read over the first HTTPS port, so a handler or a
    /// `.sub.` substitution sees the secure scheme, as it does in a browser.
    pub(crate) fn get_with_headers(&self, path: &str) -> Result<BodyWithHeaders, String> {
        if path.contains(".https.") {
            let url = format!("https://{HOST}:{}/{path}", self.ports.https_first);
            fetch_https_with_headers(&url, self.ports.https_first, &self.ca_der)
        } else {
            let url = format!("http://{}/{path}", self.address());
            fetch_with_headers(&url)
        }
    }

    /// Returns the socket address of the first HTTP port.
    fn address(&self) -> SocketAddr {
        SocketAddr::from(([127, 0, 0, 1], self.ports.first))
    }

    /// Returns the origin of the first HTTP port, such as
    /// `http://web-platform.test:8000`.
    pub(crate) fn origin(&self) -> String {
        format!("http://{HOST}:{}", self.ports.first)
    }

    /// Returns the origin of the first HTTPS port, such as
    /// `https://web-platform.test:8443`.
    pub(crate) fn https_origin(&self) -> String {
        format!("https://{HOST}:{}", self.ports.https_first)
    }

    /// Returns the DER bytes of the CA certificate of the HTTPS ports.
    pub(crate) fn root_certificate(&self) -> &[u8] {
        &self.ca_der
    }
}

/// Starts the WPT WebTransport over HTTP/3 server for one run.
///
/// The server is the Python server of `tests/wpt/tools/webtransport` with
/// its `aioquic` requirement. `ZIP_WEBTRANSPORT_PYTHON` names the interpreter
/// that has `aioquic`; without it the harness tries `python3`. A server that
/// does not start only leaves the WebTransport cases waiting, so a failure is
/// reported on stderr and the run goes on.
fn start_webtransport(root: &Path, port: u16) -> Option<Child> {
    let script = Path::new(env!("CARGO_MANIFEST_DIR")).join("src/webtransport_server.py");
    let python = std::env::var("ZIP_WEBTRANSPORT_PYTHON").unwrap_or_else(|_| "python3".to_owned());
    let cert = root.join("tools/certs/web-platform.test.pem");
    let key = root.join("tools/certs/web-platform.test.key");
    let child = Command::new(python)
        .arg(&script)
        .arg(root)
        .arg(port.to_string())
        .arg(&cert)
        .arg(&key)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::inherit())
        .spawn()
        .ok();
    let Some(mut child) = child else {
        eprintln!(
            "zip-wpt-harness: cannot start the WebTransport server (set ZIP_WEBTRANSPORT_PYTHON)"
        );
        return None;
    };
    thread::sleep(Duration::from_millis(400));
    match child.try_wait() {
        Ok(None) => Some(child),
        _ => {
            eprintln!(
                "zip-wpt-harness: the WebTransport server stopped; check aioquic and ZIP_WEBTRANSPORT_PYTHON"
            );
            None
        }
    }
}

/// Loads the certificate and key of the WPT test hosts into a TLS server.
///
/// The `ring` provider keeps the harness free of a C toolchain dependency.
#[allow(deprecated)]
fn load_tls_config(root: &Path) -> Result<ServerConfig, String> {
    let cert_path = root.join("tools/certs/web-platform.test.pem");
    let key_path = root.join("tools/certs/web-platform.test.key");
    let certificate = CertificateDer::from_pem_file(&cert_path)
        .map_err(|error| format!("cannot load {}: {error}", cert_path.display()))?;
    let key = PrivateKeyDer::from_pem_file(&key_path)
        .map_err(|error| format!("cannot load {}: {error}", key_path.display()))?;
    let provider = Arc::new(rustls::crypto::ring::default_provider());
    let builder = ServerConfig::builder_with_provider(provider)
        .with_safe_default_protocol_versions()
        .map_err(|error| format!("cannot configure TLS: {error}"))?
        .with_no_client_auth();
    builder
        .with_single_cert(vec![certificate], key)
        .map_err(|error| format!("cannot use the TLS certificate: {error}"))
}

/// A running WPT server that a host can look at.
///
/// The harness owns its server for one run. This wrapper lets a person start
/// one and point a client at it, so a handler or a `.asis` reply can be read
/// with `curl` before a case uses it.
pub struct HarnessServer {
    server: Server,
}

impl HarnessServer {
    /// Starts a server over one WPT checkout.
    ///
    /// # Errors
    ///
    /// Returns a message when a loopback port cannot be bound.
    pub fn start(suite: &Path) -> Result<Self, String> {
        Server::start(suite.to_path_buf()).map(|server| Self { server })
    }

    /// Returns the origin of the first HTTP port, such as
    /// `http://web-platform.test:8000`.
    #[must_use]
    pub fn origin(&self) -> String {
        self.server.origin()
    }

    /// Returns the origin of the second HTTP port, which is a second origin.
    #[must_use]
    pub fn second_origin(&self) -> String {
        format!("http://{HOST}:{}", self.server.ports.second)
    }

    /// Returns the origin of the first HTTPS port, such as
    /// `https://web-platform.test:8443`.
    #[must_use]
    pub fn https_origin(&self) -> String {
        self.server.https_origin()
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        if let Some(mut child) = self.webtransport.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
        self.stop.store(true, Ordering::Relaxed);
        // One connection wakes each listener that is between polls.
        for port in [
            self.ports.first,
            self.ports.second,
            self.ports.https_first,
            self.ports.https_second,
        ] {
            let address = SocketAddr::from(([127, 0, 0, 1], port));
            let _ = TcpStream::connect_timeout(&address, Duration::from_millis(100));
        }
        for thread in self.threads.drain(..) {
            let _ = thread.join();
        }
        let _ = std::fs::remove_dir_all(&self.stash);
    }
}
