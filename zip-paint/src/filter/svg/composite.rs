//! Color matrix, composite, blend and straight-alpha helpers.

use super::{Canvas, clamp_rect};

/// Applies one 4x5 color matrix, optionally in linearRGB.
pub(super) fn color_matrix(
    source: &Canvas,
    width: usize,
    height: usize,
    subregion: [i32; 4],
    matrix: &[f32; 20],
    linear: bool,
) -> Canvas {
    let mut out = Canvas::empty(width, height);
    let rect = clamp_rect(subregion, width, height);
    for y in rect[1]..rect[3] {
        for x in rect[0]..rect[2] {
            let pixel = source.get(x, y);
            if pixel[3] <= 0.0 {
                continue;
            }
            let input = [
                if linear {
                    to_linear(pixel[0])
                } else {
                    pixel[0]
                },
                if linear {
                    to_linear(pixel[1])
                } else {
                    pixel[1]
                },
                if linear {
                    to_linear(pixel[2])
                } else {
                    pixel[2]
                },
                pixel[3],
            ];
            let mut color = [0.0_f32; 4];
            for (row, value) in color.iter_mut().enumerate() {
                let base = row * 5;
                *value = matrix[base] * input[0]
                    + matrix[base + 1] * input[1]
                    + matrix[base + 2] * input[2]
                    + matrix[base + 3] * input[3]
                    + matrix[base + 4];
                *value = value.clamp(0.0, 1.0);
            }
            if linear {
                color[0] = from_linear(color[0]);
                color[1] = from_linear(color[1]);
                color[2] = from_linear(color[2]);
            }
            out.set(x, y, color);
        }
    }
    out
}

fn to_linear(value: f32) -> f32 {
    if value <= 0.04045 {
        value / 12.92
    } else {
        ((value + 0.055) / 1.055).powf(2.4)
    }
}

fn from_linear(value: f32) -> f32 {
    if value <= 0.003_130_8 {
        12.92 * value
    } else {
        1.055 * value.powf(1.0 / 2.4) - 0.055
    }
}

/// Combines two inputs with one `feComposite` operator.
pub(super) fn composite(
    first: &Canvas,
    second: &Canvas,
    width: usize,
    height: usize,
    subregion: [i32; 4],
    operator: u8,
    k: [f32; 4],
) -> Canvas {
    let mut out = Canvas::empty(width, height);
    let rect = clamp_rect(subregion, width, height);
    for y in rect[1]..rect[3] {
        for x in rect[0]..rect[2] {
            let a = first.get(x, y);
            let b = second.get(x, y);
            let pixel = if operator == 5 {
                let premult = |p: [f32; 4]| [p[0] * p[3], p[1] * p[3], p[2] * p[3], p[3]];
                let pa = premult(a);
                let pb = premult(b);
                let mut result = [0.0_f32; 4];
                for channel in 0..4 {
                    result[channel] = (k[0] * pa[channel] * pb[channel]
                        + k[1] * pa[channel]
                        + k[2] * pb[channel]
                        + k[3])
                        .clamp(0.0, 1.0);
                }
                unpremultiply(result)
            } else {
                composite_pixel(a, b, operator)
            };
            out.set(x, y, pixel);
        }
    }
    out
}

/// Applies a Porter-Duff `feComposite` operator to two straight pixels.
fn composite_pixel(a: [f32; 4], b: [f32; 4], operator: u8) -> [f32; 4] {
    let pa = [a[0] * a[3], a[1] * a[3], a[2] * a[3], a[3]];
    let pb = [b[0] * b[3], b[1] * b[3], b[2] * b[3], b[3]];
    let (aa, ab) = (pa[3], pb[3]);
    let mut result = [0.0_f32; 4];
    for channel in 0..4 {
        result[channel] = match operator {
            1 => pa[channel] * ab,
            2 => pa[channel] * (1.0 - ab),
            3 => pa[channel] * ab + pb[channel] * (1.0 - aa),
            4 => pa[channel] * (1.0 - ab) + pb[channel] * (1.0 - aa),
            _ => pa[channel] + pb[channel] * (1.0 - aa),
        };
    }
    unpremultiply(result)
}

