//! Resolves local URLs, data URLs and the resources the engine loads.

use std::fs;
use std::path::{Component, Path, PathBuf};

use super::data::{data_url_bytes, percent_decode};
use super::fonts::decode_font;

/// Rewrites every relative local `url()` of a sheet to a suite-root path.
///
/// The sheet is read from `sheet` and later inlined into a page in another
/// directory, so a relative href such as `../support/a.png` would resolve
/// against the page and miss the file. A URL that already starts with `/`,
/// names a `data:` or remote resource, or names a file the suite lacks stays
/// as written, so the page keeps its skip.
pub(super) fn rebase_urls(suite: &Path, sheet: &Path, css: &str) -> String {
    let Some(directory) = sheet.parent() else {
        return css.to_owned();
    };
    let lower = css.to_ascii_lowercase();
    let mut out = String::with_capacity(css.len());
    let mut pos = 0;
    let mut start = 0;
    while let Some(offset) = lower.get(start..).and_then(|rest| rest.find("url(")) {
        let open = start + offset + 4;
        let Some(rest) = css.get(open..) else {
            break;
        };
        let trimmed = rest.trim_start();
        let consumed = rest.len() - trimmed.len();
        let (raw, length, quoted) = match trimmed.chars().next() {
            Some(quote @ ('\'' | '"')) => {
                let inner = &trimmed[1..];
                match inner.find(quote) {
                    Some(close) => (&inner[..close], close + 2, true),
                    None => (inner, inner.len() + 1, true),
                }
            }
            _ => match trimmed.find(')') {
                Some(close) => (&trimmed[..close], close, false),
                None => (trimmed, trimmed.len(), false),
            },
        };
        let value = raw.trim();
        let leading = raw.len() - raw.trim_start().len();
        let value_start = open + consumed + usize::from(quoted) + leading;
        let value_end = value_start + value.len();
        if let Some(replacement) = rebase_target(suite, directory, value)
            && value_start >= pos
            && let Some(before) = css.get(pos..value_start)
        {
            out.push_str(before);
            out.push_str(&replacement);
            pos = value_end;
        }
        start = open + consumed + length + 1;
        if start >= css.len() {
            break;
        }
    }
    out.push_str(css.get(pos..).unwrap_or_default());
    out
}

/// Returns the suite-root path of one relative local URL, or `None` when the
/// URL is not a local file the suite holds.
fn rebase_target(suite: &Path, directory: &Path, url: &str) -> Option<String> {
    if url.is_empty()
        || url.starts_with('#')
        || url.starts_with('/')
        || url.starts_with("//")
        || url.contains("://")
        || url
            .get(..5)
            .is_some_and(|head| head.eq_ignore_ascii_case("data:"))
    {
        return None;
    }
    let tail = url.find(['?', '#']).unwrap_or(url.len());
    let (target, suffix) = url.split_at(tail);
    if target.is_empty() {
        return None;
    }
    let href = percent_decode(target);
    let path = local_path(suite, directory, &href)?;
    let relative = path.strip_prefix(suite).ok()?;
    let mut parts = Vec::new();
    for component in relative.components() {
        match component {
            Component::Normal(part) => parts.push(part.to_string_lossy().into_owned()),
            Component::CurDir => {}
            _ => return None,
        }
    }
    if parts.is_empty() {
        return None;
    }
    Some(format!("/{}{suffix}", parts.join("/")))
}

/// Returns the absolute path of a href that names an existing local file.
///
/// A href that starts with `/` resolves against the suite root, as the
/// reference href of a case does.
pub(super) fn local_path(suite: &Path, base: &Path, href: &str) -> Option<PathBuf> {
    let joined = match href.strip_prefix('/') {
        Some(absolute) => suite.join(absolute),
        None => base.join(href),
    };
    let mut path = PathBuf::new();
    for component in joined.components() {
        match component {
            Component::Normal(part) => path.push(part),
            Component::RootDir => path.push(Component::RootDir.as_os_str()),
            Component::CurDir => {}
            Component::ParentDir => {
                if !path.pop() {
                    return None;
                }
            }
            Component::Prefix(_) => return None,
        }
    }
    // The suite root bounds the read: a href with enough `..` is left as
    // written, so the page keeps its skip.
    if !path.starts_with(suite) || !path.is_file() {
        return None;
    }
    Some(path)
}

/// Extension of a resource that the engine can decode or parse.
fn supported_extension(path: &Path) -> bool {
    let Some(extension) = path.extension().and_then(|value| value.to_str()) else {
        return false;
    };
    matches!(
        extension.to_ascii_lowercase().as_str(),
        "png"
            | "jpg"
            | "jpeg"
            | "ico"
            | "gif"
            | "avif"
            | "ttf"
            | "otf"
            | "woff"
            | "woff2"
            | "svg"
            | "html"
            | "htm"
            | "xml"
    )
}

