//! Outer sizes and min/max clamps of flex items.

use super::Item;
use crate::flex_style::{Axis, right_margin};
use crate::*;
use zip_style::{ComputedStyle, ComputedStyles};

/// Returns the outer main size of one item.
pub(crate) fn outer(item: &Item, axis: Axis) -> f32 {
    let margins = if axis.is_row() {
        item.metrics.margin_left
    } else {
        0.0
    };
    let edges = item.metrics.horizontal_edges();
    let content = if axis.is_row() {
        item.main
    } else {
        item.metrics.content_width.max(item.main)
    };
    margins + edges + content
}

/// Returns the outer main size of a row item, its right margin included.
pub(crate) fn row_outer(item: &Item, style: Option<&ComputedStyle<'_>>, base: f32) -> f32 {
    outer(item, Axis::Row) + right_margin(style, base)
}

/// Returns the outer cross size of a row item: its height and its margins.
///
/// The height that layout returns already holds the padding and the borders of
/// the box, so only the margins are added here.
pub(crate) fn outer_height(item: &Item, style: Option<&ComputedStyle<'_>>, base: f32) -> f32 {
    item.height
        + vertical_margin(style, PropertyId::MarginTop, base)
        + vertical_margin(style, PropertyId::MarginBottom, base)
}

/// Returns the outer cross size of a column item: its width and side margins.
pub(crate) fn cross_outer(item: &Item, style: Option<&ComputedStyle<'_>>, base: f32) -> f32 {
    item.metrics.margin_left
        + right_margin(style, base)
        + item.metrics.horizontal_edges()
        + item.metrics.content_width
}

/// Returns the outer main size of one item in a column container.
///
/// The main axis is vertical there, so the height of the item counts, not its
/// width. A column item has no measured height before it is laid out, which is
/// why a column shares no free space.
pub(crate) fn vertical_outer(style: Option<&ComputedStyle<'_>>, item: &Item, base: f32) -> f32 {
    item.height
        + vertical_margin(style, PropertyId::MarginTop, base)
        + vertical_margin(style, PropertyId::MarginBottom, base)
}

/// Clamps a flex item's content main size by its declared min and max width.
pub(crate) fn clamp_main(
    value: f32,
    style: Option<&ComputedStyle<'_>>,
    base: f32,
    edges: f32,
) -> f32 {
    let adjust = |limit: f32| {
        if border_box(style) {
            (limit - edges).max(0.0)
        } else {
            limit.max(0.0)
        }
    };
    let mut used = value;
    if let Some(maximum) = length_px(style, PropertyId::MaxWidth, base)
        && maximum.is_finite()
    {
        used = used.min(adjust(maximum));
    }
    if let Some(minimum) = length_px(style, PropertyId::MinWidth, base)
        && minimum.is_finite()
    {
        used = used.max(adjust(minimum));
    }
    used
}

/// Resolves a `fit-content()` width or flex basis of one item when its
/// argument is a length, using the item's own min-content and max-content.
#[allow(clippy::too_many_arguments)]
pub(crate) fn fit_content_size(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    style: Option<&ComputedStyle<'_>>,
    property: PropertyId,
    base: f32,
    fonts: &FontSet,
    outer: f32,
) -> Option<f32> {
    let style = style?;
    let text = style.get(property).trim();
    let open = text.to_ascii_lowercase();
    if !open.starts_with("fit-content(") || !text.ends_with(')') {
        return None;
    }
    let inside = &text[12..text.len() - 1];
    let font_size = length_px(Some(style), PropertyId::FontSize, base).unwrap_or(16.0);
    let limit = Length::read(inside, font_size)?.resolve(base)?;
    let maximum =
        crate::flex::intrinsic::intrinsic_width(document, styles, node, base, fonts, true);
    let minimum =
        crate::flex::intrinsic::intrinsic_width(document, styles, node, base, fonts, false);
    Some(maximum.min(minimum.max(limit - outer)).max(0.0))
}

/// Resolves a keyword width limit (`min-content`, `max-content`,
/// `fit-content`) of one item to a content size in CSS pixels.
pub(crate) fn keyword_width(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    style: Option<&ComputedStyle<'_>>,
    property: PropertyId,
    available: f32,
    fonts: &FontSet,
) -> Option<f32> {
    let text = style?.get(property).trim();
    if text.eq_ignore_ascii_case("min-content") {
        Some(crate::flex::intrinsic::min_width(document, styles, node, available, fonts).max(0.0))
    } else if text.eq_ignore_ascii_case("max-content") {
        Some(
            crate::flex::intrinsic::intrinsic_width(document, styles, node, available, fonts, true)
                .max(0.0),
        )
    } else {
        None
    }
}

/// Clamps a flex item's main size by its keyword and numeric min and max
/// width limits.
pub(crate) fn clamp_item_main(
    item: &Item,
    value: f32,
    style: Option<&ComputedStyle<'_>>,
    base: f32,
    edges: f32,
) -> f32 {
    let mut used = clamp_main(value, style, base, edges);
    if let Some(limit) = item.keyword_max {
        used = used.min(limit);
    }
    if let Some(limit) = item.keyword_min {
        used = used.max(limit);
    }
    used
}

/// Reports whether an `aspect-ratio` container with an automatic height must
/// not shrink below its content height (automatic minimum block size).
pub(crate) fn aspect_height_floor(style: Option<&ComputedStyle<'_>>) -> bool {
    matches!(length(style, PropertyId::Height), Some(Length::Auto) | None)
        && crate::aspect::read(style).is_some()
        && matches!(
            length(style, PropertyId::MinHeight),
            Some(Length::Auto) | None
        )
}

/// Returns the content size of the container on the main axis.
///
/// A column container whose height is `auto` has no main size to share, so it
/// offers no free space: its items keep their own heights.
pub(crate) fn main_size(content: ContentRect, axis: Axis) -> f32 {
    if axis.is_row() {
        content.width.max(0.0)
    } else {
        content.height.unwrap_or(0.0).max(0.0)
    }
}
