//! Border shorthands: `border`, `border-<side>`, the border longhands and `border-radius`.

use crate::property::PropertyId;
use crate::shorthand;
use crate::value;

pub(super) fn expand<'v>(
    name: &str,
    value: &'v str,
    mut add: &mut impl FnMut(PropertyId, &'v str, usize),
) -> Option<usize> {
    if let Some(property) = border_longhand(name) {
        // `border-width`, `border-style` and `border-color` name the four
        // sides in one to four parts. A value the reader cannot split is
        // dropped, as CSS does.
        let Some(parts) = shorthand::sides(value) else {
            return Some(1);
        };
        if property == PropertyId::BorderWidth
            && parts.iter().any(|part| !value::is_border_width(part))
        {
            return Some(1);
        }
        if property == PropertyId::BorderColor
            && parts
                .iter()
                .any(|part| !super::super::color::is_color(part))
        {
            return Some(1);
        }
        let properties = match property {
            PropertyId::BorderWidth => [
                PropertyId::BorderTopWidth,
                PropertyId::BorderRightWidth,
                PropertyId::BorderBottomWidth,
                PropertyId::BorderLeftWidth,
            ],
            PropertyId::BorderStyle => [
                PropertyId::BorderTopStyle,
                PropertyId::BorderRightStyle,
                PropertyId::BorderBottomStyle,
                PropertyId::BorderLeftStyle,
            ],
            _ => [
                PropertyId::BorderTopColor,
                PropertyId::BorderRightColor,
                PropertyId::BorderBottomColor,
                PropertyId::BorderLeftColor,
            ],
        };
        for (offset, (side, part)) in properties.into_iter().zip(parts).enumerate() {
            add(side, part, offset);
        }
        add(property, parts[0], 4);
        return Some(0);
    }

    if let Some((first, second)) = side_radius(name) {
        // `border-top-radius` names the two corners of one side, each with a
        // horizontal and a vertical radius, separated by `/`.
        let (one, two) = match value.split_once('/') {
            Some((one, two)) => (one.trim(), two.trim()),
            None => (value.trim(), value.trim()),
        };
        if super::super::radius::corner_pair(one).is_some()
            && super::super::radius::corner_pair(two).is_some()
        {
            add(first, one, 0);
            add(second, two, 1);
        }
        return Some(0);
    }

    if name.eq_ignore_ascii_case("border-radius") {
        // `border-radius` is a shorthand of four corners; the crate keeps one
        // uniform radius, so the first corner wins.
        if let Some(value) = value::top_side(value) {
            add(PropertyId::BorderRadius, value, 0);
        }
        return Some(0);
    }

    if name.eq_ignore_ascii_case("border") {
        push_border(&mut add, value);
        return Some(0);
    }

    if BORDER_SIDES
        .iter()
        .any(|side| name.eq_ignore_ascii_case(side))
    {
        let (width, style, color) = if name.eq_ignore_ascii_case("border-top") {
            (
                PropertyId::BorderTopWidth,
                PropertyId::BorderTopStyle,
                PropertyId::BorderTopColor,
            )
        } else if name.eq_ignore_ascii_case("border-right") {
            (
                PropertyId::BorderRightWidth,
                PropertyId::BorderRightStyle,
                PropertyId::BorderRightColor,
            )
        } else if name.eq_ignore_ascii_case("border-bottom") {
            (
                PropertyId::BorderBottomWidth,
                PropertyId::BorderBottomStyle,
                PropertyId::BorderBottomColor,
            )
        } else {
            (
                PropertyId::BorderLeftWidth,
                PropertyId::BorderLeftStyle,
                PropertyId::BorderLeftColor,
            )
        };
        push_side(&mut add, value, width, style, color);
        return Some(0);
    }
    None
}

/// Returns the two corner longhands a physical corner-side radius shorthand
/// names.
fn side_radius(name: &str) -> Option<(PropertyId, PropertyId)> {
    if name.eq_ignore_ascii_case("border-top-radius")
        || name.eq_ignore_ascii_case("border-block-start-radius")
    {
        Some((
            PropertyId::BorderTopLeftRadius,
            PropertyId::BorderTopRightRadius,
        ))
    } else if name.eq_ignore_ascii_case("border-right-radius")
        || name.eq_ignore_ascii_case("border-inline-end-radius")
    {
        Some((
            PropertyId::BorderTopRightRadius,
            PropertyId::BorderBottomRightRadius,
        ))
    } else if name.eq_ignore_ascii_case("border-bottom-radius")
        || name.eq_ignore_ascii_case("border-block-end-radius")
    {
        Some((
            PropertyId::BorderBottomLeftRadius,
            PropertyId::BorderBottomRightRadius,
        ))
    } else if name.eq_ignore_ascii_case("border-left-radius")
        || name.eq_ignore_ascii_case("border-inline-start-radius")
    {
        Some((
            PropertyId::BorderTopLeftRadius,
            PropertyId::BorderBottomLeftRadius,
        ))
    } else {
        None
    }
}

/// Returns the longhand that a `border-width`, `border-style` or `border-color`
/// declaration names.
fn border_longhand(name: &str) -> Option<PropertyId> {
    if name.eq_ignore_ascii_case("border-width") {
        Some(PropertyId::BorderWidth)
    } else if name.eq_ignore_ascii_case("border-style") {
        Some(PropertyId::BorderStyle)
    } else if name.eq_ignore_ascii_case("border-color") {
        Some(PropertyId::BorderColor)
    } else {
        None
    }
}

/// The four shorthands that name one side of the border box.
const BORDER_SIDES: [&str; 4] = ["border-top", "border-right", "border-bottom", "border-left"];

/// Adds the three longhands of a `border` or `border-top` shorthand.
///
/// The parts come in any order: one width, one style and one color. A part the
/// value omits takes its initial value, as CSS resets it.
fn push_border<'a>(add: &mut impl FnMut(PropertyId, &'a str, usize), value: &'a str) {
    let parts = value::border(value);
    let width = parts.width.unwrap_or("medium");
    let style = parts.style.unwrap_or(PropertyId::BorderStyle.initial());
    let color = parts.color.unwrap_or(PropertyId::BorderColor.initial());
    add(PropertyId::BorderWidth, width, 0);
    add(PropertyId::BorderStyle, style, 1);
    add(PropertyId::BorderColor, color, 2);
    for property in [
        PropertyId::BorderTopWidth,
        PropertyId::BorderRightWidth,
        PropertyId::BorderBottomWidth,
        PropertyId::BorderLeftWidth,
    ] {
        add(property, width, 3);
    }
    for property in [
        PropertyId::BorderTopStyle,
        PropertyId::BorderRightStyle,
        PropertyId::BorderBottomStyle,
        PropertyId::BorderLeftStyle,
    ] {
        add(property, style, 4);
    }
    for property in [
        PropertyId::BorderTopColor,
        PropertyId::BorderRightColor,
        PropertyId::BorderBottomColor,
        PropertyId::BorderLeftColor,
    ] {
        add(property, color, 5);
    }
}

/// Adds the width and style of one side of a border shorthand.
fn push_side<'a>(
    add: &mut impl FnMut(PropertyId, &'a str, usize),
    value: &'a str,
    width: PropertyId,
    style: PropertyId,
    color: PropertyId,
) {
    let parts = value::border(value);
    add(width, parts.width.unwrap_or(width.initial()), 0);
    add(style, parts.style.unwrap_or(style.initial()), 1);
    add(color, parts.color.unwrap_or(color.initial()), 2);
}
