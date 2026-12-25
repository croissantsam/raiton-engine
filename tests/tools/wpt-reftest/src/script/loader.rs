//! Reads external script sources from the suite checkout.

use std::fs;
use std::path::{Path, PathBuf};

use zip_engine::{ScriptRequest, ScriptSource};

/// Reads one external script source from the suite checkout.
///
/// The URL resolves against the page URL of the suite origin; the path under
/// the suite root names the file. A `data:` URL, a remote origin, a path that
/// leaves the suite or a missing file returns `None`, so the page continues
/// as a browser does when a script fails to load.
pub(super) fn load_script(suite: &Path, request: &ScriptRequest) -> Option<ScriptSource> {
    let url = request.url.as_str();
    let rest = match url.split_once("://") {
        Some((_, rest)) => rest.split_once('/').map_or(rest, |(_, path)| path),
        None => return None,
    };
    let without = rest.split(['?', '#']).next().unwrap_or(rest);
    let decoded = percent_decode(without);
    let mut relative = PathBuf::new();
    for segment in decoded.trim_start_matches('/').split('/') {
        match segment {
            "" | "." => {}
            ".." => return None,
            name => relative.push(name),
        }
    }
    if relative.as_os_str().is_empty() {
        return None;
    }
    let path = suite.join(&relative);
    let bytes = fs::read(path).ok()?;
    let text = String::from_utf8_lossy(&bytes).into_owned();
    let extension = relative.extension().and_then(|value| value.to_str());
    let content_type = match extension {
        Some(extension)
            if extension.eq_ignore_ascii_case("js") || extension.eq_ignore_ascii_case("mjs") =>
        {
            "text/javascript"
        }
        _ => "text/plain",
    };
    Some(ScriptSource {
        text,
        content_type: Some(content_type.to_owned()),
        nosniff: false,
        referrer_policy: None,
        url: url.to_owned(),
        url_list: vec![url.to_owned()],
        allow_origin: None,
        csp: None,
        service_worker_allowed: None,
    })
}

/// Decodes `%XX` escapes in a URL path.
fn percent_decode(path: &str) -> String {
    let bytes = path.as_bytes();
    let mut decoded = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' && index + 2 < bytes.len() {
            let high = (bytes[index + 1] as char).to_digit(16);
            let low = (bytes[index + 2] as char).to_digit(16);
            if let (Some(high), Some(low)) = (high, low) {
                decoded.push((high * 16 + low) as u8);
                index += 3;
                continue;
            }
        }
        decoded.push(bytes[index]);
        index += 1;
    }
    String::from_utf8_lossy(&decoded).into_owned()
}
