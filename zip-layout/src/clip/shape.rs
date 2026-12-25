//! Readers for the `clip-path` shape functions.

use crate::Length;

mod path;
use crate::types::{Clip, MAX_CLIP_POINTS};
use path::shape_clip;

/// A clip shape with no pixel, for a `rect()` with reversed edges.
fn empty_clip() -> Clip {
    Clip::Polygon {
        points: [[0.0, 0.0]; MAX_CLIP_POINTS],
        count: 3,
    }
}

/// Reads one shape function in the coordinates of its reference box.
pub(super) fn parse_shape(text: &str, width: f32, height: f32, font: f32) -> Option<Clip> {
    let open = text.find('(')?;
    let name = text.get(..open)?.trim();
    let close = text.rfind(')')?;
    let inside = text.get(open + 1..close)?.trim();
    if name.eq_ignore_ascii_case("polygon") {
        polygon_clip(inside, width, height, font)
    } else if name.eq_ignore_ascii_case("circle") {
        circle_clip(inside, width, height, font)
    } else if name.eq_ignore_ascii_case("ellipse") {
        ellipse_clip(inside, width, height, font)
    } else if name.eq_ignore_ascii_case("inset") {
        inset_clip(inside, width, height, font)
    } else if name.eq_ignore_ascii_case("rect") {
        rect_clip(inside, width, height, font)
    } else if name.eq_ignore_ascii_case("xywh") {
        xywh_clip(inside, width, height, font)
    } else if name.eq_ignore_ascii_case("shape") {
        shape_clip(inside, width, height, font)
    } else {
        None
    }
}

/// Finds one keyword word in `text`, case-insensitively, and splits around it.
///
/// The keyword must be a whole word, so `format` never matches `at`.
fn split_keyword<'a>(text: &'a str, keyword: &str) -> Option<(&'a str, &'a str)> {
    let mut start = 0usize;
    for word in text.split_whitespace() {
        let at = text.get(start..)?.find(word)? + start;
        if word.eq_ignore_ascii_case(keyword) {
            let before = text.get(..at)?.trim();
            let after = text.get(at + word.len()..)?.trim();
            return Some((before, after));
        }
        start = at + word.len();
    }
    None
}

/// Reads a `<position>` of one or two coordinates.
///
/// The box keywords `left`, `right`, `top` and `bottom` name the matching
/// edge, and `center` fills the first axis not yet given. A missing axis is
/// the centre of the box. A bare number is not a position, as CSS requires.
fn position(words: &[&str], width: f32, height: f32, font: f32) -> Option<[f32; 2]> {
    if words.len() > 2 {
        // A keyword axis may add one word such as `center left` and still fit
        // in two; anything longer is malformed.
        if words.len() > 3 {
            return None;
        }
    }
    let mut x: Option<f32> = None;
    let mut y: Option<f32> = None;
    let mut rest: Vec<&str> = Vec::new();
    let mut named = 0usize;
    for word in words {
        if word.eq_ignore_ascii_case("left") {
            x = Some(0.0);
            named += 1;
        } else if word.eq_ignore_ascii_case("right") {
            x = Some(width);
            named += 1;
        } else if word.eq_ignore_ascii_case("top") {
            y = Some(0.0);
            named += 1;
        } else if word.eq_ignore_ascii_case("bottom") {
            y = Some(height);
            named += 1;
        } else {
            rest.push(word);
        }
    }
    if named > 2 || rest.len() > 2 {
        return None;
    }
    for word in rest {
        if word.eq_ignore_ascii_case("center") {
            if x.is_none() {
                x = Some(width * 0.5);
            } else if y.is_none() {
                y = Some(height * 0.5);
            } else {
                return None;
            }
        } else if x.is_none() {
            x = Some(coordinate(word, width, font)?);
        } else if y.is_none() {
            y = Some(coordinate(word, height, font)?);
        } else {
            return None;
        }
    }
    Some([x.unwrap_or(width * 0.5), y.unwrap_or(height * 0.5)])
}

/// Splits a shape at the `at` keyword: the sizes first, the centre after.
fn split_at(text: &str) -> (&str, &str) {
    split_keyword(text, "at").unwrap_or((text, ""))
}

