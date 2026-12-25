//! Width and height resolution of an absolutely positioned box.

use super::anchor;
use super::constraints::{Dimension, clamp_dimension, overflow_visible};
use crate::aspect::AspectRatio;
use crate::length::Offsets;
use crate::*;
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyle, ComputedStyles, PropertyId};

/// The sizes that the width and height pass of an absolutely positioned box
/// resolves.
pub(super) struct Dimensions {
    /// The content width in CSS pixels.
    pub(super) content_width: f32,
    /// The declared content height, when definite.
    pub(super) declared_height: Option<f32>,
    /// True when the height was derived from the aspect ratio.
    pub(super) aspect_height_derived: bool,
}

/// Resolves the content width and declared height of an absolutely positioned
/// box.
#[allow(clippy::too_many_arguments)]
pub(super) fn resolve_dimensions(
    document: &Document,
    node: NodeId,
    parent_node: NodeId,
    parent: ContentRect,
    styles: &ComputedStyles<'_>,
    style: Option<&ComputedStyle<'_>>,
    flow: &Flow<'_>,
    containing: Containing,
    base: f32,
    viewport: Option<zip_base::ViewportSize>,
    is_image: bool,
    is_svg: bool,
    aspect: Option<AspectRatio>,
    edges_x: f32,
    edges_y: f32,
    offsets: Offsets,
    margin_left: f32,
    margin_right: f32,
    margin_top: f32,
    margin_bottom: f32,
) -> Dimensions {
    // `width: auto` fills the containing block between a `left` and a `right`;
    // otherwise it shrinks to fit its content, as CSS says for a positioned
    // box with an automatic width.
    let anchor_size = |property: PropertyId| {
        if !anchor::size_uses_anchor(style, property) {
            return None;
        }
        let rect = anchor::anchor_for_property(
            document,
            styles,
            flow,
            node,
            parent_node,
            parent,
            containing,
            property,
        );
        anchor::size(style, property, rect, base)
    };
    let declared_width = match anchor_size(PropertyId::Width) {
        Some(value) => Some(if border_box(style) {
            (value - edges_x).max(0.0)
        } else {
            value.max(0.0)
        }),
        None => match length(style, PropertyId::Width) {
            Some(Length::Auto) | None => None,
            Some(declared) => declared.resolve_in(base, viewport).map(|value| {
                let value = value.max(0.0);
                if border_box(style) {
                    (value - edges_x).max(0.0)
                } else {
                    value
                }
            }),
        },
    };
    let width_text = style.map_or("", |computed| computed.get(PropertyId::Width));
    let width_text = width_text.trim();
    let width_keyword = width_text.eq_ignore_ascii_case("min-content")
        || width_text.eq_ignore_ascii_case("max-content")
        || width_text.eq_ignore_ascii_case("fit-content");
    let mut content_width = match declared_width {
        Some(declared) => declared,
        None => {
            let available = (containing.width
                - edges_x
                - margin_left
                - margin_right
                - offsets.left.unwrap_or(0.0)
                - offsets.right.unwrap_or(0.0))
            .max(0.0);
            let intrinsic = |available: f32| {
                if crate::table::is_table(style) {
                    crate::table::intrinsic_width(document, styles, node, available, flow.fonts)
                } else {
                    let maximum = text::max_content_width(
                        document, styles, node, available, flow.fonts,
                    )
                    .max(crate::table::anonymous_intrinsic_width(
                        document, styles, node, available, flow.fonts,
                    ));
                    if width_keyword && width_text.eq_ignore_ascii_case("min-content") {
                        text::min_content_width(document, styles, node, available, flow.fonts)
                    } else if width_keyword && width_text.eq_ignore_ascii_case("fit-content") {
                        let minimum =
                            text::min_content_width(document, styles, node, available, flow.fonts);
                        minimum.max(maximum.min(available))
                    } else {
                        maximum
                    }
                }
            };
            // An automatic-width table, and any content keyword, shrinks to
            // fit its content even between two definite insets.
            if width_keyword || crate::table::is_table(style) {
                intrinsic(available).min(available)
            } else {
                match (offsets.left, offsets.right) {
                    (Some(left), Some(right)) => {
                        (containing.width - left - right - edges_x - margin_left - margin_right)
                            .max(0.0)
                    }
                    _ => {
                        let preferred =
                            text::max_content_width(document, styles, node, available, flow.fonts)
                                .max(crate::table::anonymous_intrinsic_width(
                                    document, styles, node, available, flow.fonts,
                                ));
                        let minimum =
                            text::min_content_width(document, styles, node, available, flow.fonts);
                        minimum.max(available).min(preferred)
                    }
                }
            }
        }
    };
    if crate::table::is_table(style) {
        content_width = content_width.max(crate::table::min_intrinsic_width(
            document, styles, node, base, flow.fonts,
        ));
    }
    let border = border_box(style);
    let clamp_width = |value: f32| {
        clamp_dimension(
            style,
            Dimension {
                value,
                minimum: PropertyId::MinWidth,
                maximum: PropertyId::MaxWidth,
                base: Some(base),
                edges: edges_x,
                viewport,
                border_box: border,
                content: None,
            },
        )
    };
    let clamp_height = |value: f32| {
        clamp_dimension(
            style,
            Dimension {
                value,
                minimum: PropertyId::MinHeight,
                maximum: PropertyId::MaxHeight,
                base: containing.height,
                edges: edges_y,
                viewport,
                border_box: border,
                content: None,
            },
        )
    };
    let anchor_height = anchor_size(PropertyId::Height);
    let user_height_declared =
        anchor_height.is_some() || used_height_in(style, containing.height, viewport).is_some();
    let mut declared_height = anchor_height.map(|value| {
        if border_box(style) {
            (value - edges_y).max(0.0)
        } else {
            value.max(0.0)
        }
    });
    if declared_height.is_none() {
        declared_height = used_height_in(style, containing.height, viewport);
    }
    let mut aspect_height_derived = false;
    if let Some(aspect) = aspect
        && !is_image
        && !is_svg
    {
        let height_auto = !user_height_declared;
        let width_auto = declared_width.is_none();
        let width_inset = offsets.left.is_some() && offsets.right.is_some();
        let height_inset = matches!(
            (offsets.top, offsets.bottom, containing.height),
            (Some(_), Some(_), Some(_))
        );
        let automatic_width = style.is_none_or(|computed| {
            let text = computed.get(PropertyId::MinWidth).trim();
            text.is_empty() || text.eq_ignore_ascii_case("auto")
        });
        if !width_auto && height_auto {
            content_width = clamp_width(content_width);
            let height =
                clamp_height(aspect.height_for_width(content_width, edges_x, edges_y, border));
            declared_height = Some(height);
            aspect_height_derived = true;
        } else if width_auto && !height_auto {
            let height = clamp_height(declared_height.unwrap_or(0.0));
            let mut width = aspect.width_for_height(height, edges_x, edges_y, border);
            if automatic_width && overflow_visible(style) {
                let minimum = text::min_content_width(document, styles, node, base, flow.fonts);
                width = width.max(minimum.max(0.0));
            }
            content_width = clamp_width(width);
            declared_height = Some(height);
        } else if width_auto && height_auto {
            if width_inset {
                content_width = clamp_width(content_width);
                let height =
                    clamp_height(aspect.height_for_width(content_width, edges_x, edges_y, border));
                content_width =
                    clamp_width(aspect.width_for_height(height, edges_x, edges_y, border));
                declared_height = Some(clamp_height(aspect.height_for_width(
                    content_width,
                    edges_x,
                    edges_y,
                    border,
                )));
                aspect_height_derived = true;
            } else if height_inset {
                let height = clamp_height(
                    (containing.height.unwrap_or(0.0)
                        - offsets.top.unwrap_or(0.0)
                        - offsets.bottom.unwrap_or(0.0)
                        - edges_y
                        - margin_top
                        - margin_bottom)
                        .max(0.0),
                );
                content_width =
                    clamp_width(aspect.width_for_height(height, edges_x, edges_y, border));
                declared_height = Some(clamp_height(aspect.height_for_width(
                    content_width,
                    edges_x,
                    edges_y,
                    border,
                )));
                aspect_height_derived = true;
            } else {
                content_width = clamp_width(content_width);
                let height =
                    clamp_height(aspect.height_for_width(content_width, edges_x, edges_y, border));
                content_width =
                    clamp_width(aspect.width_for_height(height, edges_x, edges_y, border));
                declared_height = Some(clamp_height(aspect.height_for_width(
                    content_width,
                    edges_x,
                    edges_y,
                    border,
                )));
                aspect_height_derived = true;
            }
        }
    }
    if is_image {
        if let Some((used_width, used_height)) = replaced_size(
            document,
            node,
            style,
            crate::image::ReplacedBox {
                base_width: containing.width,
                base_height: containing.height,
                viewport: flow.viewport,
                edges: edges_x,
            },
            flow.image_sizes,
        ) {
            // A replaced box fills the space between the insets only when both
            // insets are set; with one inset it keeps its natural width.
            let fills_width =
                declared_width.is_none() && offsets.left.is_some() && offsets.right.is_some();
            if !fills_width {
                content_width = used_width;
            }
            let height_keyword = style.is_some_and(|computed| {
                let text = computed.get(PropertyId::Height).trim();
                text.eq_ignore_ascii_case("min-content")
                    || text.eq_ignore_ascii_case("max-content")
                    || text.eq_ignore_ascii_case("fit-content")
            });
            let fills_height = !height_keyword
                && matches!(length(style, PropertyId::Height), Some(Length::Auto) | None)
                && offsets.top.is_some()
                && offsets.bottom.is_some();
            if !fills_height {
                declared_height = Some(used_height);
            }
        }
    }
    if is_svg {
        let (used_width, used_height) = crate::svg::inline_svg_size(
            document,
            node,
            style,
            containing.width,
            containing.height,
            flow.viewport,
            edges_x,
        );
        let fills_width =
            declared_width.is_none() && offsets.left.is_some() && offsets.right.is_some();
        if fills_width {
            if !user_height_declared {
                declared_height = Some(
                    crate::svg::inline_svg_ratio(document, node)
                        .map_or(used_height, |ratio| content_width / ratio),
                );
            }
        } else {
            content_width = used_width;
            declared_height = Some(used_height);
        }
    }
    content_width = clamp_width(content_width);
    if let Some(height) = declared_height {
        declared_height = Some(clamp_height(height));
    }
    Dimensions {
        content_width,
        declared_height,
        aspect_height_derived,
    }
}
