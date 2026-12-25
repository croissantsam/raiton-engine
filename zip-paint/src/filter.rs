//! Filters, blend modes and gradient masks of one painted box.

use crate::RgbaImage;
use crate::rect::Rect;

mod spatial;
pub(crate) mod svg;
use zip_layout::{BlendMode, FilterOp};

/// Number of pixels a filter of `sigma` spreads past its source box.
pub(crate) fn spread(sigma: f32) -> i32 {
    spatial::spread(sigma)
}

/// Reports whether a filter list contains at least one operation.
pub(crate) fn has_ops(ops: &[FilterOp; 4]) -> bool {
    ops.iter().any(|op| !matches!(op, FilterOp::None))
}

/// Pixels of a saved region, addressed in device pixels.
fn saved_pixel(saved: &[u8], region: Rect, image: &RgbaImage, x: i64, y: i64) -> Option<[u8; 4]> {
    let width = i64::from(image.width());
    let height = i64::from(image.height());
    let left = i64::from(region.x).max(0);
    let top = i64::from(region.y).max(0);
    let right = (i64::from(region.x) + i64::from(region.width)).min(width);
    let bottom = (i64::from(region.y) + i64::from(region.height)).min(height);
    if x < left || x >= right || y < top || y >= bottom {
        return None;
    }
    let across = right - left;
    let offset = (((y - top) * across + (x - left)) * 4) as usize;
    let pixel = saved.get(offset..offset + 4)?;
    Some([pixel[0], pixel[1], pixel[2], pixel[3]])
}

/// Writes one pixel back when the coordinates lie inside the image.
fn write(image: &mut RgbaImage, x: i64, y: i64, color: [u8; 4]) {
    let (Ok(px), Ok(py)) = (u32::try_from(x), u32::try_from(y)) else {
        return;
    };
    image.set_pixel(px, py, color);
}

/// Applies `backdrop-filter` to the saved backdrop pixels under the box.
pub(crate) fn apply_backdrop(
    image: &mut RgbaImage,
    frame: Rect,
    region: Rect,
    saved: &[u8],
    ops: &[FilterOp; 4],
    limit: Option<Rect>,
    opacity: f32,
) {
    let within = |x: i64, y: i64| {
        limit.is_none_or(|area| {
            x >= i64::from(area.x)
                && y >= i64::from(area.y)
                && x < i64::from(area.x) + i64::from(area.width)
                && y < i64::from(area.y) + i64::from(area.height)
        })
    };
    let left = i64::from(frame.x).max(0);
    let top = i64::from(frame.y).max(0);
    let right = (i64::from(frame.x) + i64::from(frame.width)).min(i64::from(image.width()));
    let bottom = (i64::from(frame.y) + i64::from(frame.height)).min(i64::from(image.height()));
    let prepared = if spatial::has_spatial(ops) {
        let mut backdrop = RgbaImage::new(image.width(), image.height());
        if let Some(backdrop) = backdrop.as_mut() {
            for y in top..bottom {
                for x in left..right {
                    let pixel = if within(x, y) {
                        saved_pixel(saved, region, image, x, y)
                    } else {
                        None
                    };
                    if let Some(pixel) = pixel {
                        backdrop.set_pixel(x as u32, y as u32, pixel);
                    }
                }
            }
        }
        backdrop.and_then(|backdrop| spatial::prepare(&backdrop, frame, ops))
    } else {
        None
    };
    for y in top..bottom {
        for x in left..right {
            let Some(actual) = saved_pixel(saved, region, image, x, y) else {
                continue;
            };
            let under = if within(x, y) { actual } else { [0, 0, 0, 0] };
            let source = prepared
                .as_ref()
                .and_then(|image| image.pixel(x as u32, y as u32))
                .unwrap_or(under);
            let mut filtered = filter_color(source, ops);
            // The element opacity applies to the filtered backdrop, which is
            // then composited over the original backdrop with source-over.
            if opacity < 1.0 {
                filtered[3] = ((f32::from(filtered[3]) * opacity).round()).clamp(0.0, 255.0) as u8;
            }
            write(image, x, y, source_over(filtered, actual));
        }
    }
}

