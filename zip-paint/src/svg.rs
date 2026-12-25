//! Painting of root SVG documents.
//!
//! The painter fills each subpath with the nonzero winding rule and strokes it
//! with the cap, join and dash the shape declares, at pixel-centre sampling. A
//! shape carries geometry already in viewport pixels and colors with straight
//! alpha, so the painter needs no document and no style.

use crate::RgbaImage;
use crate::asset::{self, Assets};
use crate::rect::blend;
use zip_layout::{
    BlendMode, CornerShape, FontSet, ImageLayer, SvgForeign, SvgGradient, SvgGroup, SvgPattern,
    SvgShape,
};

mod stroke;
use stroke::{StrokeStyle, stroke_path};

/// Paints every SVG shape onto the canvas, in the order given.
pub(crate) fn paint(
    image: &mut RgbaImage,
    shapes: &[SvgShape],
    fonts: &FontSet,
    assets: &Assets<'_>,
) {
    let mut stack: Vec<Option<(RgbaImage, BlendMode, f32)>> = Vec::new();
    for shape in shapes {
        match shape.group {
            SvgGroup::Begin => {
                let layer = RgbaImage::new(image.width(), image.height())
                    .map(|layer| (layer, BlendMode::Normal, 1.0));
                stack.push(layer);
                continue;
            }
            SvgGroup::End { blend, opacity } => {
                if let Some(Some((mut layer, _, _))) = stack.pop() {
                    if let Some(mask) = &shape.mask {
                        apply_mask(&mut layer, mask, fonts, assets);
                    }
                    match stack.last_mut() {
                        Some(Some((parent, _, _))) => {
                            composite_mode(parent, &layer, blend, opacity);
                        }
                        _ => composite_mode(image, &layer, blend, opacity),
                    }
                }
                continue;
            }
            SvgGroup::Shape => {}
        }
        let target = match stack.last_mut() {
            Some(Some((layer, _, _))) => layer,
            _ => image,
        };
        paint_one(target, shape, fonts, assets);
    }
}

/// Paints one shape onto `image`, or onto its isolated group layer.
fn paint_one(image: &mut RgbaImage, shape: &SvgShape, fonts: &FontSet, assets: &Assets<'_>) {
    if shape.group != SvgGroup::Shape {
        return;
    }
    let layered = shape.blend_mode != BlendMode::Normal
        || !shape.filter_ops.is_empty()
        || shape.mask.is_some();
    if !layered {
        paint_shape_only(image, shape, fonts, assets);
        return;
    }
    let Some(mut layer) = RgbaImage::new(image.width(), image.height()) else {
        return;
    };
    paint_shape_only(&mut layer, shape, fonts, assets);
    if !shape.filter_ops.is_empty() {
        let Some(filtered) = crate::filter::svg::apply(&layer, shape) else {
            return;
        };
        layer = filtered;
    }
    if let Some(mask) = &shape.mask {
        apply_mask(&mut layer, mask, fonts, assets);
    }
    composite_layer(image, &layer, shape);
}

/// Paints the content of one shape without blending or masking.
fn paint_shape_only(image: &mut RgbaImage, shape: &SvgShape, fonts: &FontSet, assets: &Assets<'_>) {
    if let Some(foreign) = &shape.foreign {
        paint_foreign(image, foreign, fonts, assets);
        return;
    }
    if let Some(embedded) = &shape.image {
        paint_image(image, embedded, shape.clip, assets);
        return;
    }
    paint_shape(image, shape);
}

/// Multiplies the alpha of a layer by its resolved SVG mask.
fn apply_mask(
    layer: &mut RgbaImage,
    mask: &zip_layout::SvgMask,
    fonts: &FontSet,
    assets: &Assets<'_>,
) {
    let Some(mut canvas) = RgbaImage::new(layer.width(), layer.height()) else {
        return;
    };
    paint(&mut canvas, &mask.shapes, fonts, assets);
    for y in 0..layer.height() {
        for x in 0..layer.width() {
            let Some(pixel) = layer.pixel(x, y) else {
                continue;
            };
            if pixel[3] == 0 {
                continue;
            }
            let factor = canvas.pixel(x, y).map_or(0.0, |mask_pixel| {
                if mask.luminance {
                    let alpha = f32::from(mask_pixel[3]) / 255.0;
                    let luma = (0.2126 * f32::from(mask_pixel[0])
                        + 0.7152 * f32::from(mask_pixel[1])
                        + 0.0722 * f32::from(mask_pixel[2]))
                        / 255.0;
                    luma * alpha
                } else {
                    f32::from(mask_pixel[3]) / 255.0
                }
            });
            let alpha = (f32::from(pixel[3]) * factor).round().clamp(0.0, 255.0) as u8;
            let composed = if alpha == 0 {
                [0, 0, 0, 0]
            } else {
                [pixel[0], pixel[1], pixel[2], alpha]
            };
            layer.set_pixel(x, y, composed);
        }
    }
}

