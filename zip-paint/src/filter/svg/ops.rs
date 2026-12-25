//! Flood, offset, morphology, tile and displacement primitives.

use super::composite::unpremultiply;
use super::{Canvas, clamp_rect};

/// Fills the subregion with one straight-alpha color.
pub(super) fn flood(width: usize, height: usize, subregion: [i32; 4], color: [u8; 4]) -> Canvas {
    let mut out = Canvas::empty(width, height);
    let rect = clamp_rect(subregion, width, height);
    let pixel = [
        f32::from(color[0]) / 255.0,
        f32::from(color[1]) / 255.0,
        f32::from(color[2]) / 255.0,
        f32::from(color[3]) / 255.0,
    ];
    for y in rect[1]..rect[3] {
        for x in rect[0]..rect[2] {
            out.set(x, y, pixel);
        }
    }
    out
}

/// Shifts its input by an offset inside the subregion.
pub(super) fn offset(
    source: &Canvas,
    width: usize,
    height: usize,
    subregion: [i32; 4],
    dx: f32,
    dy: f32,
) -> Canvas {
    let mut out = Canvas::empty(width, height);
    let rect = clamp_rect(subregion, width, height);
    let shift_x = dx.round() as i32;
    let shift_y = dy.round() as i32;
    for y in rect[1]..rect[3] {
        for x in rect[0]..rect[2] {
            out.set(x, y, source.get(x - shift_x, y - shift_y));
        }
    }
    out
}

/// Dilates or erodes its input with a rectangular window.
#[allow(clippy::too_many_arguments)]
pub(super) fn morphology(
    source: &Canvas,
    width: usize,
    height: usize,
    subregion: [i32; 4],
    dilate: bool,
    rx: f32,
    ry: f32,
) -> Canvas {
    let mut out = Canvas::empty(width, height);
    let rect = clamp_rect(subregion, width, height);
    let rx = if rx.is_finite() {
        rx.max(0.0).ceil() as i32
    } else {
        0
    };
    let ry = if ry.is_finite() {
        ry.max(0.0).ceil() as i32
    } else {
        0
    };
    let mut input = vec![[0.0_f32; 4]; width * height];
    for y in 0..height as i32 {
        for x in 0..width as i32 {
            let pixel = source.get(x, y);
            input[y as usize * width + x as usize] = [
                pixel[0] * pixel[3],
                pixel[1] * pixel[3],
                pixel[2] * pixel[3],
                pixel[3],
            ];
        }
    }
    for y in rect[1]..rect[3] {
        for x in rect[0]..rect[2] {
            let mut chosen = if dilate { [0.0_f32; 4] } else { [1.0_f32; 4] };
            for dy in -ry..=ry {
                for dx in -rx..=rx {
                    let px = x + dx;
                    let py = y + dy;
                    let value = if px < 0 || py < 0 || px as usize >= width || py as usize >= height
                    {
                        [0.0; 4]
                    } else {
                        input[py as usize * width + px as usize]
                    };
                    for channel in 0..4 {
                        if dilate {
                            chosen[channel] = chosen[channel].max(value[channel]);
                        } else {
                            chosen[channel] = chosen[channel].min(value[channel]);
                        }
                    }
                }
            }
            out.set(x, y, unpremultiply(chosen));
        }
    }
    out
}

/// Tiles the input subregion across the output subregion.
pub(super) fn tile(
    source: &Canvas,
    width: usize,
    height: usize,
    subregion: [i32; 4],
    input_region: [i32; 4],
) -> Canvas {
    let mut out = Canvas::empty(width, height);
    let rect = clamp_rect(subregion, width, height);
    let tile_width = input_region[2] - input_region[0];
    let tile_height = input_region[3] - input_region[1];
    if tile_width <= 0 || tile_height <= 0 {
        return out;
    }
    for y in rect[1]..rect[3] {
        for x in rect[0]..rect[2] {
            let tx = input_region[0] + (x - input_region[0]).rem_euclid(tile_width);
            let ty = input_region[1] + (y - input_region[1]).rem_euclid(tile_height);
            out.set(x, y, source.get(tx, ty));
        }
    }
    out
}

/// Displaces the pixels of the first input by the channels of the second.
#[allow(clippy::too_many_arguments)]
pub(super) fn displacement(
    first: &Canvas,
    second: &Canvas,
    width: usize,
    height: usize,
    subregion: [i32; 4],
    (x_channel, y_channel, scale): (u8, u8, f32),
) -> Canvas {
    let mut out = Canvas::empty(width, height);
    let rect = clamp_rect(subregion, width, height);
    for y in rect[1]..rect[3] {
        for x in rect[0]..rect[2] {
            let map = second.get(x, y);
            let channel = |selector: u8| -> f32 {
                if selector >= 3 {
                    map[3]
                } else if map[3] <= 0.0 {
                    0.0
                } else {
                    map[selector as usize]
                }
            };
            let dx = scale * (channel(x_channel) - 0.5);
            let dy = scale * (channel(y_channel) - 0.5);
            let sx = x as f32 + dx;
            let sy = y as f32 + dy;
            // Bilinear sampling of the source.
            let x0 = sx.floor() as i32;
            let y0 = sy.floor() as i32;
            let fx = sx - x0 as f32;
            let fy = sy - y0 as f32;
            let mut color = [0.0_f32; 4];
            let corners = [
                (first.get(x0, y0), (1.0 - fx) * (1.0 - fy)),
                (first.get(x0 + 1, y0), fx * (1.0 - fy)),
                (first.get(x0, y0 + 1), (1.0 - fx) * fy),
                (first.get(x0 + 1, y0 + 1), fx * fy),
            ];
            let mut alpha = 0.0_f32;
            for (pixel, weight) in corners {
                alpha += pixel[3] * weight;
            }
            if alpha <= 1.0e-6 {
                continue;
            }
            for (pixel, weight) in corners {
                for (c, slot) in color.iter_mut().enumerate().take(3) {
                    *slot += pixel[c] * pixel[3] * weight;
                }
            }
            for slot in color.iter_mut().take(3) {
                *slot = (*slot / alpha).clamp(0.0, 1.0);
            }
            color[3] = alpha.clamp(0.0, 1.0);
            out.set(x, y, color);
        }
    }
    out
}