/// Composites the pixels of a box layer onto the saved backdrop, with its
/// filter chain, blend mode and gradient mask.
///
/// `layer` holds the box layers painted over a transparent canvas, so a
/// transparent part of the box leaves the backdrop untouched and a box that
/// paints the same color as the backdrop is still filtered.
#[allow(clippy::too_many_arguments)]
pub(crate) fn composite_layer(
    image: &mut RgbaImage,
    frame: Rect,
    region: Rect,
    saved: &[u8],
    layer: &RgbaImage,
    ops: &[FilterOp; 4],
    blend: BlendMode,
    opacity: f32,
    mask: Option<(&zip_layout::Gradient, f32, zip_layout::CornerShape, bool)>,
    mask_image: Option<(&RgbaImage, bool)>,
    over_backdrop: bool,
) {
    let left = i64::from(region.x).max(0);
    let top = i64::from(region.y).max(0);
    let right = (i64::from(region.x) + i64::from(region.width)).min(i64::from(image.width()));
    let bottom = (i64::from(region.y) + i64::from(region.height)).min(i64::from(image.height()));
    let prepared = spatial::prepare(layer, region, ops);
    let painted = prepared.as_ref().unwrap_or(layer);
    let mask_layer = mask.map(|(gradient, radius, shape, _)| {
        let bounds = Rect {
            x: frame.x,
            y: frame.y,
            width: frame.width,
            height: frame.height,
        };
        let mut canvas = RgbaImage::new(image.width(), image.height());
        if let Some(canvas) = canvas.as_mut() {
            crate::gradient::paint_in(canvas, frame, bounds, gradient, radius, shape);
        }
        canvas
    });
    let filter = has_ops(ops);
    for y in top..bottom {
        for x in left..right {
            let Some(pixel) = painted.pixel(x as u32, y as u32) else {
                continue;
            };
            if pixel[3] == 0 {
                continue;
            }
            let Some(under) = saved_pixel(saved, region, image, x, y) else {
                continue;
            };
            let under = if over_backdrop {
                image.pixel(x as u32, y as u32).unwrap_or(under)
            } else {
                under
            };
            let mut source = pixel;
            if let Some((canvas, luminance)) = mask_image {
                let Some(pixel) = canvas.pixel(x as u32, y as u32) else {
                    continue;
                };
                let alpha = if luminance {
                    let alpha = f32::from(pixel[3]) / 255.0;
                    let luma = (0.2126 * f32::from(pixel[0])
                        + 0.7152 * f32::from(pixel[1])
                        + 0.0722 * f32::from(pixel[2]))
                        / 255.0;
                    (luma * alpha * 255.0).round() as u32
                } else {
                    u32::from(pixel[3])
                };
                source[3] = ((u32::from(source[3]) * alpha + 127) / 255) as u8;
                if source[3] == 0 {
                    continue;
                }
            } else if let Some(Some(canvas)) = &mask_layer {
                let luminance = mask.is_some_and(|(_, _, _, luminance)| luminance);
                let alpha = canvas.pixel(x as u32, y as u32).map_or(0, |p| {
                    if luminance {
                        let luma = (0.2126 * f32::from(p[0])
                            + 0.7152 * f32::from(p[1])
                            + 0.0722 * f32::from(p[2]))
                            / 255.0;
                        let alpha = f32::from(p[3]) / 255.0;
                        (luma * alpha * 255.0).round() as u32
                    } else {
                        u32::from(p[3])
                    }
                });
                source[3] = ((u32::from(source[3]) * alpha + 127) / 255) as u8;
                if source[3] == 0 {
                    continue;
                }
            } else if mask_layer.is_some() && mask_layer.as_ref().is_some_and(Option::is_none) {
                continue;
            }
            if opacity < 1.0 {
                source[3] = ((f32::from(source[3]) * opacity).round()).clamp(0.0, 255.0) as u8;
            }
            let color = if over_backdrop && filter {
                filter_color(source_over(source, under), ops)
            } else {
                let source = if filter {
                    filter_color(source, ops)
                } else {
                    source
                };
                if blend == BlendMode::Normal {
                    source_over(source, under)
                } else {
                    blend_color(blend, source, under)
                }
            };
            write(image, x, y, color);
        }
    }
}

