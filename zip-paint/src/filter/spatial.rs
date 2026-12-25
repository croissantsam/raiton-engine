//! Spatial filter operations: blur and drop-shadow.

use crate::RgbaImage;
use crate::rect::Rect;
use zip_layout::FilterOp;

/// Reports whether a filter list has an operation that reads neighbouring
/// pixels.
pub(super) fn has_spatial(ops: &[FilterOp; 4]) -> bool {
    ops.iter()
        .any(|op| matches!(op, FilterOp::Blur(_) | FilterOp::DropShadow { .. }))
}

/// Bounds of a region clipped to an image, as left, top, right, bottom.
fn bounds(region: Rect, width: u32, height: u32) -> Option<(i32, i32, i32, i32)> {
    let left = region.x.max(0);
    let top = region.y.max(0);
    let right = (i64::from(region.x) + i64::from(region.width)).min(i64::from(width)) as i32;
    let bottom = (i64::from(region.y) + i64::from(region.height)).min(i64::from(height)) as i32;
    (left < right && top < bottom).then_some((left, top, right, bottom))
}

/// Applies the spatial operations of `ops` to the pixels of `layer` inside
/// `region` and returns the filtered image when at least one applies.
pub(super) fn prepare(layer: &RgbaImage, region: Rect, ops: &[FilterOp; 4]) -> Option<RgbaImage> {
    if !has_spatial(ops) {
        return None;
    }
    let (width, height) = (layer.width(), layer.height());
    let (left, top, right, bottom) = bounds(region, width, height)?;
    let mut out = RgbaImage::new(width, height)?;
    for y in top..bottom {
        for x in left..right {
            if let Some(pixel) = layer.pixel(x as u32, y as u32) {
                out.set_pixel(x as u32, y as u32, pixel);
            }
        }
    }
    for op in ops {
        match *op {
            FilterOp::Blur(sigma) => {
                let pad = spread(sigma);
                blur(
                    &mut out,
                    (left - pad, top - pad, right + pad, bottom + pad),
                    sigma,
                );
            }
            FilterOp::DropShadow {
                x,
                y,
                blur: sigma,
                color,
            } => {
                let pad = spread(sigma);
                drop_shadow(
                    &mut out,
                    (left - pad, top - pad, right + pad, bottom + pad),
                    x,
                    y,
                    sigma,
                    color,
                );
            }
            _ => {}
        }
    }
    Some(out)
}

/// Number of pixels a Gaussian blur of standard deviation `sigma` spreads.
pub(super) fn spread(sigma: f32) -> i32 {
    if sigma.is_finite() && sigma > 0.0 {
        (sigma * 3.0).ceil().min(400.0) as i32
    } else {
        0
    }
}

/// Box radius whose three passes approximate a Gaussian of `sigma`.
fn box_radius(sigma: f32) -> i32 {
    if !sigma.is_finite() || sigma <= 0.0 {
        return 0;
    }
    let wanted = (sigma * sigma + 0.25).sqrt() - 0.5;
    wanted.round().clamp(1.0, 200.0) as i32
}

/// Reads a straight-alpha pixel as premultiplied channels.
fn premultiply(pixel: [u8; 4]) -> [f32; 4] {
    let alpha = f32::from(pixel[3]) / 255.0;
    [
        f32::from(pixel[0]) / 255.0 * alpha,
        f32::from(pixel[1]) / 255.0 * alpha,
        f32::from(pixel[2]) / 255.0 * alpha,
        alpha,
    ]
}

/// Converts premultiplied channels back to a straight-alpha pixel.
fn unpremultiply(pixel: [f32; 4]) -> [u8; 4] {
    let alpha = pixel[3].clamp(0.0, 1.0);
    if alpha <= 1.0e-5 {
        return [0, 0, 0, 0];
    }
    let channel = |value: f32| ((value / alpha).clamp(0.0, 1.0) * 255.0).round() as u8;
    [
        channel(pixel[0]),
        channel(pixel[1]),
        channel(pixel[2]),
        (alpha * 255.0).round() as u8,
    ]
}

