//! Border, radius and border width reads of a computed style.

use super::element_color;
use crate::color;
use crate::*;
use zip_style::{ComputedStyle, PropertyId};

/// One side of a border: its used width and its color when it paints.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub(crate) struct BorderSide {
    /// Width of the side, in CSS pixels. Zero when the side paints nothing.
    pub(crate) width: f32,
    /// Color of the side, when the declaration names one the reader knows.
    pub(crate) color: Option<[u8; 4]>,
}

/// Reads all four border sides in `top`, `right`, `bottom`, `left` order.
///
/// A side is zero when its style is `none` or `hidden`, or when its width is
/// zero. A `currentcolor` side takes the computed `color` of the element.
pub(crate) fn border_sides(style: Option<&ComputedStyle<'_>>) -> [BorderSide; 4] {
    let Some(style) = style else {
        return [BorderSide::default(); 4];
    };
    let sides = [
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
    ];
    sides.map(|(width, kind, color)| {
        if border_kind_named(style.get(kind)) == BorderStyle::None {
            return BorderSide::default();
        }
        let width = border_width_at(style.get(width), font_size_px(style));
        if width <= 0.0 {
            return BorderSide::default();
        }
        let text = style.get(color);
        let color = if text.trim().eq_ignore_ascii_case("currentcolor") {
            element_color(style)
        } else {
            color::parse_with(text, element_color(style))
        };
        BorderSide { width, color }
    })
}

/// Reads a uniform border when all four sides have the same width and color.
///
/// The style is the top side's style. `None` means the box has no border, or
/// its sides differ and need the four side slots of the box instead.
pub(crate) fn uniform_border(
    style: Option<&ComputedStyle<'_>>,
) -> Option<(f32, [u8; 4], BorderStyle)> {
    let style = style?;
    let sides = border_sides(Some(style));
    let first = sides[0];
    let color = first.color?;
    if first.width <= 0.0 {
        return None;
    }
    if !sides
        .iter()
        .all(|side| side.width == first.width && side.color == Some(color))
    {
        return None;
    }
    let kind = border_kind_named(style.get(PropertyId::BorderTopStyle));
    if kind == BorderStyle::None {
        return None;
    }
    Some((first.width, color, kind))
}

/// Reads the border of a box: a uniform width in CSS pixels and its color.
///
/// The border exists only when the side paints and the width is positive. A
/// box whose sides differ reports its top side here; the block layout reads
/// the four sides with [`border_sides`] instead.
pub(crate) fn border(style: Option<&ComputedStyle<'_>>) -> (f32, Option<[u8; 4]>) {
    let Some(style) = style else {
        return (0.0, None);
    };
    let top = border_sides(Some(style))[0];
    (top.width, top.color)
}

/// Reads a border style keyword; an unknown value paints nothing.
fn border_kind_named(text: &str) -> BorderStyle {
    let text = text.trim();
    if text.is_empty() || text.eq_ignore_ascii_case("none") || text.eq_ignore_ascii_case("hidden") {
        BorderStyle::None
    } else if text.eq_ignore_ascii_case("dashed") {
        BorderStyle::Dashed
    } else if text.eq_ignore_ascii_case("dotted") {
        BorderStyle::Dotted
    } else if text.eq_ignore_ascii_case("double") {
        BorderStyle::Double
    } else if text.eq_ignore_ascii_case("groove") {
        BorderStyle::Groove
    } else if text.eq_ignore_ascii_case("ridge") {
        BorderStyle::Ridge
    } else if text.eq_ignore_ascii_case("inset") {
        BorderStyle::Inset
    } else if text.eq_ignore_ascii_case("outset") {
        BorderStyle::Outset
    } else {
        BorderStyle::Solid
    }
}

pub(crate) fn border_kind(style: Option<&ComputedStyle<'_>>) -> BorderStyle {
    let Some(style) = style else {
        return BorderStyle::None;
    };
    let text = style.get(PropertyId::BorderStyle);
    if text.eq_ignore_ascii_case("none") || text.eq_ignore_ascii_case("hidden") {
        return BorderStyle::None;
    }
    if text.eq_ignore_ascii_case("dashed") {
        return BorderStyle::Dashed;
    }
    if text.eq_ignore_ascii_case("dotted") {
        return BorderStyle::Dotted;
    }
    if text.eq_ignore_ascii_case("double") {
        return BorderStyle::Double;
    }
    if text.eq_ignore_ascii_case("groove") {
        return BorderStyle::Groove;
    }
    if text.eq_ignore_ascii_case("ridge") {
        return BorderStyle::Ridge;
    }
    if text.eq_ignore_ascii_case("inset") {
        return BorderStyle::Inset;
    }
    if text.eq_ignore_ascii_case("outset") {
        return BorderStyle::Outset;
    }
    BorderStyle::Solid
}

/// Reads the corner radius of a box of `width` by `height` CSS pixels.
///
/// One uniform radius serves all four corners, as `BlockBox` says, and it is
/// clamped to half of the smaller side, which is the limit of a uniform radius
/// in CSS. A percentage radius needs a plot per corner and stays square for
/// now; so does a form the reader does not know.
pub(crate) fn radius(style: Option<&ComputedStyle<'_>>, width: f32, height: f32) -> f32 {
    let Some(style) = style else {
        return 0.0;
    };
    let value = style.get(PropertyId::BorderRadius);
    let first = value.split_whitespace().next().unwrap_or("0px");
    let Some(pixels) = pixel(first) else {
        return 0.0;
    };
    let limit = width.max(0.0).min(height.max(0.0)) / 2.0;
    pixels.max(0.0).min(limit)
}

/// Reads a border width with the root font size, or one of the three keywords.
pub(crate) fn border_width(value: &str) -> f32 {
    border_width_at(value, ROOT_FONT)
}

/// Reads a border width against one element font size, in CSS pixels.
fn border_width_at(value: &str, font_size: f32) -> f32 {
    let value = value.trim();
    if value.eq_ignore_ascii_case("thin") {
        return 1.0;
    }
    if value.eq_ignore_ascii_case("medium") {
        return 3.0;
    }
    if value.eq_ignore_ascii_case("thick") {
        return 5.0;
    }
    if value.is_empty() || value.eq_ignore_ascii_case("0px") {
        return 0.0;
    }
    match Length::read(value, font_size) {
        Some(Length::Px(width)) if width >= 0.0 => width,
        _ => 3.0,
    }
}
