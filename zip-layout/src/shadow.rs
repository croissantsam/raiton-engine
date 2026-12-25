//! Readers for the outline and the box shadow of one box.
//!
//! `zip-style` keeps the declared text of `outline-*` and `box-shadow`; this
//! module reads the forms the painter draws. The text decoration of a run is
//! read in `text/style.rs`, because it belongs to text.
//!
//! Only the outer shadow of the first layer is read: an `inset` keyword is
//! skipped, so the shadow paints outside the box, and a second layer would need
//! a list the painter does not have. A form the reader does not know returns
//! `None`, so a box paints no shadow rather than a wrong one.

use crate::color::calc;
use crate::{BorderStyle, BoxShadow, Outline, color, font_size_px};
use zip_style::{ComputedStyle, PropertyId};

/// Reads the outline of one box.
///
/// The outline exists only when `outline-style` is neither `none` nor `hidden`
/// and its width is positive. `currentcolor` takes the computed `color` of the
/// element, as it does for a border.
pub(crate) fn outline(style: Option<&ComputedStyle<'_>>) -> Option<Outline> {
    let style = style?;
    let declared = style.get(PropertyId::OutlineStyle);
    if declared.eq_ignore_ascii_case("none") || declared.eq_ignore_ascii_case("hidden") {
        return None;
    }
    let font = font_size_px(style);
    let auto = declared.eq_ignore_ascii_case("auto");
    let width = if auto {
        1.0
    } else {
        line_width(style.get(PropertyId::OutlineWidth), font)
    };
    if width <= 0.0 {
        return None;
    }
    let text = style.get(PropertyId::OutlineColor).trim();
    let current = color::parse(style.get(PropertyId::Color))?;
    let color = if text.is_empty() || text.eq_ignore_ascii_case("currentcolor") {
        current
    } else if text.eq_ignore_ascii_case("auto") {
        if auto {
            color::parse(style.get(PropertyId::AccentColor)).unwrap_or(current)
        } else {
            current
        }
    } else {
        color::parse(text)?
    };
    Some(Outline {
        width,
        offset: match style.get(PropertyId::OutlineOffset).trim() {
            value if value.eq_ignore_ascii_case("inset") => -width,
            value => length(value, font).unwrap_or(0.0),
        },
        color,
        style: if declared.eq_ignore_ascii_case("dashed") {
            BorderStyle::Dashed
        } else if declared.eq_ignore_ascii_case("dotted") {
            BorderStyle::Dotted
        } else if declared.eq_ignore_ascii_case("double") {
            BorderStyle::Double
        } else if declared.eq_ignore_ascii_case("groove") {
            BorderStyle::Groove
        } else if declared.eq_ignore_ascii_case("ridge") {
            BorderStyle::Ridge
        } else if declared.eq_ignore_ascii_case("inset") {
            BorderStyle::Inset
        } else if declared.eq_ignore_ascii_case("outset") {
            BorderStyle::Outset
        } else {
            BorderStyle::Solid
        },
    })
}

/// Reads the outer shadow of the first `box-shadow` layer.
///
/// A layer is two or three lengths, an offset and an optional blur and spread,
/// plus an optional color. A missing color is black, which is the initial value
/// of a shadow color.
pub(crate) fn box_shadow(style: Option<&ComputedStyle<'_>>) -> Option<BoxShadow> {
    let style = style?;
    let value = style.get(PropertyId::BoxShadow);
    if value.trim().eq_ignore_ascii_case("none") || value.trim().is_empty() {
        return None;
    }
    let layer = split(value, ',')
        .into_iter()
        .find(|layer| !layer.is_empty() && !layer.eq_ignore_ascii_case("none"))?;
    let font = font_size_px(style);
    let mut lengths = Vec::new();
    let mut color = None;
    for token in split(layer, ' ') {
        if token.is_empty() || token.eq_ignore_ascii_case("inset") {
            continue;
        }
        match length(token, font) {
            Some(value) => lengths.push(value),
            None => {
                if color.is_none() {
                    color = color::parse_with(token, color::parse(style.get(PropertyId::Color)));
                }
            }
        }
    }
    let offset_x = *lengths.first()?;
    let offset_y = *lengths.get(1)?;
    if !offset_x.is_finite() || !offset_y.is_finite() {
        return None;
    }
    Some(BoxShadow {
        x: offset_x,
        y: offset_y,
        blur: lengths.get(2).copied().unwrap_or(0.0).max(0.0),
        spread: lengths.get(3).copied().unwrap_or(0.0),
        color: color.unwrap_or([0, 0, 0, 255]),
    })
}

/// Reads an outline width: a length, or one of the three keywords.
fn line_width(value: &str, font: f32) -> f32 {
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
    length(value, font).unwrap_or(0.0)
}

/// Reads one shadow length: a plain length or a math function.
fn length(text: &str, font: f32) -> Option<f32> {
    calc::eval_px(text, 0.0, font as f64, font as f64 * 1.2).map(|value| value as f32)
}

/// Splits a value on one separator, ignoring the ones inside parentheses, so an
/// `rgb(0, 0, 0)` color stays whole.
fn split(value: &str, separator: char) -> Vec<&str> {
    let mut parts = Vec::new();
    let mut depth = 0usize;
    let mut start = 0;
    for (index, character) in value.char_indices() {
        match character {
            '(' => depth += 1,
            ')' => depth = depth.saturating_sub(1),
            _ if character == separator && depth == 0 => {
                parts.push(value[start..index].trim());
                start = index + character.len_utf8();
            }
            _ => {}
        }
    }
    parts.push(value[start..].trim());
    parts
}
