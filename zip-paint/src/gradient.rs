//! The background gradient of one box, and of the canvas it propagates to.
//!
//! A gradient is painted over the background color of its box, inside the
//! border box, before the border frame. The geometry and the color stops come
//! from layout, which reads them; this module only turns them into pixels.
//!
//! A linear gradient follows a line through the center of the box, and a radial
//! one a ray from its center to its ending shape. A stop position is a fraction
//! of that line or ray. A repeating gradient wraps the position into the span
//! of its stops, so the pattern covers the whole box.
//!
//! Colors interpolate in premultiplied sRGB, which is what CSS asks for: a
//! fully transparent stop never darkens the color next to it.
//!
//! CSS also propagates the background of the root, or of the body when the root
//! has none, to the whole canvas. The propagated gradient keeps the geometry of
//! the box it comes from and covers the canvas, without the corner radius of
//! that box. A box smaller than the viewport does not repeat its image yet,
//! which a background repeat rule will need.

use crate::RgbaImage;
use crate::rect::{self, Rect};
use zip_layout::{CornerShape, Gradient};

/// Paints a gradient over `area` with the geometry of the unclipped box `line`.
///
/// No stop paints nothing, so a box with no gradient keeps its background, and
/// one stop paints that color, as a gradient with two equal stops does.
pub(crate) fn paint_in(
    image: &mut RgbaImage,
    area: Rect,
    line: Rect,
    gradient: &Gradient,
    radius: f32,
    shape: CornerShape,
) {
    let radii = line.radii([[radius, radius]; 4], 0.0);
    paint_in_radii(image, area, line, gradient, radii, shape);
}

/// Paints a gradient with per-corner radii.
pub(crate) fn paint_in_radii(
    image: &mut RgbaImage,
    area: Rect,
    line: Rect,
    gradient: &Gradient,
    radii: [[f32; 2]; 4],
    shape: CornerShape,
) {
    paint_in_shape(image, area, line, line, gradient, radii, shape);
}

/// Paints a gradient over `area` with the geometry of `line`, clipped by the
/// shaped corners of `shape_frame`.
pub(crate) fn paint_in_shape(
    image: &mut RgbaImage,
    area: Rect,
    line: Rect,
    shape_frame: Rect,
    gradient: &Gradient,
    radii: [[f32; 2]; 4],
    shape: CornerShape,
) {
    let stops = gradient.stops();
    match stops {
        [] => {}
        [only] => rect::fill_radii(image, shape_frame, area, only.color, radii, shape),
        _ => raster(image, area, line, shape_frame, gradient, radii, shape),
    }
}

/// Paints a gradient tile clipped by the shaped corners of `shape_frame`.
pub(crate) fn paint_tile_in_shape(
    image: &mut RgbaImage,
    area: Rect,
    tile: Rect,
    gradient: &Gradient,
    shape_frame: Rect,
    radii: [[f32; 2]; 4],
    shape: CornerShape,
) {
    if area.is_empty() || tile.is_empty() {
        return;
    }
    match gradient.stops() {
        [] => {}
        [only] => rect::fill_radii(image, shape_frame, area, only.color, radii, shape),
        _ => raster(image, area, tile, shape_frame, gradient, radii, shape),
    }
}

/// Paints the gradient of the root or body background over the whole canvas.
///
/// `line` is the box that declares the gradient: it gives the geometry of the
/// line or the ray. `area` is what to cover, which is the canvas.
pub(crate) fn paint_canvas(image: &mut RgbaImage, area: Rect, line: Rect, gradient: &Gradient) {
    let stops = gradient.stops();
    match stops {
        [] => {}
        [only] => rect::paint(image, area, only.color),
        _ => raster(
            image,
            area,
            line,
            line,
            gradient,
            [[0.0; 2]; 4],
            CornerShape::Round,
        ),
    }
}

/// Paints one gradient, linear or radial, pixel by pixel.
///
/// `area` is the region to cover and `line` the box whose geometry the stops
/// follow. A positive `radius` clips the result to the rounded corners of
/// `line`, which is what a box with a corner radius needs.
fn raster(
    image: &mut RgbaImage,
    area: Rect,
    line: Rect,
    shape_frame: Rect,
    gradient: &Gradient,
    radii: [[f32; 2]; 4],
    shape: CornerShape,
) {
    if gradient.is_conic() {
        conic(image, area, line, shape_frame, gradient, radii, shape);
    } else if gradient.radial_geometry().is_some() {
        radial(image, area, line, shape_frame, gradient, radii, shape);
    } else {
        linear(image, area, line, shape_frame, gradient, radii, shape);
    }
}

/// Paints a conic gradient around the centre of its box.
///
/// A position turns clockwise from the top of the box, and `angle_deg` moves
/// the start of the cone the same way. The centre pixel takes the start of the
/// cone, because it has no direction of its own.
fn conic(
    image: &mut RgbaImage,
    area: Rect,
    line: Rect,
    shape_frame: Rect,
    gradient: &Gradient,
    radii: [[f32; 2]; 4],
    shape: CornerShape,
) {
    let width = line.width as f32;
    let height = line.height as f32;
    if width.is_nan() || height.is_nan() || width <= 0.0 || height <= 0.0 {
        return;
    }
    let (center_x, center_y) = match gradient.conic_center() {
        Some((across, down)) => (
            line.x as f32 + across * width,
            line.y as f32 + down * height,
        ),
        None => (line.x as f32 + width / 2.0, line.y as f32 + height / 2.0),
    };
    // `from <angle>` turns the cone clockwise, so a screen angle meets the
    // stop at `turn - from`, not at `turn + from`.
    let start = -gradient.angle_deg / 360.0;
    paint_area(image, area, shape_frame, radii, shape, |x, y| {
        let across = x as f32 + 0.5 - center_x;
        let down = y as f32 + 0.5 - center_y;
        if across == 0.0 && down == 0.0 {
            return sample(gradient, start.rem_euclid(1.0));
        }
        let turn = across.atan2(-down) / std::f32::consts::TAU;
        sample(gradient, (turn + start).rem_euclid(1.0))
    });
}

