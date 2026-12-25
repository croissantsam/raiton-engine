//! The outer shadow of a box.
//!
//! A shadow is the box, made `spread` larger and moved by its offset, filled
//! with its color and blurred. It paints behind the background of its own box.
//! The blur is a real average of the surrounding pixels: three box passes,
//! horizontal then vertical, which approach a Gaussian without a lookup table.
//! A blur of zero gives a sharp edge.

use crate::RgbaImage;
use crate::rect::{self, Rect};
use zip_layout::{BoxShadow, CornerShape};

/// Paints the shadow of one box, behind the box itself.
///
/// A transparent color, a box with no pixel or a spread that removes the shadow
/// paints nothing. The shadow is clipped to the canvas, because an offset may
/// put part of it outside the page.
pub(crate) fn paint(
    image: &mut RgbaImage,
    frame: Rect,
    radius: f32,
    shadow: &BoxShadow,
    shape: CornerShape,
) {
    if shadow.color[3] == 0 {
        return;
    }
    let spread = whole(shadow.spread);
    // A blur spreads the shadow past its own edge, so the mask keeps room for
    // half the blur radius on every side. Without that room the average at the
    // edge only sees the inside of the shadow and the edge stays sharp.
    let pad = (blur(shadow.blur) / 2.0).ceil() as i32;
    let left = frame
        .x
        .saturating_add(whole(shadow.x))
        .saturating_sub(spread)
        .saturating_sub(pad);
    let top = frame
        .y
        .saturating_add(whole(shadow.y))
        .saturating_sub(spread)
        .saturating_sub(pad);
    let width = i64::from(frame.width) + 2 * i64::from(spread) + 2 * i64::from(pad);
    let height = i64::from(frame.height) + 2 * i64::from(spread) + 2 * i64::from(pad);
    let (Ok(width), Ok(height)) = (u32::try_from(width), u32::try_from(height)) else {
        return;
    };
    let area = Rect {
        x: left,
        y: top,
        width,
        height,
    };
    if area.is_empty() {
        return;
    }
    // A spread grows the radius of a rounded box, but a square box keeps
    // square corners whatever the spread is.
    let radius = if radius > 0.0 {
        (radius + spread as f32).max(0.0)
    } else {
        0.0
    };
    let sharp = Rect {
        x: left + pad,
        y: top + pad,
        width: width.saturating_sub(2 * pad.max(0) as u32),
        height: height.saturating_sub(2 * pad.max(0) as u32),
    };
    let mut mask = mask(&area, &sharp, radius, shape);
    let kernel = (blur(shadow.blur) / 2.0).round() as usize;
    if kernel > 0 {
        blur_mask(&mut mask, width as usize, height as usize, kernel);
    }
    // An outer shadow is cast only outside the border box of the element: it
    // does not show through a transparent or missing background.
    let box_radius = (radius - spread as f32).max(0.0);
    for row in 0..i64::from(area.height) {
        for column in 0..i64::from(area.width) {
            let x = i64::from(area.x) + column;
            let y = i64::from(area.y) + row;
            if rect::inside_shaped(frame, box_radius, shape, x, y)
                && let Some(cell) =
                    mask.get_mut(row as usize * area.width as usize + column as usize)
            {
                *cell = 0;
            }
        }
    }
    composite(image, area, &mask, shadow.color);
}

/// Rounds one length, where a value a reader cannot use counts as zero.
fn whole(value: f32) -> i32 {
    if value.is_finite() {
        value.round() as i32
    } else {
        0
    }
}

/// Returns the blur radius of a declared blur, in pixels.
fn blur(value: f32) -> f32 {
    if value.is_finite() {
        value.max(0.0)
    } else {
        0.0
    }
}

/// Builds the coverage of the shadow, one byte per pixel.
///
/// A pixel is covered when it falls in the rectangle with its corners rounded,
/// which is the shape of the box the shadow copies.
fn mask(area: &Rect, sharp: &Rect, radius: f32, shape: CornerShape) -> Vec<u8> {
    let mut mask = vec![0_u8; area.width as usize * area.height as usize];
    for row in 0..i64::from(area.height) {
        for column in 0..i64::from(area.width) {
            let x = i64::from(area.x) + column;
            let y = i64::from(area.y) + row;
            if rect::inside_shaped(*sharp, radius, shape, x, y) {
                if let Some(cell) =
                    mask.get_mut(row as usize * area.width as usize + column as usize)
                {
                    *cell = 255;
                }
            }
        }
    }
    mask
}

/// Blurs a mask in place with three box passes on each axis.
///
/// A box pass is a sliding sum, so the cost of one pixel does not depend on the
/// kernel size. Three passes turn the square kernel into a curve close enough
/// to the Gaussian a shadow asks for.
fn blur_mask(mask: &mut [u8], width: usize, height: usize, kernel: usize) {
    if width == 0 || height == 0 || kernel == 0 {
        return;
    }
    let mut line = vec![0_u8; width.max(height)];
    for _ in 0..3 {
        for row in 0..height {
            let start = row * width;
            if let Some(slice) = mask.get(start..start + width) {
                line[..width].copy_from_slice(slice);
            }
            box_pass(&mut line[..width], kernel);
            if let Some(slice) = mask.get_mut(start..start + width) {
                slice.copy_from_slice(&line[..width]);
            }
        }
        for column in 0..width {
            for (row, cell) in line[..height].iter_mut().enumerate() {
                if let Some(value) = mask.get(row * width + column) {
                    *cell = *value;
                }
            }
            box_pass(&mut line[..height], kernel);
            for (row, value) in line[..height].iter().enumerate() {
                if let Some(cell) = mask.get_mut(row * width + column) {
                    *cell = *value;
                }
            }
        }
    }
}

/// Averages one line with a square window of `2 * kernel + 1` pixels.
///
/// The window is clipped at both ends of the line, so the edge keeps its value
/// instead of fading to zero.
fn box_pass(line: &mut [u8], kernel: usize) {
    if line.is_empty() {
        return;
    }
    let mut prefix = Vec::with_capacity(line.len() + 1);
    prefix.push(0_u32);
    for value in line.iter() {
        let next = prefix.last().copied().unwrap_or(0) + u32::from(*value);
        prefix.push(next);
    }
    for index in 0..line.len() {
        let start = index.saturating_sub(kernel);
        let end = (index + kernel + 1).min(line.len());
        let sum = prefix[end] - prefix[start];
        let count = (end - start) as u32;
        line[index] = ((sum + count / 2) / count) as u8;
    }
}

/// Paints the mask over the image, in the color of the shadow.
///
/// The alpha of a pixel is the alpha of the color times its coverage, so a
/// blurred edge fades into what is below it instead of ending on a hard line.
fn composite(image: &mut RgbaImage, area: Rect, mask: &[u8], color: [u8; 4]) {
    let width = i64::from(area.width);
    for row in 0..i64::from(area.height) {
        for column in 0..width {
            let Some(coverage) = mask.get((row * width + column) as usize) else {
                continue;
            };
            if *coverage == 0 {
                continue;
            }
            let alpha = (u32::from(color[3]) * u32::from(*coverage) / 255) as u8;
            if alpha == 0 {
                continue;
            }
            let (Ok(x), Ok(y)) = (
                u32::try_from(i64::from(area.x) + column),
                u32::try_from(i64::from(area.y) + row),
            ) else {
                continue;
            };
            let Some(under) = image.pixel(x, y) else {
                continue;
            };
            let source = [color[0], color[1], color[2], alpha];
            image.fill_rect(x as i32, y as i32, 1, 1, rect::blend(source, under));
        }
    }
}
