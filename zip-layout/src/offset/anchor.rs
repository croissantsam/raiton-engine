//! The pivot of an offset matrix: the point of the box that lands on the path.
//!
//! CSS turns the box around the point named by `offset-anchor`, or around
//! `transform-origin` when that property is `auto`. Both are read here in CSS
//! pixels from the top-left corner of the border box.

use super::measure;
use crate::pixel;
use zip_style::{ComputedStyle, PropertyId};

/// Reads the point of the box that lands on the path.
///
/// `auto` hands the job to `transform-origin`, as CSS does. A declared
/// `<position>` is measured in the border box of the box, which is what the
/// width and the height are.
pub(super) fn anchor(style: &ComputedStyle<'_>, width: f32, height: f32) -> Option<[f32; 2]> {
    let text = style.get(PropertyId::OffsetAnchor).trim();
    if text.is_empty() || text.eq_ignore_ascii_case("auto") {
        return Some(origin(style, width, height));
    }
    measure::position(text, width, height)
}

/// Reads `transform-origin`, in CSS pixels from the top left of the box.
///
/// This repeats the reading of `transform.rs`: the offset matrix needs the
/// pivot even when the page declares no `transform`, and a `Transform` keeps
/// only the pivoted matrix.
pub(super) fn origin(style: &ComputedStyle<'_>, width: f32, height: f32) -> [f32; 2] {
    let text = style.get(PropertyId::TransformOrigin);
    let mut words = text.split_whitespace();
    let first = words.next().unwrap_or("50%");
    let second = words.next();
    let vertical = first.eq_ignore_ascii_case("top") || first.eq_ignore_ascii_case("bottom");
    let across = match second {
        Some(second) if vertical => place(second, width),
        Some(second) => place(first, width).or_else(|| place(second, width)),
        None if vertical => Some(width / 2.0),
        None => place(first, width),
    };
    let down = match second {
        Some(_) if vertical => place(first, height),
        Some(second) => place(second, height),
        None if vertical => place(first, height),
        None => Some(height / 2.0),
    };
    [
        across
            .filter(|value| value.is_finite())
            .unwrap_or(width / 2.0),
        down.filter(|value| value.is_finite())
            .unwrap_or(height / 2.0),
    ]
}

/// Returns one coordinate of `transform-origin`.
fn place(word: &str, extent: f32) -> Option<f32> {
    if word.eq_ignore_ascii_case("left") || word.eq_ignore_ascii_case("top") {
        return Some(0.0);
    }
    if word.eq_ignore_ascii_case("center") {
        return Some(extent / 2.0);
    }
    if word.eq_ignore_ascii_case("right") || word.eq_ignore_ascii_case("bottom") {
        return Some(extent);
    }
    if let Some(percent) = word.strip_suffix('%') {
        return percent
            .trim()
            .parse::<f32>()
            .ok()
            .map(|value| extent * value / 100.0);
    }
    pixel(word)
}
