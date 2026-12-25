//! Gradient preludes: interpolation, directions and line lengths.

use super::calc;
use super::syntax::split_word;
use super::{Hue, Space};

/// Splits a prelude at `in <space> [<method> hue]`.
///
/// Returns the text before `in` and the interpolation it names, or `None` when
/// the prelude names no interpolation method.
pub(super) fn interpolation_prelude(text: &str) -> Option<(&str, Space, Hue)> {
    let lower = text.to_ascii_lowercase();
    let bytes = lower.as_bytes();
    let mut depth = 0_usize;
    let mut found = None;
    let mut index = 0;
    while index + 2 <= bytes.len() {
        match bytes[index] {
            b'(' => depth += 1,
            b')' => depth = depth.saturating_sub(1),
            _ => {}
        }
        if depth == 0
            && bytes.get(index..index + 2) == Some(b"in")
            && (index == 0 || bytes.get(index - 1).is_some_and(u8::is_ascii_whitespace))
            && bytes.get(index + 2).is_none_or(u8::is_ascii_whitespace)
        {
            found = Some(index);
            break;
        }
        index += 1;
    }
    let at = found?;
    let before = text.get(..at)?.trim();
    let mut after = text.get(at + 2..)?.trim();
    let (space_name, rest) = split_word(after)?;
    let space = match space_name.to_ascii_lowercase().as_str() {
        "srgb" => Space::Srgb,
        "srgb-linear" => Space::SrgbLinear,
        "display-p3" => Space::DisplayP3,
        "display-p3-linear" => Space::DisplayP3Linear,
        "a98-rgb" => Space::A98Rgb,
        "a98-rgb-linear" => Space::A98RgbLinear,
        "prophoto-rgb" => Space::ProphotoRgb,
        "prophoto-rgb-linear" => Space::ProphotoRgbLinear,
        "rec2020" => Space::Rec2020,
        "rec2020-linear" => Space::Rec2020Linear,
        "xyz" | "xyz-d65" => Space::XyzD65,
        "xyz-d50" => Space::XyzD50,
        "hsl" => Space::Hsl,
        "hwb" => Space::Hwb,
        "lab" => Space::Lab,
        "lch" => Space::Lch,
        "oklab" => Space::Oklab,
        "oklch" => Space::Oklch,
        _ => return None,
    };
    after = rest.trim_start();
    let mut hue = Hue::Shorter;
    if let Some((method, tail)) = split_word(after) {
        let parsed = match method.to_ascii_lowercase().as_str() {
            "shorter" => Some(Hue::Shorter),
            "longer" => Some(Hue::Longer),
            "increasing" => Some(Hue::Increasing),
            "decreasing" => Some(Hue::Decreasing),
            _ => None,
        };
        if let Some(parsed) = parsed {
            hue = parsed;
            after = tail.trim_start();
            if let Some((word, tail)) = split_word(after) {
                if word.eq_ignore_ascii_case("hue") {
                    after = tail.trim_start();
                }
            }
        }
    }
    // The interpolation method may stand alone, before the direction
    // (`in hsl longer hue 0deg`) or after it (`to right in hsl longer hue`).
    let trailing = after.trim();
    let direction = match (before.is_empty(), trailing.is_empty()) {
        (true, true) => "",
        (false, true) => before,
        (true, false) => trailing,
        (false, false) => return None,
    };
    Some((direction, space, hue))
}

/// Returns the length of the gradient line of a box, in pixels.
///
/// The angle is clockwise from `to top`, so the direction is `(sin, -cos)` in
/// a top-left origin and the line covers the projection of the box on it.
pub(super) fn line_length(angle_deg: f32, width: f32, height: f32) -> f32 {
    let radians = angle_deg.to_radians();
    let line = width.abs() * radians.sin().abs() + height.abs() * radians.cos().abs();
    line.max(1.0)
}

/// Reads the direction of a `linear-gradient`, in degrees clockwise from
/// `to top`; `None` when the text is a color stop.
///
/// A corner keyword is perpendicular to the diagonal of the box, so its angle
/// depends on the width and height of the box, as CSS asks: for a box that is
/// wider than tall, `to bottom right` is steeper than 135 degrees.
pub(super) fn direction(text: &str, width: f32, height: f32) -> Option<f32> {
    let text = text.trim();
    if text.len() > 3
        && text
            .get(..3)
            .is_some_and(|prefix| prefix.eq_ignore_ascii_case("to "))
    {
        let rest = text.get(3..)?.trim();
        let side = |name: &str| {
            rest.split_ascii_whitespace()
                .any(|token| token.eq_ignore_ascii_case(name))
        };
        let diagonal = (height.max(0.0) as f64)
            .atan2(width.max(0.0) as f64)
            .to_degrees() as f32;
        return match (side("top"), side("bottom"), side("left"), side("right")) {
            (true, _, true, _) => Some((360.0 - diagonal).rem_euclid(360.0)),
            (true, _, _, true) => Some(diagonal),
            (_, true, true, _) => Some(180.0 + diagonal),
            (_, true, _, true) => Some(180.0 - diagonal),
            (true, _, _, _) => Some(0.0),
            (_, true, _, _) => Some(180.0),
            (_, _, true, _) => Some(270.0),
            (_, _, _, true) => Some(90.0),
            _ => None,
        };
    }
    calc::eval_angle(text).map(|angle| angle.rem_euclid(360.0) as f32)
}
