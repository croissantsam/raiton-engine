use super::*;

/// Returns the request path, with `/` for an empty one.
pub(super) fn request_path(url: &Url) -> &str {
    let path = url.path();
    if path.is_empty() { "/" } else { path }
}

/// Returns the default cookie path of a URL.
pub(super) fn default_path(url: &Url) -> String {
    let path = url.path();
    if !path.starts_with('/') {
        return "/".to_owned();
    }
    match path.rfind('/') {
        Some(0) | None => "/".to_owned(),
        Some(index) => path[..index].to_owned(),
    }
}

/// Reports whether a scheme can carry a secure cookie.
///
/// Only a secure scheme counts. A loopback host does not: the `cookies/prefix/`
/// cases expect a `Secure` cookie of an `http` origin to be refused, even when
/// the harness serves that origin from `127.0.0.1`.
pub(super) fn is_secure_scheme(scheme: &str) -> bool {
    scheme.eq_ignore_ascii_case("https") || scheme.eq_ignore_ascii_case("wss")
}

/// Reports whether a request host matches a stored cookie.
pub(super) fn domain_matches(host: &str, cookie: &Cookie) -> bool {
    if cookie.host_only {
        host.eq_ignore_ascii_case(&cookie.domain)
    } else {
        host_matches_domain(host, &cookie.domain)
    }
}

/// Implements the domain-match rule of RFC 6265 for a lowercase host.
pub(super) fn host_matches_domain(host: &str, domain: &str) -> bool {
    // An IP address host matches only its own text, never a suffix.
    if host.parse::<std::net::IpAddr>().is_ok() {
        return host.eq_ignore_ascii_case(domain);
    }
    host.eq_ignore_ascii_case(domain)
        || host
            .strip_suffix(domain)
            .is_some_and(|prefix| prefix.ends_with('.'))
}

/// Implements the path-match rule of RFC 6265.
pub(super) fn path_matches(request: &str, cookie: &str) -> bool {
    if request == cookie {
        return true;
    }
    if !request.starts_with(cookie) {
        return false;
    }
    cookie.ends_with('/') || request[cookie.len()..].starts_with('/')
}
