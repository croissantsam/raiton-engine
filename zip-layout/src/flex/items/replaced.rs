//! Natural sizes of replaced flex items and aspect-ratio transfers.

use super::is_auto;
use crate::flex_style::right_margin;
use crate::*;
use zip_dom::Document;
use zip_style::ComputedStyle;

/// Returns the natural content width of a replaced item.
#[allow(clippy::too_many_arguments)]
pub(super) fn auto_replaced_width(
    document: &Document,
    child: NodeId,
    style: Option<&ComputedStyle<'_>>,
    content: &ContentRect,
    viewport: ViewportSize,
    metrics: Horizontal,
    declared_width: Option<Length>,
    image_sizes: &std::collections::HashMap<String, crate::ImageSize>,
) -> f32 {
    if crate::image::is_svg_element(document, child) {
        let has_size = document
            .node(child)
            .and_then(|node| node.data().as_element())
            .is_some_and(|element| {
                element.attributes().iter().any(|attribute| {
                    attribute.name().eq_ignore_ascii_case("width")
                        || attribute.name().eq_ignore_ascii_case("height")
                })
            });
        let auto_height = matches!(length(style, PropertyId::Height), Some(Length::Auto) | None);
        if !has_size && auto_height && matches!(declared_width, Some(Length::Auto) | None) {
            let margins = metrics.margin_left + right_margin(style, content.width);
            return (content.width - margins).max(0.0);
        }
        return crate::svg::inline_svg_size(
            document,
            child,
            style,
            content.width,
            content.height,
            viewport,
            metrics.horizontal_edges(),
        )
        .0
        .max(0.0);
    }
    crate::image::replaced_size(
        document,
        child,
        style,
        crate::image::ReplacedBox {
            base_width: content.width,
            base_height: content.height,
            viewport,
            edges: metrics.horizontal_edges(),
        },
        image_sizes,
    )
    .map(|(width, _)| width.max(0.0))
    .unwrap_or(0.0)
}

/// Returns the width a row item's aspect ratio transfers from a definite cross
/// size: its height, or the stretched height of the line.
pub(super) fn aspect_width(
    style: Option<&ComputedStyle<'_>>,
    content: &ContentRect,
    metrics: Horizontal,
) -> Option<f32> {
    let aspect = crate::aspect::read(style)?;
    let stretched = content.height.filter(|_| {
        !is_auto(style, PropertyId::MarginTop) && !is_auto(style, PropertyId::MarginBottom)
    });
    let base_height = used_height_in(style, content.height, None).or(stretched);
    let raw = base_height.unwrap_or(0.0);
    let clamped = clamp_height(style, content.height, content.width, raw);
    (base_height.is_some() || clamped > 0.0).then(|| {
        aspect.width_for_height(
            clamped,
            metrics.horizontal_edges(),
            metrics.vertical_edges(),
            border_box(style),
        )
    })
}

/// Returns the natural content height of a replaced item.
#[allow(clippy::too_many_arguments)]
pub(super) fn auto_replaced_height(
    document: &Document,
    child: NodeId,
    style: Option<&ComputedStyle<'_>>,
    content: &ContentRect,
    viewport: ViewportSize,
    metrics: Horizontal,
    image_sizes: &std::collections::HashMap<String, crate::ImageSize>,
) -> f32 {
    if crate::image::is_svg_element(document, child) {
        return crate::svg::inline_svg_size(
            document,
            child,
            style,
            content.width,
            content.height,
            viewport,
            metrics.horizontal_edges(),
        )
        .1
        .max(0.0);
    }
    crate::image::replaced_size(
        document,
        child,
        style,
        crate::image::ReplacedBox {
            base_width: content.width,
            base_height: content.height,
            viewport,
            edges: metrics.horizontal_edges(),
        },
        image_sizes,
    )
    .map(|(_, height)| height.max(0.0))
    .unwrap_or(0.0)
}