/// Paints a linear gradient along its line, through the center of the box.
fn linear(
    image: &mut RgbaImage,
    area: Rect,
    line: Rect,
    shape_frame: Rect,
    gradient: &Gradient,
    radii: [[f32; 2]; 4],
    shape: CornerShape,
) {
    let width = line.width as f32;
    let height = line.height as f32;
    let radians = f64::from(gradient.angle_deg).to_radians();
    let (sin, cos) = radians.sin_cos();
    // The angle grows clockwise from `to top`, and the image grows downwards.
    let across = sin as f32;
    let down = -cos as f32;
    let length = width * across.abs() + height * down.abs();
    if length.is_nan() || length <= 0.0 {
        return;
    }
    let center_x = line.x as f32 + width / 2.0;
    let center_y = line.y as f32 + height / 2.0;

    paint_area(image, area, shape_frame, radii, shape, |x, y| {
        let pixel_x = x as f32 + 0.5;
        let pixel_y = y as f32 + 0.5;
        let offset = (pixel_x - center_x) * across + (pixel_y - center_y) * down;
        sample(gradient, 0.5 + offset / length)
    });
}

/// Paints a radial gradient from the center of its box to its ending shape.
///
/// The distance is normalized by the radius of each axis, so a circle in device
/// pixels and an ellipse that keeps the aspect of the box both give a distance
/// of 1 on their ending shape.
fn radial(
    image: &mut RgbaImage,
    area: Rect,
    line: Rect,
    shape_frame: Rect,
    gradient: &Gradient,
    radii: [[f32; 2]; 4],
    shape: CornerShape,
) {
    let Some(geometry) = gradient.radial_geometry() else {
        return;
    };
    let width = line.width as f32;
    let height = line.height as f32;
    let center_x = line.x as f32 + geometry.center_x * width;
    let center_y = line.y as f32 + geometry.center_y * height;
    let radius_x = geometry.radius_x * width;
    let radius_y = geometry.radius_y * height;
    if radius_x.is_nan() || radius_y.is_nan() || radius_x <= 0.0 || radius_y <= 0.0 {
        return;
    }

    paint_area(image, area, shape_frame, radii, shape, |x, y| {
        let across = (x as f32 + 0.5 - center_x) / radius_x;
        let down = (y as f32 + 0.5 - center_y) / radius_y;
        sample(gradient, across.hypot(down))
    });
}

/// Paints every pixel of `area` that the rounded corners of `line` keep.
fn paint_area(
    image: &mut RgbaImage,
    area: Rect,
    shape_frame: Rect,
    radii: [[f32; 2]; 4],
    shape: CornerShape,
    color: impl Fn(i64, i64) -> [u8; 4],
) {
    for row in 0..area.height {
        for column in 0..area.width {
            let x = i64::from(area.x) + i64::from(column);
            let y = i64::from(area.y) + i64::from(row);
            if !rect::inside(area, 0.0, x, y) {
                continue;
            }
            if radii
                .iter()
                .any(|corner| corner[0] > 0.0 && corner[1] > 0.0)
                && !rect::inside_radii(shape_frame, radii, shape, x, y)
            {
                continue;
            }
            let (Ok(px), Ok(py)) = (u32::try_from(x), u32::try_from(y)) else {
                continue;
            };
            rect::set(image, px, py, color(x, y));
        }
    }
}

/// Returns the color of a gradient at one position, between 0 and 1.
///
/// A position outside the first and last stop takes their color. A repeating
/// gradient first moves the position back into the span of its stops, so the
/// same sequence covers the whole line or ray.
fn sample(gradient: &Gradient, position: f32) -> [u8; 4] {
    let stops = gradient.stops();
    let Some(first) = stops.first() else {
        return [0, 0, 0, 0];
    };
    let last = stops.last().copied().unwrap_or(*first);
    let mut position = if position.is_finite() { position } else { 0.0 };
    if gradient.is_repeating() {
        let span = last.position - first.position;
        if span.is_nan() || span <= 0.0 {
            return last.color;
        }
        position = first.position + (position - first.position).rem_euclid(span);
    } else {
        position = position.clamp(0.0, 1.0);
    }
    // A boundary shared by two stops takes the later stop, which is what a
    // two-position stop asks for. Float geometry can land a hair off a stop
    // position, so snap to one within rounding distance first.
    for stop in stops {
        if (position - stop.position).abs() < 1e-5 {
            position = stop.position;
            break;
        }
    }
    if position < first.position {
        return first.color;
    }
    for (index, pair) in stops.windows(2).enumerate() {
        let (from, to) = (pair[0], pair[1]);
        if position < to.position {
            let span = to.position - from.position;
            let ratio = if span > 0.0 {
                (position - from.position) / span
            } else {
                1.0
            };
            return gradient.mix_pair(index, index + 1, ratio);
        }
    }
    last.color
}
