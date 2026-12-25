//! Reading `offset-path` into the matrix that moves a box along it.
//!
//! The reader turns `offset-path`, `offset-distance` and `offset-rotate` into
//! the affine map that the painter already applies: the box goes to the point
//! of the path at that distance, and turns to the tangent of the path there.
//! CSS applies this map before `transform`, so `style.rs` composes the two.
//!
//! Three shapes are read: a ray, `ray(<angle> [closest-side|farthest-side|
//! sides] [contain] [at <position>])`, a `path()` of drawing commands, and a
//! `<basic-shape>` (`circle`, `ellipse`, `inset`, `rect`, `xywh`, `polygon`,
//! `shape()`). An `url()` and a form of a shape that this reader does not know
//! give no matrix at all, never a partial one, because a wrong matrix paints a
//! wrong page.
//!
//! The two kinds of path measure their coordinates from different origins, so
//! this module keeps them apart. A `path()` is written against the element's
//! own position, which is what `offset-position: auto` means: a point `(0, 0)`
//! is the top-left corner of the box. A `<basic-shape>` is drawn in the
//! coordinates of its reference box, the containing block: its `at center` is
//! the middle of the containing block, not of the box. Both are then placed
//! against the position of the box, which is what CSS does.
//!
//! In every case the anchor of the box lands on the point of the path, which
//! is why the translation that `pivot` builds is the point minus the anchor,
//! not the point alone. The anchor is `offset-anchor` when the page declares
//! one, and `transform-origin` otherwise.
//!
//! The path starts at `offset-position`: `normal` is the centre of the
//! containing block for a `ray()` and the position of the box for a `path()` or
//! a shape, `auto` is the position of the box, and a `<position>` is measured in
//! the containing block. A shape without `at` takes that point as its centre.

use crate::types::Transform;
mod anchor;
mod measure;
mod path;
mod polyline;
mod ray;
mod shape;

use anchor::anchor;
use ray::{angle, travel};
use zip_style::{ComputedStyle, PropertyId};

/// Where a box sits, so a percentage of a path can resolve.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Place {
    /// Left edge of the border box, in viewport pixels.
    pub(crate) x: f32,
    /// Top edge of the border box, in viewport pixels.
    pub(crate) y: f32,
    /// Width of the border box, in CSS pixels.
    pub(crate) width: f32,
    /// Height of the border box, in CSS pixels.
    pub(crate) height: f32,
    /// Font size of the element, for `em` and `ch`.
    pub(crate) font: f32,
    /// The containing block as `left`, `top`, `width`, `height`, when known.
    pub(crate) containing: Option<[f32; 4]>,
}

/// One point of a path and the direction of the path there.
#[derive(Clone, Copy, Debug)]
pub(super) struct Along {
    /// Offset from the top left of the box, across.
    x: f32,
    /// Offset from the top left of the box, down.
    y: f32,
    /// Tangent of the path at that point, clockwise from the `x` axis.
    angle: f32,
}

/// Returns the matrix of a box that follows an offset path, with its pivot
/// already applied, or `None` when the page declares no path this reader can
/// use.
pub(crate) fn of(style: &ComputedStyle<'_>, place: Place) -> Option<Transform> {
    let declared = without_box(style.get(PropertyId::OffsetPath).trim());
    if declared.is_empty() || declared.eq_ignore_ascii_case("none") {
        return None;
    }
    let distance = style.get(PropertyId::OffsetDistance).trim();
    let rotate = style.get(PropertyId::OffsetRotate).trim();
    let origin = anchor(style, place.width, place.height)?;
    let start = starting(style, place, declared)?;
    // The point is on the path; the angle only turns the box around it, so an
    // `offset-rotate` that overrides the tangent keeps the point on the path.
    let along = if let Some(ray) = ray::ray(declared, place, start) {
        if !ray.length.is_finite() {
            return None;
        }
        let travelled = travel(distance, ray.length, place, false)?;
        Along {
            x: ray.start[0] + travelled * ray.angle.cos() - place.x - origin[0],
            y: ray.start[1] + travelled * ray.angle.sin() - place.y - origin[1],
            angle: ray.angle,
        }
    } else {
        along(declared, distance, place, origin, start)?
    };
    let angle = rotate_angle(rotate, along.angle)?;
    Some(pivot(along, angle, origin))
}

/// Returns where the offset path begins, in viewport pixels.
///
/// `normal` is the centre of the containing block for a `ray()` and the
/// position of the box for any other path, `auto` is the position of the box,
/// and a `<position>` is measured in the containing block. A percentage of the
/// containing block needs it, so a page without one answers nothing.
fn starting(style: &ComputedStyle<'_>, place: Place, declared: &str) -> Option<[f32; 2]> {
    let text = style.get(PropertyId::OffsetPosition).trim();
    if text.is_empty() || text.eq_ignore_ascii_case("auto") {
        return Some([place.x, place.y]);
    }
    if text.eq_ignore_ascii_case("normal") {
        // A `path()` writes its points around the box itself, so `normal`
        // leaves it where it stands. A ray and a shape measure from the
        // containing block, whose centre is the default start.
        if path::polyline(declared).is_some() {
            return Some([place.x, place.y]);
        }
        let [x, y, width, height] = containing(place);
        return Some([x + width / 2.0, y + height / 2.0]);
    }
    let [x, y, width, height] = containing(place);
    let point = measure::position(text, width, height)?;
    Some([x + point[0], y + point[1]])
}

