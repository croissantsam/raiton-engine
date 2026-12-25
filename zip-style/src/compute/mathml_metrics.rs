//! MathML length helpers and the `mpadded` geometry hints.

use crate::computed::ComputedStyle;
use crate::property::PropertyId;
use std::borrow::Cow;
use zip_dom::{Document, NodeId};

/// Applies the box geometry hints of one `mpadded` element.
///
/// `width`, `height` and `depth` size the box, and an `mpadded` child shifts
/// right by the parent `lspace` and to the baseline offset that `height` and
/// `voffset` give.
pub(super) fn mpadded_hints<'a>(
    element: &'a zip_dom::Element,
    document: &'a Document,
    node: NodeId,
    style: &mut ComputedStyle<'a>,
) {
    let mut ancestor = document.node(node).and_then(|current| current.parent());
    while let Some(current) = ancestor {
        if document
            .element_name(current)
            .is_some_and(|name| name.eq_ignore_ascii_case("mtable"))
        {
            return;
        }
        ancestor = document.node(current).and_then(|entry| entry.parent());
    }
    let read = |wanted: &str| {
        element
            .attributes()
            .iter()
            .find(|attribute| attribute.name().eq_ignore_ascii_case(wanted))
            .map(|attribute| attribute.value().trim())
            .filter(|value| is_mathml_length(value, false))
    };
    style.set_borrowed(PropertyId::Display, "inline-block");
    if style
        .get(PropertyId::Direction)
        .trim()
        .eq_ignore_ascii_case("rtl")
        && read("width").is_some()
        && read("lspace").is_some()
    {
        style.set_borrowed(PropertyId::TextAlign, "left");
    }
    if let Some(width) = read("width") {
        style.set_borrowed(PropertyId::Width, width);
    }
    if let Some(total) = sum_lengths(read("height"), read("depth")) {
        style.set(PropertyId::Height, Cow::Owned(total));
    }
    let Some(parent) = document
        .node(node)
        .and_then(|current| current.parent())
        .and_then(|parent| document.node(parent))
        .and_then(|current| current.data().as_element())
    else {
        return;
    };
    if !document
        .node(node)
        .and_then(|current| current.parent())
        .and_then(|parent| document.element_name(parent))
        .is_some_and(|name| name.eq_ignore_ascii_case("mpadded"))
    {
        return;
    }
    let parent_read = |wanted: &str| {
        parent
            .attributes()
            .iter()
            .find(|attribute| attribute.name().eq_ignore_ascii_case(wanted))
            .map(|attribute| attribute.value().trim())
            .filter(|value| is_mathml_length(value, false))
    };
    if let Some(lspace) = parent_read("lspace") {
        style.set_borrowed(PropertyId::MarginLeft, lspace);
    }
    if let Some(top) = mpadded_top(
        parent_read("height"),
        parent_read("voffset"),
        read("height"),
    ) {
        style.set(PropertyId::MarginTop, Cow::Owned(top));
    }
}

/// Reports whether a computed CSS length is non-zero.
pub(super) fn length_nonzero(text: &str) -> bool {
    let end = text
        .find(|character: char| {
            !(character.is_ascii_digit()
                || character == '.'
                || character == '-'
                || character == '+')
        })
        .unwrap_or(text.len());
    match text[..end].parse::<f32>() {
        Ok(value) => value != 0.0,
        Err(_) => !text.is_empty() && !text.eq_ignore_ascii_case("none"),
    }
}

/// Reports whether `text` is a MathML length, with an optional percentage.
pub(super) fn is_mathml_length(text: &str, allow_percentage: bool) -> bool {
    let Some(start) =
        text.find(|c: char| !(c.is_ascii_digit() || c == '.' || c == '+' || c == '-'))
    else {
        return text.parse::<f32>().is_ok();
    };
    let (number, unit) = text.split_at(start);
    if number.is_empty() || number.parse::<f32>().is_err() {
        return false;
    }
    let unit = unit.to_ascii_lowercase();
    if unit == "%" {
        return allow_percentage;
    }
    matches!(
        unit.as_str(),
        "" | "px"
            | "em"
            | "ex"
            | "rem"
            | "ch"
            | "cap"
            | "ic"
            | "lh"
            | "rlh"
            | "vw"
            | "vh"
            | "vi"
            | "vb"
            | "vmin"
            | "vmax"
            | "cm"
            | "mm"
            | "q"
            | "in"
            | "pt"
            | "pc"
    )
}

/// Computes the top margin of a child `mpadded` from the parent geometry.
fn mpadded_top(
    parent_height: Option<&str>,
    voffset: Option<&str>,
    child_height: Option<&str>,
) -> Option<String> {
    let parse = |value: Option<&str>| -> Option<(f32, String)> {
        let text = value?.trim();
        let split = text
            .find(|c: char| !(c.is_ascii_digit() || c == '.' || c == '-' || c == '+'))
            .unwrap_or(text.len());
        let number = text[..split].parse::<f32>().ok()?;
        Some((number, text[split..].to_owned()))
    };
    let (height, unit) = parse(parent_height)?;
    let (child, child_unit) = parse(child_height).unwrap_or((0.0, unit.clone()));
    let (offset, offset_unit) = parse(voffset).unwrap_or((0.0, unit.clone()));
    if !unit.eq_ignore_ascii_case(&child_unit) || !unit.eq_ignore_ascii_case(&offset_unit) {
        return None;
    }
    Some(format!("{}{}", height - offset - child, unit))
}

/// Adds two MathML length attributes, keeping the unit of the first.
///
/// A missing or empty attribute counts as zero. Two values with different
/// units are added in pixels when both are plain numbers or pixels, and the
/// first value wins otherwise.
pub(super) fn sum_lengths(first: Option<&str>, second: Option<&str>) -> Option<String> {
    let parse = |value: Option<&str>| -> Option<(f32, String)> {
        let text = value?.trim();
        let split = text
            .find(|c: char| !(c.is_ascii_digit() || c == '.' || c == '-' || c == '+'))
            .unwrap_or(text.len());
        let number = text[..split].parse::<f32>().ok()?;
        Some((number, text[split..].to_owned()))
    };
    match (parse(first), parse(second)) {
        (Some((x, u)), Some((y, v))) => {
            if u.eq_ignore_ascii_case(&v) {
                Some(format!("{}{}", x + y, u))
            } else if (u.is_empty() || u.eq_ignore_ascii_case("px"))
                && (v.is_empty() || v.eq_ignore_ascii_case("px"))
            {
                Some(format!("{}px", x + y))
            } else {
                Some(format!("{x}{u}"))
            }
        }
        (Some((x, u)), None) => Some(format!("{x}{u}")),
        (None, Some((y, v))) => Some(format!("{y}{v}")),
        (None, None) => None,
    }
}

/// Reports whether the text content of `node` is a single non-space character.
pub(super) fn single_text_character(document: &Document, node: NodeId) -> bool {
    fn gather(document: &Document, node: NodeId, out: &mut String) {
        let Some(current) = document.node(node) else {
            return;
        };
        if let Some(text) = current
            .data()
            .as_text()
            .or_else(|| current.data().as_cdata())
        {
            out.push_str(text);
            return;
        }
        for child in current.children() {
            gather(document, *child, out);
        }
    }
    let mut text = String::new();
    gather(document, node, &mut text);
    let trimmed = text.trim();
    trimmed.chars().count() == 1 && !trimmed.chars().next().is_some_and(char::is_whitespace)
}
