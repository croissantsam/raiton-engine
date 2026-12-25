//! Box blur and drop shadow of the SVG filter primitives.

use super::composite::{over, unpremultiply};
use super::{Canvas, clamp_rect};

/// Blurs one canvas with two box radii.
pub(super) fn blur(
    source: &Canvas,
    width: usize,
    height: usize,
    subregion: [i32; 4],
    sx: f32,
    sy: f32,
) -> Canvas {
    // Only pixels inside the input are blurred; the rest starts transparent.
    let mut out = Canvas::empty(width, height);
    let rect = clamp_rect(subregion, width, height);
    for y in rect[1]..rect[3] {
        for x in rect[0]..rect[2] {
            out.set(x, y, source.get(x, y));
        }
    }
    let box_r = |sigma: f32| -> usize {
        if !sigma.is_finite() || sigma <= 0.0 {
            0
        } else {
            let wanted = (sigma * sigma + 0.25).sqrt() - 0.5;
            wanted.round().clamp(1.0, 200.0) as usize
        }
    };
    let rx = box_r(sx);
    let ry = box_r(sy);
    if rx == 0 && ry == 0 {
        return out;
    }
    let mut premult = vec![[0.0_f32; 4]; width * height];
    for (index, pixel) in out.pixels.iter().enumerate() {
        premult[index] = [
            pixel[0] * pixel[3],
            pixel[1] * pixel[3],
            pixel[2] * pixel[3],
            pixel[3],
        ];
    }
    for _ in 0..3 {
        if rx > 0 {
            box_horizontal(&mut premult, width, height, rx);
        }
        if ry > 0 {
            box_vertical(&mut premult, width, height, ry);
        }
    }
    for (index, pixel) in premult.iter().enumerate() {
        out.pixels[index] = unpremultiply(*pixel);
    }
    out
}

fn box_horizontal(pixels: &mut [[f32; 4]], width: usize, height: usize, radius: usize) {
    let mut line = vec![[0.0_f32; 4]; width];
    for row in 0..height {
        line.copy_from_slice(&pixels[row * width..(row + 1) * width]);
        let mut sum = [0.0_f32; 4];
        for offset in 0..=2 * radius {
            let index = offset.saturating_sub(radius).min(width - 1);
            for channel in 0..4 {
                sum[channel] += line[index][channel];
            }
        }
        let count = (2 * radius + 1) as f32;
        for column in 0..width {
            for channel in 0..4 {
                pixels[row * width + column][channel] = sum[channel] / count;
            }
            let leaving = column.saturating_sub(radius).min(width - 1);
            let entering = (column + radius + 1).min(width - 1);
            for channel in 0..4 {
                sum[channel] += line[entering][channel] - line[leaving][channel];
            }
        }
    }
}

fn box_vertical(pixels: &mut [[f32; 4]], width: usize, height: usize, radius: usize) {
    let mut column = vec![[0.0_f32; 4]; height];
    for x in 0..width {
        for row in 0..height {
            column[row] = pixels[row * width + x];
        }
        let mut sum = [0.0_f32; 4];
        for offset in 0..=2 * radius {
            let index = offset.saturating_sub(radius).min(height - 1);
            for channel in 0..4 {
                sum[channel] += column[index][channel];
            }
        }
        let count = (2 * radius + 1) as f32;
        for row in 0..height {
            for channel in 0..4 {
                pixels[row * width + x][channel] = sum[channel] / count;
            }
            let leaving = row.saturating_sub(radius).min(height - 1);
            let entering = (row + radius + 1).min(height - 1);
            for channel in 0..4 {
                sum[channel] += column[entering][channel] - column[leaving][channel];
            }
        }
    }
}

/// Draws a blurred drop shadow behind its input.
pub(super) fn svg_drop_shadow(
    source: &Canvas,
    width: usize,
    height: usize,
    subregion: [i32; 4],
    (dx, dy, sx, sy): (f32, f32, f32, f32),
    color: [u8; 4],
) -> Canvas {
    let mut alpha = Canvas::empty(width, height);
    for y in 0..height {
        for x in 0..width {
            let pixel = source.get(x as i32, y as i32);
            alpha.set(x as i32, y as i32, [0.0, 0.0, 0.0, pixel[3]]);
        }
    }
    let blurred = blur(
        &alpha,
        width,
        height,
        [0, 0, width as i32, height as i32],
        sx,
        sy,
    );
    let shift_x = dx.round() as i32;
    let shift_y = dy.round() as i32;
    let shadow_color = [
        f32::from(color[0]) / 255.0,
        f32::from(color[1]) / 255.0,
        f32::from(color[2]) / 255.0,
        f32::from(color[3]) / 255.0,
    ];
    let mut out = Canvas::empty(width, height);
    let rect = clamp_rect(subregion, width, height);
    for y in rect[1]..rect[3] {
        for x in rect[0]..rect[2] {
            let shadow_alpha = blurred.get(x - shift_x, y - shift_y)[3] * shadow_color[3];
            let shadow = [
                shadow_color[0],
                shadow_color[1],
                shadow_color[2],
                shadow_alpha,
            ];
            let foreground = source.get(x, y);
            out.set(x, y, over(foreground, shadow));
        }
    }
    out
}
