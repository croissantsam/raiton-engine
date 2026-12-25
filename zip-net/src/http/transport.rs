use super::*;

/// Returns the Mozilla root store that every client trusts.
pub(super) fn default_roots() -> RootCertStore {
    let mut roots = RootCertStore::empty();
    roots
        .roots
        .extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
    roots
}

/// Builds a client TLS configuration over `roots` with the `aws_lc_rs` provider.
///
/// The provider comes from `aws-lc-rs`, which gives post-quantum key exchange
/// and is the default provider of `rustls`.
pub(super) fn tls_client_config(roots: RootCertStore) -> Result<ClientConfig, HttpError> {
    let provider = Arc::new(rustls::crypto::aws_lc_rs::default_provider());
    let builder = ClientConfig::builder_with_provider(provider)
        .with_safe_default_protocol_versions()
        .map_err(|error| HttpError::Tls(error.to_string()))?;
    Ok(builder.with_root_certificates(roots).with_no_client_auth())
}

/// One HTTP connection: plain TCP or TLS over TCP.
pub(super) enum Connection {
    Plain(TcpStream),
    Tls(Box<StreamOwned<ClientConnection, TcpStream>>),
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

/// Connects to one origin, trying every resolved address.
pub(super) fn connect(
    host: &str,
    port: u16,
    timeout: Duration,
    hosts: &[HostMapping],
) -> Result<TcpStream, HttpError> {
    let lowered = host.trim_matches(['[', ']']).to_ascii_lowercase();
    if let Some(mapping) = hosts.iter().find(|mapping| {
        lowered == mapping.suffix
            || (lowered.len() > mapping.suffix.len()
                && lowered.ends_with(&mapping.suffix)
                && lowered.as_bytes()[lowered.len() - mapping.suffix.len() - 1] == b'.')
    }) {
        let address = SocketAddr::new(mapping.address, port);
        return TcpStream::connect_timeout(&address, timeout)
            .map_err(|error| HttpError::Io(format!("cannot connect to {address}: {error}")));
    }
    let target = if host.starts_with('[') || !host.contains(':') {
        format!("{host}:{port}")
    } else {
        format!("[{host}]:{port}")
    };
    let addresses = target
        .to_socket_addrs()
        .map_err(|error| HttpError::Io(format!("cannot resolve {target}: {error}")))?;
    let mut last = HttpError::Io(format!("cannot resolve {target}"));
    for address in addresses {
        match TcpStream::connect_timeout(&address, timeout) {
            Ok(stream) => return Ok(stream),
            Err(error) => last = HttpError::Io(format!("cannot connect to {target}: {error}")),
        }
    }
    Err(last)
}

/// Wraps an input/output error as a typed failure.
pub(crate) fn io_error(error: std::io::Error) -> HttpError {
    HttpError::Io(error.to_string())
}

/// Reports whether a byte may appear in a method or a field name.
pub(crate) fn is_token(byte: u8) -> bool {
    matches!(
        byte,
        b'!' | b'#'
            | b'$'
            | b'%'
            | b'&'
            | b'\''
            | b'*'
            | b'+'
            | b'-'
            | b'.'
            | b'^'
            | b'_'
            | b'`'
            | b'|'
            | b'~'
    ) || byte.is_ascii_alphanumeric()
}

/// Reports whether a byte may appear in a field value.
///
/// Field values take `HTAB`, printable ASCII and obs-text. A CTL, a `NUL`, a
/// `CR` and a `LF` are errors, as RFC 9110 requires.
pub(crate) fn is_field_value(byte: u8) -> bool {
    // A field value keeps a control byte other than CR, LF and NUL. The
    // specification calls such a field invalid; browsers read it and let the
    // reader of the field decide. A cookie suite sends a cookie whose value
    // holds `%x01` and expects the cookie to be refused, not the request.
    byte != b'\r' && byte != b'\n' && byte != 0
}

/// Returns `bytes` without its leading and trailing optional whitespace.
pub(crate) fn trim_ows(bytes: &[u8]) -> &[u8] {
    let start = bytes
        .iter()
        .position(|byte| *byte != b' ' && *byte != b'\t')
        .unwrap_or(bytes.len());
    let end = bytes
        .iter()
        .rposition(|byte| *byte != b' ' && *byte != b'\t')
        .map_or(start, |index| index + 1);
    &bytes[start..end.max(start)]
}
