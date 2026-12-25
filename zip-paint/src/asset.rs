//! Painting of decoded image resources: background tiles and replaced content.
//!
//! Layout supplies one [`ImageLayer`] per painted image, with the destination
//! rectangle after `background-size` or `object-fit` and `object-position`. The
//! painter samples the decoded RGBA image into that rectangle, respecting its
//! repeat axes, clip rectangle and rounded corners.

use crate::RgbaImage;
use crate::rect::{self, Rect};
use std::collections::HashMap;
use std::sync::Arc;
use zip_layout::ImageLayer;

/// The decoded images of one paint call, by URL.
pub(crate) struct Assets<'a> {
    /// URLs that layout image indices point at.
    pub(crate) urls: &'a [String],
    /// Decoded pixels of each URL present on the page.
    pub(crate) images: &'a HashMap<String, Arc<RgbaImage>>,
}

impl Assets<'_> {
    /// Returns the decoded image of one layer.
    fn resolve(&self, layer: &ImageLayer) -> Option<&RgbaImage> {
        let url = self.urls.get(layer.resource as usize)?;
        self.images.get(url).map(Arc::as_ref)
    }
}

/// Paints one image layer, clipped by `limit` when the box clips it.
pub(crate) fn paint(
    image: &mut RgbaImage,
    layer: &ImageLayer,
    assets: &Assets<'_>,
    limit: Option<Rect>,
) {
    let Some(source) = assets.resolve(layer) else {
        return;
    };
    if source.width() == 0 || source.height() == 0 {
        return;
    }
    let clip = Rect {
        x: layer.clip[0].round() as i32,
        y: layer.clip[1].round() as i32,
        width: (layer.clip[2] - layer.clip[0]).max(0.0).round() as u32,
        height: (layer.clip[3] - layer.clip[1]).max(0.0).round() as u32,
    };
    let clip = match limit {
        Some(limit) => intersect(clip, limit),
        None => clip,
    };
    if clip.is_empty() {
        return;
    }
    // A zero-sized tile paints nothing; a positive tile smaller than a pixel
    // rounds to nothing, and every device pixel then samples the image, so the
    // visible area takes the whole scaled image, as the gradient tile path does.
    if layer.width <= 0.0 || layer.height <= 0.0 {
        return;
    }
    let width = layer.width.round() as i32;
    let height = layer.height.round() as i32;
    let frame = Rect {
        x: layer.frame[0].round() as i32,
        y: layer.frame[1].round() as i32,
        width: (layer.frame[2] - layer.frame[0]).max(0.0).round() as u32,
        height: (layer.frame[3] - layer.frame[1]).max(0.0).round() as u32,
    };
    if width <= 0 || height <= 0 {
        // Repeating a tile of a fraction of a pixel covers every pixel of the
        // clip; a single such tile has no coverage and paints nothing.
        if layer.repeat_x && layer.repeat_y {
            draw_tile(image, source, layer, clip, clip, frame);
        }
        return;
    }
    let origin_x = layer.x.round() as i32;
    let origin_y = layer.y.round() as i32;
    let start_x = if layer.repeat_x {
        origin_x + (clip.x - origin_x).div_euclid(width) * width
    } else {
        origin_x
    };
    let start_y = if layer.repeat_y {
        origin_y + (clip.y - origin_y).div_euclid(height) * height
    } else {
        origin_y
    };
    let right = clip.x + clip.width as i32;
    let bottom = clip.y + clip.height as i32;
    let mut x = start_x;
    while x < right {
        let mut y = start_y;
        while y < bottom {
            let tile = Rect {
                x,
                y,
                width: width as u32,
                height: height as u32,
            };
            let visible = intersect(tile, clip);
            if !visible.is_empty() {
                draw_tile(image, source, layer, tile, visible, frame);
            }
            if !layer.repeat_y {
                break;
            }
            y += height;
        }
        if !layer.repeat_x {
            break;
        }
        x += width;
    }
}

/// Paints one image over the whole canvas, for a root or body background.
pub(crate) fn paint_canvas(
    image: &mut RgbaImage,
    layer: &ImageLayer,
    canvas: Rect,
    assets: &Assets<'_>,
) {
    let mut layer = *layer;
    layer.clip = [
        canvas.x as f32,
        canvas.y as f32,
        (canvas.x + canvas.width as i32) as f32,
        (canvas.y + canvas.height as i32) as f32,
    ];
    layer.frame = layer.clip;
    layer.radius = 0.0;
    paint(image, &layer, assets, None);
}

/// Intersects two device pixel rectangles.
fn intersect(a: Rect, b: Rect) -> Rect {
    let x0 = a.x.max(b.x);
    let y0 = a.y.max(b.y);
    let x1 = (a.x + a.width as i32).min(b.x + b.width as i32);
    let y1 = (a.y + a.height as i32).min(b.y + b.height as i32);
    Rect {
        x: x0,
        y: y0,
        width: (x1 - x0).max(0) as u32,
        height: (y1 - y0).max(0) as u32,
    }
}