/// Composites one finished layer over `image` with a blend mode and opacity.
fn composite_mode(image: &mut RgbaImage, layer: &RgbaImage, mode: BlendMode, opacity: f32) {
    let opacity = opacity.clamp(0.0, 1.0);
    for y in 0..image.height().min(layer.height()) {
        for x in 0..image.width().min(layer.width()) {
            let Some(pixel) = layer.pixel(x, y) else {
                continue;
            };
            if pixel[3] == 0 {
                continue;
            }
            let mut source = pixel;
            if opacity < 1.0 {
                source[3] = (f32::from(source[3]) * opacity).round() as u8;
                if source[3] == 0 {
                    continue;
                }
            }
            let Some(under) = image.pixel(x, y) else {
                continue;
            };
            let composed = if mode == BlendMode::Normal {
                blend(source, under)
            } else {
                crate::filter::blend_color(mode, source, under)
            };
            image.set_pixel(x, y, composed);
        }
    }
}

/// Paints the laid-out HTML content of one `<foreignObject>` element.
///
/// The content paints onto a transparent layer in its own pixels, then every
/// viewport pixel inside the clip takes the layer pixel its inverse matrix
/// names. The whole foreignObject paints in SVG element order and makes an
/// isolated group, because the layer is opaque to the page below it until the
/// composite.
fn paint_foreign(
    image: &mut RgbaImage,
    foreign: &SvgForeign,
    fonts: &FontSet,
    assets: &Assets<'_>,
) {
    let Some(mut layer) = RgbaImage::new(image.width(), image.height()) else {
        return;
    };
    crate::canvas::paint_into(&mut layer, &foreign.layout, fonts, assets);
    let [a, b, c, d, e, f] = foreign.matrix;
    let determinant = f64::from(a) * f64::from(d) - f64::from(b) * f64::from(c);
    if !determinant.is_finite() || determinant.abs() < 1.0e-9 {
        return;
    }
    let [left, top, right, bottom] =
        foreign
            .clip
            .unwrap_or([0.0, 0.0, image.width() as f32, image.height() as f32]);
    let left = (left.floor() as i64).clamp(0, i64::from(image.width())) as u32;
    let top = (top.floor() as i64).clamp(0, i64::from(image.height())) as u32;
    let right = (right.ceil() as i64).clamp(0, i64::from(image.width())) as u32;
    let bottom = (bottom.ceil() as i64).clamp(0, i64::from(image.height())) as u32;
    let opacity = foreign.opacity.clamp(0.0, 1.0);
    for y in top..bottom {
        for x in left..right {
            let px = x as f32 + 0.5;
            let py = y as f32 + 0.5;
            if let Some([l, t, r, b]) = foreign.clip
                && (px < l || px >= r || py < t || py >= b)
            {
                continue;
            }
            let dx = f64::from(px - e);
            let dy = f64::from(py - f);
            let lx = (f64::from(d) * dx - f64::from(c) * dy) / determinant;
            let ly = (-f64::from(b) * dx + f64::from(a) * dy) / determinant;
            if !lx.is_finite() || !ly.is_finite() || lx < 0.0 || ly < 0.0 {
                continue;
            }
            let (Ok(sx), Ok(sy)) = (
                u32::try_from(lx.floor() as i64),
                u32::try_from(ly.floor() as i64),
            ) else {
                continue;
            };
            let Some(pixel) = layer.pixel(sx, sy) else {
                continue;
            };
            if pixel[3] == 0 {
                continue;
            }
            let mut source = pixel;
            if opacity < 1.0 {
                source[3] = (f32::from(source[3]) * opacity).round() as u8;
                if source[3] == 0 {
                    continue;
                }
            }
            let Some(under) = image.pixel(x, y) else {
                continue;
            };
            let composed = if foreign.blend_mode == BlendMode::Normal {
                blend(source, under)
            } else {
                crate::filter::blend_color(foreign.blend_mode, source, under)
            };
            image.set_pixel(x, y, composed);
        }
    }
}

