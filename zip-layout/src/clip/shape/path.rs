//! Reader for the `shape()` command list.

use super::{Clip, MAX_CLIP_POINTS, coordinate, position, split_keyword};

/// Reads the straight-line part of `shape()`: `from`, `move`, `line`, `hline`,
/// `vline`, `curve` and `close`, with `to` and `by` forms and the optional
/// control points of `curve`. An arc or a form the reader does not know gives
/// no clip, never a guessed outline.
pub(super) fn shape_clip(inside: &str, width: f32, height: f32, font: f32) -> Option<Clip> {
    let mut points = [[0.0; 2]; MAX_CLIP_POINTS];
    let mut count = 0usize;
    let mut current = [0.0_f32; 2];
    for (index, command) in inside.split(',').enumerate() {
        let words: Vec<&str> = command.split_whitespace().collect();
        let head = words.first().copied().unwrap_or("");
        if index == 0 {
            if !head.eq_ignore_ascii_case("from") {
                return None;
            }
            current = position(&words[1..], width, height, font)?;
        } else if head.eq_ignore_ascii_case("close") {
            break;
        } else if head.eq_ignore_ascii_case("hline") || head.eq_ignore_ascii_case("vline") {
            if words.len() != 3 {
                return None;
            }
            let axis = usize::from(head.eq_ignore_ascii_case("vline"));
            let value = line_value(words[2], axis, width, height, font)?;
            if words[1].eq_ignore_ascii_case("to") {
                current[axis] = value;
            } else if words[1].eq_ignore_ascii_case("by") {
                current[axis] += value;
            } else {
                return None;
            }
        } else if head.eq_ignore_ascii_case("line") || head.eq_ignore_ascii_case("move") {
            if words.len() < 3 {
                return None;
            }
            let target = position(&words[2..], width, height, font)?;
            current = relative(words[1], current, target)?;
        } else if head.eq_ignore_ascii_case("curve") {
            current = shape_curve(
                &words,
                current,
                width,
                height,
                font,
                &mut points,
                &mut count,
            )?;
        } else {
            return None;
        }
        if count >= MAX_CLIP_POINTS {
            return None;
        }
        points[count] = current;
        count += 1;
    }
    if count < 3 {
        return None;
    }
    Some(Clip::Polygon { points, count })
}

/// Reads one `hline` or `vline` value, including the box keywords.
///
/// On the horizontal axis `left` is the start edge and `right` the end edge;
/// on the vertical axis `top` and `bottom` name them. `center` is the middle.
fn line_value(word: &str, axis: usize, width: f32, height: f32, font: f32) -> Option<f32> {
    let (base, start, end) = if axis == 0 {
        (width, "left", "right")
    } else {
        (height, "top", "bottom")
    };
    if word.eq_ignore_ascii_case("center") {
        Some(base * 0.5)
    } else if word.eq_ignore_ascii_case(start) {
        Some(0.0)
    } else if word.eq_ignore_ascii_case(end) {
        Some(base)
    } else {
        coordinate(word, base, font)
    }
}

/// Resolves a `to` or `by` target against the current point.
fn relative(action: &str, current: [f32; 2], target: [f32; 2]) -> Option<[f32; 2]> {
    if action.eq_ignore_ascii_case("to") {
        Some(target)
    } else if action.eq_ignore_ascii_case("by") {
        Some([current[0] + target[0], current[1] + target[1]])
    } else {
        None
    }
}

/// Reads one `curve` command and appends its sampled points.
fn shape_curve(
    words: &[&str],
    current: [f32; 2],
    width: f32,
    height: f32,
    font: f32,
    points: &mut [[f32; 2]; MAX_CLIP_POINTS],
    count: &mut usize,
) -> Option<[f32; 2]> {
    if words.len() < 5 {
        return None;
    }
    let joined = words[1..].join(" ");
    let (head, controls) = split_keyword(&joined, "with")?;
    let target_words: Vec<&str> = head.split_whitespace().collect();
    let action = target_words.first().copied()?;
    let target = position(&target_words[1..], width, height, font)?;
    let target = relative(action, current, target)?;
    let parts: Vec<&str> = controls.split('/').map(str::trim).collect();
    let first = control_point(parts[0], current, target, width, height, font)?;
    let second = match parts.get(1) {
        Some(part) => control_point(part.trim(), current, target, width, height, font)?,
        None => target,
    };
    let segments: usize = 6.min(MAX_CLIP_POINTS.saturating_sub(*count + 1).max(1));
    for step in 1..segments {
        let t = step as f32 / segments as f32;
        let u = 1.0 - t;
        let point = [
            u * u * u * current[0]
                + 3.0 * u * u * t * first[0]
                + 3.0 * u * t * t * second[0]
                + t * t * t * target[0],
            u * u * u * current[1]
                + 3.0 * u * u * t * first[1]
                + 3.0 * u * t * t * second[1]
                + t * t * t * target[1],
        ];
        if *count >= MAX_CLIP_POINTS {
            return None;
        }
        points[*count] = point;
        *count += 1;
    }
    Some(target)
}

/// Reads one control point of a `curve`, with its optional `from` origin.
///
/// `from start` counts from the curve start, `from end` from its end and
/// `from origin` (the default) from the top left of the reference box.
fn control_point(
    text: &str,
    start: [f32; 2],
    end: [f32; 2],
    width: f32,
    height: f32,
    font: f32,
) -> Option<[f32; 2]> {
    let (position_text, origin_text) = match split_keyword(text, "from") {
        Some((before, after)) => (before, after.split_whitespace().next().unwrap_or("origin")),
        None => (text, "origin"),
    };
    let point = position(
        &position_text.split_whitespace().collect::<Vec<_>>(),
        width,
        height,
        font,
    )?;
    let origin = if origin_text.eq_ignore_ascii_case("start") {
        start
    } else if origin_text.eq_ignore_ascii_case("end") {
        end
    } else if origin_text.eq_ignore_ascii_case("origin") {
        [0.0, 0.0]
    } else {
        return None;
    };
    Some([origin[0] + point[0], origin[1] + point[1]])
}
