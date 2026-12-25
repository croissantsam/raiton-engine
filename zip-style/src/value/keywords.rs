//! Keyword-list readers for longhand property values.

use super::length::{is_length, is_non_negative_percentage};
use crate::shorthand::{single, words};

/// The words of `text-decoration-line` that the text pass can draw.
pub(super) const DECORATION_LINES: [&str; 4] = ["none", "underline", "overline", "line-through"];

/// The `text-decoration-style` keywords.
pub(super) const DECORATION_STYLES: [&str; 5] = ["solid", "double", "dotted", "dashed", "wavy"];

/// The `outline-style` keywords the painter can draw.
pub(super) const OUTLINE_STYLES: [&str; 10] = [
    "none", "auto", "solid", "dashed", "dotted", "double", "groove", "ridge", "inset", "outset",
];

/// The `overflow-wrap` keywords the text pass knows.
const OVERFLOW_WRAPS: [&str; 3] = ["normal", "anywhere", "break-word"];

/// The `word-break` keywords the text pass knows.
const WORD_BREAKS: [&str; 5] = [
    "normal",
    "break-all",
    "keep-all",
    "break-word",
    "auto-phrase",
];

/// The `line-break` keywords the text pass knows.
const LINE_BREAKS: [&str; 5] = ["auto", "loose", "normal", "strict", "anywhere"];

/// Returns a value when every word of it is one of `allowed`.
///
/// The declared text comes back unchanged, so a property that takes a list of
/// keywords, such as `text-decoration-line: underline overline`, keeps the
/// order the sheet wrote. An empty value, or one word the crate cannot draw,
/// returns nothing and the declaration is dropped.
fn keywords<'a>(value: &'a str, allowed: &[&str]) -> Option<&'a str> {
    let mut count = 0;
    for word in words(value) {
        if !allowed
            .iter()
            .any(|keyword| keyword.eq_ignore_ascii_case(word))
        {
            return None;
        }
        count += 1;
    }
    (count > 0).then(|| value.trim())
}

/// Reads a `text-decoration-line` value: one or more of its four keywords.
pub(crate) fn decoration_line(value: &str) -> Option<&str> {
    keywords(value, &DECORATION_LINES)
}

/// Reads a `text-decoration-style` value.
pub(crate) fn decoration_style(value: &str) -> Option<&str> {
    keywords(value, &DECORATION_STYLES)
}

/// Reads an `outline-style` value.
pub(crate) fn outline_style(value: &str) -> Option<&str> {
    keywords(value, &OUTLINE_STYLES)
}

/// Reads an `overflow-wrap` value.
pub(crate) fn overflow_wrap(value: &str) -> Option<&str> {
    keywords(value, &OVERFLOW_WRAPS)
}

/// Reads a `word-break` value.
pub(crate) fn word_break(value: &str) -> Option<&str> {
    keywords(value, &WORD_BREAKS)
}

/// Reads a `line-break` value.
pub(crate) fn line_break(value: &str) -> Option<&str> {
    keywords(value, &LINE_BREAKS)
}

/// The `text-align-last` keywords, `auto` included.
const ALIGNS_LAST: [&str; 7] = ["auto", "start", "end", "left", "right", "center", "justify"];

/// Reads `text-underline-offset`: `auto` or one non-negative length.
pub(crate) fn text_underline_offset(value: &str) -> Option<&str> {
    let word = single(value)?;
    (word.eq_ignore_ascii_case("auto") || is_length(word)).then_some(word)
}

/// Reads `text-decoration-inset`: `auto`, or one or two non-negative lengths
/// or percentages.
///
/// Both values of the two-value form stay as declared text, in the order the
/// sheet wrote them: the first shortens the start of the line, the second the
/// end.
pub(crate) fn text_decoration_inset(value: &str) -> Option<&str> {
    if value.trim().eq_ignore_ascii_case("auto") {
        return Some("auto");
    }
    let mut count = 0;
    for word in words(value) {
        let magnitude = word.trim_start().strip_prefix(['-', '+']).unwrap_or(word);
        let percentage = magnitude
            .strip_suffix('%')
            .is_some_and(|number| number.trim().parse::<f32>().is_ok());
        if !(is_length(word)
            || is_length(magnitude)
            || is_non_negative_percentage(word)
            || percentage)
        {
            return None;
        }
        count += 1;
    }
    (1..=2).contains(&count).then(|| value.trim())
}

/// Reads `tab-size`: one non-negative number or length.
pub(crate) fn tab_size(value: &str) -> Option<&str> {
    let word = single(value)?;
    let unitless = matches!(word.parse::<f32>(), Ok(number) if number >= 0.0);
    (unitless || is_length(word)).then_some(word)
}

/// The `text-wrap` keywords the layout can read.
const TEXT_WRAPS: [&str; 5] = ["wrap", "nowrap", "balance", "pretty", "stable"];

/// Reads `text-wrap`: one of its style keywords.
pub(crate) fn text_wrap(value: &str) -> Option<&str> {
    keywords(value, &TEXT_WRAPS)
}

/// The `unicode-bidi` keywords the text pass knows.
const UNICODE_BIDIS: [&str; 6] = [
    "normal",
    "embed",
    "isolate",
    "bidi-override",
    "isolate-override",
    "plaintext",
];

/// Reads `unicode-bidi`: one of its keywords.
pub(crate) fn unicode_bidi(value: &str) -> Option<&str> {
    keywords(value, &UNICODE_BIDIS)
}

/// Reads `text-align-last`: one of the `text-align` keywords, or `auto`.
pub(crate) fn text_align_last(value: &str) -> Option<&str> {
    let word = single(value)?;
    ALIGNS_LAST
        .iter()
        .any(|keyword| keyword.eq_ignore_ascii_case(word))
        .then_some(word)
}

/// Reads a `text-box-trim` value: one or two of its four keywords.
pub(crate) fn text_box_trim(value: &str) -> Option<&str> {
    keywords(value, &["none", "trim-start", "trim-end", "trim-both"])
}

pub(crate) fn box_sizing(value: &str) -> Option<&str> {
    let word = single(value)?;
    ["content-box", "border-box"]
        .iter()
        .any(|keyword| keyword.eq_ignore_ascii_case(word))
        .then_some(word)
}
