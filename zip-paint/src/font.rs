//! Rasterizing the outlines of real font glyphs.
//!
//! `zip-layout` flattens a glyph outline into contours of line segments in
//! pixels, relative to the pen position on the baseline. This module fills
//! those contours with the nonzero winding rule, sampling four sub-scanlines
//! per row, and blends the coverage onto the canvas.
//!
//! Each glyph mask is cached by face, character and size in one paint call, so
//! a page that repeats a word rasterizes its glyphs once.

use crate::RgbaImage;
use std::collections::HashMap;
use zip_layout::{FontSet, Glyph};

/// Number of sub-scanlines sampled per pixel row.
const SUBSAMPLES: usize = 16;

/// One rasterized glyph mask, in pixels relative to the pen position.
struct Mask {
    /// Left edge of the mask relative to the pen, in pixels.
    left: i32,
    /// Top edge of the mask relative to the baseline, in pixels.
    top: i32,
    /// Width of the mask, in pixels.
    width: u32,
    /// Height of the mask, in pixels.
    height: u32,
    /// Coverage of each pixel, `0` to `255`.
    coverage: Vec<u8>,
}

/// A cache of glyph masks for one paint call.
#[derive(Default)]
pub(crate) struct GlyphCache {
    masks: HashMap<(u16, u32, u32), Option<Mask>>,
}

/// One glyph to paint: its face, position, size and color.
pub(crate) struct GlyphPlacement {
    /// The glyph to paint.
    pub(crate) glyph: Glyph,
    /// The pen position, in viewport pixels.
    pub(crate) x: f32,
    /// The baseline, in viewport pixels.
    pub(crate) baseline: f32,
    /// The font size, the height of the em box.
    pub(crate) size: f32,
    /// The straight-alpha paint color.
    pub(crate) color: [u8; 4],
    /// The clip rectangle of the run, if any.
    pub(crate) clip: Option<[f32; 4]>,
}

/// Paints one glyph of a real font onto the canvas.
///
/// A transparent color or a glyph with no outline paints nothing.
pub(crate) fn paint(
    image: &mut RgbaImage,
    fonts: &FontSet,
    placement: GlyphPlacement,
    cache: &mut GlyphCache,
) {
    let GlyphPlacement {
        glyph,
        x,
        baseline,
        size,
        color,
        clip,
    } = placement;
    if color[3] == 0 || !x.is_finite() || !baseline.is_finite() || !size.is_finite() {
        return;
    }
    let key = (glyph.font, glyph.character as u32, size.to_bits());
    let mask = cache.masks.entry(key).or_insert_with(|| {
        rasterize(fonts, glyph.font, glyph.character, size).map(|contours| coverage(&contours))
    });
    let Some(mask) = mask.as_ref() else {
        return;
    };
    let origin_x = x.round() as i32 + mask.left;
    let origin_y = baseline.round() as i32 + mask.top;
    for row in 0..mask.height {
        for column in 0..mask.width {
            let Some(&value) = mask.coverage.get((row * mask.width + column) as usize) else {
                continue;
            };
            if value == 0 {
                continue;
            }
            let px = origin_x + column as i32;
            let py = origin_y + row as i32;
            let (Ok(ux), Ok(uy)) = (u32::try_from(px), u32::try_from(py)) else {
                continue;
            };
            if ux >= image.width() || uy >= image.height() {
                continue;
            }
            if let Some(clip) = clip {
                let cx = px as f32 + 0.5;
                let cy = py as f32 + 0.5;
                if cx < clip[0] || cx > clip[2] || cy < clip[1] || cy > clip[3] {
                    continue;
                }
            }
            let alpha = f32::from(value) / 255.0 * f32::from(color[3]) / 255.0;
            blend(image, ux, uy, color, alpha);
        }
    }
}