/// Returns the containing block as `left`, `top`, `width`, `height`.
///
/// Without one, the box stands in for it, which keeps a page on the root
/// element usable.
fn containing(place: Place) -> [f32; 4] {
    place
        .containing
        .unwrap_or([place.x, place.y, place.width, place.height])
}

/// Removes a trailing `<coord-box>` keyword from an `offset-path` value.
///
/// The keyword is not read yet: every shape and every ray is measured against
/// the containing block as it arrives, and the box of the containing block is
/// the one the caller knows. A value that is only a box keyword keeps it,
/// because that keyword is the shape then.
fn without_box(text: &str) -> &str {
    let lower = text.to_ascii_lowercase();
    for keyword in ["border-box", "padding-box", "content-box", "margin-box"] {
        let Some(head) = lower.strip_suffix(keyword) else {
            continue;
        };
        let head = head.trim_end();
        if head.ends_with(')') {
            return text.get(..head.len()).unwrap_or(text);
        }
    }
    text
}

/// Returns where a `path()` or a basic shape puts the anchor of the box.
///
/// A `path()` measures its points from the element's own position, so its
/// reference box is the box itself. A basic shape measures them from its
/// reference box, the containing block, and the box is then placed against its
/// own position inside that block.
fn along(
    declared: &str,
    distance: &str,
    place: Place,
    origin: [f32; 2],
    start: [f32; 2],
) -> Option<Along> {
    let (reference, outline) = match path::polyline(declared) {
        // A `path()` writes its points from the offset starting position.
        Some(outline) => (start, outline),
        None => {
            let (reference, width, height) = reference_box(place);
            // A shape without `at` is centred on the offset starting position.
            let centre = [start[0] - reference[0], start[1] - reference[1]];
            let outline = shape::outline(declared, width, height, centre)?;
            (reference, outline)
        }
    };
    let travelled = travel(distance, outline.total(), place, outline.is_closed())?;
    let point = outline.at(travelled)?;
    Some(Along {
        x: reference[0] + point.x - place.x - origin[0],
        y: reference[1] + point.y - place.y - origin[1],
        angle: point.angle,
    })
}

/// Returns the origin and the size of the reference box of a shape.
///
/// The containing block is the reference box of a basic shape. Without one,
/// the box itself is the reference, which keeps a page on the root element
/// usable.
fn reference_box(place: Place) -> ([f32; 2], f32, f32) {
    match place.containing {
        Some([x, y, width, height]) => ([x, y], width, height),
        None => ([place.x, place.y], place.width, place.height),
    }
}

/// Builds the matrix that puts the box at `along` and turns it to `angle`
/// around `origin`.
///
/// The box rotates about its own origin, which sits on the point of the path,
/// so the point itself is not turned: it is added after the rotation.
fn pivot(along: Along, angle: f32, origin: [f32; 2]) -> Transform {
    // A flattened curve gives tangents that miss a right angle by rounding.
    // Snapping them keeps an axis-aligned move on the fast mapped paint path,
    // which keeps rounded corners and background layers intact.
    let quarter = core::f32::consts::FRAC_PI_2;
    let snapped = (angle / quarter).round() * quarter;
    let angle = if (angle - snapped).abs() < 1.0e-4 {
        snapped
    } else {
        angle
    };
    let (sin, cos) = angle.sin_cos();
    let (sin, cos) = if sin.abs() < 1.0e-4 {
        (0.0, if cos < 0.0 { -1.0 } else { 1.0 })
    } else if cos.abs() < 1.0e-4 {
        (if sin < 0.0 { -1.0 } else { 1.0 }, 0.0)
    } else {
        (sin, cos)
    };
    let (a, b, c, d) = (cos, sin, -sin, cos);
    let (x, y) = (origin[0], origin[1]);
    Transform {
        a,
        b,
        c,
        d,
        e: along.x + x - (a * x + c * y),
        f: along.y + y - (b * x + d * y),
        origin,
    }
}

/// Reads `offset-rotate` against the tangent of the path.
///
/// `auto` turns the box to the tangent, `reverse` turns it the other way, a
/// bare angle replaces the tangent and `auto <angle>` adds to it.
fn rotate_angle(text: &str, tangent: f32) -> Option<f32> {
    let text = text.trim();
    if text.is_empty() || text.eq_ignore_ascii_case("auto") {
        return Some(tangent);
    }
    if let Some(rest) = text
        .strip_prefix("reverse")
        .or_else(|| text.strip_prefix("REVERSE"))
    {
        let rest = rest.trim();
        let extra = if rest.is_empty() { 0.0 } else { angle(rest)? };
        return Some(tangent + std::f32::consts::PI + extra);
    }
    if let Some(rest) = text
        .strip_prefix("auto")
        .or_else(|| text.strip_prefix("AUTO"))
    {
        let extra = angle(rest.trim())?;
        return Some(tangent + extra);
    }
    angle(text)
}
