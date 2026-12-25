//! One HTTP connection: plain TCP or TLS over TCP.

use rustls::ServerConnection;
use rustls::StreamOwned;
use std::io::{Read, Write};
use std::net::TcpStream;

/// One HTTP connection: plain TCP or TLS over TCP.
pub(crate) enum Connection {
    Plain(TcpStream),
    Tls(Box<StreamOwned<ServerConnection, TcpStream>>),
}

impl Connection {
    /// Returns the scheme of this connection.
    pub(super) fn scheme(&self) -> &'static str {
        match self {
            Self::Plain(_) => "http",
            Self::Tls(_) => "https",
        }
    }

    /// Returns the TCP socket under this connection.
    fn tcp(&self) -> &TcpStream {
        match self {
            Self::Plain(stream) => stream,
            Self::Tls(stream) => &stream.sock,
        }
    }

    /// Returns the port of the peer.
    pub(crate) fn peer_port(&self) -> u16 {
        self.tcp()
            .peer_addr()
            .map(|address| address.port())
            .unwrap_or(0)
    }

    /// Returns the port of this listener.
    pub(crate) fn local_port(&self) -> u16 {
        self.tcp()
            .local_addr()
            .map(|address| address.port())
            .unwrap_or(0)
    }
}

impl Read for Connection {
    fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
        match self {
            Self::Plain(stream) => stream.read(buf),
            Self::Tls(stream) => stream.read(buf),
        }
    }
}

impl Write for Connection {
    fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
        match self {
            Self::Plain(stream) => stream.write(buf),
            Self::Tls(stream) => stream.write(buf),
        }
    }

    fn flush(&mut self) -> std::io::Result<()> {
        match self {
            Self::Plain(stream) => stream.flush(),
            Self::Tls(stream) => stream.flush(),
        }
    }
}

impl Drop for Connection {
    fn drop(&mut self) {
        if let Self::Tls(stream) = self {
            stream.conn.send_close_notify();
            let _ = stream.flush();
        }
    }
}