/// Blends a straight-alpha source color over one pixel.
fn blend(image: &mut RgbaImage, x: u32, y: u32, color: [u8; 4], alpha: f32) {
    let offset = ((y * image.width() + x) * 4) as usize;
    let Some(pixel) = image.pixels().get(offset..offset + 4) else {
        return;
    };
    let source_a = alpha.clamp(0.0, 1.0);
    let destination_a = f32::from(pixel[3]) / 255.0;
    let out_a = source_a + destination_a * (1.0 - source_a);
    if out_a <= 0.0 {
        return;
    }
    let mut out = [0_u8; 4];
    for channel in 0..3 {
        let source = f32::from(color[channel]);
        let destination = f32::from(pixel[channel]);
        let value = (source * source_a + destination * destination_a * (1.0 - source_a)) / out_a;
        out[channel] = value.round().clamp(0.0, 255.0) as u8;
    }
    out[3] = (out_a * 255.0).round().clamp(0.0, 255.0) as u8;
    image.set_pixel(x, y, out);
}

/// Returns the outline contours of one glyph in pixels.
fn rasterize(fonts: &FontSet, font: u16, character: char, size: f32) -> Option<Vec<Vec<[f32; 2]>>> {
    fonts.outline(font, character, size)
}

/// Rasterizes the contours into a coverage mask.
fn coverage(contours: &[Vec<[f32; 2]>]) -> Mask {
    let mut min_x = f32::INFINITY;
    let mut min_y = f32::INFINITY;
    let mut max_x = f32::NEG_INFINITY;
    let mut max_y = f32::NEG_INFINITY;
    for point in contours.iter().flatten() {
        min_x = min_x.min(point[0]);
        min_y = min_y.min(point[1]);
        max_x = max_x.max(point[0]);
        max_y = max_y.max(point[1]);
    }
    if !min_x.is_finite() || !min_y.is_finite() || !max_x.is_finite() || !max_y.is_finite() {
        return Mask {
            left: 0,
            top: 0,
            width: 0,
            height: 0,
            coverage: Vec::new(),
        };
    }
    let left = min_x.floor() as i32;
    let top = min_y.floor() as i32;
    let right = max_x.ceil() as i32;
    let bottom = max_y.ceil() as i32;
    let width = (right - left).max(0) as u32;
    let height = (bottom - top).max(0) as u32;
    let mut accumulator = vec![0.0_f32; (width * height) as usize];
    let mut crossings: Vec<(f32, i32)> = Vec::new();
    for row in 0..height {
        for sample in 0..SUBSAMPLES {
            let y = (top as f32) + row as f32 + (sample as f32 + 0.5) / SUBSAMPLES as f32;
            crossings.clear();
            for contour in contours {
                for index in 0..contour.len() {
                    let a = contour[index];
                    let b = contour[(index + 1) % contour.len()];
                    let (y0, y1) = (a[1], b[1]);
                    if (y0 <= y && y1 > y) || (y1 <= y && y0 > y) {
                        let t = (y - y0) / (y1 - y0);
                        let x = a[0] + t * (b[0] - a[0]);
                        let direction = if y1 > y0 { 1 } else { -1 };
                        crossings.push((x, direction));
                    }
                }
            }
            if crossings.is_empty() {
                continue;
            }
            crossings.sort_by(|a, b| a.0.total_cmp(&b.0));
            let mut winding = 0;
            let mut span_start = 0.0_f32;
            for &(x, direction) in &crossings {
                let before = winding;
                winding += direction;
                if before == 0 && winding != 0 {
                    span_start = x;
                } else if before != 0 && winding == 0 {
                    add_span(
                        &mut accumulator,
                        width,
                        row,
                        span_start - left as f32,
                        x - left as f32,
                        1.0 / SUBSAMPLES as f32,
                    );
                }
            }
        }
    }
    let coverage = accumulator
        .into_iter()
        .map(|value| (value.clamp(0.0, 1.0) * 255.0).round() as u8)
        .collect();
    Mask {
        left,
        top,
        width,
        height,
        coverage,
    }
}

/// Adds horizontal coverage of one span to one row of the accumulator.
fn add_span(accumulator: &mut [f32], width: u32, row: u32, start: f32, end: f32, weight: f32) {
    if end <= start || width == 0 {
        return;
    }
    let row_start = (row * width) as usize;
    let first = start.floor().max(0.0) as u32;
    let last = end.ceil().min(width as f32).max(0.0) as u32;
    for column in first..last {
        let left = (column as f32).max(start);
        let right = ((column + 1) as f32).min(end);
        if right > left {
            let index = row_start + column as usize;
            if let Some(cell) = accumulator.get_mut(index) {
                *cell += (right - left) * weight;
            }
        }
    }
}