/// Converts a premultiplied pixel to straight alpha.
pub(super) fn unpremultiply(pixel: [f32; 4]) -> [f32; 4] {
    if pixel[3] <= 1.0e-6 {
        return [0.0; 4];
    }
    [
        (pixel[0] / pixel[3]).clamp(0.0, 1.0),
        (pixel[1] / pixel[3]).clamp(0.0, 1.0),
        (pixel[2] / pixel[3]).clamp(0.0, 1.0),
        pixel[3].clamp(0.0, 1.0),
    ]
}

/// Composites one straight pixel over another.
pub(super) fn over(source: [f32; 4], backdrop: [f32; 4]) -> [f32; 4] {
    let sa = source[3].clamp(0.0, 1.0);
    if sa >= 1.0 {
        return source;
    }
    let ba = backdrop[3].clamp(0.0, 1.0);
    let out_alpha = sa + ba * (1.0 - sa);
    if out_alpha <= 1.0e-6 {
        return [0.0; 4];
    }
    let mut result = [0.0_f32; 4];
    for channel in 0..3 {
        result[channel] = ((source[channel] * sa + backdrop[channel] * ba * (1.0 - sa))
            / out_alpha)
            .clamp(0.0, 1.0);
    }
    result[3] = out_alpha;
    result
}

/// Blends two inputs with one `feBlend` mode.
pub(super) fn blend(
    first: &Canvas,
    second: &Canvas,
    width: usize,
    height: usize,
    subregion: [i32; 4],
    mode: u8,
) -> Canvas {
    let mut out = Canvas::empty(width, height);
    let rect = clamp_rect(subregion, width, height);
    for y in rect[1]..rect[3] {
        for x in rect[0]..rect[2] {
            let source = first.get(x, y);
            let backdrop = second.get(x, y);
            let blended = blend_pixel(source, backdrop, mode);
            let composite = over(source, backdrop);
            out.set(
                x,
                y,
                [
                    if source[3] > 0.0 && backdrop[3] > 0.0 {
                        blended[0]
                    } else {
                        composite[0]
                    },
                    if source[3] > 0.0 && backdrop[3] > 0.0 {
                        blended[1]
                    } else {
                        composite[1]
                    },
                    if source[3] > 0.0 && backdrop[3] > 0.0 {
                        blended[2]
                    } else {
                        composite[2]
                    },
                    composite[3],
                ],
            );
        }
    }
    out
}

/// Blends two straight pixels in place with one separable blend mode.
fn blend_pixel(source: [f32; 4], backdrop: [f32; 4], mode: u8) -> [f32; 4] {
    let function = |b: f32, s: f32| -> f32 {
        match mode {
            1 => b * s,
            2 => b + s - b * s,
            3 => b.min(s),
            4 => b.max(s),
            5 => {
                if b <= 0.5 {
                    2.0 * b * s
                } else {
                    1.0 - 2.0 * (1.0 - b) * (1.0 - s)
                }
            }
            6 => {
                if b <= 0.0 {
                    0.0
                } else if s >= 1.0 {
                    1.0
                } else {
                    (b / (1.0 - s)).min(1.0)
                }
            }
            7 => {
                if b >= 1.0 {
                    1.0
                } else if s <= 0.0 {
                    0.0
                } else {
                    1.0 - ((1.0 - b) / s).min(1.0)
                }
            }
            8 => {
                if s <= 0.5 {
                    2.0 * b * s
                } else {
                    1.0 - 2.0 * (1.0 - b) * (1.0 - s)
                }
            }
            9 => {
                if s <= 0.5 {
                    b - (1.0 - 2.0 * s) * b * (1.0 - b)
                } else {
                    let d = if b <= 0.25 {
                        ((16.0 * b - 12.0) * b + 4.0) * b
                    } else {
                        b.sqrt()
                    };
                    b + (2.0 * s - 1.0) * (d - b)
                }
            }
            10 => (b - s).abs(),
            11 => b + s - 2.0 * b * s,
            _ => s,
        }
    };
    let sa = source[3].clamp(0.0, 1.0);
    let ba = backdrop[3].clamp(0.0, 1.0);
    let out_alpha = sa + ba * (1.0 - sa);
    if out_alpha <= 1.0e-6 {
        return [0.0; 4];
    }
    let mut result = [0.0_f32; 4];
    for channel in 0..3 {
        let blended = function(backdrop[channel], source[channel]);
        result[channel] =
            (((1.0 - ba) * source[channel] + (1.0 - sa) * backdrop[channel] + sa * ba * blended)
                / out_alpha)
                .clamp(0.0, 1.0);
    }
    result[3] = out_alpha;
    result
}
