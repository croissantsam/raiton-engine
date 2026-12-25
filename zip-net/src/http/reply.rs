use super::*;

/// Filters the headers of a cross-origin CORS response for its page.
pub(super) fn finish(
    mut fetched: Fetched,
    request: &HttpRequest,
    page_origin: Option<&str>,
) -> Fetched {
    // A redirect answer keeps its `Location` for the layer that follows the
    // chain. A page never reads it: a manual redirect becomes an opaque reply.
    let location = matches!(fetched.response.status, 301 | 302 | 303 | 307 | 308)
        .then(|| fetched.response.header("location").map(str::to_owned))
        .flatten();
    fetched.response.headers = visible_headers(&fetched.response.headers, request, page_origin);
    if let Some(location) = location
        && !fetched
            .response
            .headers
            .iter()
            .any(|(name, _)| name.eq_ignore_ascii_case("location"))
    {
        fetched
            .response
            .headers
            .push(("location".to_owned(), location));
    }
    fetched
}

/// Builds the `504 Gateway Timeout` answer of a request that allows only a
/// cached response, when the cache holds no fresh one.
pub(super) fn gateway_timeout() -> HttpResponse {
    HttpResponse {
        status: 504,
        status_text: "Gateway Timeout".to_owned(),
        headers: Vec::new(),
        body: Vec::new(),
    }
}

/// Reports whether a request may read and write the cache.
///
/// Only a `GET` without a `no-store` request directive and without a
/// conditional header of its own takes part. A page that asks for a fresh copy
/// bypasses the stored one, as RFC 9111 says, and a `304` to its own `If-Match`
/// or `If-None-Match` goes back to the page, as the Fetch standard says.
pub(super) fn cacheable(request: &HttpRequest) -> bool {
    const CONDITIONAL: [&str; 5] = [
        "if-match",
        "if-modified-since",
        "if-none-match",
        "if-range",
        "if-unmodified-since",
    ];
    request.method().eq_ignore_ascii_case("GET")
        && !CONDITIONAL
            .iter()
            .any(|name| request.header(name).is_some())
        && !request.header("cache-control").is_some_and(|value| {
            value
                .split(',')
                .any(|directive| directive.trim().eq_ignore_ascii_case("no-store"))
        })
}

/// Builds the response that a `data:` URL stands for.
///
/// The status is always `200 OK` and the content type is the media type of the
/// URL with its charset. A `HEAD` request gets the same fields and no body.
/// A percent-encoded or base64 payload gives the same response.
pub(super) fn data_response(
    request: &HttpRequest,
    max_body: usize,
) -> Result<HttpResponse, HttpError> {
    let data = DataUrl::parse(request.url())?.ok_or(HttpError::UnsupportedScheme)?;
    let length = data.bytes().len();
    if length > max_body {
        return Err(HttpError::BodyTooLarge);
    }
    let body = if request.method().eq_ignore_ascii_case("HEAD") {
        Vec::new()
    } else {
        data.bytes().to_vec()
    };
    Ok(HttpResponse {
        status: 200,
        status_text: "OK".to_owned(),
        headers: vec![
            ("content-type".to_owned(), data.content_type().to_owned()),
            ("content-length".to_owned(), length.to_string()),
        ],
        body,
    })
}
