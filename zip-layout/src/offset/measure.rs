//! The lengths, the positions and the radii of a `<basic-shape>`.
//!
//! A shape measures its arguments against its reference box: a percentage of a
//! horizontal side resolves against the width, a vertical one against the
//! height, and a `px` value stays as it is. A `<position>` is one or two words,
//! a keyword alone or a keyword with a length offset, which CSS allows.

/// Reads a `<position>`, with one or two words and keyword offsets.
pub(super) fn position(text: &str, width: f32, height: f32) -> Option<[f32; 2]> {
    let words: Vec<&str> = text.split_whitespace().collect();
    let mut across: Option<f32> = None;
    let mut down: Option<f32> = None;
    let mut index = 0;
    while index < words.len() {
        let word = words[index];
        let lower = word.to_ascii_lowercase();
        let (axis, value) = match lower.as_str() {
            "left" => (0, 0.0),
            "right" => (0, width),
            "top" => (1, 0.0),
            "bottom" => (1, height),
            "center" => (2, 0.0),
            _ => {
                let value = length(word, width).or_else(|| length(word, height))?;
                // A bare length is the horizontal coordinate, as CSS says.
                if across.is_none() {
                    (0, value)
                } else {
                    (1, value)
                }
            }
        };
        let mut value = value;
        // Only a keyword takes an offset: a second bare length is the other
        // coordinate, so `100% 100%` stays the bottom right corner.
        let keyword = matches!(
            lower.as_str(),
            "left" | "right" | "top" | "bottom" | "center"
        );
        if keyword
            && axis != 2
            && let Some(offset) = words
                .get(index + 1)
                .and_then(|next| length(next, if axis == 0 { width } else { height }))
        {
            // A keyword followed by a length is an offset from that edge.
            value += if lower == "right" || lower == "bottom" {
                -offset
            } else {
                offset
            };
            index += 1;
        }
        match axis {
            0 => across = Some(value),
            1 => down = Some(value),
            _ => {
                if across.is_none() {
                    across = Some(width / 2.0);
                    down = Some(height / 2.0);
                } else {
                    down = Some(height / 2.0);
                }
            }
        }
        index += 1;
    }
    Some([across.unwrap_or(width / 2.0), down.unwrap_or(height / 2.0)])
}

/// Reads one length against an axis: a percentage, a pixel value or a bare `0`.
pub(super) fn length(word: &str, base: f32) -> Option<f32> {
    let word = word.trim();
    if let Some(percent) = word.strip_suffix('%') {
        return percent
            .trim()
            .parse::<f32>()
            .ok()
            .map(|value| base * value / 100.0);
    }
    if word == "0" {
        return Some(0.0);
    }
    let number = word
        .strip_suffix("px")
        .or_else(|| word.strip_suffix("PX"))?;
    number.trim().parse::<f32>().ok()
}

/// Reads the four sides of `inset` or `rect`, with the CSS shorthand rule.
///
/// The vertical sides resolve a percentage against the height and the
/// horizontal ones against the width, which is what each side means.
pub(super) fn four(text: &str, width: f32, height: f32) -> Option<[f32; 4]> {
    let words: Vec<&str> = text.split_whitespace().collect();
    let sides: [&str; 4] = match words.as_slice() {
        [one] => [one, one, one, one],
        [one, two] => [one, two, one, two],
        [one, two, three] => [one, two, three, two],
        [one, two, three, four] => [one, two, three, four],
        _ => return None,
    };
    Some([
        length(sides[0], height)?,
        length(sides[1], width)?,
        length(sides[2], height)?,
        length(sides[3], width)?,
    ])
}

/// Reads the radius of a circle: a length, a percentage or a size keyword.
pub(super) fn radius_of(word: &str, centre: [f32; 2], width: f32, height: f32) -> Option<f32> {
    let lower = word.to_ascii_lowercase();
    match lower.as_str() {
        "closest-side" => Some(closest_side(centre, width, height)),
        "farthest-side" => Some(farthest_side(centre, width, height)),
        "closest-corner" => Some(
            corners(centre, width, height)
                .into_iter()
                .fold(f32::INFINITY, f32::min),
        ),
        "farthest-corner" => Some(
            corners(centre, width, height)
                .into_iter()
                .fold(0.0, f32::max),
        ),
        _ => percentage_or_length(word, width),
    }
}

/// Reads the radius of an ellipse on one axis.
pub(super) fn axis_radius(word: &str, centre: f32, extent: f32) -> Option<f32> {
    let lower = word.to_ascii_lowercase();
    match lower.as_str() {
        "closest-side" => Some(centre.min(extent - centre).max(0.0)),
        "farthest-side" => Some(centre.max(extent - centre).max(0.0)),
        "closest-corner" | "farthest-corner" => None,
        _ => percentage_or_length(word, extent),
    }
}

/// Reads a length, where a percentage resolves against the diagonal of the box.
fn percentage_or_length(word: &str, extent: f32) -> Option<f32> {
    if let Some(percent) = word.trim().strip_suffix('%') {
        let value = percent.trim().parse::<f32>().ok()? / 100.0;
        let diagonal = ((extent * extent + extent * extent) / 2.0).sqrt();
        return Some(value * diagonal);
    }
    length(word, extent).filter(|value| *value >= 0.0)
}

/// Returns the distance from a centre to the closest side.
fn closest_side(centre: [f32; 2], width: f32, height: f32) -> f32 {
    let across = centre[0].min(width - centre[0]);
    let down = centre[1].min(height - centre[1]);
    across.min(down).max(0.0)
}

/// Returns the distance from a centre to the farthest side.
fn farthest_side(centre: [f32; 2], width: f32, height: f32) -> f32 {
    let across = centre[0].max(width - centre[0]);
    let down = centre[1].max(height - centre[1]);
    across.max(down).max(0.0)
}

/// Returns the four distances from a centre to the corners of the box.
fn corners(centre: [f32; 2], width: f32, height: f32) -> [f32; 4] {
    [
        distance(centre, [0.0, 0.0]),
        distance(centre, [width, 0.0]),
        distance(centre, [0.0, height]),
        distance(centre, [width, height]),
    ]
}

/// Returns the distance between two points.
fn distance(from: [f32; 2], to: [f32; 2]) -> f32 {
    let dx = to[0] - from[0];
    let dy = to[1] - from[1];
    (dx * dx + dy * dy).sqrt()
}
