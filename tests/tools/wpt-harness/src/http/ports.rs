//! The host names and loopback ports of the server.

/// The host name of every document of a run.
///
/// It is the primary host of the WPT suite. The harness maps it and its
/// subdomains, and the alternate host of the suite, to the loopback listener.
pub(crate) const HOST: &str = "web-platform.test";

/// The alternate host of the suite, a different site from `HOST`.
pub(crate) const ALT_HOST: &str = "not-web-platform.test";

/// The two HTTP and two HTTPS loopback ports of one server.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Ports {
    /// The first HTTP port, which `get` and the test documents use.
    pub(crate) first: u16,
    /// The second HTTP port, so a test can reach a second origin.
    pub(crate) second: u16,
    /// The first HTTPS port.
    pub(crate) https_first: u16,
    /// The second HTTPS port, so a secure case can reach a second origin.
    pub(crate) https_second: u16,
    /// The UDP port of the WebTransport over HTTP/3 server.
    pub(crate) webtransport_h3: u16,
}

impl Ports {
    /// Returns the value of one `{{ports[SCHEME][INDEX]}}` substitution.
    pub(crate) fn lookup(&self, scheme: &str, index: &str) -> Option<u16> {
        let ports = match scheme {
            "http" | "http-local" | "http-public" | "ws" => (self.first, self.second),
            "https" | "https-local" | "https-public" | "wss" => {
                (self.https_first, self.https_second)
            }
            "webtransport-h3" => (self.webtransport_h3, self.webtransport_h3),
            _ => return None,
        };
        match index {
            "0" => Some(ports.0),
            "1" => Some(ports.1),
            _ => None,
        }
    }
}
