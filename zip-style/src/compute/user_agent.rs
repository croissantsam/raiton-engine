//! The user agent defaults of HTML elements.
//!
//! The cascade applies these before the author origin, so an author rule
//! always wins. The values cover the block boxes, margins, headings, lists and
//! form controls that reftests rely on.

use crate::computed::ComputedStyle;
use crate::property::PropertyId;
use zip_dom::{Document, NodeId};

/// The XHTML namespace URI.
const XHTML_NAMESPACE: &str = "http://www.w3.org/1999/xhtml";

/// Writes the user agent defaults of one element into `style`.
pub(super) fn apply<'a>(document: &Document, node: NodeId, style: &mut ComputedStyle<'a>) {
    let Some(element) = document
        .node(node)
        .and_then(|current| current.data().as_element())
    else {
        return;
    };
    let namespace = document.element_namespace_uri(node);
    if !namespace.is_none_or(|uri| uri.is_empty() || uri == XHTML_NAMESPACE) {
        return;
    }
    let tag = element.qualified_name();
    if tag.eq_ignore_ascii_case("body") {
        for property in [
            PropertyId::MarginTop,
            PropertyId::MarginRight,
            PropertyId::MarginBottom,
            PropertyId::MarginLeft,
        ] {
            style.set_borrowed(property, "8px");
        }
    }
    set_display(style, &tag);
    set_margins(style, &tag);
    set_fonts(style, &tag);
    set_extras(style, &tag);
    set_widget(document, node, &tag, style);
    set_presentational_hints(document, node, &tag, style);
}

/// Gives a form control its fallback border.
///
/// Only `input`, `meter` and `progress` take this path: the layout gives them
/// a fallback box of their intrinsic size in the text pass. The border makes
/// that box visible, so a reftest compares a real box instead of two blank
/// pages. The size stays out of the user agent style, because an `auto` width
/// or height from a page must still reach the intrinsic size.
fn set_widget<'a>(document: &Document, node: NodeId, tag: &str, style: &mut ComputedStyle<'a>) {
    if tag.eq_ignore_ascii_case("input") {
        let name = attribute(document, node, "type")
            .map(|value| value.trim().to_ascii_lowercase())
            .unwrap_or_default();
        if name == "hidden" {
            style.set_borrowed(PropertyId::Display, "none");
            return;
        }
        // Only the controls the text pass gives a fallback box to: the boxes
        // of checkboxes and radios, colour wells, text and search fields,
        // buttons and range sliders.
        if !matches!(
            name.as_str(),
            "" | "checkbox"
                | "radio"
                | "color"
                | "text"
                | "search"
                | "button"
                | "submit"
                | "reset"
                | "range"
        ) {
            return;
        }
    } else if tag.eq_ignore_ascii_case("button") {
        let empty = document.node(node).is_some_and(|current| {
            current.children().iter().all(|child| {
                document
                    .node(*child)
                    .and_then(|node| node.data().as_text())
                    .is_some_and(|text| text.trim().is_empty())
            })
        });
        if !empty {
            return;
        }
    } else if !["meter", "progress"]
        .iter()
        .any(|name| tag.eq_ignore_ascii_case(name))
    {
        return;
    }
    for (width, kind, color) in [
        (
            PropertyId::BorderTopWidth,
            PropertyId::BorderTopStyle,
            PropertyId::BorderTopColor,
        ),
        (
            PropertyId::BorderRightWidth,
            PropertyId::BorderRightStyle,
            PropertyId::BorderRightColor,
        ),
        (
            PropertyId::BorderBottomWidth,
            PropertyId::BorderBottomStyle,
            PropertyId::BorderBottomColor,
        ),
        (
            PropertyId::BorderLeftWidth,
            PropertyId::BorderLeftStyle,
            PropertyId::BorderLeftColor,
        ),
    ] {
        style.set_borrowed(width, "1px");
        style.set_borrowed(kind, "solid");
        style.set_borrowed(color, "#767676");
    }
}

/// Reads one attribute of an element in ASCII lower case name comparison.
fn attribute<'a>(document: &'a Document, node: NodeId, name: &str) -> Option<&'a str> {
    let element = document.node(node)?.data().as_element()?;
    element
        .attributes()
        .iter()
        .find(|attribute| attribute.name().eq_ignore_ascii_case(name))
        .map(|attribute| attribute.value())
}

