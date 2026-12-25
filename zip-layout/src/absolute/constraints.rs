//! Size constraints of an absolutely positioned box.

use crate::*;
use zip_style::PropertyId;

/// Reports whether a box lets its content overflow visually.
pub(super) fn overflow_visible(style: Option<&zip_style::ComputedStyle<'_>>) -> bool {
    style.is_none_or(|computed| {
        computed
            .get(PropertyId::Overflow)
            .trim()
            .eq_ignore_ascii_case("visible")
            && computed
                .get(PropertyId::OverflowY)
                .trim()
                .eq_ignore_ascii_case("visible")
    })
}

/// Reads a min or max size constraint, ignoring `auto` and unresolved
/// percentages.
pub(super) fn constraint(
    style: Option<&zip_style::ComputedStyle<'_>>,
    property: PropertyId,
    base: Option<f32>,
    viewport: Option<zip_base::ViewportSize>,
) -> Option<f32> {
    if let Some(base) = base {
        return length_px_in(style, property, base, viewport);
    }
    match length(style, property)? {
        Length::Px(value) => value.is_finite().then_some(value.max(0.0)),
        Length::Calc { px, percent: 0.0 } => Some(px.max(0.0)),
        _ => None,
    }
}

/// The value and constraints that size one axis of an absolutely positioned box.
pub(super) struct Dimension {
    /// The size before constraints.
    pub(super) value: f32,
    /// Property that names the minimum size.
    pub(super) minimum: PropertyId,
    /// Property that names the maximum size.
    pub(super) maximum: PropertyId,
    /// Basis of a percentage size, when definite.
    pub(super) base: Option<f32>,
    /// Width of the border and padding along this axis.
    pub(super) edges: f32,
    /// The viewport that viewport units resolve against.
    pub(super) viewport: Option<zip_base::ViewportSize>,
    /// True when the declared sizes include the border and padding.
    pub(super) border_box: bool,
    /// The content-based size for a `fit-content` or `min-content` or
    /// `max-content` constraint, when the caller knows it.
    pub(super) content: Option<f32>,
}

/// Reports whether a constraint property holds a content keyword.
fn content_keyword(style: Option<&zip_style::ComputedStyle<'_>>, property: PropertyId) -> bool {
    style.is_some_and(|style| {
        let text = style.get(property).trim();
        text.eq_ignore_ascii_case("fit-content")
            || text.eq_ignore_ascii_case("max-content")
            || text.eq_ignore_ascii_case("min-content")
    })
}

/// Clamps one content size by its min and max constraints.
pub(super) fn clamp_dimension(
    style: Option<&zip_style::ComputedStyle<'_>>,
    dimension: Dimension,
) -> f32 {
    let Dimension {
        value,
        minimum,
        maximum,
        base,
        edges,
        viewport,
        border_box,
        content,
    } = dimension;
    let adjust = |declared: f32| {
        if border_box {
            (declared - edges).max(0.0)
        } else {
            declared
        }
    };
    let mut used = value;
    if content_keyword(style, maximum) {
        if let Some(content) = content {
            used = used.min(content);
        }
    } else if let Some(maximum) = constraint(style, maximum, base, viewport) {
        used = used.min(adjust(maximum));
    }
    if content_keyword(style, minimum) {
        if let Some(content) = content {
            used = used.max(content);
        }
    } else if let Some(minimum) = constraint(style, minimum, base, viewport) {
        used = used.max(adjust(minimum));
    }
    used.max(0.0)
}
