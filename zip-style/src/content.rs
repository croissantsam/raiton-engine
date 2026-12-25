//! Resolved `::before` and `::after` generated text, with CSS counters.

mod counters;
mod format;
mod lists;
mod quotes;
mod registry;
mod scan;
mod styles;
mod walk;

use crate::computed::ComputedStyle;
use crate::property::PropertyId;
use quotes::QuoteSet;
use zip_dom::{Document, NodeId};

pub(crate) use walk::resolve;

/// Formats one counter value in the named counter style, without suffix.
pub(crate) fn format_counter_text(value: i32, style: &str) -> String {
    format::format_counter(value, style)
}

/// Formats one list marker: prefix, counter value and suffix.
pub(crate) fn format_marker_text(value: i32, style: &str) -> String {
    format::format_marker(value, style)
}

/// Index of a node in the style arrays.
pub(super) fn slot(node: NodeId) -> Option<usize> {
    usize::try_from(node.get().saturating_sub(1)).ok()
}

/// Reads the name of an element, in ASCII lower case.
pub(super) fn tag_name(document: &Document, node: NodeId) -> Option<String> {
    let element = document.node(node)?.data().as_element()?;
    Some(element.name().to_ascii_lowercase())
}

/// Reads one attribute of an element.
pub(super) fn element_attribute<'a>(
    document: &'a Document,
    node: NodeId,
    name: &str,
) -> Option<&'a str> {
    let element = document.node(node)?.data().as_element()?;
    element
        .attributes()
        .iter()
        .find(|attribute| attribute.name().eq_ignore_ascii_case(name))
        .map(|attribute| attribute.value())
}

/// Resolves explicit quotes on a pseudo-element; inherited values use its element.
pub(in crate::content) fn pseudo_quotes(
    pseudo: &ComputedStyle<'_>,
    lang: &str,
    root_lang: &str,
) -> Option<QuoteSet> {
    let value = pseudo.get(PropertyId::Quotes).trim();
    if value.is_empty()
        || value.eq_ignore_ascii_case("auto")
        || value.eq_ignore_ascii_case("match-parent")
    {
        return None;
    }
    Some(QuoteSet::read(value, lang, root_lang))
}

/// Picks the quote set of a pseudo-element, falling back to its element.
pub(in crate::content) fn element_quotes<'a>(
    pseudo: Option<&'a QuoteSet>,
    element: &'a QuoteSet,
) -> &'a QuoteSet {
    pseudo.unwrap_or(element)
}

/// Reports whether a pseudo-element style generates content.
pub(super) fn has_content(style: &ComputedStyle<'_>) -> bool {
    let value = style.get(PropertyId::Content).trim();
    !value.is_empty()
        && !value.eq_ignore_ascii_case("normal")
        && !value.eq_ignore_ascii_case("none")
}

/// Reports whether a pseudo-element explicitly suppresses generated content.
pub(super) fn has_none_content(style: &ComputedStyle<'_>) -> bool {
    style
        .get(PropertyId::Content)
        .trim()
        .eq_ignore_ascii_case("none")
}

/// Returns the opening quote mark and raises the quote depth.
pub(in crate::content) fn quote_open(quotes: &QuoteSet, depth: &mut usize) -> String {
    let text = quotes.open(*depth).unwrap_or("").to_owned();
    *depth += 1;
    text
}

/// Lowers the quote depth and returns the closing quote mark.
pub(in crate::content) fn quote_close(quotes: &QuoteSet, depth: &mut usize) -> String {
    *depth = depth.saturating_sub(1);
    quotes.close(*depth).unwrap_or("").to_owned()
}

/// Reads a bare keyword at `start` and returns it with the next position.
pub(super) fn word_at(text: &str, start: usize) -> Option<(&str, usize)> {
    let bytes = text.as_bytes();
    if start >= bytes.len() {
        return None;
    }
    let first = bytes[start] as char;
    if !(first.is_ascii_alphabetic() || first == '-') {
        return None;
    }
    let mut end = start + 1;
    while end < bytes.len() {
        let byte = bytes[end] as char;
        if byte.is_ascii_alphanumeric() || byte == '-' {
            end += 1;
        } else {
            break;
        }
    }
    Some((&text[start..end], end))
}
