//! Reads the reftest link and the fuzzy allowance of a case page.

use super::paths::local_name;
use super::tree::Probe;

/// One `<link rel="match">` or `<link rel="mismatch">` of a case.
pub(super) struct Link {
    pub(super) href: String,
    pub(super) mismatch: bool,
    pub(super) fuzzy: Option<Fuzzy>,
}

/// How much a case may differ from its reference, from a `fuzzy` annotation.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) struct Fuzzy {
    /// Largest allowed difference of one channel, from 0 to 255.
    pub(super) max_difference: u8,
    /// Largest allowed number of differing pixels.
    pub(super) total_pixels: usize,
}

impl Fuzzy {
    /// The allowance of a bare `fuzzy` attribute.
    ///
    /// WPT requires both values, so it does not define this case. A bare
    /// attribute asks for a small tolerance, and this is that tolerance.
    const BARE: Self = Self {
        max_difference: 1,
        total_pixels: 100,
    };
}

/// Returns the first reftest link of a parsed case.
///
/// The brick's parser builds a tree, so only a real `link` element counts: a
/// tag inside a comment, a style or a script is text, and an unknown element
/// such as the `<line>` of one upstream file is not a link.
pub(super) fn reftest_link(probe: &Probe) -> Option<Link> {
    for node in probe.elements() {
        if probe.name(node).map(local_name) != Some("link") {
            continue;
        }
        let Some(rel) = probe.attribute(node, "rel") else {
            continue;
        };
        let mismatch = rel
            .split_ascii_whitespace()
            .any(|token| token.eq_ignore_ascii_case("mismatch"));
        let is_match = rel
            .split_ascii_whitespace()
            .any(|token| token.eq_ignore_ascii_case("match"));
        if !is_match && !mismatch {
            continue;
        }
        let Some(href) = probe.attribute(node, "href") else {
            continue;
        };
        let fuzzy = probe
            .attribute(node, "fuzzy")
            .and_then(parse_fuzzy)
            .or_else(|| meta_fuzzy(probe));
        return Some(Link {
            href: href.to_owned(),
            mismatch,
            fuzzy,
        });
    }
    None
}

/// Returns the fuzzy allowance declared by a `<meta name="fuzzy">` element.
fn meta_fuzzy(probe: &Probe) -> Option<Fuzzy> {
    for node in probe.elements() {
        if probe.name(node).map(local_name) != Some("meta") {
            continue;
        }
        let Some(name) = probe.attribute(node, "name") else {
            continue;
        };
        if !name.eq_ignore_ascii_case("fuzzy") {
            continue;
        }
        let Some(content) = probe.attribute(node, "content") else {
            continue;
        };
        if let Some(fuzzy) = parse_fuzzy(content) {
            return Some(fuzzy);
        }
    }
    None
}

/// Reads a fuzzy value: `maxDifference;totalPixels`.
///
/// The names `maxDifference=` and `totalPixels=` are optional, and a range
/// such as `5-10;200-300` takes its upper bound. A value that names a reference
/// before the first colon keeps only the numbers after it. An empty value asks
/// for [`Fuzzy::BARE`].
fn parse_fuzzy(value: &str) -> Option<Fuzzy> {
    let value = value.trim();
    if value.is_empty() {
        return Some(Fuzzy::BARE);
    }
    let value = value.rsplit_once(':').map_or(value, |(_, numbers)| numbers);
    let mut parts = value.split(';');
    let max_difference = parse_range(parts.next()?, "maxDifference")?;
    let total_pixels = parse_range(parts.next()?, "totalPixels")?;
    Some(Fuzzy {
        max_difference: u8::try_from(max_difference).unwrap_or(u8::MAX),
        total_pixels,
    })
}

/// Reads one range of a fuzzy value, with an optional name and an upper bound.
fn parse_range(text: &str, name: &str) -> Option<usize> {
    let text = text.trim();
    let text = text
        .strip_prefix(name)
        .map_or(text, |rest| rest.trim_start_matches('='));
    text.rsplit('-').next()?.trim().parse().ok()
}
