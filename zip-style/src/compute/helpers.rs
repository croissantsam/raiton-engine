//! Element hint helpers: direction, currentcolor, style attributes and node slots.

use crate::computed::ComputedStyle;
use crate::property::PropertyId;
use std::borrow::Cow;
use zip_css::{Declaration, parse_declarations};
use zip_dom::{Document, NodeId};

/// Finds the direction of the first strong character in the descendants of
/// `node`, for the HTML `dir=auto` presentational hint.
pub(super) fn auto_direction(document: &Document, node: NodeId) -> Option<&'static str> {
    let current = document.node(node)?;
    for child in current.children() {
        let Some(child_node) = document.node(*child) else {
            continue;
        };
        if let Some(text) = child_node
            .data()
            .as_text()
            .or_else(|| child_node.data().as_cdata())
        {
            for character in text.chars() {
                if character == '\u{200F}' || is_rtl_strong(character) {
                    return Some("rtl");
                }
                if character == '\u{200E}'
                    || (character.is_alphabetic() && !is_rtl_strong(character))
                {
                    return Some("ltr");
                }
            }
            continue;
        }
        let Some(element) = child_node.as_element() else {
            continue;
        };
        let name = element.name();
        if name.eq_ignore_ascii_case("script")
            || name.eq_ignore_ascii_case("style")
            || name.eq_ignore_ascii_case("template")
        {
            continue;
        }
        if element.attribute("dir").is_some() {
            continue;
        }
        if let Some(direction) = auto_direction(document, *child) {
            return Some(direction);
        }
    }
    None
}

fn is_rtl_strong(character: char) -> bool {
    matches!(
        character as u32,
        0x0590..=0x08FF
            | 0xFB1D..=0xFDFF
            | 0xFE70..=0xFEFF
            | 0x10800..=0x10FFF
            | 0x1E800..=0x1EFFF
    )
}

/// Resolves `color: currentcolor` to the inherited color.
///
/// The other properties keep `currentcolor` as written so descendants inherit
/// the keyword and resolve it against their own `color`, as CSS asks.
pub(super) fn resolve_current_color<'a>(
    style: &mut ComputedStyle<'a>,
    inherited: &ComputedStyle<'a>,
) {
    if style
        .get(PropertyId::Color)
        .eq_ignore_ascii_case("currentcolor")
    {
        let color = inherited.value(PropertyId::Color);
        style.set(PropertyId::Color, color);
    }
    if style
        .get(PropertyId::TextDecorationColor)
        .eq_ignore_ascii_case("currentcolor")
    {
        let color = style.value(PropertyId::Color);
        style.set(PropertyId::TextDecorationColor, color);
    }
}

/// Replaces every `light-dark()` in the color properties with the branch that
/// the element's `color-scheme` selects.
pub(super) fn resolve_light_dark<'a>(style: &mut ComputedStyle<'a>) {
    let scheme = style
        .get(PropertyId::ColorScheme)
        .trim()
        .to_ascii_lowercase();
    let dark = scheme
        .split_whitespace()
        .find(|word| !word.eq_ignore_ascii_case("only"))
        .is_some_and(|word| word.eq_ignore_ascii_case("dark"));
    for property in [
        PropertyId::Color,
        PropertyId::BackgroundColor,
        PropertyId::BackgroundImage,
        PropertyId::BorderColor,
        PropertyId::BorderTopColor,
        PropertyId::BorderRightColor,
        PropertyId::BorderBottomColor,
        PropertyId::BorderLeftColor,
        PropertyId::TextDecorationColor,
        PropertyId::OutlineColor,
        PropertyId::ColumnRuleColor,
        PropertyId::RowRuleColor,
        PropertyId::RuleColor,
        PropertyId::TextEmphasisColor,
        PropertyId::AccentColor,
    ] {
        let text = style.get(property);
        if !contains_ci(text, "light-dark(") {
            continue;
        }
        if let Some(resolved) = pick_light_dark(text, dark) {
            style.set(property, Cow::Owned(resolved));
        }
    }
}

/// Reports whether `text` contains `needle`, ignoring ASCII case.
fn contains_ci(text: &str, needle: &str) -> bool {
    text.len() >= needle.len()
        && text
            .as_bytes()
            .windows(needle.len())
            .any(|window| window.eq_ignore_ascii_case(needle.as_bytes()))
}

/// Rewrites every `light-dark(a, b)` in `text` to the branch `dark` selects.
fn pick_light_dark(text: &str, dark: bool) -> Option<String> {
    let mut out = String::with_capacity(text.len());
    let mut index = 0;
    let mut changed = false;
    while let Some(offset) = find_ci(&text[index..], "light-dark(") {
        let start = index + offset;
        let open = start + "light-dark".len();
        out.push_str(&text[index..start]);
        let close = matching_paren(text, open)?;
        let inner = &text[open + 1..close];
        let args = split_top_commas(inner);
        if args.len() != 2 {
            return None;
        }
        let chosen = if dark { args[1] } else { args[0] };
        let nested = pick_light_dark(chosen, dark).unwrap_or_else(|| chosen.to_owned());
        out.push_str(&nested);
        index = close + 1;
        changed = true;
    }
    out.push_str(&text[index..]);
    changed.then_some(out)
}

/// Finds `needle` in `text`, ignoring ASCII case.
fn find_ci(text: &str, needle: &str) -> Option<usize> {
    let bytes = text.as_bytes();
    let target = needle.as_bytes();
    if target.is_empty() || bytes.len() < target.len() {
        return None;
    }
    (0..=bytes.len() - target.len())
        .find(|&start| bytes[start..start + target.len()].eq_ignore_ascii_case(target))
}

/// Returns the index of the parenthesis that closes the one at `open`.
fn matching_paren(text: &str, open: usize) -> Option<usize> {
    let mut depth = 0_i32;
    for (offset, character) in text[open..].char_indices() {
        match character {
            '(' => depth += 1,
            ')' => {
                depth -= 1;
                if depth == 0 {
                    return Some(open + offset);
                }
            }
            _ => {}
        }
    }
    None
}

/// Splits at top-level commas, keeping each part trimmed.
fn split_top_commas(text: &str) -> Vec<&str> {
    let mut out = Vec::new();
    let mut start = 0;
    let mut depth = 0_i32;
    for (offset, character) in text.char_indices() {
        match character {
            '(' => depth += 1,
            ')' => depth -= 1,
            ',' if depth == 0 => {
                out.push(text[start..offset].trim());
                start = offset + 1;
            }
            _ => {}
        }
    }
    out.push(text[start..].trim());
    out
}

/// Parses the declarations of one element's `style` attribute.
///
/// Returns an empty list when the element has no such attribute. The returned
/// declarations borrow the attribute text, which the document owns.
pub(super) fn inline_declarations<'a>(
    document: &'a Document,
    node: NodeId,
) -> Vec<Declaration<'a>> {
    let value = document
        .node(node)
        .and_then(|current| current.data().as_element())
        .and_then(|element| {
            element
                .attributes()
                .iter()
                .find(|attribute| attribute.name().eq_ignore_ascii_case("style"))
        })
        .map(|attribute| attribute.value());
    value.map(parse_declarations).unwrap_or_default()
}

/// Returns the slot of a node identifier in the style vector.
pub(super) fn slot(node: NodeId) -> Option<usize> {
    usize::try_from(node.get().checked_sub(1)?).ok()
}