/// Paints one embedded `<image>` element into its viewport rectangle.
fn paint_image(
    image: &mut RgbaImage,
    embedded: &zip_layout::SvgImage,
    clip: Option<[f32; 4]>,
    assets: &Assets<'_>,
) {
    let Some(resource) = assets.urls.iter().position(|url| url == &embedded.url) else {
        return;
    };
    let Some(source) = assets.images.get(&embedded.url) else {
        return;
    };
    if source.width() == 0 || source.height() == 0 {
        return;
    }
    let mut min = [f32::INFINITY, f32::INFINITY];
    let mut max = [f32::NEG_INFINITY, f32::NEG_INFINITY];
    for corner in &embedded.corners {
        min[0] = min[0].min(corner[0]);
        min[1] = min[1].min(corner[1]);
        max[0] = max[0].max(corner[0]);
        max[1] = max[1].max(corner[1]);
    }
    let width = max[0] - min[0];
    let height = max[1] - min[1];
    if width <= 0.0 || height <= 0.0 {
        return;
    }
    let bounds = [0.0, 0.0, image.width() as f32, image.height() as f32];
    let clip = match clip {
        Some(clip) => [
            clip[0].max(bounds[0]),
            clip[1].max(bounds[1]),
            clip[2].min(bounds[2]),
            clip[3].min(bounds[3]),
        ],
        None => bounds,
    };
    if clip[2] <= clip[0] || clip[3] <= clip[1] {
        return;
    }
    let layer = ImageLayer {
        resource: resource as u32,
        x: min[0],
        y: min[1],
        width,
        height,
        repeat_x: false,
        repeat_y: false,
        clip,
        frame: [min[0], min[1], max[0], max[1]],
        radius: 0.0,
        corner_shape: CornerShape::Round,
        image_rendering: zip_layout::ImageRendering::Auto,
    };
    asset::paint(image, &layer, assets, None);
}

/// Paints the fill and the stroke of one shape.
fn paint_shape(image: &mut RgbaImage, shape: &SvgShape) {
    if let Some(gradient) = &shape.fill_gradient
        && gradient.stops.iter().any(|stop| stop.color[3] > 0)
    {
        fill_with(image, &shape.subpaths, shape.clip, |x, y| {
            gradient_color(gradient, x, y)
        });
    } else if let Some(pattern) = &shape.fill_pattern {
        fill_with(image, &shape.subpaths, shape.clip, |x, y| {
            pattern_color(pattern, x, y)
        });
    } else if let Some(color) = shape.fill.filter(|color| color[3] > 0) {
        fill_with(image, &shape.subpaths, shape.clip, |_, _| color);
    }
    if let Some(stroke) = shape.stroke.filter(|color| color[3] > 0)
        && shape.stroke_width > 0.0
    {
        stroke_path(
            image,
            &shape.subpaths,
            &shape.closed,
            StrokeStyle {
                color: stroke,
                width: shape.stroke_width,
                clip: shape.clip,
                cap: shape.linecap,
                join: shape.linejoin,
                miter_limit: shape.miter_limit.max(1.0),
            },
            &shape.dashes,
            shape.dash_offset,
        );
    }
}

/// Composites the filtered result of one shape over the canvas.
fn composite_layer(image: &mut RgbaImage, filtered: &RgbaImage, shape: &SvgShape) {
    let clip = shape.clip;
    for y in 0..image.height().min(filtered.height()) {
        for x in 0..image.width().min(filtered.width()) {
            let Some(pixel) = filtered.pixel(x, y) else {
                continue;
            };
            if pixel[3] == 0 {
                continue;
            }
            if let Some([left, top, right, bottom]) = clip {
                let px = x as f32 + 0.5;
                let py = y as f32 + 0.5;
                if px < left || px >= right || py < top || py >= bottom {
                    continue;
                }
            }
            let Some(under) = image.pixel(x, y) else {
                continue;
            };
            let composed = if shape.blend_mode == BlendMode::Normal {
                blend(pixel, under)
            } else {
                crate::filter::blend_color(shape.blend_mode, pixel, under)
            };
            image.set_pixel(x, y, composed);
        }
    }
}

/// Returns the color of one linear gradient at one pixel sample point.
fn gradient_color(gradient: &SvgGradient, x: f32, y: f32) -> [u8; 4] {
    let Some(first) = gradient.stops.first() else {
        return [0, 0, 0, 0];
    };
    let t = gradient.a * x + gradient.b * y + gradient.c;
    if t <= first.offset {
        return first.color;
    }
    for pair in gradient.stops.windows(2) {
        let (start, left) = (pair[0].offset, pair[0].color);
        let (end, right) = (pair[1].offset, pair[1].color);
        if t <= end {
            let span = end - start;
            let mix = if span <= 1.0e-6 {
                1.0
            } else {
                ((t - start) / span).clamp(0.0, 1.0)
            };
            let mut color = [0_u8; 4];
            for channel in 0..4 {
                let a = f32::from(left[channel]);
                let b = f32::from(right[channel]);
                color[channel] = (a + (b - a) * mix).round().clamp(0.0, 255.0) as u8;
            }
            return color;
        }
    }
    gradient.stops[gradient.stops.len() - 1].color
}

