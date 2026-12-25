//! MathML presentational hints applied before the cascade.

use super::mathml_metrics::{is_mathml_length, mpadded_hints, single_text_character};
use crate::cascade;
use crate::computed::ComputedStyle;
use crate::property::PropertyId;
use zip_dom::{Document, NodeId};

/// The namespace URI of a MathML element.
pub(super) const MATHML_NAMESPACE: &str = "http://www.w3.org/1998/Math/MathML";

/// Applies the MathML presentational hints of one element before the cascade.
///
/// The hints set the style only when the element declares the attribute, so an
/// author declaration still wins over them. `annotation` and `annotation-xml`
/// are hidden, and `semantics` shows only its first child.
pub(super) fn mathml_hints<'a>(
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
    if name.eq_ignore_ascii_case("a")
        && element.attributes().iter().any(|attribute| {
            attribute.name().eq_ignore_ascii_case("href") && !attribute.value().trim().is_empty()
        })
    {
        style.set_borrowed(PropertyId::Color, "#0000ee");
    }
    if name.eq_ignore_ascii_case("annotation") || name.eq_ignore_ascii_case("annotation-xml") {
        style.set_borrowed(PropertyId::Display, "none");
    }
    if let Some(parent) = document.node(node).and_then(|current| current.parent())
        && document
            .element_name(parent)
            .is_some_and(|parent| parent.eq_ignore_ascii_case("mspace"))
    {
        style.set_borrowed(PropertyId::Display, "none");
    }
    if name.eq_ignore_ascii_case("mfrac") {
        style.set_borrowed(PropertyId::PaddingLeft, "1px");
        style.set_borrowed(PropertyId::PaddingRight, "1px");
        style.set_borrowed(PropertyId::TextAlign, "center");
    }
    if ["munder", "mover", "munderover"]
        .iter()
        .any(|tag| name.eq_ignore_ascii_case(tag))
    {
        style.set_borrowed(PropertyId::TextAlign, "center");
    }
    if name.eq_ignore_ascii_case("merror") {
        style.set_borrowed(PropertyId::BorderStyle, "solid");
        style.set_borrowed(PropertyId::BorderWidth, "1px");
        style.set_borrowed(PropertyId::BorderColor, "red");
        style.set_borrowed(PropertyId::BorderLeftStyle, "solid");
        style.set_borrowed(PropertyId::BorderLeftWidth, "1px");
        style.set_borrowed(PropertyId::BorderLeftColor, "red");
        style.set_borrowed(PropertyId::BorderRightStyle, "none");
        style.set_borrowed(PropertyId::BorderBottomStyle, "none");
    }
    if name.eq_ignore_ascii_case("mpadded") {
        mpadded_hints(element, document, node, style);
    }
    if name.eq_ignore_ascii_case("math")
        && let Some(display) = element
            .attributes()
            .iter()
            .find(|attribute| attribute.name().eq_ignore_ascii_case("display"))
            .map(|attribute| attribute.value().trim())
        && display.eq_ignore_ascii_case("block")
    {
        style.set_borrowed(PropertyId::Display, "block");
    }
    if let Some(parent) = document.node(node).and_then(|current| current.parent()) {
        let parent_name = document.element_name(parent).unwrap_or("");
        if parent_name.eq_ignore_ascii_case("semantics") {
            let first_element = document.node(parent).and_then(|current| {
                current
                    .children()
                    .iter()
                    .copied()
                    .find(|child| document.node(*child).and_then(|n| n.as_element()).is_some())
            });
            if first_element != Some(node) {
                style.set_borrowed(PropertyId::Display, "none");
            }
        }
        if parent_name.eq_ignore_ascii_case("maction") {
            let selection = document
                .node(parent)
                .and_then(|current| current.data().as_element())
                .and_then(|parent| {
                    parent
                        .attributes()
                        .iter()
                        .find(|attribute| attribute.name().eq_ignore_ascii_case("selection"))
                })
                .and_then(|attribute| attribute.value().trim().parse::<usize>().ok())
                .unwrap_or(1);
            let selected = document.node(parent).and_then(|current| {
                current
                    .children()
                    .iter()
                    .copied()
                    .filter(|child| document.node(*child).and_then(|n| n.as_element()).is_some())
                    .nth(selection.saturating_sub(1))
            });
            if selected != Some(node) {
                style.set_borrowed(PropertyId::Display, "none");
            }
        }
    }
    let attribute = |wanted: &str| {
        element
            .attributes()
            .iter()
            .find(|attribute| attribute.name().eq_ignore_ascii_case(wanted))
            .map(|attribute| attribute.value())
    };
    if let Some(color) = attribute("mathcolor").filter(|value| cascade::is_color(value)) {
        style.set_borrowed(PropertyId::Color, color);
    }
    if let Some(background) = attribute("mathbackground").filter(|value| cascade::is_color(value)) {
        style.set_borrowed(PropertyId::BackgroundColor, background);
    }
    if name.eq_ignore_ascii_case("mo") {
        let mut text = String::new();
        if let Some(current) = document.node(node) {
            for child in current.children() {
                if let Some(value) = document
                    .node(*child)
                    .and_then(|child| child.data().as_text())
                {
                    text.push_str(value);
                }
            }
        }
        let symbol = text.trim();
        let recognized = matches!(
            symbol,
            "+" | "-" | "\u{2212}" | "\u{00B1}" | "\u{2213}" | "\u{2202}"
        );
        if recognized {
            let form = attribute("form").map(|value| value.trim().to_ascii_lowercase());
            let form = form.unwrap_or_else(|| {
                let (before, after) = document
                    .node(node)
                    .and_then(|current| current.parent())
                    .map_or((false, false), |parent| {
                        let mut before = false;
                        let mut after = false;
                        let mut seen = false;
                        if let Some(parent) = document.node(parent) {
                            for child in parent.children() {
                                if *child == node {
                                    seen = true;
                                    continue;
                                }
                                let significant = document.node(*child).is_some_and(|entry| {
                                    entry.as_element().is_some()
                                        || entry
                                            .data()
                                            .as_text()
                                            .is_some_and(|text| !text.trim().is_empty())
                                });
                                if significant {
                                    if seen {
                                        after = true;
                                    } else {
                                        before = true;
                                    }
                                }
                            }
                        }
                        (before, after)
                    });
                match (before, after) {
                    (false, true) => "prefix".to_owned(),
                    (true, false) => "postfix".to_owned(),
                    _ => "infix".to_owned(),
                }
            });
            let derivative = symbol == "\u{2202}";
            let (default_left, default_right) = if derivative {
                if form == "prefix" {
                    ("0.16666666666666666em", "0em")
                } else {
                    ("0.2777777777777778em", "0.2777777777777778em")
                }
            } else if form == "prefix" {
                ("0em", "0em")
            } else if form == "postfix" {
                ("0.22222em", "0em")
            } else {
                ("0.22222em", "0.22222em")
            };
            let lspace = attribute("lspace")
                .filter(|value| is_mathml_length(value.trim(), true))
                .map(|value| value.trim())
                .unwrap_or(default_left);
            let rspace = attribute("rspace")
                .filter(|value| is_mathml_length(value.trim(), true))
                .map(|value| value.trim())
                .unwrap_or(default_right);
            style.set_borrowed(PropertyId::MarginLeft, lspace);
            style.set_borrowed(PropertyId::MarginRight, rspace);
        }
    }
    if name.eq_ignore_ascii_case("mi") {
        let variant = attribute("mathvariant").map(|value| value.trim().to_ascii_lowercase());
        let auto = matches!(variant.as_deref(), None | Some("auto"));
        if auto && single_text_character(document, node) {
            style.set_borrowed(PropertyId::TextTransform, "math-auto");
        }
    }
    if let Some(size) = attribute("mathsize") {
        let size = size.trim();
        if size.eq_ignore_ascii_case("normal") {
            style.set_borrowed(PropertyId::FontSize, "100%");
        } else if is_mathml_length(size, true)
            && (size.ends_with('%') || size.chars().last().is_some_and(|c| c.is_ascii_alphabetic()))
        {
            style.set_borrowed(PropertyId::FontSize, size);
        }
    }
}