/// Draws one tile of an image into its visible part.
fn draw_tile(
    image: &mut RgbaImage,
    source: &RgbaImage,
    layer: &ImageLayer,
    tile: Rect,
    visible: Rect,
    frame: Rect,
) {
    if visible.is_empty() || tile.width == 0 || tile.height == 0 {
        return;
    }
    let radius = layer.radius;
    let shape = layer.corner_shape;
    let pixelated = layer.image_rendering == zip_layout::ImageRendering::Pixelated;
    let columns = axis_weights(
        visible.x,
        visible.width,
        tile.x,
        tile.width as i32,
        source.width(),
        pixelated,
    );
    let rows = axis_weights(
        visible.y,
        visible.height,
        tile.y,
        tile.height as i32,
        source.height(),
        pixelated,
    );
    for (row_index, row_weights) in rows.iter().enumerate() {
        for (column_index, column_weights) in columns.iter().enumerate() {
            let x = i64::from(visible.x) + column_index as i64;
            let y = i64::from(visible.y) + row_index as i64;
            if radius > 0.0 && !rect::inside_shaped(frame, radius, shape, x, y) {
                continue;
            }
            let (Ok(px), Ok(py)) = (u32::try_from(x), u32::try_from(y)) else {
                continue;
            };
            let color = sample(source, column_weights, row_weights);
            rect::set(image, px, py, color);
        }
    }
}

/// Returns the source index and weight of each visible destination pixel on
/// one axis of a tile.
///
/// The destination pixel centre maps to the source centre and gathers source
/// pixels under a tent. The tent radius is one source pixel when the image
/// grows, which is bilinear sampling, and the shrink ratio when the image
/// shrinks, so every source pixel a small tile skips still adds its weight to
/// the result.
fn axis_weights(
    visible_start: i32,
    visible_length: u32,
    tile_start: i32,
    tile_length: i32,
    source_length: u32,
    nearest: bool,
) -> Vec<Vec<(u32, f32)>> {
    if nearest {
        let mut table = Vec::with_capacity(visible_length as usize);
        for index in 0..visible_length {
            let pixel = i64::from(visible_start) + i64::from(index);
            let center = (pixel as f32 + 0.5 - tile_start as f32) / tile_length.max(1) as f32
                * source_length as f32;
            let sample = (center.floor().max(0.0) as u32).min(source_length.saturating_sub(1));
            table.push(vec![(sample, 1.0)]);
        }
        return table;
    }
    let ratio = source_length as f32 / tile_length.max(1) as f32;
    let radius = ratio.max(1.0);
    let mut table = Vec::with_capacity(visible_length as usize);
    for index in 0..visible_length {
        let pixel = i64::from(visible_start) + i64::from(index);
        let center = (pixel as f32 + 0.5 - tile_start as f32) / tile_length.max(1) as f32
            * source_length as f32;
        let first = ((center - radius - 0.5).floor().max(0.0)) as u32;
        let last = ((center + radius - 0.5).ceil().min(source_length as f32)) as u32;
        let mut weights = Vec::new();
        let mut total = 0.0_f32;
        for sample in first..last {
            let distance = (sample as f32 + 0.5 - center).abs();
            let weight = (1.0 - distance / radius).max(0.0);
            if weight > 0.0 {
                weights.push((sample, weight));
                total += weight;
            }
        }
        if total <= 0.0 {
            let nearest = (center.floor().max(0.0) as u32).min(source_length.saturating_sub(1));
            weights.push((nearest, 1.0));
        } else {
            for (_, weight) in &mut weights {
                *weight /= total;
            }
        }
        table.push(weights);
    }
    table
}

/// Samples an image with premultiplied alpha from one column table and one row
/// table.
fn sample(source: &RgbaImage, columns: &[(u32, f32)], rows: &[(u32, f32)]) -> [u8; 4] {
    let mut channels = [0.0_f32; 4];
    for &(sy, row_weight) in rows {
        for &(sx, column_weight) in columns {
            let Some(pixel) = source.pixel(sx, sy) else {
                continue;
            };
            let weight = row_weight * column_weight;
            let alpha = f32::from(pixel[3]) * weight;
            channels[0] += f32::from(pixel[0]) * alpha;
            channels[1] += f32::from(pixel[1]) * alpha;
            channels[2] += f32::from(pixel[2]) * alpha;
            channels[3] += alpha;
        }
    }
    if channels[3] <= 0.0 {
        return [0, 0, 0, 0];
    }
    let alpha = channels[3];
    [
        (channels[0] / alpha).round().clamp(0.0, 255.0) as u8,
        (channels[1] / alpha).round().clamp(0.0, 255.0) as u8,
        (channels[2] / alpha).round().clamp(0.0, 255.0) as u8,
        alpha.round().clamp(0.0, 255.0) as u8,
    ]
}