/// Returns the color of one rectangular pattern at one pixel sample point.
fn pattern_color(pattern: &SvgPattern, x: f32, y: f32) -> [u8; 4] {
    let local_x = pattern.a * x + pattern.c * y + pattern.e;
    let local_y = pattern.b * x + pattern.d * y + pattern.f;
    let tile_x = pattern.origin_x + (local_x - pattern.origin_x).rem_euclid(pattern.tile_width);
    let tile_y = pattern.origin_y + (local_y - pattern.origin_y).rem_euclid(pattern.tile_height);
    for rect in pattern.rects.iter().rev() {
        if tile_x >= rect.x
            && tile_x < rect.x + rect.width
            && tile_y >= rect.y
            && tile_y < rect.y + rect.height
        {
            return rect.color;
        }
    }
    [0, 0, 0, 0]
}

/// Fills all subpaths of one shape with one plain color.
fn fill(image: &mut RgbaImage, subpaths: &[Vec<[f32; 2]>], color: [u8; 4], clip: Option<[f32; 4]>) {
    fill_with(image, subpaths, clip, |_, _| color);
}

/// Fills all subpaths of one shape with the nonzero winding rule.
fn fill_with(
    image: &mut RgbaImage,
    subpaths: &[Vec<[f32; 2]>],
    clip: Option<[f32; 4]>,
    color: impl Fn(f32, f32) -> [u8; 4],
) {
    let mut bounds: Option<(f32, f32, f32, f32)> = None;
    for point in subpaths.iter().flatten() {
        bounds = Some(match bounds {
            None => (point[0], point[1], point[0], point[1]),
            Some((min_x, min_y, max_x, max_y)) => (
                min_x.min(point[0]),
                min_y.min(point[1]),
                max_x.max(point[0]),
                max_y.max(point[1]),
            ),
        });
    }
    let Some((mut min_x, mut min_y, mut max_x, mut max_y)) = bounds else {
        return;
    };
    if let Some([left, top, right, bottom]) = clip {
        min_x = min_x.max(left);
        min_y = min_y.max(top);
        max_x = max_x.min(right);
        max_y = max_y.min(bottom);
        if min_x >= max_x || min_y >= max_y {
            return;
        }
    }
    let left = (min_x.floor() as i64).clamp(0, i64::from(image.width()) - 1) as u32;
    let top = (min_y.floor() as i64).clamp(0, i64::from(image.height()) - 1) as u32;
    let right = (max_x.ceil() as i64).clamp(0, i64::from(image.width())) as u32;
    let bottom = (max_y.ceil() as i64).clamp(0, i64::from(image.height())) as u32;
    // Crossings of the current scanline: (x, winding change as x grows past
    // the crossing). Sorting them once per row turns the per-pixel edge test
    // into a linear walk over the row.
    let mut crossings: Vec<(f32, i32)> = Vec::new();
    for y in top..bottom {
        let sample_y = y as f32 + 0.5;
        crossings.clear();
        let mut total = 0i32;
        for subpath in subpaths {
            if subpath.len() < 2 {
                continue;
            }
            for index in 0..subpath.len() {
                let from = subpath[index];
                let to = subpath[(index + 1) % subpath.len()];
                let crossing = if from[1] <= sample_y && to[1] > sample_y {
                    1i32
                } else if from[1] > sample_y && to[1] <= sample_y {
                    -1i32
                } else {
                    continue;
                };
                let x = from[0] + (to[0] - from[0]) * (sample_y - from[1]) / (to[1] - from[1]);
                crossings.push((x, crossing));
                total += crossing;
            }
        }
        if crossings.is_empty() {
            continue;
        }
        crossings.sort_unstable_by(|a, b| a.0.total_cmp(&b.0));
        let mut winding = total;
        let mut next = 0;
        for x in left..right {
            let sample_x = x as f32 + 0.5;
            while next < crossings.len() && sample_x >= crossings[next].0 {
                winding -= crossings[next].1;
                next += 1;
            }
            if winding == 0 {
                continue;
            }
            if let Some([clip_left, clip_top, clip_right, clip_bottom]) = clip
                && (sample_x < clip_left
                    || sample_x >= clip_right
                    || sample_y < clip_top
                    || sample_y >= clip_bottom)
            {
                continue;
            }
            if let Some(under) = image.pixel(x, y) {
                let result = blend(color(sample_x, sample_y), under);
                image.set_pixel(x, y, result);
            }
        }
    }
}