/// Blurs the pixels of `image` in `area` with a separable box approximation of
/// a Gaussian of standard deviation `sigma`.
fn blur(image: &mut RgbaImage, area: (i32, i32, i32, i32), sigma: f32) {
    let radius = box_radius(sigma);
    if radius <= 0 {
        return;
    }
    let (width, height) = (image.width(), image.height());
    let (left, top, right, bottom) = bounds(
        Rect {
            x: area.0,
            y: area.1,
            width: u32::try_from(area.2 - area.0).unwrap_or(0),
            height: u32::try_from(area.3 - area.1).unwrap_or(0),
        },
        width,
        height,
    )
    .unwrap_or((0, 0, 0, 0));
    if left >= right || top >= bottom {
        return;
    }
    let across = (right - left) as usize;
    let down = (bottom - top) as usize;
    let mut pixels = vec![[0.0f32; 4]; across * down];
    for row in 0..down {
        for column in 0..across {
            let pixel = image
                .pixel((left as usize + column) as u32, (top as usize + row) as u32)
                .unwrap_or([0, 0, 0, 0]);
            pixels[row * across + column] = premultiply(pixel);
        }
    }
    for _ in 0..3 {
        horizontal(&mut pixels, across, down, radius);
        vertical(&mut pixels, across, down, radius);
    }
    for row in 0..down {
        for column in 0..across {
            let pixel = unpremultiply(pixels[row * across + column]);
            image.set_pixel(
                (left as usize + column) as u32,
                (top as usize + row) as u32,
                pixel,
            );
        }
    }
}

/// One horizontal box-blur pass with clamped edges.
fn horizontal(pixels: &mut [[f32; 4]], across: usize, down: usize, radius: i32) {
    let r = radius as usize;
    let mut line = vec![[0.0f32; 4]; across];
    for row in 0..down {
        line.copy_from_slice(&pixels[row * across..(row + 1) * across]);
        let mut sum = [0.0f32; 4];
        for offset in 0..=2 * r {
            let index = offset.saturating_sub(r).min(across - 1);
            for channel in 0..4 {
                sum[channel] += line[index][channel];
            }
        }
        let count = (2 * r + 1) as f32;
        for column in 0..across {
            for channel in 0..4 {
                pixels[row * across + column][channel] = sum[channel] / count;
            }
            let leaving = column.saturating_sub(r).min(across - 1);
            let entering = (column + r + 1).min(across - 1);
            for channel in 0..4 {
                sum[channel] += line[entering][channel] - line[leaving][channel];
            }
        }
    }
}

/// One vertical box-blur pass with clamped edges.
fn vertical(pixels: &mut [[f32; 4]], across: usize, down: usize, radius: i32) {
    let r = radius as usize;
    let mut column = vec![[0.0f32; 4]; down];
    for x in 0..across {
        for row in 0..down {
            column[row] = pixels[row * across + x];
        }
        let mut sum = [0.0f32; 4];
        for offset in 0..=2 * r {
            let index = offset.saturating_sub(r).min(down - 1);
            for channel in 0..4 {
                sum[channel] += column[index][channel];
            }
        }
        let count = (2 * r + 1) as f32;
        for row in 0..down {
            for channel in 0..4 {
                pixels[row * across + x][channel] = sum[channel] / count;
            }
            let leaving = row.saturating_sub(r).min(down - 1);
            let entering = (row + r + 1).min(down - 1);
            for channel in 0..4 {
                sum[channel] += column[entering][channel] - column[leaving][channel];
            }
        }
    }
}

