//! Content-based automatic minimum sizes of flex items.

use super::is_auto;
use super::replaced;
use crate::flex_style::{Align, align_self, right_margin};
use crate::*;
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyle, ComputedStyles};

/// Returns the content height a column item uses as its automatic minimum.
#[allow(clippy::too_many_arguments)]
pub(super) fn column_minimum_content(
    document: &Document,
    styles: &ComputedStyles<'_>,
    child: NodeId,
    style: Option<&ComputedStyle<'_>>,
    declared_width: Option<Length>,
    content: &ContentRect,
    viewport: ViewportSize,
    metrics: Horizontal,
    align: Align,
    image_sizes: &std::collections::HashMap<String, crate::ImageSize>,
    replaced: bool,
) -> f32 {
    let content_min = if replaced {
        let natural = crate::image::image_source(document, child)
            .and_then(|url| image_sizes.get(&url))
            .map(|size| (size.width as f32, size.height as f32));
        let ratio = crate::aspect::read(style)
            .map(|aspect| aspect.ratio)
            .or_else(|| {
                natural.and_then(|(width, height)| {
                    (width > 0.0 && height > 0.0).then_some(width / height)
                })
            });
        let edges_h = metrics.horizontal_edges();
        let left = metrics.margin_left;
        let right = right_margin(style, content.width);
        let natural_width = replaced::auto_replaced_width(
            document,
            child,
            style,
            content,
            viewport,
            metrics,
            declared_width,
            image_sizes,
        );
        let mut used_width = match declared_width {
            Some(Length::Px(_)) | Some(Length::Percent(_)) => metrics.content_width.max(0.0),
            _ => {
                if align_self(style, align) == Align::Stretch
                    && !is_auto(style, PropertyId::MarginLeft)
                    && !is_auto(style, PropertyId::MarginRight)
                {
                    (content.width - edges_h - left - right).max(0.0)
                } else {
                    natural_width
                }
            }
        };
        let content_limit = |limit: f32| {
            if border_box(style) {
                (limit - edges_h).max(0.0)
            } else {
                limit.max(0.0)
            }
        };
        if let Some(limit) = crate::length_px(style, PropertyId::MinWidth, content.width)
            && limit.is_finite()
        {
            used_width = used_width.max(content_limit(limit));
        }
        if let Some(limit) = crate::length_px(style, PropertyId::MaxWidth, content.width)
            && limit.is_finite()
        {
            used_width = used_width.min(content_limit(limit));
        }
        let transferred = ratio.map_or(
            0.0,
            |ratio| {
                if ratio > 0.0 { used_width / ratio } else { 0.0 }
            },
        );
        if transferred > 0.0 {
            transferred
        } else {
            replaced::auto_replaced_height(
                document,
                child,
                style,
                content,
                viewport,
                metrics,
                image_sizes,
            )
        }
    } else {
        super::super::intrinsic::content_height(document, styles, child, content.width)
    };
    let edges_y = metrics.vertical_edges();
    let specified = match length(style, PropertyId::Height) {
        Some(Length::Px(value)) if value.is_finite() => value.max(0.0),
        Some(Length::Percent(fraction)) => content
            .height
            .map_or(f32::INFINITY, |height| (height * fraction).max(0.0)),
        Some(Length::Calc { px, percent }) => match content.height {
            Some(height) => (px + height * percent).max(0.0),
            None if percent == 0.0 => px.max(0.0),
            None => f32::INFINITY,
        },
        _ => f32::INFINITY,
    };
    let specified = if border_box(style) {
        (specified - edges_y).max(0.0)
    } else {
        specified
    };
    // `max-height` caps the automatic minimum size too.
    let maximum = length_px(style, PropertyId::MaxHeight, content.height.unwrap_or(0.0))
        .filter(|value| value.is_finite())
        .map_or(f32::INFINITY, |value| {
            if border_box(style) {
                (value - edges_y).max(0.0)
            } else {
                value.max(0.0)
            }
        });
    // The main size used by the line is the border box, so the
    // borders and padding come on top of the content minimum.
    content_min.min(specified).min(maximum) + edges_y
}

