//! Resolution of one declaration into expanded longhand candidates.

use super::attr::{AttrText, resolve_attr};
use super::color::is_color;
use super::expand::expand_properties;
use super::{Candidate, LogicalWriting, RawDeclaration};
use crate::property::PropertyId;
use crate::selector::DomFacts;
use crate::variables::{self, CustomMap};
use std::borrow::Cow;
use zip_dom::NodeId;

/// Adds one declaration, resolving its `var()` references and expanding the
/// shorthands this crate knows.
pub(super) fn push<'a>(
    out: &mut Vec<Candidate<'a>>,
    declaration: &RawDeclaration<'a>,
    custom: &CustomMap<'a>,
    facts: &DomFacts<'a>,
    node: NodeId,
    writing: LogicalWriting,
    legacy_box: bool,
) -> usize {
    let important = declaration.important;
    let weight = declaration.weight;
    let index = declaration.index;
    let raw_name = declaration.name;
    let decoded_name;
    let name: &str = if raw_name.contains('\\') {
        decoded_name = zip_css::decode_escapes(raw_name);
        &decoded_name
    } else {
        raw_name
    };
    let resolved = match variables::resolve_value(declaration.value, custom) {
        Some(value) => value,
        None => Cow::Borrowed("unset"),
    };
    let resolved: Cow<'a, str> = match resolved {
        Cow::Borrowed(text) if text.contains('\\') => Cow::Owned(zip_css::decode_escapes(text)),
        Cow::Owned(text) if text.contains('\\') => Cow::Owned(zip_css::decode_escapes(&text)),
        Cow::Borrowed(text) => {
            if name.eq_ignore_ascii_case("content") {
                // The layout reads `attr()` in a content value itself, with the
                // untyped syntax that content allows.
                Cow::Borrowed(text)
            } else {
                match resolve_attr(text, facts, node) {
                    AttrText::Kept => Cow::Borrowed(text),
                    AttrText::Value(found) => Cow::Borrowed(found),
                    // The declaration is known but its `attr()` cannot be read, so it
                    // is dropped like any unreadable value.
                    AttrText::Invalid => return 0,
                }
            }
        }
        Cow::Owned(text) => Cow::Owned(text),
    };
    let substituted = matches!(resolved, Cow::Owned(_));
    let trimmed = resolved.trim();
    let wide_keyword = ["inherit", "initial", "unset", "revert"]
        .iter()
        .any(|keyword| trimmed.eq_ignore_ascii_case(keyword));
    let auto_ok = ["outline-color", "caret-color", "accent-color"]
        .iter()
        .any(|property| name.eq_ignore_ascii_case(property))
        && trimmed.eq_ignore_ascii_case("auto");
    let resolved = if !wide_keyword && !auto_ok && is_color_property(name) && !is_color(trimmed) {
        if substituted {
            // A value that becomes invalid after `var()` substitution is
            // invalid at computed-value time, which acts as `unset`.
            Cow::Borrowed("unset")
        } else {
            // An invalid color drops the declaration so an earlier valid
            // declaration in the cascade wins.
            return 0;
        }
    } else {
        resolved
    };

    match resolved {
        Cow::Borrowed(value) => {
            let mut add = |property: PropertyId, value: &'a str, offset: usize| {
                out.push(Candidate {
                    important,
                    weight,
                    index: index * 8 + offset,
                    property,
                    value: Cow::Borrowed(value),
                });
            };
            expand_properties(name, value, writing, legacy_box, &mut add)
        }
        Cow::Owned(text) => {
            let mut add = |property: PropertyId, value: &str, offset: usize| {
                out.push(Candidate {
                    important,
                    weight,
                    index: index * 8 + offset,
                    property,
                    value: Cow::Owned(value.to_owned()),
                });
            };
            expand_properties(name, &text, writing, legacy_box, &mut add)
        }
    }
}

/// Reports whether a property takes a single color value.
fn is_color_property(name: &str) -> bool {
    [
        "color",
        "-webkit-text-fill-color",
        "background-color",
        "outline-color",
        "text-decoration-color",
        "border-top-color",
        "border-right-color",
        "border-bottom-color",
        "border-left-color",
        "column-rule-color",
        "row-rule-color",
        "rule-color",
        "text-emphasis-color",
        "caret-color",
        "accent-color",
        "flood-color",
        "lighting-color",
        "stop-color",
    ]
    .iter()
    .any(|property| name.eq_ignore_ascii_case(property))
}
