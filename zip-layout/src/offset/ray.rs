//! The ray of `offset-path`: its start, its angle and its length.
//!
//! `ray(<angle> [<size>] [contain] [at <position>])` starts at the offset
//! starting position, which this reader takes as the top-left corner of the
//! box, the value `offset-position: auto` gives. An `at <position>` replaces
//! that start, and its percentages and keywords resolve against the containing
//! block, which is the reference box of the ray.
//!
//! The size keywords measure the distances to the containing block from the
//! start point: `closest-side`, `farthest-side`, `closest-corner`,
//! `farthest-corner` and `sides`, where the ray stops at the side it meets
//! first. When the start point lies outside the containing block, the sides
//! count as lines that extend out to infinity, so a distance to a side never
//! turns negative. `contain` then shortens the ray by half the larger side of
//! the box, so the box stays inside the containing block at 100%.

use super::Place;
use super::measure;

/// A ray: where it starts, its direction and its length.
pub(super) struct Ray {
    /// Start of the ray in viewport pixels, from `at <position>` or from the
    /// offset starting position of the page.
    pub(super) start: [f32; 2],
    /// Direction of the ray, clockwise from the `x` axis.
    pub(super) angle: f32,
    /// Length of the ray in pixels, infinite when the containing block is
    /// unknown.
    pub(super) length: f32,
}

/// Reads `ray(<angle> [<size>] [contain] [at <position>])`.
pub(super) fn ray(text: &str, place: Place, fallback: [f32; 2]) -> Option<Ray> {
    let inner = text.trim().strip_prefix("ray(")?.strip_suffix(')')?;
    let (body, start) = match split_at(inner) {
        Some((body, position)) => {
            let [x, y, width, height] =
                place
                    .containing
                    .unwrap_or([place.x, place.y, place.width, place.height]);
            let point = measure::position(position, width, height)?;
            (body, Some([x + point[0], y + point[1]]))
        }
        None => (inner.trim(), None),
    };
    let mut words = body.split_whitespace();
    let direction = angle(words.next()?)? - std::f32::consts::FRAC_PI_2;
    let mut size = None;
    let mut contain = false;
    for word in words {
        if word.eq_ignore_ascii_case("contain") {
            contain = true;
            continue;
        }
        size = Some(word.to_ascii_lowercase());
    }
    let point = start.unwrap_or(fallback);
    let length = match size.as_deref() {
        Some("closest-side") => closest_side(point, place.containing)?,
        Some("farthest-side") => farthest_side(point, place.containing)?,
        Some("closest-corner") => corners(point, place.containing)?
            .into_iter()
            .fold(f32::INFINITY, f32::min),
        Some("farthest-corner") => corners(point, place.containing)?
            .into_iter()
            .fold(0.0, f32::max),
        Some("sides") | None => sides(point, place.containing, direction)?,
        Some(_) => return None,
    };
    // `contain` shrinks the ray by half the larger side of the box.
    let length = if contain {
        (length - place.width.max(place.height) / 2.0).max(0.0)
    } else {
        length
    };
    Some(Ray {
        start: point,
        angle: direction,
        length,
    })
}

/// Splits a ray value on its `at <position>` part, ignoring ASCII case.
fn split_at(text: &str) -> Option<(&str, &str)> {
    let lower = text.to_ascii_lowercase();
    let index = lower.find(" at ")?;
    let body = text.get(..index)?.trim();
    let position = text.get(index + 4..)?.trim();
    Some((body, position))
}

/// Returns the four distances from a point to the side lines of a box.
///
/// A point outside the box gets the distance to the line, not a negative
/// number, because the sides of a containing block count as extending out to
/// infinity.
fn edges(containing: [f32; 4], point: [f32; 2]) -> [f32; 4] {
    let [x, y, width, height] = containing;
    [
        (point[0] - x).abs(),
        (point[1] - y).abs(),
        (x + width - point[0]).abs(),
        (y + height - point[1]).abs(),
    ]
}

/// Returns the distance from a point to the closest side of a box.
fn closest_side(point: [f32; 2], containing: Option<[f32; 4]>) -> Option<f32> {
    Some(
        edges(containing?, point)
            .into_iter()
            .fold(f32::INFINITY, f32::min),
    )
}