/// Composites a straight-alpha source over a straight-alpha backdrop.
fn source_over(source: [u8; 4], backdrop: [u8; 4]) -> [u8; 4] {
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
    [channel(0), channel(1), channel(2), to_byte(out_alpha)]
}

/// Applies one filter list to a straight-alpha pixel.
fn filter_color(pixel: [u8; 4], ops: &[FilterOp; 4]) -> [u8; 4] {
    let mut color = [
        f32::from(pixel[0]) / 255.0,
        f32::from(pixel[1]) / 255.0,
        f32::from(pixel[2]) / 255.0,
    ];
    let mut alpha = f32::from(pixel[3]) / 255.0;
    for op in ops {
        match *op {
            FilterOp::None
            | FilterOp::Blur(_)
            | FilterOp::DropShadow { .. }
            | FilterOp::Flood { .. }
            | FilterOp::Offset { .. }
            | FilterOp::SvgBlur { .. }
            | FilterOp::ColorMatrix { .. }
            | FilterOp::Composite { .. }
            | FilterOp::Merge { .. }
            | FilterOp::Blend { .. }
            | FilterOp::Morphology { .. }
            | FilterOp::Tile { .. }
            | FilterOp::SvgDropShadow { .. }
            | FilterOp::DisplacementMap { .. } => {}
            FilterOp::Brightness(factor) => {
                color = color.map(|channel| (channel * factor).clamp(0.0, 1.0));
            }
            FilterOp::Contrast(factor) => {
                color = color.map(|channel| ((channel - 0.5) * factor + 0.5).clamp(0.0, 1.0));
            }
            FilterOp::Grayscale(amount) => {
                let luma = luma(color);
                color = color.map(|channel| channel + (luma - channel) * amount);
            }
            FilterOp::Invert(amount) => {
                color = color.map(|channel| channel + (1.0 - channel - channel) * amount);
            }
            FilterOp::Opacity(factor) => alpha *= factor,
            FilterOp::Saturate(factor) => color = saturate(color, factor),
            FilterOp::Sepia(amount) => {
                let sepia = [
                    0.393 * color[0] + 0.769 * color[1] + 0.189 * color[2],
                    0.349 * color[0] + 0.686 * color[1] + 0.168 * color[2],
                    0.272 * color[0] + 0.534 * color[1] + 0.131 * color[2],
                ];
                color = [
                    color[0] + (sepia[0] - color[0]) * amount,
                    color[1] + (sepia[1] - color[1]) * amount,
                    color[2] + (sepia[2] - color[2]) * amount,
                ]
                .map(|channel| channel.clamp(0.0, 1.0));
            }
            FilterOp::HueRotate(degrees) => color = hue_rotate(color, degrees),
        }
    }
    [
        to_byte(color[0]),
        to_byte(color[1]),
        to_byte(color[2]),
        to_byte(alpha),
    ]
}

/// Converts a 0..1 channel to a rounded byte.
fn to_byte(value: f32) -> u8 {
    (value.clamp(0.0, 1.0) * 255.0).round() as u8
}

/// Returns the luma of an sRGB color in 0..1 channels.
fn luma(color: [f32; 3]) -> f32 {
    0.2126 * color[0] + 0.7152 * color[1] + 0.0722 * color[2]
}

/// Applies the saturation matrix to a color.
fn saturate(color: [f32; 3], factor: f32) -> [f32; 3] {
    let s = factor;
    [
        (0.213 + 0.787 * s) * color[0]
            + (0.715 - 0.715 * s) * color[1]
            + (0.072 - 0.072 * s) * color[2],
        (0.213 - 0.213 * s) * color[0]
            + (0.715 + 0.285 * s) * color[1]
            + (0.072 - 0.072 * s) * color[2],
        (0.213 - 0.213 * s) * color[0]
            + (0.715 - 0.715 * s) * color[1]
            + (0.072 + 0.928 * s) * color[2],
    ]
    .map(|channel| channel.clamp(0.0, 1.0))
}

