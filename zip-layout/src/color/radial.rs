//! Readers for the shape, centre and ray of a radial gradient.

use super::calc;
use super::syntax::{split_once_keyword, split_values};
use super::{GradientContext, Radial, RadialSize};

/// Returns the length of the ray in pixels when the ending shape is a circle.
///
/// An ellipse has a ray of its own for each direction, so a pixel stop
/// position has no single fraction there and stays unread.
pub(super) fn radial_ray(shape: Radial, width: f32, _height: f32) -> Option<f32> {
    let across = shape.radius_x * width;
    (across.is_finite() && across > 0.0).then_some(across)
}

/// Reads the prelude of a radial gradient: the ending shape and its centre.
///
/// The forms read are an optional `circle` or `ellipse`, an optional size
/// keyword, one pixel radius (which makes a circle), and an optional `at`
/// position in pixels, percentages or `center`. An empty prelude is the CSS
/// default: an ellipse that meets the farthest corner, centred.
pub(super) fn radial_shape(
    text: &str,
    width: f32,
    height: f32,
    context: GradientContext,
) -> Option<Radial> {
    let (shape_text, position_text) = match split_once_keyword(text, "at") {
        Some((shape, position)) => (shape, Some(position)),
        None => (text, None),
    };
    let (center_x, center_y) = radial_center(position_text, width, height, context)?;

    let mut circle = false;
    let mut size = RadialSize::FarthestCorner;
    let mut lengths = [0.0_f32; 2];
    let mut count = 0;
    for token in split_values(shape_text) {
        if token.eq_ignore_ascii_case("circle") {
            circle = true;
        } else if token.eq_ignore_ascii_case("ellipse") {
            circle = false;
        } else if let Some(keyword) = RadialSize::read(token) {
            size = keyword;
        } else {
            if token.contains('%') {
                return None;
            }
            *lengths.get_mut(count)? =
                calc::eval_px(token, 0.0, context.font as f64, context.line_height as f64)? as f32;
            count += 1;
        }
    }

    let (radius_x, radius_y) = match (circle, count) {
        // One radius names a circle, as CSS says.
        (_, 1) => (lengths[0] / width, lengths[0] / height),
        (true, 2) => return None,
        (false, 2) => (lengths[0] / width, lengths[1] / height),
        _ => radial_radii(center_x, center_y, circle, size, width, height)?,
    };
    if !(radius_x.is_finite() && radius_y.is_finite()) || radius_x <= 0.0 || radius_y <= 0.0 {
        return None;
    }
    Some(Radial {
        center_x,
        center_y,
        radius_x,
        radius_y,
    })
}

/// Returns the radii of an ending shape, in fractions of the box.
///
/// A circle has equal radii in device pixels, so its fractions differ with the
/// aspect of the box; an ellipse keeps the aspect of the box.
fn radial_radii(
    center_x: f32,
    center_y: f32,
    circle: bool,
    size: RadialSize,
    width: f32,
    height: f32,
) -> Option<(f32, f32)> {
    let left = center_x * width;
    let top = center_y * height;
    let right = width - left;
    let bottom = height - top;
    if circle {
        let sides = [left, right, top, bottom];
        let corners = [
            left.hypot(top),
            right.hypot(top),
            left.hypot(bottom),
            right.hypot(bottom),
        ];
        let radius = match size {
            RadialSize::FarthestCorner => corners.iter().copied().fold(0.0, f32::max),
            RadialSize::FarthestSide => sides.iter().copied().fold(0.0, f32::max),
            RadialSize::ClosestSide => sides.iter().copied().fold(f32::INFINITY, f32::min),
            RadialSize::ClosestCorner => corners.iter().copied().fold(f32::INFINITY, f32::min),
        };
        return Some((radius / width, radius / height));
    }
    match size {
        RadialSize::FarthestCorner | RadialSize::ClosestCorner => {
            let corners = [
                (left / width).hypot(top / height),
                (right / width).hypot(top / height),
                (left / width).hypot(bottom / height),
                (right / width).hypot(bottom / height),
            ];
            let scale = match size {
                RadialSize::FarthestCorner => corners.iter().copied().fold(0.0, f32::max),
                _ => corners.iter().copied().fold(f32::INFINITY, f32::min),
            };
            Some((scale, scale))
        }
        RadialSize::FarthestSide => Some(((left.max(right)) / width, (top.max(bottom)) / height)),
        RadialSize::ClosestSide => Some(((left.min(right)) / width, (top.min(bottom)) / height)),
    }
}

/// Reads the centre of a radial gradient, as fractions of the box.
///
/// One value names its own axis and leaves the other at the middle, so `left`
/// is `0` across and `0.5` down. Two values may name the vertical axis first,
/// as `top left` does.
pub(super) fn radial_center(
    text: Option<&str>,
    width: f32,
    height: f32,
    context: GradientContext,
) -> Option<(f32, f32)> {
    let Some(text) = text else {
        return Some((0.5, 0.5));
    };
    let values = split_values(text);
    match values.as_slice() {
        [] => None,
        [only] => {
            if is_vertical(only) {
                Some((0.5, axis_fraction(only, height, context)?))
            } else {
                Some((axis_fraction(only, width, context)?, 0.5))
            }
        }
        [first, second] => {
            if is_vertical(first) && !is_vertical(second) {
                Some((
                    axis_fraction(second, width, context)?,
                    axis_fraction(first, height, context)?,
                ))
            } else {
                Some((
                    axis_fraction(first, width, context)?,
                    axis_fraction(second, height, context)?,
                ))
            }
        }
        _ => None,
    }
}

/// Reports whether a position keyword names the vertical axis.
fn is_vertical(text: &str) -> bool {
    text.eq_ignore_ascii_case("top") || text.eq_ignore_ascii_case("bottom")
}

/// Reads one position of a radial centre: a side keyword, `center`, a
/// percentage or a pixel length along one axis.
fn axis_fraction(text: &str, length: f32, context: GradientContext) -> Option<f32> {
    let text = text.trim();
    if text.eq_ignore_ascii_case("center") {
        return Some(0.5);
    }
    if text.eq_ignore_ascii_case("left") || text.eq_ignore_ascii_case("top") {
        return Some(0.0);
    }
    if text.eq_ignore_ascii_case("right") || text.eq_ignore_ascii_case("bottom") {
        return Some(1.0);
    }
    let pixels = calc::eval_px(
        text,
        length as f64,
        context.font as f64,
        context.line_height as f64,
    )?;
    let value = (pixels / length.max(1.0) as f64) as f32;
    value.is_finite().then_some(value)
}
