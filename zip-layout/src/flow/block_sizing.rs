//! Size resolution of one block box.

use super::block::{horizontal_auto_margins, overflow_visible};
use super::types::{BlockSize, Flow};
use crate::text;
use crate::*;
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyle, ComputedStyles};

/// The sizes and replaced-content facts that the block sizing pass resolves.
pub(super) struct BlockSizing {
    /// Horizontal metrics of the block box.
    pub(super) metrics: Horizontal,
    /// True when the box is a replaced image.
    pub(super) is_image: bool,
    /// True when the box is an inline SVG document.
    pub(super) is_svg: bool,
    /// Height derived from the aspect ratio, when definite.
    pub(super) ratio_height: Option<f32>,
    /// Height of a replaced box, when known.
    pub(super) replaced_height: Option<f32>,
}

/// Resolves the horizontal metrics and replaced sizes of one block box.
#[allow(clippy::too_many_arguments)]
pub(super) fn resolve_block_size(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
    style: Option<&ComputedStyle<'_>>,
    parent: ContentRect,
    size: BlockSize,
    flow: &Flow<'_>,
) -> BlockSizing {
    let BlockSize { width, height } = size;
    let is_image = is_image_element(document, node);
    let is_svg = is_svg_element(document, node);
    let mut metrics = horizontal_in(style, parent.width, 0.0, Some(flow.viewport));
    let floating = float::side(style).is_some();
    if floating {
        metrics.margin_left = float::margin(style, PropertyId::MarginLeft, parent.width);
    }
    let aspect = crate::aspect::read(style);
    let width_auto =
        width.is_none() && matches!(length(style, PropertyId::Width), Some(Length::Auto) | None);
    let width_keyword_used = width_keyword(style).is_some();
    if let Some(imposed) = width {
        metrics.content_width = imposed.max(0.0);
    }
    let vertical = style.is_some_and(|style| {
        let mode = style.get(PropertyId::WritingMode).trim();
        mode.eq_ignore_ascii_case("vertical-rl")
            || mode.eq_ignore_ascii_case("vertical-lr")
            || mode.eq_ignore_ascii_case("sideways-rl")
            || mode.eq_ignore_ascii_case("sideways-lr")
    });
    if !vertical
        && !grid::is_subgrid(style)
        && let Some(keyword) = width_keyword(style)
    {
        let intrinsic = if keyword.eq_ignore_ascii_case("min-content") {
            text::min_content_width(document, styles, node, parent.width, flow.fonts)
        } else {
            let maximum = text::max_content_width(document, styles, node, parent.width, flow.fonts)
                .max(table::anonymous_intrinsic_width(
                    document,
                    styles,
                    node,
                    parent.width,
                    flow.fonts,
                ));
            if keyword.eq_ignore_ascii_case("fit-content") {
                let minimum =
                    text::min_content_width(document, styles, node, parent.width, flow.fonts);
                minimum.max(maximum.min(parent.width.max(0.0)))
            } else {
                maximum
            }
        };
        let edges = metrics.horizontal_edges();
        metrics.content_width = if border_box(style) {
            (intrinsic - edges).max(0.0)
        } else {
            intrinsic.max(0.0)
        };
    }
    if !vertical
        && width.is_none()
        && grid::is_grid(style)
        && grid::is_inline_grid(style)
        && matches!(length(style, PropertyId::Width), Some(Length::Auto) | None)
    {
        let available = parent.width.max(0.0);
        let intrinsic = if let Some(intrinsic) = grid_style::intrinsic_width(style, available)
            .or_else(|| contain_intrinsic_size(style).map(|(width, _)| width))
            .or_else(|| contain_inline_width(style))
        {
            Some(intrinsic)
        } else if style.is_some_and(|style| {
            let template = style
                .get(PropertyId::GridTemplateColumns)
                .to_ascii_lowercase();
            template.contains("auto-fill") || template.contains("auto-fit")
        }) || grid::contains_subgrid(document, styles, node)
        {
            // An auto repeat counts its tracks against a definite size, and a
            // subgrid takes its tracks from its parent. Both keep the block
            // width until the grid pass resolves them.
            None
        } else {
            // Shrink to fit the content: the wider of the minimum width and
            // the available width, capped by the maximum content width.
            let maximum = text::max_content_width(document, styles, node, available, flow.fonts);
            let minimum = text::min_content_width(document, styles, node, available, flow.fonts);
            Some(minimum.max(maximum.min(available)))
        };
        if let Some(intrinsic) = intrinsic {
            let edges = metrics.horizontal_edges();
            metrics.content_width = if border_box(style) {
                (intrinsic - edges).max(0.0)
            } else {
                intrinsic.max(0.0)
            };
        }
    }
    // In a vertical writing mode the block axis runs across, so an automatic
    // width takes the contained intrinsic block size.
    if vertical
        && width.is_none()
        && width_auto
        && let Some((intrinsic, _)) = contain_intrinsic_size(style)
    {
        let edges = metrics.horizontal_edges();
        metrics.content_width = if border_box(style) {
            (intrinsic - edges).max(0.0)
        } else {
            intrinsic.max(0.0)
        };
    }
    // An inline flex container with size containment takes its intrinsic width
    // when it declares none, like any other inline-level box that shrinks to fit.
    if !vertical
        && width.is_none()
        && flex::is_flex(style)
        && style.is_some_and(|style| {
            style
                .get(PropertyId::Display)
                .trim()
                .eq_ignore_ascii_case("inline-flex")
        })
        && width_auto
        && let Some((intrinsic, _)) = contain_intrinsic_size(style)
    {
        let edges = metrics.horizontal_edges();
        metrics.content_width = if border_box(style) {
            (intrinsic - edges).max(0.0)
        } else {
            intrinsic.max(0.0)
        };
    }
    // A table box with an automatic width takes the shrink-to-fit width of
    // its columns, not the width of its containing block.
    if !vertical && width.is_none() && width_auto && table::is_table(style) {
        let intrinsic = table::intrinsic_width(document, styles, node, parent.width, flow.fonts);
        let edges = metrics.horizontal_edges();
        metrics.content_width = if border_box(style) {
            (intrinsic - edges).max(0.0)
        } else {
            intrinsic.max(0.0)
        };
        horizontal_auto_margins(style, parent.width, edges, &mut metrics);
    }
    let edges_x = metrics.horizontal_edges();
    let edges_y = metrics.vertical_edges();
    let specified_height = height
        .map(|outer| (outer - edges_y).max(0.0))
        .or_else(|| used_height_in(style, parent.height, Some(flow.viewport)));
    let derive_from_height = (width_auto || width_keyword_used) && !is_image && !is_svg;
    if let (Some(aspect), Some(declared_height), true) =
        (aspect, specified_height, derive_from_height)
    {
        let declared_height = clamp_height(style, parent.height, parent.width, declared_height);
        let mut derived =
            aspect.width_for_height(declared_height, edges_x, edges_y, border_box(style));
        let automatic_minimum = style.is_none_or(|computed| {
            let text = computed.get(PropertyId::MinWidth).trim();
            text.is_empty() || text.eq_ignore_ascii_case("auto")
        });
        if automatic_minimum && overflow_visible(style) {
            let minimum = text::min_content_width(document, styles, node, parent.width, flow.fonts);
            derived = derived.max(minimum.max(0.0));
        }
        metrics.content_width = derived;
        horizontal_auto_margins(style, parent.width, edges_x, &mut metrics);
    }
    // In a vertical writing mode the block axis runs across, so an automatic
    // width takes the block size of the inline content: the thickness of its
    // columns. An automatic block-axis margin is zero here.
    let placed_by_parent = match document.node(node).and_then(|current| current.parent()) {
        Some(parent) => {
            let computed = styles.get(parent);
            grid::is_grid(computed) || flex::is_flex(computed) || table::is_table(computed)
        }
        None => false,
    };
    if vertical
        && width.is_none()
        && width_auto
        && !is_image
        && !is_svg
        && !placed_by_parent
        && !grid::is_grid(style)
        && !flex::is_flex(style)
        && !table::is_table(style)
        && crate::flow::inline_blocks::children(document, styles, node).is_empty()
    {
        let intrinsic =
            text::vertical_content_width(document, styles, node, parent.width, flow.fonts);
        metrics.content_width = intrinsic.max(0.0);
        metrics.margin_left = if matches!(
            length(style, PropertyId::MarginLeft),
            Some(Length::Auto) | None
        ) {
            0.0
        } else {
            length_px(style, PropertyId::MarginLeft, parent.width).unwrap_or(0.0)
        };
    }
    clamp_width(style, parent.width, &mut metrics);
    let mut ratio_height = None;
    if let Some(aspect) = aspect
        && !is_image
        && !is_svg
        && specified_height.is_none()
    {
        let derived =
            aspect.height_for_width(metrics.content_width, edges_x, edges_y, border_box(style));
        let mut used = clamp_height(style, parent.height, parent.width, derived);
        if used != derived && width_auto {
            metrics.content_width =
                aspect.width_for_height(used, edges_x, edges_y, border_box(style));
            horizontal_auto_margins(style, parent.width, edges_x, &mut metrics);
            clamp_width(style, parent.width, &mut metrics);
            used = clamp_height(
                style,
                parent.height,
                parent.width,
                aspect.height_for_width(metrics.content_width, edges_x, edges_y, border_box(style)),
            );
        }
        ratio_height = Some(used);
    }
    let mut replaced_height = None;
    if is_image {
        let edges = metrics.horizontal_edges();
        let (used_width, used_height) = replaced_size(
            document,
            node,
            style,
            crate::image::ReplacedBox {
                base_width: parent.width,
                base_height: parent.height,
                viewport: flow.viewport,
                edges,
            },
            flow.image_sizes,
        )
        .unwrap_or((metrics.content_width, 0.0));
        metrics.content_width = width.map_or(used_width, |imposed| imposed.max(0.0));
        let left_auto = matches!(length(style, PropertyId::MarginLeft), Some(Length::Auto));
        let right_auto = matches!(length(style, PropertyId::MarginRight), Some(Length::Auto));
        if (left_auto || right_auto) && !floating {
            let left = if left_auto { 0.0 } else { metrics.margin_left };
            let right = if right_auto {
                0.0
            } else {
                length_px(style, PropertyId::MarginRight, parent.width).unwrap_or(0.0)
            };
            let free = (parent.width - metrics.content_width - edges - left - right).max(0.0);
            metrics.margin_left = match (left_auto, right_auto) {
                (true, true) => free / 2.0,
                (true, false) => free,
                _ => metrics.margin_left,
            };
        }
        let before_clamp = metrics.content_width;
        clamp_width(style, parent.width, &mut metrics);
        let mut used_height = if used_width > 0.0 && metrics.content_width != before_clamp {
            used_height * metrics.content_width / used_width
        } else {
            used_height
        };
        let height_auto = matches!(length(style, PropertyId::Height), Some(Length::Auto) | None);
        if height_auto
            && let Some(aspect) = crate::aspect::read(style)
            && !aspect.auto
        {
            let edges_y = metrics.vertical_edges();
            let height =
                aspect.height_for_width(metrics.content_width, edges, edges_y, border_box(style));
            used_height = clamp_height(style, parent.height, parent.width, height);
        }
        replaced_height = Some(used_height);
    }
    if is_svg {
        let edges = metrics.horizontal_edges();
        let (used_width, used_height) = crate::svg::inline_svg_size(
            document,
            node,
            style,
            parent.width,
            parent.height,
            flow.viewport,
            edges,
        );
        metrics.content_width = width.map_or(used_width, |imposed| imposed.max(0.0));
        let left_auto = matches!(length(style, PropertyId::MarginLeft), Some(Length::Auto));
        let right_auto = matches!(length(style, PropertyId::MarginRight), Some(Length::Auto));
        if (left_auto || right_auto) && !floating {
            let left = if left_auto { 0.0 } else { metrics.margin_left };
            let right = if right_auto {
                0.0
            } else {
                length_px(style, PropertyId::MarginRight, parent.width).unwrap_or(0.0)
            };
            let free = (parent.width - metrics.content_width - edges - left - right).max(0.0);
            metrics.margin_left = match (left_auto, right_auto) {
                (true, true) => free / 2.0,
                (true, false) => free,
                _ => metrics.margin_left,
            };
        }
        clamp_width(style, parent.width, &mut metrics);
        let mut used_height = used_height;
        if used_width > 0.0 && metrics.content_width != used_width {
            used_height *= metrics.content_width / used_width;
        }
        replaced_height = Some(used_height);
    }
    BlockSizing {
        metrics,
        is_image,
        is_svg,
        ratio_height,
        replaced_height,
    }
}
