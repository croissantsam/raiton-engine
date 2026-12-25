use super::*;

/// Builds the request that a redirect response asks for.
pub(super) fn redirect(
    request: &HttpRequest,
    response: &HttpResponse,
) -> Result<Option<HttpRequest>, HttpError> {
    if !matches!(response.status, 301 | 302 | 303 | 307 | 308) {
        return Ok(None);
    }
    let Some(location) = response.header("location") else {
        return Ok(None);
    };
    let target = request.url().join(&location_reference(location))?;
    if target.scheme() != "http" && target.scheme() != "https" {
        return Err(HttpError::UnsupportedScheme);
    }
    let origin_changed = request.url().origin() != target.origin();
    let mut next = request.clone();
    next.set_url(target);
    next.redirect_metadata();
    if drops_body(response.status, request.method()) {
        next.set_method("GET");
        next.set_body(Vec::new());
        // The Fetch standard drops every field that describes the body once a
        // redirect empties it, so a `Content-Encoding` of the old body never
        // reaches the next server.
        for name in [
            "content-length",
            "content-type",
            "transfer-encoding",
            "content-encoding",
            "content-language",
            "content-location",
        ] {
            next.remove_header(name);
        }
    }
    if origin_changed {
        next.remove_header("authorization");
    }
    Ok(Some(next))
}

/// Returns the reference a `Location` field names, for [`Url::join`].
///
/// The field is a byte sequence. A byte at or above `0x80` is percent-encoded
/// as it came, so a raw `0xff` becomes `%FF` and a raw UTF-8 sequence becomes
/// its three escapes, while an escape the server already wrote stays as it is.
pub(super) fn location_reference(location: &str) -> String {
    let mut reference = String::with_capacity(location.len());
    for character in location.chars() {
        let code = character as u32;
        if code < 0x80 {
            reference.push(character);
        } else if let Ok(byte) = u8::try_from(code) {
            reference.push('%');
            reference.push_str(&format!("{byte:02X}"));
        }
    }
    reference
}

/// Reports whether a redirect turns the method into a body-less `GET`.
///
/// A `303` keeps a `GET` and a `HEAD` as they are, so a request that already
/// had no body keeps the fields that describe one, as
/// `fetch/api/redirect/redirect-method.any.js` checks.
pub(super) fn drops_body(status: u16, method: &str) -> bool {
    if method.eq_ignore_ascii_case("HEAD") {
        return false;
    }
    match status {
        303 => !method.eq_ignore_ascii_case("GET"),
        301 | 302 => method.eq_ignore_ascii_case("POST"),
        _ => false,
    }
}