/// Reports whether `url` names an existing local file the engine can load.
pub(crate) fn supported_local(suite: &Path, page_path: &str, url: &str) -> bool {
    let trimmed = url.trim();
    if trimmed
        .get(..5)
        .is_some_and(|head| head.eq_ignore_ascii_case("data:"))
    {
        return data_url_bytes(trimmed).is_some();
    }
    if trimmed.is_empty()
        || trimmed.starts_with('#')
        || trimmed.contains("://")
        || trimmed.starts_with("//")
    {
        return false;
    }
    let base = Path::new(page_path)
        .parent()
        .map_or_else(|| suite.to_path_buf(), |directory| suite.join(directory));
    let tail = trimmed.split(['?', '#']).next().unwrap_or(trimmed);
    let href = percent_decode(tail);
    let Some(path) = local_path(suite, &base, &href) else {
        return false;
    };
    supported_extension(&path)
}

/// Reads a local resource the engine asks for, or returns `None`.
///
/// Only local files inside the suite with an extension the engine can use are
/// read. A `data:` URL, a remote URL or a missing file returns `None`.
pub(crate) fn load_resource(suite: &Path, page_path: &str, url: &str) -> Option<Vec<u8>> {
    let trimmed = url.trim();
    if trimmed
        .get(..5)
        .is_some_and(|head| head.eq_ignore_ascii_case("data:"))
    {
        return data_url_bytes(trimmed);
    }
    if trimmed.is_empty()
        || trimmed.starts_with('#')
        || trimmed.contains("://")
        || trimmed.starts_with("//")
    {
        return None;
    }
    let base = Path::new(page_path)
        .parent()
        .map_or_else(|| suite.to_path_buf(), |directory| suite.join(directory));
    let tail = trimmed.split(['?', '#']).next().unwrap_or(trimmed);
    let href = percent_decode(tail);
    let path = local_path(suite, &base, &href)?;
    if !supported_extension(&path) {
        return None;
    }
    decode_font(fs::read(path).ok()?)
}

/// Returns every valid URL written in CSS `url()` functions.
///
/// Comments are ignored, and a `url()` that CSS would reject is ignored too:
/// an unterminated quoted form, a missing closing `)`, or an empty value. A
/// browser drops a declaration with such a token instead of loading it, so the
/// page does not need that file. Backslash escapes inside the URL are decoded,
/// which lets `url(data:text/css,...\\)...` carry parentheses.
pub(crate) fn css_urls(css: &str) -> Vec<String> {
    let css = strip_comments(css);
    let lower = css.to_ascii_lowercase();
    let mut urls = Vec::new();
    let mut start = 0;
    while let Some(offset) = lower.get(start..).and_then(|rest| rest.find("url(")) {
        let open = start + offset + 4;
        let boundary = css
            .get(..start + offset)
            .and_then(|before| before.chars().last())
            .is_none_or(|before| {
                !(before.is_ascii_alphanumeric() || before == '-' || before == '_')
            });
        start = open;
        if !boundary {
            continue;
        }
        let Some(rest) = css.get(open..) else {
            break;
        };
        let trimmed = rest.trim_start();
        let consumed = rest.len() - trimmed.len();
        let Some((value, length)) = css_url_token(trimmed) else {
            continue;
        };
        if !value.is_empty() {
            urls.push(value);
        }
        start = open + consumed + length;
        if start >= css.len() {
            break;
        }
    }
    urls
}

/// Reads one `url()` token after `url(`, returning the unescaped URL and the
/// length of the token body. A malformed token returns `None`; CSS ignores it.
fn css_url_token(text: &str) -> Option<(String, usize)> {
    let first = text.chars().next()?;
    if first == '"' || first == '\'' {
        let quote = first;
        let mut at = 1;
        let mut value = String::new();
        loop {
            let character = text.get(at..)?.chars().next()?;
            let next = at + character.len_utf8();
            if character == quote {
                let rest = text.get(next..)?.trim_start();
                rest.strip_prefix(')')?;
                return Some((value, text.len() - rest.len()));
            }
            if character == '\\' {
                let escaped = text.get(next..)?.chars().next()?;
                value.push(escaped);
                at = next + escaped.len_utf8();
                continue;
            }
            value.push(character);
            at = next;
        }
    }
    let mut at = 0;
    let mut value = String::new();
    loop {
        let character = text.get(at..)?.chars().next()?;
        let next = at + character.len_utf8();
        if character == ')' {
            return Some((value, next));
        }
        if character.is_ascii_whitespace() {
            let rest = text.get(next..)?.trim_start();
            if rest.starts_with(')') {
                return Some((value, text.len() - rest.len() + 1));
            }
            return None;
        }
        if character == '\\' {
            let escaped = text.get(next..)?.chars().next()?;
            value.push(escaped);
            at = next + escaped.len_utf8();
            continue;
        }
        if character == '"' || character == '\'' || character == '(' {
            return None;
        }
        value.push(character);
        at = next;
    }
}

/// Removes every `/* ... */` comment of a stylesheet.
fn strip_comments(css: &str) -> String {
    let mut out = String::with_capacity(css.len());
    let mut rest = css;
    while let Some(at) = rest.find("/*") {
        out.push_str(&rest[..at]);
        rest = &rest[at + 2..];
        match rest.find("*/") {
            Some(end) => rest = &rest[end + 2..],
            None => return out,
        }
    }
    out.push_str(rest);
    out
}