/// Splits a value into top level words, keeping math functions whole.
///
/// A space inside `calc(50% - 10px)` does not start a new word, so a position
/// with a math function still has its two coordinates.
fn words(text: &str) -> Vec<&str> {
    let mut out = Vec::new();
    let mut depth = 0_i32;
    let mut start: Option<usize> = None;
    for (index, character) in text.char_indices() {
        match character {
            '(' => {
                depth += 1;
                if start.is_none() {
                    start = Some(index);
                }
            }
            ')' => {
                depth -= 1;
                if start.is_none() {
                    start = Some(index);
                }
            }
            c if c.is_whitespace() && depth <= 0 => {
                if let Some(begin) = start.take() {
                    out.push(&text[begin..index]);
                }
            }
            _ => {
                if start.is_none() {
                    start = Some(index);
                }
            }
        }
    }
    if let Some(begin) = start {
        out.push(&text[begin..]);
    }
    out
}

/// Reads the centre of a circle or an ellipse: `center` when empty.
fn centre(text: &str, width: f32, height: f32, font: f32) -> Option<[f32; 2]> {
    position(&words(text), width, height, font)
}

/// Returns the distances from a point to the four corners of a box.
fn corner_distances(center: [f32; 2], width: f32, height: f32) -> [f32; 4] {
    let [cx, cy] = center;
    let across = [cx, width - cx];
    let down = [cy, height - cy];
    [
        (across[0] * across[0] + down[0] * down[0]).sqrt(),
        (across[1] * across[1] + down[0] * down[0]).sqrt(),
        (across[0] * across[0] + down[1] * down[1]).sqrt(),
        (across[1] * across[1] + down[1] * down[1]).sqrt(),
    ]
}

/// Reads the radius of a circle, including its four size keywords.
///
/// A percentage radius counts against `sqrt(width^2 + height^2) / sqrt(2)`,
/// as CSS Shapes says. `closest-side` and `farthest-side` use the distance to
/// the nearest or farthest side of the box from the centre.
fn circle_radius(word: &str, center: [f32; 2], width: f32, height: f32, font: f32) -> Option<f32> {
    let [cx, cy] = center;
    let sides = [cx, width - cx, cy, height - cy];
    let sides = sides.map(|side| side.max(0.0));
    let distance = (width * width + height * height).sqrt() / std::f32::consts::SQRT_2;
    if word.is_empty() || word.eq_ignore_ascii_case("closest-side") {
        return Some(sides.iter().copied().fold(f32::INFINITY, f32::min));
    }
    if word.eq_ignore_ascii_case("farthest-side") {
        return Some(sides.iter().copied().fold(0.0_f32, f32::max));
    }
    let corners = corner_distances(center, width, height);
    if word.eq_ignore_ascii_case("closest-corner") {
        return Some(corners.iter().copied().fold(f32::INFINITY, f32::min));
    }
    if word.eq_ignore_ascii_case("farthest-corner") {
        return Some(corners.iter().copied().fold(0.0_f32, f32::max));
    }
    coordinate(word, distance, font)
}

/// Reads `circle(radius at center)`.
fn circle_clip(inside: &str, width: f32, height: f32, font: f32) -> Option<Clip> {
    let (radius, at) = split_at(inside);
    let center = centre(at, width, height, font)?;
    let radius = circle_radius(radius.trim(), center, width, height, font)?;
    Some(Clip::Circle { center, radius })
}

