//! The finishing pass of a block box: text, height, clipping and paint fields.

use super::backgrounds;
use super::block::{last_block_margin_bottom, overflow_visible};
use super::inline_content::mark_runs;
use super::relative::relative_offsets;
use crate::*;
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyle, ComputedStyles};

/// Finishes one block box after its children and inline segments are laid out.
///
/// Computes the text pass, the used height, the clip rectangle, the background
/// layers and the paint fields, then returns the border-box height.
#[allow(clippy::too_many_arguments)]
pub(super) fn finish_block(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
    parent: ContentRect,
    border_top: f32,
    x: f32,
    width: f32,
    index: usize,
    run_start: usize,
    style: Option<&ComputedStyle<'_>>,
    metrics: &Horizontal,
    is_image: bool,
    is_svg: bool,
    ratio_height: Option<f32>,
    content: ContentRect,
    general: bool,
    before_only: bool,
    middle_split: bool,
    before_height: f32,
    middle_inline_height: f32,
    children_height: f32,
    floats: float::Floats,
    outside: &float::Floats,
    inside: Containing,
    flow: &mut Flow<'_>,
) -> f32 {
    // The text of the block starts below its block children and keeps clear of
    // the floats of the first band.
    let text_top = content.y + before_height + children_height;
    let (text_x, text_width) = floats.free(text_top, content);
    let clip_x = clips(style);
    let clip_y = clips_y(style);
    let provisional_height = content
        .height
        .map_or(1.0e7, |height| height + metrics.vertical_edges());
    let clip_rect = clip_box(
        style,
        crate::style::ClipBox {
            x,
            y: border_top,
            width,
            height: provisional_height,
            border: [
                metrics.border_top,
                metrics.border_right,
                metrics.border_bottom,
                metrics.border_left,
            ],
            padding: [
                metrics.padding_top,
                metrics.padding_right,
                metrics.padding_bottom,
                metrics.padding_left,
            ],
        },
    );
    let clip = (clip_x || clip_y).then(|| {
        [
            if clip_x { clip_rect[0] } else { -1.0e7 },
            if clip_y { clip_rect[1] } else { -1.0e7 },
            if clip_x { clip_rect[2] } else { 1.0e7 },
            if clip_y { clip_rect[3] } else { 1.0e7 },
        ]
    });
    let text_height = if general {
        // Every anonymous inline segment is already laid out between the blocks.
        0.0
    } else if is_svg || table::is_table(style) {
        // The inline content of a table is wrapped in anonymous cells, which
        // the table pass lays out.
        0.0
    } else if before_only {
        before_height
    } else if middle_split {
        middle_inline_height
    } else if multicol::handles_inline(document, node, styles) {
        // A multi-column container of inline content lays that content out in
        // `multicol`, so this pass does not lay it out a second time.
        0.0
    } else {
        let content = text::InlineContent {
            document,
            styles,
            node,
            x: text_x,
            y: text_top,
            width: text_width,
            fonts: flow.fonts,
            images: Some(flow.image_sizes),
        };
        let text_start = flow.runs.len();
        let height = text::layout_inline_in(content, inside, &floats, outside, clip, flow);
        mark_runs(flow.runs, text_start, index);
        height
    };
    let self_collapsing = content.height.is_none()
        && crate::margin::through_margin(document, node, styles, parent.width).is_some();
    let natural_height = if self_collapsing {
        0.0
    } else {
        contain_intrinsic_size(style)
            .map(|(_, height)| height)
            .unwrap_or(children_height + text_height)
    };
    let automatic_minimum_height = style.is_none_or(|computed| {
        let text = computed.get(PropertyId::MinHeight).trim();
        text.is_empty() || text.eq_ignore_ascii_case("auto")
    });
    let auto_height = match content.height {
        Some(height)
            if ratio_height.is_some() && overflow_visible(style) && automatic_minimum_height =>
        {
            let bottom_margin = last_block_margin_bottom(document, styles, node, content.width);
            height.max((natural_height - bottom_margin).max(0.0))
        }
        // A table height is a minimum for its rows; the caption adds height
        // outside it, so the table box is at least the height the table pass
        // returns and at least the declared height.
        Some(height) if table::is_table(style) => height.max(natural_height),
        Some(height) => height,
        None => natural_height,
    };
    let content_height = clamp_height(style, parent.height, parent.width, auto_height);
    let height = content_height + metrics.vertical_edges();
    let clip_rect = clip_box(
        style,
        crate::style::ClipBox {
            x,
            y: border_top,
            width,
            height,
            border: [
                metrics.border_top,
                metrics.border_right,
                metrics.border_bottom,
                metrics.border_left,
            ],
            padding: [
                metrics.padding_top,
                metrics.padding_right,
                metrics.padding_bottom,
                metrics.padding_left,
            ],
        },
    );
    if clip_x || clip_y {
        let block_clip = [
            if clip_x { clip_rect[0] } else { -1.0e7 },
            if clip_y { clip_rect[1] } else { -1.0e7 },
            if clip_x { clip_rect[2] } else { 1.0e7 },
            if clip_y { clip_rect[3] } else { 1.0e7 },
        ];
        crate::clip_runs(&mut flow.runs[run_start..], block_clip);
    }
    let layers = backgrounds::block_layers(
        document,
        node,
        style,
        is_image,
        flow.image_sizes,
        flow.image_urls,
        backgrounds::Geometry {
            x,
            border_top,
            width,
            height,
            content,
            content_width: metrics.content_width,
            content_height,
        },
    );
    let block_radius = layers.radius;
    let block_shape = layers.shape;
    let background_image = layers.background_image;
    let background_image2 = layers.background_image2;
    let content_image = layers.content_image;
    let mask_layer = layers.mask_layer;
    let mask_luminance = layers.mask_luminance;
    let mut svg_paint: Option<(usize, usize, bool)> = None;
    if is_svg {
        let (shapes, foreign, grouped) = crate::svg::layout_inline_svg(
            document,
            node,
            [content.x, content.y],
            content.width,
            content_height,
            style.map(|style| style.get(zip_style::PropertyId::Color)),
        );
        let viewport = flow.viewport;
        let fonts = flow.fonts;
        let image_sizes = flow.image_sizes;
        let start = flow.svg.len();
        flow.svg.extend(shapes);
        let count = flow.svg.len() - start;
        crate::svg::fill_foreign(
            document,
            styles,
            &mut flow.svg[start..],
            &foreign,
            viewport,
            fonts,
            image_sizes,
            flow.image_urls,
        );
        svg_paint = Some((start, count, grouped));
    }
    if let Some(block) = flow.boxes.get_mut(index) {
        block.height = height;
        block.overflow_clip = Some(clip_rect);
        block.gradient = gradient(style, width, height);
        block.gradient2 = gradient2(style, width, height);
        block.border_radius = block_radius;
        block.corner_shape = block_shape;
        block.clip_path = clip_path(style, width, height);
        block.layer = layer(style, x, border_top, width, height);
        block.layer2 = layer2(style, x, border_top, width, height);
        block.background_image = background_image;
        block.background_image2 = background_image2;
        block.content_image = content_image;
        block.mask_layer = mask_layer;
        block.mask_luminance = mask_luminance;
        set_paint_fields(block, style, width, height);
        if let Some((start, count, grouped)) = svg_paint {
            block.svg_range = (start as u32, count as u32);
            if grouped {
                block.stacking_context = true;
            }
        }
        // A relative box moves after this pass, but its offset path is measured
        // from where the box ends up, so the shift counts here.
        let (dx, dy) = match scheme(style) {
            Scheme::Relative => {
                relative_delta(&relative_offsets(style, parent.width, parent.height))
            }
            _ => (0.0, 0.0),
        };
        block.transform = transform(
            style,
            Place {
                x: x + dx,
                y: border_top + dy,
                width,
                height,
                font: style.map_or(16.0, font_size_px),
                containing: parent.height.map(|h| [parent.x, parent.y, parent.width, h]),
            },
        );
    }
    if clip_x || clip_y {
        let area = [
            if clip_x { clip_rect[0] } else { -1.0e7 },
            if clip_y { clip_rect[1] } else { -1.0e7 },
            if clip_x { clip_rect[2] } else { 1.0e7 },
            if clip_y { clip_rect[3] } else { 1.0e7 },
        ];
        crate::clip::restrict(
            area,
            Some(index),
            &mut flow.boxes[index + 1..],
            &mut flow.runs[run_start..],
        );
    }
    height
}