/// Returns the distance from a point to the farthest side of a box.
fn farthest_side(point: [f32; 2], containing: Option<[f32; 4]>) -> Option<f32> {
    Some(edges(containing?, point).into_iter().fold(0.0, f32::max))
}

/// Returns the four distances from a point to the corners of a box.
fn corners(point: [f32; 2], containing: Option<[f32; 4]>) -> Option<[f32; 4]> {
    let [x, y, width, height] = containing?;
    Some([
        distance(point, [x, y]),
        distance(point, [x + width, y]),
        distance(point, [x, y + height]),
        distance(point, [x + width, y + height]),
    ])
}

/// Returns the distance between two points.
fn distance(from: [f32; 2], to: [f32; 2]) -> f32 {
    let (dx, dy) = (to[0] - from[0], to[1] - from[1]);
    (dx * dx + dy * dy).sqrt()
}

/// Returns where a ray of that direction leaves the containing block.
///
/// Every side counts as a line that extends out to infinity, so a start point
/// on a side gets the distance to the line the ray crosses, never a negative
/// number: a ray that leaves from a corner runs to the opposite side. A start
/// point outside the containing block gives zero, as CSS says, because the ray
/// does not cross the box at all.
fn sides(point: [f32; 2], containing: Option<[f32; 4]>, angle: f32) -> Option<f32> {
    let containing = containing?;
    let [x, y, width, height] = containing;
    let outside = point[0] < x - 1.0e-3
        || point[1] < y - 1.0e-3
        || point[0] > x + width + 1.0e-3
        || point[1] > y + height + 1.0e-3;
    if outside {
        return Some(0.0);
    }
    let [left, top, right, bottom] = edges(containing, point);
    let (cos, sin) = (angle.cos(), angle.sin());
    let mut best = f32::INFINITY;
    for (distance, direction) in [(left, -cos), (right, cos), (top, -sin), (bottom, sin)] {
        if direction > 1.0e-6 {
            best = best.min(distance / direction);
        }
    }
    Some(if best.is_finite() { best } else { 0.0 })
}

/// Reads `offset-distance` as a distance in pixels along the path.
///
/// A percentage of the path length is wrapped on a closed path and clamped on
/// an open one, as CSS says.
pub(super) fn travel(text: &str, length: f32, place: Place, closed: bool) -> Option<f32> {
    let word = text.trim();
    let value = if word.is_empty() || word.eq_ignore_ascii_case("auto") {
        0.0
    } else if let Some(percent) = word.strip_suffix('%') {
        percent.trim().parse::<f32>().ok()? / 100.0 * length
    } else {
        length_of(word, place)?
    };
    if !value.is_finite() {
        return None;
    }
    if length <= 0.0 {
        return Some(0.0);
    }
    if closed {
        Some(value.rem_euclid(length))
    } else {
        Some(value.clamp(0.0, length))
    }
}

/// Returns one length in CSS pixels, against the font size of the element.
fn length_of(word: &str, place: Place) -> Option<f32> {
    let word = word.trim();
    if let Some(pixels) = crate::pixel(word) {
        return Some(pixels);
    }
    for (suffix, unit) in [
        ("rem", crate::ROOT_FONT),
        ("em", place.font),
        ("ch", place.font),
    ] {
        if let Some(number) = word.strip_suffix(suffix) {
            return number.trim().parse::<f32>().ok().map(|value| value * unit);
        }
    }
    None
}

/// Reads an angle in radians: `deg`, `rad`, `grad` or `turn`, or a bare zero.
pub(super) fn angle(word: &str) -> Option<f32> {
    let word = word.trim();
    if word == "0" || word == "0.0" {
        return Some(0.0);
    }
    for (suffix, factor) in [
        ("deg", std::f32::consts::PI / 180.0),
        ("grad", std::f32::consts::PI / 200.0),
        ("turn", std::f32::consts::TAU),
        ("rad", 1.0),
    ] {
        if let Some(value) = word.strip_suffix(suffix) {
            return value.trim().parse::<f32>().ok().map(|value| value * factor);
        }
    }
    None
}
