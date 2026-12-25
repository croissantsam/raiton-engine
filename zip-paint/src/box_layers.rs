//! The layers of one block box: its background, its border, its outline and
//! its shadow.

use super::canvas::visible;
use crate::RgbaImage;
use crate::asset;
use crate::rect::{self, Rect};
use crate::{border, clip, filter, gradient, outline, shadow, tile, transform};
use zip_layout::{BlendMode, BlockBox};

/// Paints one block box: its background, its gradient, then its border.
///
/// A transparent background paints nothing, so what is below shows through. The
/// initial value of `background-color` is transparent. The background and the
/// gradient cover the whole border box, which is what `background-clip:
/// border-box` means, and the border frame paints over them.
pub(crate) fn paint_box(
    image: &mut RgbaImage,
    block: &BlockBox,
    assets: &asset::Assets<'_>,
    backdrop_limit: Option<Rect>,
) {
    if block.opacity <= 0.0 {
        return;
    }
    // The box paints with its own border-box geometry; a clip (from an
    // ancestor, or from CSS 2 `clip`) only masks the pixels it rejects after
    // the paint, so a clipped border keeps its thickness and its radius.
    let bounds = Rect::of_box(block);
    let clip_area = block.clip.map(|_| bounds.clip(block.clip));
    if clip_area.is_some_and(Rect::is_empty) {
        return;
    }
    if let Some(matrix) = block.transform {
        match transform::mapped(bounds, &matrix) {
            Some(mapped) => {
                let clipped = mapped.clip(block.clip);
                if clipped.is_empty() {
                    return;
                }
                let mut scaled = *block;
                let factor = matrix.a.abs().min(matrix.d.abs());
                scaled.border_width *= factor;
                scaled.border_radius *= factor;
                scaled.filter = scaled_filter(block.filter, factor);
                scaled.backdrop_filter = scaled_filter(block.backdrop_filter, factor);
                scaled.clip = None;
                paint_layers(
                    image,
                    &scaled,
                    mapped,
                    block.clip.is_some().then_some(clipped),
                    assets,
                    backdrop_limit,
                );
            }
            None => transform::paint(image, block, bounds.clip(block.clip), &matrix),
        }
        return;
    }
    paint_layers(
        image,
        block,
        bounds,
        block.clip.is_some().then(|| bounds.clip(block.clip)),
        assets,
        backdrop_limit,
    );
}