/// Reads `ellipse(rx ry at center)`; a missing radius is `closest-side`.
///
/// The corner keywords scale a similar `closest-side` or `farthest-side`
/// ellipse until it touches the nearest or farthest corner, as CSS Shapes
/// says.
fn ellipse_clip(inside: &str, width: f32, height: f32, font: f32) -> Option<Clip> {
    let (radii, at) = split_at(inside);
    let center = centre(at, width, height, font)?;
    let [cx, cy] = center;
    let near = [cx.min(width - cx).max(0.0), cy.min(height - cy).max(0.0)];
    let far = [cx.max(width - cx).max(0.0), cy.max(height - cy).max(0.0)];
    let list = words(radii);
    let across = list.first().copied().unwrap_or("closest-side");
    let down = list.get(1).copied().unwrap_or("closest-side");
    if list.len() > 2 {
        return None;
    }
    let corners = corner_distances(center, width, height);
    let closest_corner = corners.iter().copied().fold(f32::INFINITY, f32::min);
    let farthest_corner = corners.iter().copied().fold(0.0_f32, f32::max);
    let axis = |word: &str, width_base: f32, axis: usize| -> Option<f32> {
        if word.eq_ignore_ascii_case("closest-side") {
            Some(near[axis])
        } else if word.eq_ignore_ascii_case("farthest-side") {
            Some(far[axis])
        } else if word.eq_ignore_ascii_case("closest-corner") {
            Some(closest_corner)
        } else if word.eq_ignore_ascii_case("farthest-corner") {
            Some(farthest_corner)
        } else {
            coordinate(word, width_base, font)
        }
    };
    let rx = axis(across, width, 0)?;
    let ry = axis(down, height, 1)?;
    Some(Clip::Ellipse {
        center,
        radii: [rx, ry],
    })
}

/// Reads the radius of a `round` part, keeping the first value.
///
/// An elliptical `round` radius (`20px / 20px`) uses its first value here;
/// the clip shape stores one corner radius.
fn round_radius(round: Option<&str>, width: f32, height: f32, font: f32) -> f32 {
    let Some(text) = round else {
        return 0.0;
    };
    let first = text
        .split('/')
        .next()
        .unwrap_or("")
        .split_whitespace()
        .next()
        .unwrap_or("0");
    coordinate(first, width.min(height), font)
        .unwrap_or(0.0)
        .max(0.0)
}

/// Reads `inset(top right bottom left)`, with the margin rule for one to four
/// values and the optional `round` corner radius.
fn inset_clip(inside: &str, width: f32, height: f32, font: f32) -> Option<Clip> {
    let (head, round) = match split_keyword(inside, "round") {
        Some((head, radius)) => (head, Some(radius)),
        None => (inside, None),
    };
    let radius = round_radius(round, width, height, font);
    let words: Vec<&str> = head.split_whitespace().collect();
    let sides: [&str; 4] = match words.as_slice() {
        [one] => [one, one, one, one],
        [across, down] => [across, down, across, down],
        [top, across, bottom] => [top, across, bottom, across],
        [top, right, bottom, left] => [top, right, bottom, left],
        _ => return None,
    };
    let top = coordinate(sides[0], height, font)?;
    let right = coordinate(sides[1], width, font)?;
    let bottom = coordinate(sides[2], height, font)?;
    let left = coordinate(sides[3], width, font)?;
    Some(Clip::Inset {
        left,
        top,
        right,
        bottom,
        radius,
    })
}

/// Reads `rect(top right bottom left)`, whose edges are coordinates from the
/// top left of the reference box. `auto` takes the opposite edge.
fn rect_clip(inside: &str, width: f32, height: f32, font: f32) -> Option<Clip> {
    let (head, round) = match split_keyword(inside, "round") {
        Some((head, radius)) => (head, Some(radius)),
        None => (inside, None),
    };
    let radius = round_radius(round, width, height, font);
    let words: Vec<&str> = head.split_whitespace().collect();
    let [top, right, bottom, left] = words.as_slice() else {
        return None;
    };
    let top = edge(top, height, 0.0, font)?;
    let right = edge(right, width, width, font)?;
    let bottom = edge(bottom, height, height, font)?;
    let left = edge(left, width, 0.0, font)?;
    if right <= left || bottom <= top {
        return Some(empty_clip());
    }
    Some(Clip::Inset {
        left,
        top,
        right: width - right,
        bottom: height - bottom,
        radius,
    })
}

/// Reads `xywh(x y width height)`, with its origin at the reference box top
/// left.
fn xywh_clip(inside: &str, width: f32, height: f32, font: f32) -> Option<Clip> {
    let (head, round) = match split_keyword(inside, "round") {
        Some((head, radius)) => (head, Some(radius)),
        None => (inside, None),
    };
    let radius = round_radius(round, width, height, font);
    let words: Vec<&str> = head.split_whitespace().collect();
    let [x, y, w, h] = words.as_slice() else {
        return None;
    };
    let x = coordinate(x, width, font)?;
    let y = coordinate(y, height, font)?;
    let w = coordinate(w, width, font)?;
    let h = coordinate(h, height, font)?;
    if w <= 0.0 || h <= 0.0 {
        return Some(empty_clip());
    }
    Some(Clip::Inset {
        left: x,
        top: y,
        right: width - x - w,
        bottom: height - y - h,
        radius,
    })
}