/// Applies the hue rotation matrix to a color.
fn hue_rotate(color: [f32; 3], degrees: f32) -> [f32; 3] {
    let radians = degrees.to_radians();
    let (sin, cos) = radians.sin_cos();
    [
        (0.213 + cos * 0.787 - sin * 0.213) * color[0]
            + (0.715 - cos * 0.715 - sin * 0.715) * color[1]
            + (0.072 - cos * 0.072 + sin * 0.928) * color[2],
        (0.213 - cos * 0.213 + sin * 0.143) * color[0]
            + (0.715 + cos * 0.285 + sin * 0.140) * color[1]
            + (0.072 - cos * 0.072 - sin * 0.283) * color[2],
        (0.213 - cos * 0.213 - sin * 0.787) * color[0]
            + (0.715 - cos * 0.715 + sin * 0.715) * color[1]
            + (0.072 + cos * 0.928 + sin * 0.072) * color[2],
    ]
    .map(|channel| channel.clamp(0.0, 1.0))
}

/// Blends source over backdrop with one blend mode, straight alpha.
pub(crate) fn blend_color(mode: BlendMode, source: [u8; 4], backdrop: [u8; 4]) -> [u8; 4] {
    if mode == BlendMode::Normal || source[3] == 0 {
        return source;
    }
    let s = [
        f32::from(source[0]) / 255.0,
        f32::from(source[1]) / 255.0,
        f32::from(source[2]) / 255.0,
    ];
    let b = [
        f32::from(backdrop[0]) / 255.0,
        f32::from(backdrop[1]) / 255.0,
        f32::from(backdrop[2]) / 255.0,
    ];
    let blended = match mode {
        BlendMode::Normal => s,
        BlendMode::Multiply => [b[0] * s[0], b[1] * s[1], b[2] * s[2]],
        BlendMode::Screen => [
            b[0] + s[0] - b[0] * s[0],
            b[1] + s[1] - b[1] * s[1],
            b[2] + s[2] - b[2] * s[2],
        ],
        BlendMode::Overlay => [
            overlay(b[0], s[0]),
            overlay(b[1], s[1]),
            overlay(b[2], s[2]),
        ],
        BlendMode::Darken => [b[0].min(s[0]), b[1].min(s[1]), b[2].min(s[2])],
        BlendMode::Lighten => [b[0].max(s[0]), b[1].max(s[1]), b[2].max(s[2])],
        BlendMode::ColorDodge => [dodge(b[0], s[0]), dodge(b[1], s[1]), dodge(b[2], s[2])],
        BlendMode::ColorBurn => [burn(b[0], s[0]), burn(b[1], s[1]), burn(b[2], s[2])],
        BlendMode::HardLight => [
            hard_light(b[0], s[0]),
            hard_light(b[1], s[1]),
            hard_light(b[2], s[2]),
        ],
        BlendMode::SoftLight => [
            soft_light(b[0], s[0]),
            soft_light(b[1], s[1]),
            soft_light(b[2], s[2]),
        ],
        BlendMode::Difference => [
            (b[0] - s[0]).abs(),
            (b[1] - s[1]).abs(),
            (b[2] - s[2]).abs(),
        ],
        BlendMode::Exclusion => [
            b[0] + s[0] - 2.0 * b[0] * s[0],
            b[1] + s[1] - 2.0 * b[1] * s[1],
            b[2] + s[2] - 2.0 * b[2] * s[2],
        ],
        BlendMode::Hue | BlendMode::Saturation | BlendMode::Color | BlendMode::Luminosity => {
            non_separable(mode, b, s)
        }
    };
    let source_alpha = f32::from(source[3]) / 255.0;
    let backdrop_alpha = f32::from(backdrop[3]) / 255.0;
    let out_alpha = source_alpha + backdrop_alpha * (1.0 - source_alpha);
    if out_alpha <= 0.0 {
        return [0, 0, 0, 0];
    }
    let channel = |index: usize| -> u8 {
        let value = (blended[index] * source_alpha
            + b[index] * backdrop_alpha * (1.0 - source_alpha))
            / out_alpha;
        to_byte(value)
    };
    [channel(0), channel(1), channel(2), to_byte(out_alpha)]
}

