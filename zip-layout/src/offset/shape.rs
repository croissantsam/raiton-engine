//! The outline of a basic shape, in the coordinates of its reference box.
//!
//! `offset-path` accepts a `<basic-shape>` as well as a `path()`: `circle`,
//! `ellipse`, `inset`, `rect`, `xywh`, `polygon` and the `shape()` command
//! list. Each one becomes a closed loop here, in the coordinates of the
//! containing block, which is the reference box CSS uses when the value names
//! no other.
//!
//! A circle and an ellipse are sampled: the vertex keeps the exact tangent of
//! its angle, so a distance that lands on a sample turns the box exactly. A
//! rounded corner of `inset` or `rect` (`round …`) is not read, and neither is
//! a curve of `shape()`: those give no path at all rather than a wrong one.

use super::measure::{axis_radius, four, length, position, radius_of};
use super::polyline::Polyline;

/// Number of samples of a circle or of an ellipse.
///
/// A multiple of four, so a quarter of the path lands on a sample and keeps its
/// exact tangent. The count is high because the polygon of the samples must
/// stay inside the pixel of the true curve: at 0.125 degrees of a step, a
/// circle of a thousand pixels deviates by less than a thousandth of a pixel.
const SAMPLES: usize = 2880;

/// Reads one `<basic-shape>` or one box keyword into its outline.
///
/// The outline is closed, because every basic shape is a loop. It answers
/// nothing for a form this reader does not know. `centre` is where the shape
/// sits when the value names no `at <position>`: the offset starting position,
/// in the coordinates of the reference box.
pub(super) fn outline(text: &str, width: f32, height: f32, centre: [f32; 2]) -> Option<Polyline> {
    if let Some(inner) = arguments(text, "circle(") {
        return circle(inner, width, height, centre);
    }
    if let Some(inner) = arguments(text, "ellipse(") {
        return ellipse(inner, width, height, centre);
    }
    if let Some(inner) = arguments(text, "inset(") {
        return inset(inner, width, height);
    }
    if let Some(inner) = arguments(text, "rect(") {
        return rect(inner, width, height);
    }
    if let Some(inner) = arguments(text, "xywh(") {
        return xywh(inner, width, height);
    }
    if let Some(inner) = arguments(text, "polygon(") {
        return polygon(inner, width, height);
    }
    if let Some(inner) = arguments(text, "shape(") {
        return commands(inner, width, height);
    }
    let word = text.trim();
    let box_keyword = ["border-box", "padding-box", "content-box", "margin-box"]
        .iter()
        .any(|keyword| word.eq_ignore_ascii_case(keyword));
    box_keyword.then(|| rectangle(0.0, 0.0, width, height))
}

/// Returns the inside of `name(…)`, ignoring ASCII case.
fn arguments<'a>(text: &'a str, name: &str) -> Option<&'a str> {
    let text = text.trim();
    let head = text.get(..name.len())?;
    if !head.eq_ignore_ascii_case(name) {
        return None;
    }
    text.get(name.len()..)?.trim_end().strip_suffix(')')
}

/// Returns a closed rectangle, clockwise from its top left corner.
fn rectangle(x: f32, y: f32, width: f32, height: f32) -> Polyline {
    let mut path = Polyline::new();
    path.start(x, y);
    path.line(x + width, y);
    path.line(x + width, y + height);
    path.line(x, y + height);
    path.close();
    path
}

/// Reads `circle(<radius>? at <position>?)`.
fn circle(text: &str, width: f32, height: f32, default: [f32; 2]) -> Option<Polyline> {
    let (radius, at) = split_at(text);
    let centre = match at {
        Some(at) => position(at, width, height)?,
        None => default,
    };
    let radius = match radius {
        Some(word) => radius_of(word, centre, width, height)?,
        None => centre[0]
            .min(width - centre[0])
            .min(centre[1])
            .min(height - centre[1]),
    };
    Some(sampled(centre, radius.max(0.0), radius.max(0.0)))
}

/// Reads `ellipse(<rx> <ry>? at <position>?)`.
///
/// A radius keyword resolves on its own axis here, so `closest-side` gives the
/// distance from the centre to the nearest vertical side for `rx` and to the
/// nearest horizontal side for `ry`.
fn ellipse(text: &str, width: f32, height: f32, default: [f32; 2]) -> Option<Polyline> {
    let (radii, at) = split_at(text);
    let centre = match at {
        Some(at) => position(at, width, height)?,
        None => default,
    };
    let mut words = radii.unwrap_or("").split_whitespace();
    let first = words.next();
    let second = words.next();
    if words.next().is_some() {
        return None;
    }
    let rx = match first {
        Some(word) => axis_radius(word, centre[0], width)?,
        None => centre[0].min(width - centre[0]),
    };
    let ry = match second {
        Some(word) => axis_radius(word, centre[1], height)?,
        None => centre[1].min(height - centre[1]),
    };
    Some(sampled(centre, rx.max(0.0), ry.max(0.0)))
}