/// Applies the HTML presentational hints that map attributes to CSS.
fn set_presentational_hints<'a>(
    document: &Document,
    node: NodeId,
    tag: &str,
    style: &mut ComputedStyle<'a>,
) {
    use std::borrow::Cow;
    let is_cell = [
        "html", "body", "table", "tbody", "thead", "tfoot", "tr", "td", "th",
    ]
    .iter()
    .any(|name| name.eq_ignore_ascii_case(tag));
    if is_cell && let Some(color) = attribute(document, node, "bgcolor") {
        let color = color.trim();
        if !color.is_empty() {
            style.set(PropertyId::BackgroundColor, Cow::Owned(color.to_owned()));
        }
    }
    if tag.eq_ignore_ascii_case("body") {
        if let Some(color) = attribute(document, node, "text") {
            let color = color.trim();
            if !color.is_empty() {
                style.set(PropertyId::Color, Cow::Owned(color.to_owned()));
            }
        }
    }
    if tag.eq_ignore_ascii_case("font") {
        if let Some(color) = attribute(document, node, "color") {
            let color = color.trim();
            if !color.is_empty() {
                style.set(PropertyId::Color, Cow::Owned(color.to_owned()));
            }
        }
        if let Some(face) = attribute(document, node, "face") {
            let face = face.trim();
            if !face.is_empty() {
                style.set(PropertyId::FontFamily, Cow::Owned(face.to_owned()));
            }
        }
    }
    if tag.eq_ignore_ascii_case("table")
        && let Some(align) = attribute(document, node, "align")
    {
        let align = align.trim();
        if !align.is_empty() {
            style.set(PropertyId::TextAlign, Cow::Owned(align.to_owned()));
        }
    }
}

/// Sets the default `display` value of a block-level tag.
fn set_display<'a>(style: &mut ComputedStyle<'a>, tag: &str) {
    const BLOCKS: [&str; 38] = [
        "html",
        "body",
        "div",
        "p",
        "h1",
        "h2",
        "h3",
        "h4",
        "h5",
        "h6",
        "ul",
        "ol",
        "li",
        "dl",
        "dt",
        "dd",
        "pre",
        "blockquote",
        "figure",
        "figcaption",
        "section",
        "article",
        "aside",
        "header",
        "footer",
        "nav",
        "main",
        "form",
        "hr",
        "address",
        "details",
        "summary",
        "menu",
        "dir",
        "center",
        "hgroup",
        "search",
        "dialog",
    ];

    if BLOCKS.iter().any(|name| name.eq_ignore_ascii_case(tag)) {
        style.set_borrowed(PropertyId::Display, "block");
    } else if tag.eq_ignore_ascii_case("table") {
        style.set_borrowed(PropertyId::Display, "table");
    } else if ["thead", "tbody", "tfoot"]
        .iter()
        .any(|name| name.eq_ignore_ascii_case(tag))
    {
        style.set_borrowed(PropertyId::Display, "table-row-group");
    } else if tag.eq_ignore_ascii_case("tr") {
        style.set_borrowed(PropertyId::Display, "table-row");
    } else if tag.eq_ignore_ascii_case("td") || tag.eq_ignore_ascii_case("th") {
        style.set_borrowed(PropertyId::Display, "table-cell");
    } else if tag.eq_ignore_ascii_case("caption") {
        style.set_borrowed(PropertyId::Display, "table-caption");
    } else if tag.eq_ignore_ascii_case("col") {
        style.set_borrowed(PropertyId::Display, "table-column");
    } else if tag.eq_ignore_ascii_case("colgroup") {
        style.set_borrowed(PropertyId::Display, "table-column-group");
    }
}

/// Sets the default margins of a block-level tag.
fn set_margins<'a>(style: &mut ComputedStyle<'a>, tag: &str) {
    let mut vertical = |top: &'a str, bottom: &'a str| {
        style.set_borrowed(PropertyId::MarginTop, top);
        style.set_borrowed(PropertyId::MarginBottom, bottom);
    };
    if tag.eq_ignore_ascii_case("p") {
        vertical("1em", "1em");
    } else if tag.eq_ignore_ascii_case("h1") {
        vertical("0.67em", "0.67em");
    } else if tag.eq_ignore_ascii_case("h2") {
        vertical("0.83em", "0.83em");
    } else if tag.eq_ignore_ascii_case("h3") {
        vertical("1em", "1em");
    } else if tag.eq_ignore_ascii_case("h4") {
        vertical("1.33em", "1.33em");
    } else if tag.eq_ignore_ascii_case("h5") {
        vertical("1.67em", "1.67em");
    } else if tag.eq_ignore_ascii_case("h6") {
        vertical("2.33em", "2.33em");
    } else if tag.eq_ignore_ascii_case("blockquote") || tag.eq_ignore_ascii_case("figure") {
        vertical("1em", "1em");
        style.set_borrowed(PropertyId::MarginLeft, "40px");
        style.set_borrowed(PropertyId::MarginRight, "40px");
    } else if tag.eq_ignore_ascii_case("ul")
        || tag.eq_ignore_ascii_case("ol")
        || tag.eq_ignore_ascii_case("menu")
        || tag.eq_ignore_ascii_case("dir")
    {
        vertical("1em", "1em");
        style.set_borrowed(PropertyId::PaddingLeft, "40px");
    } else if tag.eq_ignore_ascii_case("dl") || tag.eq_ignore_ascii_case("pre") {
        vertical("1em", "1em");
    } else if tag.eq_ignore_ascii_case("dd") {
        style.set_borrowed(PropertyId::MarginLeft, "40px");
    } else if tag.eq_ignore_ascii_case("hr") {
        vertical("0.5em", "0.5em");
        style.set_borrowed(PropertyId::MarginLeft, "auto");
        style.set_borrowed(PropertyId::MarginRight, "auto");
    }
}