/// Reads one edge of `rect()`: a coordinate or `auto`.
fn edge(word: &str, base: f32, automatic: f32, font: f32) -> Option<f32> {
    if word.eq_ignore_ascii_case("auto") {
        Some(automatic)
    } else {
        coordinate(word, base, font)
    }
}

/// Reads `polygon(...)`: its corners in path order.
///
/// A leading `round` part is dropped, and a one-word fill rule such as
/// `evenodd` names no point.
fn polygon_clip(inside: &str, width: f32, height: f32, font: f32) -> Option<Clip> {
    let mut points = [[0.0; 2]; MAX_CLIP_POINTS];
    let mut count = 0;
    for part in inside.split(',') {
        let mut words = part.split_whitespace();
        let first = words.next();
        if first.is_some_and(|word| word.eq_ignore_ascii_case("round")) {
            continue;
        }
        let Some(across) = first else {
            continue;
        };
        let Some(down) = words.next() else {
            // A fill rule such as `evenodd` is one word, and it names no point.
            continue;
        };
        let x = coordinate(across, width, font)?;
        let y = coordinate(down, height, font)?;
        *points.get_mut(count)? = [x, y];
        count += 1;
    }
    if count < 3 {
        return None;
    }
    Some(Clip::Polygon { points, count })
}

/// Reads a basic shape as a polygon outline in its reference box.
///
/// Circles and ellipses are sampled at points around their perimeter, and an
/// inset contributes its four corners. Returns `None` when the shape names no
/// form this reader knows or has fewer than three corners.
pub(crate) fn outline(text: &str, width: f32, height: f32, font: f32) -> Option<Vec<[f32; 2]>> {
    let shape = parse_shape(text, width, height, font)?;
    let mut points = Vec::new();
    match shape {
        Clip::Polygon {
            points: path,
            count,
        } => {
            for point in path.iter().take(count.min(MAX_CLIP_POINTS)) {
                points.push(*point);
            }
        }
        Clip::Circle { center, radius } => {
            sample_ellipse(center, [radius, radius], &mut points);
        }
        Clip::Ellipse { center, radii } => {
            sample_ellipse(center, radii, &mut points);
        }
        Clip::Inset {
            left,
            top,
            right,
            bottom,
            ..
        } => {
            let x1 = left;
            let y1 = top;
            let x2 = width - right;
            let y2 = height - bottom;
            points.extend([[x1, y1], [x2, y1], [x2, y2], [x1, y2]]);
        }
    }
    (points.len() >= 3).then_some(points)
}

/// Samples one ellipse perimeter into a fine polygon.
///
/// 256 corners keep the chord within a hundredth of a pixel of the curve at
/// the radii the suite uses, so the sampled outline agrees with a painted
/// circle at pixel centres.
fn sample_ellipse(center: [f32; 2], radii: [f32; 2], points: &mut Vec<[f32; 2]>) {
    if radii[0] <= 0.0 || radii[1] <= 0.0 {
        return;
    }
    let steps = 256usize;
    for step in 0..steps {
        let angle = std::f32::consts::TAU * step as f32 / steps as f32;
        points.push([
            center[0] + radii[0] * angle.cos(),
            center[1] + radii[1] * angle.sin(),
        ]);
    }
}

/// Reads one coordinate of a polygon or shape: a length, a percentage, a
/// font-relative length, a viewport unit, zero or a math function.
///
/// `Length` keeps the unit chain in one place, so `em`, `ex`, `rem`, `calc()`
/// and the other units behave the same here as in a box length. A viewport
/// unit has no viewport here and gives `None`.
fn coordinate(text: &str, base: f32, font: f32) -> Option<f32> {
    let length = Length::read(text, font)?;
    length.resolve(base)
}