/// Paints the background, the gradient, the border and the outline of a box in
/// the rectangle it occupies, then puts back the pixels its clip rejects.
fn paint_layers(
    image: &mut RgbaImage,
    block: &BlockBox,
    frame: Rect,
    clip_area: Option<Rect>,
    assets: &asset::Assets<'_>,
    backdrop_limit: Option<Rect>,
) {
    let radius = frame.radius(block.border_radius);
    let radii = frame.radii(block.border_radii, block.border_radius);
    // A `clip-path` and a clip rectangle keep the layers of this box inside
    // their shape: the pixels of the region are saved first, and the ones the
    // mask rejects come back after the box paints, including a shadow or an
    // outline that reaches past the border box.
    let path_mask = clip::Polygon::of(block);
    let area_mask = clip_area.map(clip::Polygon::area);
    let mut masks: Vec<clip::Polygon> = Vec::new();
    if let Some(mask) = &path_mask {
        masks.push(mask.clone());
    }
    if let Some(area) = &area_mask {
        masks.push(area.clone());
    }
    let filters = filter::has_ops(&block.filter);
    let backdrop = filter::has_ops(&block.backdrop_filter);
    let masked = block.mask_gradient.is_some() || block.mask_layer.is_some();
    let blended = block.blend_mode != BlendMode::Normal;
    let translucent = block.opacity < 1.0;
    let layered = filters || masked || blended || translucent;
    let saved = if masks.is_empty() && !backdrop && !layered {
        None
    } else {
        let region = clip::region(block, frame);
        Some((region, clip::save(image, region)))
    };
    if let (Some((region, saved)), true) = (&saved, backdrop) {
        filter::apply_backdrop(
            image,
            frame,
            *region,
            saved,
            &block.backdrop_filter,
            backdrop_limit,
            block.opacity,
        );
    }

    // An image mask is painted into its own buffer once, then sampled as an
    // alpha value while the box layer is composited onto the backdrop.
    let mask_canvas = block.mask_layer.as_ref().map(|layer| {
        let mut canvas = RgbaImage::new(image.width(), image.height());
        if let Some(canvas) = canvas.as_mut() {
            asset::paint(canvas, layer, assets, None);
        }
        canvas
    });
    if let Some(shadow) = block.shadow {
        shadow::paint(image, frame, radius, &shadow, block.corner_shape);
    }
    let mut scratch = if layered {
        RgbaImage::new(image.width(), image.height())
    } else {
        None
    };
    let target = scratch.as_mut().unwrap_or(image);
    if !block.background_clip_text {
        paint_background(target, block, frame, radii, assets);
    }
    if let Some(layer) = block.content_image {
        asset::paint(target, &layer, assets, Some(frame));
    }
    if let Some(color) = visible(block.border_color) {
        border::paint_radii(
            target,
            frame,
            block.border_width,
            color,
            block.border_style,
            radii,
            block.corner_shape,
        );
    }
    paint_side_border(target, frame, block.border_left, true);
    paint_side_border(target, frame, block.border_right, false);
    paint_horizontal_border(target, frame, block.border_top, true);
    paint_horizontal_border(target, frame, block.border_bottom, false);
    if let (Some(layer), Some((region, saved))) = (&scratch, &saved) {
        let mask = block
            .mask_gradient
            .as_ref()
            .map(|gradient| (gradient, radius, block.corner_shape, block.mask_luminance));
        let mask_image = mask_canvas
            .as_ref()
            .and_then(Option::as_ref)
            .map(|canvas| (canvas, block.mask_luminance));
        filter::composite_layer(
            image,
            frame,
            *region,
            saved,
            layer,
            &block.filter,
            block.blend_mode,
            block.opacity,
            mask,
            mask_image,
            backdrop,
        );
    }
    if let (Some(area), Some((region, saved))) = (&area_mask, &saved) {
        clip::restore_masks(image, *region, std::slice::from_ref(area), saved);
    }
    if let Some(outline) = block.outline {
        outline::paint_shaped(image, frame, &outline, radii, block.corner_shape);
    }
    if let (Some(path), Some((region, saved))) = (&path_mask, &saved) {
        clip::restore_masks(image, *region, std::slice::from_ref(path), saved);
    }
}

/// Paints a horizontal side border band at the top or bottom edge of a box.
fn paint_horizontal_border(
    image: &mut RgbaImage,
    frame: Rect,
    border: Option<(f32, [u8; 4])>,
    top: bool,
) {
    let Some((width, color)) = border else {
        return;
    };
    if color[3] == 0 {
        return;
    }
    let band = width.max(0.0).round().min(frame.height as f32) as u32;
    if band == 0 {
        return;
    }
    let y = if top {
        frame.y
    } else {
        frame.y + (frame.height - band) as i32
    };
    crate::rect::paint(
        image,
        Rect {
            y,
            height: band,
            ..frame
        },
        color,
    );
}

/// Paints a vertical side border band at the left or right edge of a box.
fn paint_side_border(
    image: &mut RgbaImage,
    frame: Rect,
    border: Option<(f32, [u8; 4])>,
    left: bool,
) {
    let Some((width, color)) = border else {
        return;
    };
    if color[3] == 0 {
        return;
    }
    let band = width.max(0.0).round().min(frame.width as f32) as u32;
    if band == 0 {
        return;
    }
    let x = if left {
        frame.x
    } else {
        frame.x + (frame.width - band) as i32
    };
    crate::rect::paint(
        image,
        Rect {
            x,
            width: band,
            ..frame
        },
        color,
    );
}