/// Sets the default font of a tag.
fn set_fonts<'a>(style: &mut ComputedStyle<'a>, tag: &str) {
    if tag.eq_ignore_ascii_case("h1") {
        style.set_borrowed(PropertyId::FontSize, "2em");
        style.set_borrowed(PropertyId::FontWeight, "bold");
    } else if tag.eq_ignore_ascii_case("h2") {
        style.set_borrowed(PropertyId::FontSize, "1.5em");
        style.set_borrowed(PropertyId::FontWeight, "bold");
    } else if tag.eq_ignore_ascii_case("h3") {
        style.set_borrowed(PropertyId::FontSize, "1.17em");
        style.set_borrowed(PropertyId::FontWeight, "bold");
    } else if tag.eq_ignore_ascii_case("h4") || tag.eq_ignore_ascii_case("th") {
        style.set_borrowed(PropertyId::FontWeight, "bold");
    } else if tag.eq_ignore_ascii_case("h5") {
        style.set_borrowed(PropertyId::FontSize, "0.83em");
        style.set_borrowed(PropertyId::FontWeight, "bold");
    } else if tag.eq_ignore_ascii_case("h6") {
        style.set_borrowed(PropertyId::FontSize, "0.67em");
        style.set_borrowed(PropertyId::FontWeight, "bold");
    } else if ["b", "strong"]
        .iter()
        .any(|name| name.eq_ignore_ascii_case(tag))
    {
        style.set_borrowed(PropertyId::FontWeight, "bold");
    } else if ["i", "em", "cite", "dfn", "var"]
        .iter()
        .any(|name| name.eq_ignore_ascii_case(tag))
    {
        style.set_borrowed(PropertyId::FontStyle, "italic");
    } else if ["code", "kbd", "samp", "tt", "pre"]
        .iter()
        .any(|name| name.eq_ignore_ascii_case(tag))
    {
        style.set_borrowed(PropertyId::FontFamily, "monospace");
    } else if tag.eq_ignore_ascii_case("small") {
        style.set_borrowed(PropertyId::FontSize, "smaller");
    } else if tag.eq_ignore_ascii_case("big") {
        style.set_borrowed(PropertyId::FontSize, "larger");
    }
}

/// Sets the remaining default text and border values of a tag.
fn set_extras<'a>(style: &mut ComputedStyle<'a>, tag: &str) {
    if tag.eq_ignore_ascii_case("pre") || tag.eq_ignore_ascii_case("textarea") {
        style.set_borrowed(PropertyId::WhiteSpace, "pre");
    } else if tag.eq_ignore_ascii_case("th") {
        style.set_borrowed(PropertyId::TextAlign, "center");
    } else if tag.eq_ignore_ascii_case("hr") {
        style.set_borrowed(PropertyId::BorderStyle, "inset");
        style.set_borrowed(PropertyId::BorderWidth, "1px");
        style.set_borrowed(PropertyId::BorderColor, "gray");
    } else if ["sub", "sup", "rt"]
        .iter()
        .any(|name| name.eq_ignore_ascii_case(tag))
    {
        style.set_borrowed(PropertyId::FontSize, "smaller");
    }
    if ["u", "ins"]
        .iter()
        .any(|name| name.eq_ignore_ascii_case(tag))
    {
        style.set_borrowed(PropertyId::TextDecorationLine, "underline");
    }
    if ["s", "strike", "del"]
        .iter()
        .any(|name| name.eq_ignore_ascii_case(tag))
    {
        style.set_borrowed(PropertyId::TextDecorationLine, "line-through");
    }
    if tag.eq_ignore_ascii_case("ol") {
        style.set_borrowed(PropertyId::ListStyleType, "decimal");
    } else if ["ul", "menu", "dir"]
        .iter()
        .any(|name| name.eq_ignore_ascii_case(tag))
    {
        style.set_borrowed(PropertyId::ListStyleType, "disc");
    }
}
