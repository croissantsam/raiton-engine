use super::*;

/// The trimmed values of every `name` header of `headers`, split on commas
/// and lowercased.
pub(super) fn header_list(headers: &[(String, String)], name: &str) -> Vec<String> {
    headers
        .iter()
        .filter(|(field, _)| field.eq_ignore_ascii_case(name))
        .flat_map(|(_, value)| value.split(','))
        .map(|value| value.trim().to_ascii_lowercase())
        .filter(|value| !value.is_empty())
        .collect()
}

/// The trimmed value of `name` when the response has exactly one such header.
pub(super) fn single_header<'a>(response: &'a HttpResponse, name: &str) -> Option<&'a str> {
    let mut values = response
        .headers
        .iter()
        .filter(|(field, _)| field.eq_ignore_ascii_case(name))
        .map(|(_, value)| value.trim());
    let first = values.next()?;
    if values.next().is_some() {
        return None;
    }
    Some(first)
}

/// Parses every value of `name` as comma-separated HTTP tokens, as the
/// standard's `extract header list values` does for header names and methods.
/// A value that holds anything else fails the CORS protocol.
pub(super) fn token_list(
    headers: &[(String, String)],
    name: &str,
) -> Result<Vec<String>, HttpError> {
    let mut items = Vec::new();
    for (field, value) in headers {
        if !field.eq_ignore_ascii_case(name) {
            continue;
        }
        for part in value.split(',') {
            let item = part.trim();
            if item.is_empty() {
                continue;
            }
            if !item.bytes().all(is_token) {
                return Err(HttpError::Cors);
            }
            items.push(item.to_owned());
        }
    }
    Ok(items)
}

/// Reports whether the request carries credentials across an origin.
pub(super) fn include_credentials(request: &HttpRequest) -> bool {
    request.credentials() == CredentialsRequestMode::Include
}

/// Reports whether one hop reads and stores cookies, from the credentials
/// mode of the request and the origin of the page.
pub(super) fn credentials_allowed(request: &HttpRequest, page_origin: Option<&str>) -> bool {
    match request.credentials() {
        CredentialsRequestMode::Omit => false,
        CredentialsRequestMode::Include => true,
        CredentialsRequestMode::SameOrigin => match page_origin {
            Some(origin) => request.url().origin().as_deref() == Some(origin),
            None => true,
        },
    }
}

/// The origin string the CORS protocol compares against for one hop.
///
/// A request whose chain crossed another origin carries `Origin: null`; its
/// preflight and its response check use that tainted origin too.
pub(super) fn request_origin(request: &HttpRequest, page_origin: &str) -> String {
    request
        .header("origin")
        .map_or_else(|| page_origin.to_owned(), str::to_owned)
}

/// Refuses a no-cors response whose `Cross-Origin-Resource-Policy` does not
/// allow the page that asked for it.
///
/// The standard checks the policy of every response, including a redirect
/// response, against the origin of the document. A same-origin response is
/// always allowed, and a field with an unknown value allows the response.
pub(super) fn check_corp(
    request: &HttpRequest,
    response: &HttpResponse,
    page_origin: Option<&str>,
) -> Result<(), HttpError> {
    if request.mode() != RequestMode::NoCors {
        return Ok(());
    }
    let Some(page_origin) = page_origin else {
        return Ok(());
    };
    if request.url().origin().as_deref() == Some(page_origin) {
        return Ok(());
    }
    let Some(value) = response.header("cross-origin-resource-policy") else {
        return Ok(());
    };
    match value.trim() {
        "same-origin" => Err(HttpError::Corp),
        "same-site" if !same_site(request.url(), page_origin) => Err(HttpError::Corp),
        _ => Ok(()),
    }
}

/// Reports whether `url` and the serialized origin `page_origin` are
/// same-site under the `Cross-Origin-Resource-Policy` rules.
///
/// The check is schemelessly same site, then an HTTPS response is only same
/// site with an HTTPS initiator. There is no public suffix list here, so a
/// host is same-site with its own subdomains and with itself. An IP host
/// matches only itself, and an opaque origin `null` is never same-site with
/// another origin.
pub(super) fn same_site(url: &Url, page_origin: &str) -> bool {
    let Ok(page) = Url::parse(page_origin) else {
        return false;
    };
    if page.scheme() != "https" && url.scheme() == "https" {
        return false;
    }
    match (page.host(), url.host()) {
        (Some(left), Some(right)) => same_site_hosts(left, right),
        _ => false,
    }
}

