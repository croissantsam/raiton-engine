//! Replaced items and aspect ratios on a flex line.

use crate::flex::items::Item;
use crate::*;
use zip_dom::Document;
use zip_style::ComputedStyle;

/// Returns the content height of a replaced column item from its width and
/// aspect ratio, clamped by `min-height` and `max-height`.
pub(super) fn replaced_column_height(
    document: &Document,
    item: &Item,
    style: Option<&ComputedStyle<'_>>,
    content: ContentRect,
    flow: &Flow<'_>,
    width: f32,
) -> Option<f32> {
    let edges = item.metrics.horizontal_edges();
    let ratio = if let Some(aspect) = crate::aspect::read(style) {
        aspect.ratio
    } else {
        let natural = if crate::image::is_svg_element(document, item.node) {
            crate::svg::inline_svg_size(
                document,
                item.node,
                style,
                content.width,
                content.height,
                flow.viewport,
                edges,
            )
        } else {
            crate::image::replaced_size(
                document,
                item.node,
                style,
                crate::image::ReplacedBox {
                    base_width: content.width,
                    base_height: content.height,
                    viewport: flow.viewport,
                    edges,
                },
                flow.image_sizes,
            )?
        };
        if natural.0 <= 0.0 || natural.1 <= 0.0 {
            return None;
        }
        natural.0 / natural.1
    };
    if !ratio.is_finite() || ratio <= 0.0 {
        return None;
    }
    let aspect = crate::aspect::AspectRatio { ratio, auto: false };
    let raw = aspect.height_for_width(
        width,
        edges,
        item.metrics.vertical_edges(),
        border_box(style),
    );
    Some(clamp_height(style, content.height, content.width, raw))
}

/// Returns the border-box height of a replaced row item, from its final main
/// size and its own ratio, when the item has no declared height.
pub(super) fn replaced_row_height(
    document: &Document,
    item: &Item,
    content: ContentRect,
    style: Option<&ComputedStyle<'_>>,
    flow: &Flow<'_>,
) -> Option<f32> {
    if !matches!(length(style, PropertyId::Height), Some(Length::Auto) | None) {
        return None;
    }
    let image = crate::image::is_image_element(document, item.node);
    let svg = crate::image::is_svg_element(document, item.node);
    if !image && !svg {
        return None;
    }
    let edges_x = item.metrics.horizontal_edges();
    let edges_y = item.metrics.vertical_edges();
    let (used_width, used_height) = if svg {
        crate::svg::inline_svg_size(
            document,
            item.node,
            style,
            content.width,
            content.height,
            flow.viewport,
            edges_x,
        )
    } else {
        crate::image::replaced_size(
            document,
            item.node,
            style,
            crate::image::ReplacedBox {
                base_width: content.width,
                base_height: content.height,
                viewport: flow.viewport,
                edges: edges_x,
            },
            flow.image_sizes,
        )?
    };
    if used_width <= 0.0 || used_height <= 0.0 {
        return None;
    }
    let content_height = item.main.max(0.0) * used_height / used_width;
    Some(content_height + edges_y)
}
