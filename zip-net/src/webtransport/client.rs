//! Client entry point and shared runtime of the WebTransport client.

use std::net::{SocketAddr, ToSocketAddrs};
use std::sync::{Arc, Mutex, OnceLock};

use rustls::ClientConfig as RustlsConfig;
use tokio::runtime::Runtime;
use tokio::sync::mpsc;

use super::session::run_session;
use super::types::{WebTransportError, WebTransportOptions, WebTransportSession};
use crate::{Client, Url};

/// The shared runtime for every session of the process.
fn runtime() -> Result<&'static Runtime, WebTransportError> {
    static RUNTIME: OnceLock<Result<Runtime, String>> = OnceLock::new();
    let runtime = RUNTIME.get_or_init(|| {
        tokio::runtime::Builder::new_multi_thread()
            .worker_threads(2)
            .thread_name("zip-webtransport")
            .enable_all()
            .build()
            .map_err(|error| error.to_string())
    });
    match runtime {
        Ok(runtime) => Ok(runtime),
        Err(error) => Err(WebTransportError::Connect(error.clone())),
    }
}

impl Client {
    /// Opens one WebTransport session to `url`.
    ///
    /// The session starts on the shared runtime and reports its handshake and
    /// later traffic through [`WebTransportSession::take_events`].
    ///
    /// # Errors
    ///
    /// Returns [`WebTransportError`] when the URL is invalid or unsupported,
    /// the host has no TLS configuration, the host name does not resolve, or
    /// the shared runtime cannot start.
    pub fn webtransport_connect(
        &self,
        url: &str,
        options: &WebTransportOptions,
    ) -> Result<WebTransportSession, WebTransportError> {
        let parsed =
            Url::parse(url).map_err(|error| WebTransportError::InvalidUrl(error.to_string()))?;
        if !options.server_certificate_hashes.is_empty() {
            // Certificate pinning is not wired to the QUIC verifier yet.
            return Err(WebTransportError::Connect(
                "server certificate hashes are not supported".to_owned(),
            ));
        }
        let (tls, address, server_name) = self.webtransport_target(&parsed)?;
        let (commands, receiver) = mpsc::unbounded_channel();
        let events = Arc::new(Mutex::new(Vec::new()));
        let runtime = runtime()?;
        let task_events = Arc::clone(&events);
        let options = options.clone();
        runtime.spawn(async move {
            run_session(
                tls,
                address,
                server_name,
                parsed,
                options,
                task_events,
                receiver,
            )
            .await;
        });
        Ok(WebTransportSession { commands, events })
    }

    /// Resolves the TLS configuration, loopback address and server name of a
    /// WebTransport URL.
    fn webtransport_target(
        &self,
        url: &Url,
    ) -> Result<(Arc<RustlsConfig>, SocketAddr, String), WebTransportError> {
        if url.scheme() != "https" {
            return Err(WebTransportError::UnsupportedUrl);
        }
        let Some(host) = url.host() else {
            return Err(WebTransportError::UnsupportedUrl);
        };
        let port = url.port().unwrap_or(443);
        let tls = self
            .tls_configuration()
            .ok_or(WebTransportError::Unavailable)?;
        let address = self.mapped_address(host, port).or_else(|| {
            (host, port)
                .to_socket_addrs()
                .ok()
                .and_then(|mut addresses| addresses.next())
        });
        let Some(address) = address else {
            return Err(WebTransportError::Connect(format!(
                "cannot resolve {host}:{port}"
            )));
        };
        Ok((tls, address, host.to_owned()))
    }
}
