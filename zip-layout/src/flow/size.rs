//! The size of a block box, cut by `min-width`, `max-width`, `min-height` and
//! `max-height`.
//!
//! The four properties clamp the used content size, which the flow reads from
//! `width` and `height` alone. A width that changes moves the `auto` margins,
//! so the left edge follows the free space of the clamped box.

use crate::*;
use zip_style::{ComputedStyle, PropertyId};

/// Clamps the used content width of a box with `min-width` and `max-width`.
///
/// The left margin of `metrics` is recomputed, because an `auto` margin takes
/// the free space that the narrow or the wide box leaves. Returns nothing: the
/// caller reads the size and the margin back from `metrics`.
pub(crate) fn clamp_width(style: Option<&ComputedStyle<'_>>, base: f32, metrics: &mut Horizontal) {
    let edges = metrics.horizontal_edges();
    let border_box = crate::border_box(style);
    let declared = if border_box {
        metrics.content_width + edges
    } else {
        metrics.content_width
    };
    let mut width = declared;
    if let Some(max) = non_negative_length(style, PropertyId::MaxWidth, Some(base)) {
        width = width.min(max);
    }
    if let Some(min) = non_negative_length(style, PropertyId::MinWidth, Some(base)) {
        width = width.max(min);
    }
    if width == declared {
        return;
    }
    let content = if border_box {
        (width - edges).max(0.0)
    } else {
        width.max(0.0)
    };
    metrics.content_width = content;
    let outer = if border_box {
        (width.max(0.0) - edges).max(0.0) + edges
    } else {
        content + edges
    };
    let left = margin(style, PropertyId::MarginLeft, base, 0.0);
    let right = margin(style, PropertyId::MarginRight, base, 0.0);
    let free = (base - outer - left.unwrap_or(0.0) - right.unwrap_or(0.0)).max(0.0);
    // The rule of `horizontal`: a declared side keeps its value, one `auto`
    // side takes the free space, and two share it.
    metrics.margin_left = match (left, right) {
        (Some(left), _) => left,
        (None, Some(_)) => free,
        (None, None) => free / 2.0,
    };
}

/// Clamps a used content height with `min-height` and `max-height`.
///
/// `base` is the height of the containing block, which a percentage needs. An
/// `auto` height gives no base, so only a length without a percentage can
/// clamp: a percentage against an `auto` height counts as `auto`.
pub(crate) fn clamp_height(
    style: Option<&ComputedStyle<'_>>,
    base: Option<f32>,
    width_base: f32,
    height: f32,
) -> f32 {
    let edges = if crate::border_box(style) {
        vertical_edges(style, width_base)
    } else {
        0.0
    };
    let mut used = height;
    if let Some(max) = non_negative_length(style, PropertyId::MaxHeight, base) {
        used = used.min((max - edges).max(0.0));
    }
    if let Some(min) = non_negative_length(style, PropertyId::MinHeight, base) {
        used = used.max((min - edges).max(0.0));
    }
    used.max(0.0)
}

/// Reads one size property that rejects a negative value, as `min-width`,
/// `max-width`, `min-height` and `max-height` do: a negative declaration is
/// invalid and ignored, so it leaves the size uncut.
///
/// A percentage against an `auto` height counts as `auto`.
fn non_negative_length(
    style: Option<&ComputedStyle<'_>>,
    property: PropertyId,
    base: Option<f32>,
) -> Option<f32> {
    if let Some(base) = base {
        let value = length(style, property)?.resolve(base)?;
        return (value.is_finite() && value >= 0.0).then_some(value);
    }
    match length(style, property)? {
        Length::Px(value) => (value.is_finite() && value >= 0.0).then_some(value),
        Length::Calc { px, percent: 0.0 } => (px >= 0.0).then_some(px),
        _ => None,
    }
}
