//! Decides whether a page needs a resource the runner cannot use.

use std::path::Path;

use super::paths::resolve;
use super::tree::Probe;
use crate::resources::{css_urls, has_import, supported_local};

/// Why a page cannot be compared, when a resource keeps it out.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(super) enum Need {
    /// A file the harness cannot read.
    Resource(String),
    /// A file it can read, or an element with no file, that the engine cannot
    /// paint.
    Unpainted(String),
}

/// Returns why a page cannot be compared, from a resource the runner cannot
/// use.
///
/// The page is the rewritten one, so a local sheet is already inlined and its
/// `link` is gone. An element comes first: a page that holds an `<img>` whose
/// file is on disk is a paint gap, not a missing file, and the two reasons must
/// stay apart in `docs/conformance/README.md`. A leftover `@import` or `url()`
/// names an image, a font or a sheet the runner could not read, so it stays a
/// resource. Only the CSS text is read, so the words `url()` or `<script` in a
/// comment or in visible prose do not turn a case into a skip.
pub(super) fn page_need(probe: &Probe, suite: &Path, page: &str) -> Option<Need> {
    if let Some(need) = element_need(probe, suite, page) {
        return Some(need);
    }
    if probe.has_stylesheet_link() {
        return Some(Need::Resource("stylesheet link".to_owned()));
    }
    for css in probe.style_sources() {
        for url in css_urls(css) {
            if !url.starts_with('#') && !supported_local(suite, page, &url) {
                return Some(Need::Resource("url()".to_owned()));
            }
        }
        if has_import(css) {
            return Some(Need::Resource("@import".to_owned()));
        }
    }
    None
}

/// Returns why the resource elements of a page keep it out, when one does.
///
/// A `src` that names a file the suite has is [`Need::Unpainted`], and so is an
/// inline `<svg>` or `<canvas>`, which needs no file. A `src` that is missing,
/// remote or empty is [`Need::Resource`], because the runner cannot know what
/// the page would paint.
fn element_need(probe: &Probe, suite: &Path, page: &str) -> Option<Need> {
    let mut present = None;
    for (name, source) in probe.resource_sources() {
        // The engine paints `<video>` boxes and their WebVTT cue boxes, so a
        // video with local sources can reach the comparison.
        if name.eq_ignore_ascii_case("video") {
            continue;
        }
        // An `iframe` with no `src`, or with an `about:blank` one, loads an
        // empty document, so it paints no content of its own. The engine lays
        // out and paints its box, so the case can reach the comparison.
        if name.eq_ignore_ascii_case("iframe")
            && source.as_deref().is_none_or(|source| {
                let source = source.trim();
                source.is_empty() || source.eq_ignore_ascii_case("about:blank")
            })
        {
            continue;
        }
        // An `img` or an SVG `image` with no source paints no image, and one
        // with a local or `data:` source the engine can decode is painted, so
        // neither keeps the page out of the comparison.
        if (name.eq_ignore_ascii_case("img") || name.eq_ignore_ascii_case("image"))
            && source.as_deref().is_none_or(|source| {
                source.trim().is_empty() || supported_local(suite, page, source)
            })
        {
            continue;
        }
        if present.is_none() {
            present = Some(name.to_owned());
        }
        let Some(source) = source else {
            continue;
        };
        if source.starts_with("data:") {
            continue;
        }
        if source.contains("://") || source.starts_with("//") {
            return Some(Need::Resource(source));
        }
        match resolve(page, &source) {
            Some(path) if suite.join(&path).is_file() => {}
            _ => return Some(Need::Resource(source)),
        }
    }
    present.map(Need::Unpainted)
}