/// Returns the clip rectangle of a background layer and the corner radii of
/// that rectangle, reduced by the inset from the border box.
fn layer_shape(frame: Rect, radii: [[f32; 2]; 4], clip: [f32; 4]) -> (Rect, [[f32; 2]; 4]) {
    let rect = Rect {
        x: clip[0].round() as i32,
        y: clip[1].round() as i32,
        width: (clip[2] - clip[0]).max(0.0).round() as u32,
        height: (clip[3] - clip[1]).max(0.0).round() as u32,
    };
    let left = (rect.x - frame.x).max(0) as f32;
    let top = (rect.y - frame.y).max(0) as f32;
    let right = ((frame.x + frame.width as i32) - (rect.x + rect.width as i32)).max(0) as f32;
    let bottom = ((frame.y + frame.height as i32) - (rect.y + rect.height as i32)).max(0) as f32;
    let inner = [
        [(radii[0][0] - left).max(0.0), (radii[0][1] - top).max(0.0)],
        [(radii[1][0] - right).max(0.0), (radii[1][1] - top).max(0.0)],
        [
            (radii[2][0] - right).max(0.0),
            (radii[2][1] - bottom).max(0.0),
        ],
        [
            (radii[3][0] - left).max(0.0),
            (radii[3][1] - bottom).max(0.0),
        ],
    ];
    (rect, inner)
}

/// Paints the background color and the gradient of a box into `frame`.
pub(super) fn paint_background(
    image: &mut RgbaImage,
    block: &BlockBox,
    frame: Rect,
    radii: [[f32; 2]; 4],
    assets: &asset::Assets<'_>,
) {
    if let Some(background) = visible(block.background) {
        match block.layer {
            Some(layer) => {
                let (clip_rect, inner) = layer_shape(frame, radii, layer.clip);
                let area = clip_rect;
                rect::fill_radii(
                    image,
                    clip_rect,
                    area,
                    background,
                    inner,
                    block.corner_shape,
                );
            }
            None => {
                rect::fill_radii(image, frame, frame, background, radii, block.corner_shape);
            }
        }
    }
    let bounds = Rect::of_box(block);
    if let Some(gradient) = block.gradient2 {
        match block.layer2 {
            Some(layer) => {
                let (clip_rect, inner) = layer_shape(frame, radii, layer.clip);
                tile::paint_in_shape(
                    image,
                    &layer,
                    &gradient,
                    clip_rect,
                    inner,
                    block.corner_shape,
                );
            }
            None => {
                gradient::paint_in_radii(image, frame, bounds, &gradient, radii, block.corner_shape)
            }
        }
    }
    if let Some(gradient) = block.gradient {
        // A layer repeats one tile across the area `background-clip` keeps; a
        // box with no layer paints its gradient once over the border box.
        match block.layer {
            Some(layer) => {
                let (clip_rect, inner) = layer_shape(frame, radii, layer.clip);
                tile::paint_in_shape(
                    image,
                    &layer,
                    &gradient,
                    clip_rect,
                    inner,
                    block.corner_shape,
                );
            }
            None => {
                gradient::paint_in_radii(image, frame, bounds, &gradient, radii, block.corner_shape)
            }
        }
    }
    if let Some(layer) = block.background_image2 {
        asset::paint(image, &layer, assets, Some(frame));
    }
    if let Some(layer) = block.background_image {
        asset::paint(image, &layer, assets, Some(frame));
    }
}

/// Paints only the shadow of one box, for a box whose background reached the
/// canvas and therefore does not paint itself.
pub(super) fn paint_shadow(image: &mut RgbaImage, block: &BlockBox) {
    let frame = Rect::of_box(block).clip(block.clip);
    if let Some(shadow) = block.shadow {
        shadow::paint(
            image,
            frame,
            frame.radius(block.border_radius),
            &shadow,
            block.corner_shape,
        );
    }
}

/// Scales the lengths of a filter list by a transform factor so the filter
/// stays in the transformed device space.
fn scaled_filter(ops: [zip_layout::FilterOp; 4], factor: f32) -> [zip_layout::FilterOp; 4] {
    use zip_layout::FilterOp;
    ops.map(|op| match op {
        FilterOp::Blur(sigma) => FilterOp::Blur(sigma * factor),
        FilterOp::DropShadow { x, y, blur, color } => FilterOp::DropShadow {
            x: x * factor,
            y: y * factor,
            blur: blur * factor,
            color,
        },
        other => other,
    })
}