/// Paints a drop shadow of the current pixels of `image` under them.
fn drop_shadow(
    image: &mut RgbaImage,
    area: (i32, i32, i32, i32),
    dx: f32,
    dy: f32,
    sigma: f32,
    color: [u8; 4],
) {
    let (width, height) = (image.width(), image.height());
    let pad = spread(sigma);
    let Some((left, top, right, bottom)) = bounds(
        Rect {
            x: area.0 - pad,
            y: area.1 - pad,
            width: u32::try_from(area.2 - area.0 + 2 * pad).unwrap_or(0),
            height: u32::try_from(area.3 - area.1 + 2 * pad).unwrap_or(0),
        },
        width,
        height,
    ) else {
        return;
    };
    let (source_left, source_top, source_right, source_bottom) = area;
    let shadow_alpha = |x: i32, y: i32| -> f32 {
        if x < source_left || x >= source_right || y < source_top || y >= source_bottom {
            return 0.0;
        }
        image
            .pixel(x as u32, y as u32)
            .map_or(0.0, |pixel| f32::from(pixel[3]) / 255.0)
    };
    let mut alpha = vec![0.0f32; ((right - left) * (bottom - top)) as usize];
    let across = (right - left) as usize;
    let down = (bottom - top) as usize;
    // The blurred shadow image.
    for row in 0..down {
        for column in 0..across {
            alpha[row * across + column] = shadow_alpha(left + column as i32, top + row as i32);
        }
    }
    let radius = box_radius(sigma);
    if radius > 0 {
        let mut pixels: Vec<[f32; 4]> = alpha.iter().map(|a| [*a, *a, *a, *a]).collect();
        for _ in 0..3 {
            horizontal(&mut pixels, across, down, radius);
            vertical(&mut pixels, across, down, radius);
        }
        for (index, pixel) in pixels.iter().enumerate() {
            alpha[index] = pixel[3].clamp(0.0, 1.0);
        }
    }
    let shift_x = dx.round() as i32;
    let shift_y = dy.round() as i32;
    let color_alpha = f32::from(color[3]) / 255.0;
    let mut source = vec![[0u8; 4]; across * down];
    for row in 0..down {
        for column in 0..across {
            let x = left + column as i32;
            let y = top + row as i32;
            source[row * across + column] = image.pixel(x as u32, y as u32).unwrap_or([0, 0, 0, 0]);
        }
    }
    let shadow = |x: i32, y: i32| -> [u8; 4] {
        let sx = x - shift_x - left;
        let sy = y - shift_y - top;
        if sx < 0 || sy < 0 || sx >= right - left || sy >= bottom - top {
            return [0, 0, 0, 0];
        }
        let a = alpha[(sy as usize) * across + sx as usize] * color_alpha;
        [
            color[0],
            color[1],
            color[2],
            (a * 255.0).round().clamp(0.0, 255.0) as u8,
        ]
    };
    for row in 0..down {
        for column in 0..across {
            let x = left + column as i32;
            let y = top + row as i32;
            let above = source[row * across + column];
            let below = shadow(x, y);
            image.set_pixel(x as u32, y as u32, over(above, below));
        }
    }
}

/// Composites `source` over `backdrop` (straight alpha).
fn over(source: [u8; 4], backdrop: [u8; 4]) -> [u8; 4] {
    let source_alpha = f32::from(source[3]) / 255.0;
    if source_alpha >= 1.0 {
        return source;
    }
    let backdrop_alpha = f32::from(backdrop[3]) / 255.0;
    let out_alpha = source_alpha + backdrop_alpha * (1.0 - source_alpha);
    if out_alpha <= 0.0 {
        return [0, 0, 0, 0];
    }
    let channel = |index: usize| -> u8 {
        let value = (f32::from(source[index]) * source_alpha
            + f32::from(backdrop[index]) * backdrop_alpha * (1.0 - source_alpha))
            / out_alpha;
        value.round() as u8
    };
    [
        channel(0),
        channel(1),
        channel(2),
        (out_alpha * 255.0).round() as u8,
    ]
}