/// Reports whether two host names are same-site.
pub fn same_site_hosts(left: &str, right: &str) -> bool {
    if left.eq_ignore_ascii_case(right) {
        return true;
    }
    let is_ip = |host: &str| {
        host.starts_with('[')
            || host
                .bytes()
                .all(|byte| byte.is_ascii_digit() || byte == b'.' || byte == b':')
    };
    if is_ip(left) || is_ip(right) {
        return false;
    }
    let left = left.trim_end_matches('.').to_ascii_lowercase();
    let right = right.trim_end_matches('.').to_ascii_lowercase();
    if left == right {
        return true;
    }
    let suffix = |child: &str, parent: &str| {
        child.len() > parent.len()
            && child.ends_with(parent)
            && child.as_bytes()[child.len() - parent.len() - 1] == b'.'
    };
    suffix(&left, &right) || suffix(&right, &left)
}

/// Reports whether the CORS protocol governs one hop.
///
/// A hop to another origin is a CORS request; so is a hop back to the origin
/// of the page after the chain crossed another origin, which carries the
/// tainted origin `null`.
pub(super) fn cors_applies(request: &HttpRequest, page_origin: &str) -> bool {
    request.url().origin().as_deref() != Some(page_origin)
        || request
            .header("origin")
            .is_some_and(|origin| origin != page_origin)
}

/// Refuses a CORS request whose URL carries user information, as the standard
/// turns it into a network error.
pub(super) fn check_url_credentials(request: &HttpRequest) -> Result<(), HttpError> {
    let url = request.url();
    if url.username().is_some() || url.password().is_some() {
        return Err(HttpError::Cors);
    }
    Ok(())
}

/// Checks one response against the CORS protocol for `page_origin`.
pub(super) fn cors_check(
    response: &HttpResponse,
    page_origin: &str,
    include_credentials: bool,
) -> Result<(), HttpError> {
    let Some(value) = single_header(response, "access-control-allow-origin") else {
        return Err(HttpError::Cors);
    };
    let allowed = if value == "*" {
        !include_credentials
    } else {
        value == page_origin
    };
    if !allowed {
        return Err(HttpError::Cors);
    }
    if include_credentials {
        let credentials = single_header(response, "access-control-allow-credentials")
            .is_some_and(|value| value.eq_ignore_ascii_case("true"));
        if !credentials {
            return Err(HttpError::Cors);
        }
    }
    Ok(())
}

/// Checks the answer of one preflight and returns its `Access-Control-Max-Age`
/// in seconds, or zero when it must not be cached.
pub(super) fn check_preflight(
    response: &HttpResponse,
    page_origin: &str,
    include_credentials: bool,
    method: &str,
    headers: &[String],
) -> Result<u32, HttpError> {
    if !(200..300).contains(&response.status) {
        return Err(HttpError::Cors);
    }
    cors_check(response, page_origin, include_credentials)?;
    let safe_method = matches!(
        method.to_ascii_uppercase().as_str(),
        "GET" | "HEAD" | "POST"
    );
    let methods = token_list(&response.headers, "access-control-allow-methods")?;
    if !safe_method {
        let wildcard = !include_credentials && methods.iter().any(|value| value == "*");
        if !wildcard && !methods.iter().any(|value| value == method) {
            return Err(HttpError::Cors);
        }
    }
    let allowed: Vec<String> = token_list(&response.headers, "access-control-allow-headers")?
        .into_iter()
        .map(|value| value.to_ascii_lowercase())
        .collect();
    let wildcard = !include_credentials && allowed.iter().any(|value| value == "*");
    for header in headers {
        if header == "authorization" {
            if !allowed.iter().any(|value| value == header) {
                return Err(HttpError::Cors);
            }
        } else if !wildcard && !allowed.iter().any(|value| value == header) {
            return Err(HttpError::Cors);
        }
    }
    let max_age = single_header(response, "access-control-max-age")
        .and_then(|value| value.parse::<i64>().ok())
        .unwrap_or(5);
    Ok(u32::try_from(max_age.max(0)).unwrap_or(u32::MAX))
}

/// Returns the headers of a response that the page may read.
///
/// A cross-origin CORS response shows only the safelisted names and the names
/// its `Access-Control-Expose-Headers` field lists, and a `*` wildcard exposes
/// every name only without credentials. Any other response keeps its headers.
pub(super) fn visible_headers(
    headers: &[(String, String)],
    request: &HttpRequest,
    page_origin: Option<&str>,
) -> Vec<(String, String)> {
    if request.mode() != RequestMode::Cors {
        return headers.to_vec();
    }
    let Some(page) = page_origin else {
        return headers.to_vec();
    };
    if !cors_applies(request, page) {
        return headers.to_vec();
    }
    let include = include_credentials(request);
    let mut names: Vec<String> = SAFELISTED_RESPONSE_HEADERS
        .iter()
        .map(|name| (*name).to_owned())
        .collect();
    let mut wildcard = false;
    for value in header_list(headers, "access-control-expose-headers") {
        if value == "*" {
            wildcard = true;
        } else {
            names.push(value);
        }
    }
    if wildcard && !include {
        return headers.to_vec();
    }
    headers
        .iter()
        .filter(|(name, _)| names.contains(&name.to_ascii_lowercase()))
        .cloned()
        .collect()
}
