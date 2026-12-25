//! Resolution of `attr()` declarations and the casts they allow.

use super::color::is_color;
use crate::selector::DomFacts;
use zip_dom::NodeId;

/// The text an `attr()` declaration resolves to.
pub(super) enum AttrText<'a> {
    /// The declaration has no `attr()` at its top: keep it as written.
    Kept,
    /// The declaration resolved to text borrowed from the element or the sheet.
    Value(&'a str),
    /// The `attr()` cannot be read: the declaration is dropped.
    Invalid,
}

/// Resolves a declaration whose whole value is `attr(...)` or `max(attr(...))`.
///
/// The attribute value borrows the document and a fallback borrows the sheet,
/// so both live as long as the computed style. An `attr()` buried in a larger
/// expression is not rewritten: a computed style borrows its text and cannot
/// own the new string that a rewrite would need.
pub(super) fn resolve_attr<'a>(value: &'a str, facts: &DomFacts<'a>, node: NodeId) -> AttrText<'a> {
    let value = value.trim();
    let inner = if let Some(inner) = strip_call(value, "attr") {
        inner
    } else if let Some(outer) = strip_call(value, "max") {
        // `max(attr(...))` with one argument is that argument.
        let outer = outer.trim();
        if split_top_comma(outer).is_none_or(|(_, tail)| tail.is_some()) {
            return AttrText::Kept;
        }
        match strip_call(outer, "attr") {
            Some(inner) => inner,
            None => return AttrText::Kept,
        }
    } else {
        return AttrText::Kept;
    };
    match cast_attr(inner, facts, node) {
        Some(text) => AttrText::Value(text),
        None => AttrText::Invalid,
    }
}

/// Resolves the inside of `attr()`: the cast of the attribute and its fallback.
fn cast_attr<'a>(inner: &'a str, facts: &DomFacts<'a>, node: NodeId) -> Option<&'a str> {
    let (head, fallback) = split_top_comma(inner)?;
    let head = head.trim();
    let name_end = head.find(char::is_whitespace).unwrap_or(head.len());
    let name = head.get(..name_end)?;
    if name.is_empty() {
        return None;
    }
    let kind = strip_call(head.get(name_end..)?.trim(), "type")?.trim();
    let kind = kind.strip_prefix('<')?.strip_suffix('>')?.trim();
    let attribute = facts.attribute_value(node, name).map(str::trim);
    let valid = attribute.is_some_and(|text| {
        if kind.eq_ignore_ascii_case("length") {
            is_length(text)
        } else if kind.eq_ignore_ascii_case("color") {
            is_color(text)
        } else {
            false
        }
    });
    match (valid, fallback.map(str::trim)) {
        (true, _) => attribute,
        (false, Some(text)) if !text.is_empty() => Some(text),
        _ => None,
    }
}

/// Splits a call `function(...)` into its arguments, when the parentheses
/// match.
fn strip_call<'a>(text: &'a str, function: &str) -> Option<&'a str> {
    let text = text.trim();
    if !text
        .get(..function.len())
        .is_some_and(|head| head.eq_ignore_ascii_case(function))
    {
        return None;
    }
    let inner = text.get(function.len()..)?.trim_start().strip_prefix('(')?;
    let inner = inner.strip_suffix(')')?;
    let mut depth = 1_i32;
    for character in inner.chars() {
        match character {
            '(' => depth += 1,
            ')' => {
                depth -= 1;
                if depth == 0 {
                    return None;
                }
            }
            _ => {}
        }
    }
    (depth == 1).then_some(inner)
}

/// Splits text on the first comma outside parentheses.
fn split_top_comma(text: &str) -> Option<(&str, Option<&str>)> {
    let mut depth = 0_i32;
    for (index, character) in text.char_indices() {
        match character {
            '(' => depth += 1,
            ')' => {
                if depth == 0 {
                    return None;
                }
                depth -= 1;
            }
            ',' if depth == 0 => {
                return Some((text.get(..index)?, text.get(index + 1..)));
            }
            _ => {}
        }
    }
    Some((text, None))
}

/// Reports whether a word is a length, as `attr(x type(<length>))` casts it.
pub(super) fn is_length(text: &str) -> bool {
    let text = text.trim();
    if text == "0" {
        return true;
    }
    let digits = text.trim_start_matches(['+', '-']);
    let end = digits
        .find(|character: char| !character.is_ascii_digit() && character != '.')
        .unwrap_or(digits.len());
    if end == 0 {
        return false;
    }
    let unit = digits.get(end..).unwrap_or("");
    matches!(
        unit.to_ascii_lowercase().as_str(),
        "px" | "em"
            | "rem"
            | "ex"
            | "ch"
            | "in"
            | "cm"
            | "mm"
            | "pt"
            | "pc"
            | "q"
            | "vw"
            | "vh"
            | "vmin"
            | "vmax"
            | "%"
    )
}
