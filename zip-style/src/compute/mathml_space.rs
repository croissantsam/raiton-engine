//! MathML hints that depend on the cascade result.

use super::mathml_metrics::{is_mathml_length, length_nonzero, sum_lengths};
use crate::computed::ComputedStyle;
use crate::property::PropertyId;
use std::borrow::Cow;
use zip_dom::{Document, NodeId};

/// Applies the MathML hints that depend on the cascade result.
///
/// A painted `mspace` is a box sized by its `width`, `height` and `depth`
/// attributes. `vertical-align` does not move an `mspace`, so the depth fixes
/// its alignment below the baseline.
pub(super) fn mathml_post_hints<'a>(
    document: &'a Document,
    node: NodeId,
    style: &mut ComputedStyle<'a>,
) {
    let Some(element) = document
        .node(node)
        .and_then(|current| current.data().as_element())
    else {
        return;
    };
    let name = element.name();
    let mut ancestor = document.node(node).and_then(|current| current.parent());
    let mut in_table = false;
    while let Some(current) = ancestor {
        if document
            .element_name(current)
            .is_some_and(|name| name.eq_ignore_ascii_case("mtable"))
        {
            in_table = true;
            break;
        }
        ancestor = document.node(current).and_then(|entry| entry.parent());
    }
    if !name.eq_ignore_ascii_case("mspace") {
        if !in_table
            && style
                .get(PropertyId::Display)
                .trim()
                .eq_ignore_ascii_case("inline")
        {
            let frac = name.eq_ignore_ascii_case("mfrac");
            let size = |property| {
                let value = style.get(property).trim();
                !value.eq_ignore_ascii_case("auto") && length_nonzero(value)
            };
            let padding: Vec<PropertyId> = if frac {
                Vec::new()
            } else {
                vec![
                    PropertyId::PaddingTop,
                    PropertyId::PaddingRight,
                    PropertyId::PaddingBottom,
                    PropertyId::PaddingLeft,
                ]
            };
            let token = ["mi", "mn", "mo", "ms", "mspace", "mtext"]
                .iter()
                .any(|token| name.eq_ignore_ascii_case(token));
            let rtl_scope = !token
                && element.attributes().iter().any(|attribute| {
                    attribute.name().eq_ignore_ascii_case("dir")
                        && attribute.value().trim().eq_ignore_ascii_case("rtl")
                });
            if rtl_scope
                || size(PropertyId::Width)
                || size(PropertyId::Height)
                || padding
                    .into_iter()
                    .any(|property| length_nonzero(style.get(property).trim()))
                || [
                    PropertyId::MarginTop,
                    PropertyId::MarginRight,
                    PropertyId::MarginBottom,
                    PropertyId::MarginLeft,
                    PropertyId::BorderWidth,
                ]
                .into_iter()
                .any(|property| length_nonzero(style.get(property).trim()))
            {
                style.set_borrowed(PropertyId::Display, "inline-block");
            }
        }
        return;
    }
    if in_table {
        return;
    }
    let mut ancestor = document.node(node).and_then(|current| current.parent());
    while let Some(current) = ancestor {
        if let Some(name) = document.element_name(current)
            && (name.eq_ignore_ascii_case("msup")
                || name.eq_ignore_ascii_case("msub")
                || name.eq_ignore_ascii_case("msubsup")
                || name.eq_ignore_ascii_case("mmultiscripts")
                || name.eq_ignore_ascii_case("munder")
                || name.eq_ignore_ascii_case("mover")
                || name.eq_ignore_ascii_case("munderover")
                || name.eq_ignore_ascii_case("mroot")
                || name.eq_ignore_ascii_case("msqrt"))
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
    let width = read("width");
    let height = read("height");
    let depth = read("depth");
    if width.is_none() && height.is_none() && depth.is_none() {
        return;
    }
    let display = style.get(PropertyId::Display).trim();
    if display.eq_ignore_ascii_case("inline") || display.eq_ignore_ascii_case("math") {
        style.set_borrowed(PropertyId::Display, "inline-block");
    }
    if style
        .get(PropertyId::Width)
        .trim()
        .eq_ignore_ascii_case("auto")
    {
        style.set_borrowed(PropertyId::Width, width.unwrap_or("0px"));
    }
    if style
        .get(PropertyId::Height)
        .trim()
        .eq_ignore_ascii_case("auto")
    {
        let total = sum_lengths(height, depth).unwrap_or_else(|| "0px".to_owned());
        style.set(PropertyId::Height, Cow::Owned(total));
    }
    if let Some(depth) = depth {
        style.set(
            PropertyId::VerticalAlign,
            Cow::Owned(format!("-{}", depth.trim())),
        );
    } else {
        style.set_borrowed(PropertyId::VerticalAlign, "0px");
    }
}