/// Returns the content width a row item uses as its automatic minimum.
#[allow(clippy::too_many_arguments)]
pub(super) fn row_minimum_content(
    document: &Document,
    styles: &ComputedStyles<'_>,
    child: NodeId,
    style: Option<&ComputedStyle<'_>>,
    declared_width: Option<Length>,
    content: &ContentRect,
    viewport: ViewportSize,
    metrics: Horizontal,
    fonts: &FontSet,
    image_sizes: &std::collections::HashMap<String, crate::ImageSize>,
    replaced: bool,
) -> f32 {
    let specified = match declared_width {
        Some(Length::Auto) | None => f32::INFINITY,
        Some(_) => metrics.content_width.max(0.0),
    };
    if replaced {
        // A replaced element has no text content size suggestion; its
        // natural aspect ratio gives the content size. A declared
        // width gives the smaller specified size suggestion.
        let mut content_min = replaced::auto_replaced_width(
            document,
            child,
            style,
            content,
            viewport,
            metrics,
            declared_width,
            image_sizes,
        );
        // A definite cross-axis size, from `height`, `min-height`,
        // `max-height` or a stretched line, transfers through the
        // natural aspect ratio to a main-axis content size suggestion.
        let natural = crate::image::image_source(document, child)
            .and_then(|url| image_sizes.get(&url))
            .map(|size| (size.width as f32, size.height as f32));
        let ratio = crate::aspect::read(style)
            .map(|aspect| aspect.ratio)
            .or_else(|| {
                natural.and_then(|(width, height)| {
                    (width > 0.0 && height > 0.0).then_some(width / height)
                })
            });
        let mut transferred = 0.0f32;
        let base = content.height.unwrap_or(0.0);
        let declared_height = length(style, PropertyId::Height);
        let min_height =
            crate::length_px(style, PropertyId::MinHeight, base).filter(|value| value.is_finite());
        let stretched_height = content.height.filter(|_| {
            !is_auto(style, PropertyId::MarginTop) && !is_auto(style, PropertyId::MarginBottom)
        });
        if let Some(ratio) = ratio {
            let mut height = match declared_height {
                Some(Length::Px(value)) if value.is_finite() => value.max(0.0),
                Some(Length::Percent(fraction)) => (base * fraction).max(0.0),
                _ => {
                    if let Some(stretched) = stretched_height {
                        stretched
                    } else if let Some(minimum) = min_height {
                        // A definite `min-height` is the cross size that
                        // transfers to the main axis.
                        minimum.max(0.0)
                    } else {
                        let natural_height = replaced::auto_replaced_height(
                            document,
                            child,
                            style,
                            content,
                            viewport,
                            metrics,
                            image_sizes,
                        );
                        if natural_height > 0.0 {
                            natural_height
                        } else if let Some((width, _)) = natural {
                            if ratio > 0.0 { width / ratio } else { 0.0 }
                        } else {
                            0.0
                        }
                    }
                }
            };
            for (property, is_min) in [
                (PropertyId::MinHeight, true),
                (PropertyId::MaxHeight, false),
            ] {
                if let Some(limit) = crate::length_px(style, property, base)
                    && limit.is_finite()
                {
                    if is_min {
                        height = height.max(limit.max(0.0));
                    } else {
                        height = height.min(limit.max(0.0));
                    }
                }
            }
            if height > 0.0 {
                transferred = crate::aspect::AspectRatio { ratio, auto: false }.width_for_height(
                    height,
                    metrics.horizontal_edges(),
                    metrics.vertical_edges(),
                    border_box(style),
                );
            }
        }
        if transferred > 0.0 {
            content_min = transferred;
        }
        let mut minimum = content_min.min(specified);
        if let Some(limit) = crate::length_px(style, PropertyId::MaxWidth, content.width)
            && limit.is_finite()
        {
            minimum = minimum.min(limit.max(0.0));
        }
        if crate::image::is_svg_element(document, child)
            && matches!(declared_width, Some(Length::Auto) | None)
        {
            let has_size = document
                .node(child)
                .and_then(|node| node.data().as_element())
                .is_some_and(|element| {
                    element.attributes().iter().any(|attribute| {
                        attribute.name().eq_ignore_ascii_case("width")
                            || attribute.name().eq_ignore_ascii_case("height")
                    })
                });
            if !has_size {
                minimum = 0.0;
            }
        }
        minimum
    } else {
        let mut content_min =
            super::super::intrinsic::min_width(document, styles, child, content.width, fonts);
        if let Some(width) = replaced::aspect_width(style, content, metrics) {
            content_min = content_min.max(width);
        }
        content_min.min(specified)
    }
}
