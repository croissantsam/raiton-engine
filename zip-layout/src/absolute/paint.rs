//! Painting fields and final placement of an absolutely positioned box.

use crate::*;
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyle, ComputedStyles};

/// Writes the paint fields of an absolutely positioned box and shifts its subtree.
#[allow(clippy::too_many_arguments)]
pub(super) fn finish(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    style: Option<&ComputedStyle<'_>>,
    flow: &mut Flow<'_>,
    index: usize,
    run_start: usize,
    x: f32,
    y: f32,
    box_width: f32,
    height: f32,
    content_width: f32,
    left_width: f32,
    top_width: f32,
    padding_left: f32,
    padding_top: f32,
    edges_y: f32,
    containing: Containing,
    hidden: bool,
    border_left: Option<(f32, [u8; 4])>,
    border_right: Option<(f32, [u8; 4])>,
    border_top: Option<(f32, [u8; 4])>,
    border_bottom: Option<(f32, [u8; 4])>,
    is_image: bool,
    is_svg: bool,
) {
    let provisional = flow
        .boxes
        .get(index)
        .map_or((x, y), |block| (block.x, block.y));
    let block_radius = radius(style, box_width, height);
    let block_shape = corner_shape(style);
    let frame = [x, y, x + box_width, y + height];
    let background_image = background_layer(
        style,
        crate::image::BackgroundLayer {
            image: PropertyId::BackgroundImage,
            repeat: PropertyId::BackgroundRepeat,
            position: PropertyId::BackgroundPosition,
            size: PropertyId::BackgroundSize,
            clip: PropertyId::BackgroundClip,
            origin: PropertyId::BackgroundOrigin,
            attachment: Some(PropertyId::BackgroundAttachment),
            x,
            y,
            width: box_width,
            height,
            frame,
            radius: block_radius,
            corner_shape: block_shape,
        },
        flow.image_sizes,
        flow.image_urls,
    );
    let background_image2 = background_layer(
        style,
        crate::image::BackgroundLayer {
            image: PropertyId::BackgroundImage2,
            repeat: PropertyId::BackgroundRepeat2,
            position: PropertyId::BackgroundPosition2,
            size: PropertyId::BackgroundSize2,
            clip: PropertyId::BackgroundClip2,
            origin: PropertyId::BackgroundOrigin2,
            attachment: Some(PropertyId::BackgroundAttachment2),
            x,
            y,
            width: box_width,
            height,
            frame,
            radius: block_radius,
            corner_shape: block_shape,
        },
        flow.image_sizes,
        flow.image_urls,
    );
    let mask_layer = background_layer(
        style,
        crate::image::BackgroundLayer {
            image: PropertyId::MaskImage,
            repeat: PropertyId::MaskRepeat,
            position: PropertyId::MaskPosition,
            size: PropertyId::MaskSize,
            clip: PropertyId::MaskClip,
            origin: PropertyId::MaskOrigin,
            attachment: None,
            x,
            y,
            width: box_width,
            height,
            frame,
            radius: block_radius,
            corner_shape: block_shape,
        },
        flow.image_sizes,
        flow.image_urls,
    );
    let mask_luminance = crate::style::mask_luminance(style);
    let content_height = (height - edges_y).max(0.0);
    let mut svg_paint: Option<(usize, usize, bool)> = None;
    if is_svg {
        let (shapes, foreign, grouped) = crate::svg::layout_inline_svg(
            document,
            node,
            [x + left_width + padding_left, y + top_width + padding_top],
            content_width,
            content_height,
            style.map(|style| style.get(PropertyId::Color)),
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
    let content_image = if is_image {
        image_source(document, node).and_then(|url| {
            let intrinsic = flow.image_sizes.get(&url)?;
            content_layer(
                style,
                crate::image::ContentImage {
                    content: [
                        x + left_width + padding_left,
                        y + top_width + padding_top,
                        content_width,
                        content_height,
                    ],
                    intrinsic: (intrinsic.width, intrinsic.height),
                    url,
                    frame,
                    radius: block_radius,
                    corner_shape: block_shape,
                },
                flow.image_urls,
            )
        })
    } else {
        None
    };
    if let Some(block) = flow.boxes.get_mut(index) {
        block.x = x;
        block.y = y;
        block.width = box_width;
        block.height = height;
        block.gradient = gradient(style, box_width, height);
        block.gradient2 = gradient2(style, box_width, height);
        block.border_left = border_left;
        block.border_right = border_right;
        block.border_top = border_top;
        block.border_bottom = border_bottom;
        block.border_radius = radius(style, box_width, height);
        block.corner_shape = corner_shape(style);
        block.clip_path = clip_path(style, box_width, height);
        block.layer = layer(style, x, y, box_width, height);
        block.layer2 = layer2(style, x, y, box_width, height);
        block.border_radius = block_radius;
        block.corner_shape = block_shape;
        block.background_image = background_image;
        block.background_image2 = background_image2;
        block.content_image = content_image;
        block.mask_layer = mask_layer;
        block.mask_luminance = mask_luminance;
        set_paint_fields(block, style, box_width, height);
        if let Some((start, count, grouped)) = svg_paint {
            block.svg_range = (start as u32, count as u32);
            if grouped {
                block.stacking_context = true;
            }
        }
        if hidden {
            block.opacity = 0.0;
        }
        block.transform = transform(
            style,
            Place {
                x,
                y,
                width: box_width,
                height,
                font: style.map_or(16.0, font_size_px),
                containing: containing
                    .height
                    .map(|h| [containing.x, containing.y, containing.width, h]),
            },
        );
    }
    if let Some(area) = crate::clip::css_clip(style, x, y, box_width, height) {
        for block in &mut flow.boxes[index..] {
            block.clip = Some(crate::clip::meet(block.clip, area));
        }
        for run in &mut flow.runs[run_start..] {
            run.clip = Some(crate::clip::meet(run.clip, area));
        }
    }
    shift(
        &mut flow.boxes[index + 1..],
        x - provisional.0,
        y - provisional.1,
    );
    shift_runs(
        &mut flow.runs[run_start..],
        x - provisional.0,
        y - provisional.1,
    );
}
