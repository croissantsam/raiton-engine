//! Single-keyword value readers.

use crate::shorthand::words;

/// Reads one keyword out of the list the layout knows.
fn keyword(value: &str, known: &[&'static str]) -> Option<&'static str> {
    let word = value.trim();
    known
        .iter()
        .find(|keyword| keyword.eq_ignore_ascii_case(word))
        .copied()
}

/// Reads a non-negative number, as a flex grow or shrink factor is.
///
/// Returns the declared text, so the reader of the factor sees the form that
/// was written.
pub(crate) fn number(value: &str) -> Option<&str> {
    let text = value.trim();
    match text.parse::<f32>() {
        Ok(found) if found >= 0.0 => Some(text),
        _ => None,
    }
}

/// Reads a `flex-direction` word, as `flex-flow` splits it.
pub(crate) fn flex_direction(value: &str) -> Option<&'static str> {
    keyword(value, &["row", "row-reverse", "column", "column-reverse"])
}

/// Reads a `flex-wrap` word, as `flex-flow` splits it.
pub(crate) fn flex_wrap(value: &str) -> Option<&'static str> {
    keyword(value, &["nowrap", "wrap", "wrap-reverse"])
}

/// Reads the longhand `flex-wrap`: one wrap word, with or without `balance`.
pub(crate) fn flex_wrap_longhand(value: &str) -> Option<&str> {
    let mut wrap = None;
    let mut balance = false;
    for word in words(value) {
        if word.eq_ignore_ascii_case("balance") {
            if balance {
                return None;
            }
            balance = true;
        } else if wrap.is_none() {
            wrap = Some(keyword(word, &["nowrap", "wrap", "wrap-reverse"])?);
        } else {
            return None;
        }
    }
    (wrap.is_some() || balance).then(|| value.trim())
}

/// Reads an `align-content` value.
///
/// Accepts one or two alignment keywords, with an optional `safe` or `unsafe`
/// prefix. The baseline forms are not read here: layout carries no baseline
/// size of the container.
pub(crate) fn align_content(value: &str) -> Option<&str> {
    const ALIGNMENTS: [&str; 16] = [
        "normal",
        "start",
        "end",
        "center",
        "space-between",
        "space-around",
        "space-evenly",
        "stretch",
        "flex-start",
        "flex-end",
        "flow-start",
        "flow-end",
        "left",
        "right",
        "baseline",
        "safe",
    ];
    let mut words = words(value).peekable();
    let mut count = 0usize;
    while let Some(word) = words.next() {
        let lower = word.to_ascii_lowercase();
        if lower == "safe" || lower == "unsafe" {
            if count != 0 {
                return None;
            }
            let next = words.next()?;
            let lower = next.to_ascii_lowercase();
            if lower == "first" || lower == "last" {
                let base = words.next()?;
                if base.eq_ignore_ascii_case("baseline") {
                    count += 1;
                    continue;
                }
                return None;
            }
            if !ALIGNMENTS[..15].iter().any(|known| *known == lower) {
                return None;
            }
            count += 1;
            continue;
        }
        if lower == "first" || lower == "last" {
            let base = words.next()?;
            if base.eq_ignore_ascii_case("baseline") {
                count += 1;
                continue;
            }
            return None;
        }
        if !ALIGNMENTS[..15].iter().any(|known| *known == lower) {
            return None;
        }
        count += 1;
        if count > 2 {
            return None;
        }
    }
    (count > 0).then(|| value.trim())
}

/// Reads a `clear` value: the sides a box keeps clear of floats.
pub(crate) fn clear(value: &str) -> Option<&'static str> {
    keyword(value, &["none", "left", "right", "both"])
}

/// Reads a `direction` value: the inline direction of the text.
pub(crate) fn direction(value: &str) -> Option<&'static str> {
    keyword(value, &["ltr", "rtl"])
}

/// Reads a `corner-shape` value: the shapes the painter draws.
///
/// One keyword per corner is legal; the crate keeps one shape for all four, so
/// the first keyword wins and every other one must still be readable.
pub(crate) fn corner_shape(value: &str) -> Option<&'static str> {
    const SHAPES: [&str; 6] = ["round", "bevel", "scoop", "notch", "square", "squircle"];
    let mut parts = value.split_whitespace();
    let word = parts.next()?;
    let first = SHAPES
        .iter()
        .find(|shape| shape.eq_ignore_ascii_case(word))?;
    for part in parts {
        SHAPES
            .iter()
            .find(|shape| shape.eq_ignore_ascii_case(part))?;
    }
    Some(first)
}