/// Overlay helper of the separable blend modes.
fn overlay(backdrop: f32, source: f32) -> f32 {
    if backdrop <= 0.5 {
        2.0 * backdrop * source
    } else {
        1.0 - 2.0 * (1.0 - backdrop) * (1.0 - source)
    }
}

/// Hard-light helper of the separable blend modes.
fn hard_light(backdrop: f32, source: f32) -> f32 {
    overlay(source, backdrop)
}

/// Color-dodge helper.
fn dodge(backdrop: f32, source: f32) -> f32 {
    if backdrop <= 0.0 {
        0.0
    } else if source >= 1.0 {
        1.0
    } else {
        (backdrop / (1.0 - source)).min(1.0)
    }
}

/// Color-burn helper.
fn burn(backdrop: f32, source: f32) -> f32 {
    if backdrop >= 1.0 {
        1.0
    } else if source <= 0.0 {
        0.0
    } else {
        1.0 - ((1.0 - backdrop) / source).min(1.0)
    }
}

/// Soft-light helper.
fn soft_light(backdrop: f32, source: f32) -> f32 {
    if source <= 0.5 {
        backdrop - (1.0 - 2.0 * source) * backdrop * (1.0 - backdrop)
    } else {
        let d = if backdrop <= 0.25 {
            ((16.0 * backdrop - 12.0) * backdrop + 4.0) * backdrop
        } else {
            backdrop.sqrt()
        };
        backdrop + (2.0 * source - 1.0) * (d - backdrop)
    }
}

/// Non-separable blend modes in HSL space.
fn non_separable(mode: BlendMode, backdrop: [f32; 3], source: [f32; 3]) -> [f32; 3] {
    let (bh, bs, bl) = to_hsl(backdrop);
    let (sh, ss, sl) = to_hsl(source);
    let (h, s, l) = match mode {
        BlendMode::Hue => (sh, bs, bl),
        BlendMode::Saturation => (bh, ss, bl),
        BlendMode::Color => (sh, ss, bl),
        _ => (bh, bs, sl),
    };
    from_hsl(h, s, l)
}

/// Converts RGB 0..1 channels to HSL.
fn to_hsl(color: [f32; 3]) -> (f32, f32, f32) {
    let max = color[0].max(color[1]).max(color[2]);
    let min = color[0].min(color[1]).min(color[2]);
    let l = (max + min) / 2.0;
    if (max - min).abs() < 1e-6 {
        return (0.0, 0.0, l);
    }
    let delta = max - min;
    let s = if l > 0.5 {
        delta / (2.0 - max - min)
    } else {
        delta / (max + min)
    };
    let h = if (max - color[0]).abs() < 1e-6 {
        (color[1] - color[2]) / delta + (if color[1] < color[2] { 6.0 } else { 0.0 })
    } else if (max - color[1]).abs() < 1e-6 {
        (color[2] - color[0]) / delta + 2.0
    } else {
        (color[0] - color[1]) / delta + 4.0
    };
    (h / 6.0, s, l)
}

/// Converts HSL to RGB 0..1 channels.
fn from_hsl(h: f32, s: f32, l: f32) -> [f32; 3] {
    if s <= 0.0 {
        return [l, l, l];
    }
    let hue = |p: f32, q: f32, mut t: f32| -> f32 {
        if t < 0.0 {
            t += 1.0;
        }
        if t > 1.0 {
            t -= 1.0;
        }
        if t < 1.0 / 6.0 {
            p + (q - p) * 6.0 * t
        } else if t < 0.5 {
            q
        } else if t < 2.0 / 3.0 {
            p + (q - p) * (2.0 / 3.0 - t) * 6.0
        } else {
            p
        }
    };
    let q = if l < 0.5 {
        l * (1.0 + s)
    } else {
        l + s - l * s
    };
    let p = 2.0 * l - q;
    [
        hue(p, q, h + 1.0 / 3.0),
        hue(p, q, h),
        hue(p, q, h - 1.0 / 3.0),
    ]
}
