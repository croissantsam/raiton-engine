//! Corner shapes: the pixel test of a box with `corner-shape`.
//!
//! Each corner is the square of side `radius` at the corner of the box. A
//! pixel inside that square is tested against the shape of the corner; outside
//! it, the box keeps it. `inset` is the width of a border already stripped
//! from the box: zero is the outer shape of the box, the border width is the
//! inner shape the border band leaves uncovered. The shapes follow CSS Borders
//! 4: a straight cut for `bevel`, a concave quarter circle centred on the
//! corner for `scoop`, the removed corner square for `notch`, a superellipse
//! of exponent four for `squircle`, and no corner at all for `square`.

use crate::rect::Rect;
use zip_layout::CornerShape;

/// Reports whether a pixel is inside a box with shaped corners.
pub(crate) fn inside(
    frame: Rect,
    radius: f32,
    shape: CornerShape,
    inset: f32,
    x: i64,
    y: i64,
) -> bool {
    inside_radii(frame, [[radius, radius]; 4], shape, inset, x, y)
}

/// Reports whether a pixel is inside a box whose four corners have their own
/// horizontal and vertical radius, in top-left, top-right, bottom-right and
/// bottom-left order.
pub(crate) fn inside_radii(
    frame: Rect,
    radii: [[f32; 2]; 4],
    shape: CornerShape,
    inset: f32,
    x: i64,
    y: i64,
) -> bool {
    let left = x - i64::from(frame.x);
    let top = y - i64::from(frame.y);
    let width = i64::from(frame.width);
    let height = i64::from(frame.height);
    if left < 0 || top < 0 || left >= width || top >= height {
        return false;
    }
    let across = left as f32 + 0.5;
    let down = top as f32 + 0.5;
    let width = width as f32;
    let height = height as f32;
    if inset > 0.0
        && (across < inset || down < inset || across > width - inset || down > height - inset)
    {
        return false;
    }
    if shape == CornerShape::Square {
        return true;
    }
    // Test every corner whose radius band holds the pixel. A radius larger
    // than half of a side reaches past the middle of the box, so the corner
    // cannot be chosen by the half of the box the pixel lies in.
    for (corner, radii_corner) in radii.iter().enumerate() {
        let rx = radii_corner[0].max(0.0);
        let ry = radii_corner[1].max(0.0);
        if rx <= 0.0 || ry <= 0.0 {
            continue;
        }
        let (u, v) = match corner {
            0 => (across, down),
            1 => (width - across, down),
            2 => (width - across, height - down),
            _ => (across, height - down),
        };
        if u >= rx + inset || v >= ry + inset {
            continue;
        }
        let inside = match shape {
            CornerShape::Round => {
                if u >= rx || v >= ry {
                    true
                } else if inset <= 0.0 {
                    let a = (rx - u) / rx;
                    let b = (ry - v) / ry;
                    a * a + b * b <= 1.0
                } else if rx <= inset || ry <= inset {
                    false
                } else {
                    let a = (rx - u) / (rx - inset);
                    let b = (ry - v) / (ry - inset);
                    a * a + b * b <= 1.0
                }
            }
            CornerShape::Squircle => {
                if u >= rx || v >= ry {
                    true
                } else {
                    let limit_x = (rx - inset).max(0.0);
                    let limit_y = (ry - inset).max(0.0);
                    limit_x > 0.0
                        && limit_y > 0.0
                        && ((rx - u) / limit_x).powi(4) + ((ry - v) / limit_y).powi(4) <= 1.0
                }
            }
            CornerShape::Bevel => {
                if u >= rx || v >= ry {
                    true
                } else {
                    let extra = if inset > 0.0 {
                        inset * std::f32::consts::SQRT_2 * 0.5 * (1.0 / rx + 1.0 / ry)
                    } else {
                        0.0
                    };
                    u / rx + v / ry >= 1.0 + extra
                }
            }
            CornerShape::Scoop => {
                let limit = 1.0 + inset / rx.min(ry);
                (u / rx) * (u / rx) + (v / ry) * (v / ry) >= limit * limit
            }
            CornerShape::Notch => !(u < rx + inset && v < ry + inset),
            CornerShape::Square => true,
        };
        if !inside {
            return false;
        }
    }
    true
}