/// Samples an ellipse of these radii around a centre, clockwise from the right.
fn sampled(centre: [f32; 2], rx: f32, ry: f32) -> Polyline {
    let mut path = Polyline::new();
    if rx <= 0.0 || ry <= 0.0 {
        path.start(centre[0], centre[1]);
        path.close();
        return path;
    }
    path.start(centre[0] + rx, centre[1]);
    for step in 1..=SAMPLES {
        let angle = std::f32::consts::TAU * step as f32 / SAMPLES as f32;
        let (sin, cos) = angle.sin_cos();
        path.push(
            centre[0] + rx * cos,
            centre[1] + ry * sin,
            (ry * cos).atan2(-rx * sin),
        );
    }
    path.close();
    path
}

/// Reads `inset(<top> <right> <bottom> <left> [round …])`.
fn inset(text: &str, width: f32, height: f32) -> Option<Polyline> {
    if text.to_ascii_lowercase().contains("round") {
        return None;
    }
    let [top, right, bottom, left] = four(text, width, height)?;
    let (x0, y0) = (left.max(0.0), top.max(0.0));
    let (x1, y1) = ((width - right).max(0.0), (height - bottom).max(0.0));
    (x1 > x0 && y1 > y0).then(|| rectangle(x0, y0, x1 - x0, y1 - y0))
}

/// Reads `rect(<top> <right> <bottom> <left> [round …])`.
fn rect(text: &str, width: f32, height: f32) -> Option<Polyline> {
    if text.to_ascii_lowercase().contains("round") {
        return None;
    }
    let [top, right, bottom, left] = four(text, width, height)?;
    (right > left && bottom > top).then(|| rectangle(left, top, right - left, bottom - top))
}

/// Reads `xywh(<x> <y> <width> <height>)`.
fn xywh(text: &str, width: f32, height: f32) -> Option<Polyline> {
    let words: Vec<&str> = text.split_whitespace().collect();
    let [x, y, across, down] = words.as_slice() else {
        return None;
    };
    let x = length(x, width)?;
    let y = length(y, height)?;
    let across = length(across, width)?.max(0.0);
    let down = length(down, height)?.max(0.0);
    (across > 0.0 && down > 0.0).then(|| rectangle(x, y, across, down))
}

/// Reads `polygon([<fill-rule>,] <x> <y>, …)`.
fn polygon(text: &str, width: f32, height: f32) -> Option<Polyline> {
    let text = text.trim();
    let body = match text.split_once(',') {
        Some((first, rest)) => {
            let rule = first.trim();
            if rule.eq_ignore_ascii_case("nonzero") || rule.eq_ignore_ascii_case("evenodd") {
                rest
            } else {
                text
            }
        }
        None => text,
    };
    let mut path = Polyline::new();
    let mut words = body.split_whitespace();
    while let (Some(x), Some(y)) = (words.next(), words.next()) {
        let x = length(x.trim_end_matches(','), width)?;
        let y = length(y.trim_end_matches(','), height)?;
        if path.is_usable() {
            path.line(x, y);
        } else {
            path.start(x, y);
        }
    }
    if !path.is_usable() || path.total() <= 0.0 {
        return None;
    }
    path.close();
    Some(path)
}

/// Reads the `shape()` command list of the CSS shapes level 2 syntax.
///
/// Only the straight commands are read: `from`, `line`, `hline`, `vline` and
/// `close`. A curve or an arc answers nothing.
fn commands(text: &str, width: f32, height: f32) -> Option<Polyline> {
    let mut path = Polyline::new();
    for command in text.split(',') {
        let words: Vec<&str> = command.split_whitespace().collect();
        let first = words.first()?.to_ascii_lowercase();
        let rest = &words[1..];
        match first.as_str() {
            "from" => {
                let [x, y] = rest else {
                    return None;
                };
                path.start(length(x, width)?, length(y, height)?);
            }
            "line" => {
                let [direction, x, y] = rest else {
                    return None;
                };
                let (x, y) = (length(x, width)?, length(y, height)?);
                let last = path.last().unwrap_or([0.0, 0.0]);
                match direction.to_ascii_lowercase().as_str() {
                    "to" => path.line(x, y),
                    "by" => path.line(last[0] + x, last[1] + y),
                    _ => return None,
                }
            }
            "hline" => {
                let [direction, value] = rest else {
                    return None;
                };
                let last = path.last().unwrap_or([0.0, 0.0]);
                let value = length(value, width)?;
                let x = match direction.to_ascii_lowercase().as_str() {
                    "to" => value,
                    "by" => last[0] + value,
                    _ => return None,
                };
                path.line(x, last[1]);
            }
            "vline" => {
                let [direction, value] = rest else {
                    return None;
                };
                let last = path.last().unwrap_or([0.0, 0.0]);
                let value = length(value, height)?;
                let y = match direction.to_ascii_lowercase().as_str() {
                    "to" => value,
                    "by" => last[1] + value,
                    _ => return None,
                };
                path.line(last[0], y);
            }
            "close" => path.close(),
            _ => return None,
        }
    }
    path.is_usable().then_some(path)
}

/// Splits a shape value on its `at <position>` part, ignoring ASCII case.
fn split_at(text: &str) -> (Option<&str>, Option<&str>) {
    let lower = text.to_ascii_lowercase();
    let Some(index) = lower.find(" at ") else {
        let trimmed = text.trim();
        return ((!trimmed.is_empty()).then_some(trimmed), None);
    };
    let head = text
        .get(..index)
        .map(str::trim)
        .filter(|head| !head.is_empty());
    let tail = text.get(index + 4..).map(str::trim);
    (head, tail)
}
