//! Reader for `color-mix()`.

use super::interpolate::mix_many;
use super::prelude::interpolation_prelude;
use super::syntax::top_level_parts;
use super::{Hue, parse_with};

/// Reads `color-mix(in <space>, color [p%], ...)` as 8-bit sRGB.
///
/// The interpolation space and its hue method are the ones CSS Color 5 names.
/// One color resolves to that color; many colors mix with their percentages as
/// weights, a total over 100% normalizes the weights, a missing percentage
/// shares the rest, and an all-specified total below 100% scales the alpha.
pub(super) fn parse_color_mix(args: &str, current: Option<[u8; 4]>) -> Option<[u8; 4]> {
    let parts = top_level_parts(args);
    if parts.len() < 2 {
        return None;
    }
    let (direction, space, hue) = interpolation_prelude(parts[0])?;
    if !direction.is_empty() {
        return None;
    }
    let mut colors: Vec<([u8; 4], Option<f64>)> = Vec::new();
    for part in parts.iter().skip(1) {
        colors.push(mix_part(part, current)?);
    }
    if colors.len() == 1 {
        return Some(colors[0].0);
    }
    let missing = colors
        .iter()
        .filter(|(_, percent)| percent.is_none())
        .count();
    let specified: f64 = colors.iter().filter_map(|(_, percent)| *percent).sum();
    let mut weights = Vec::with_capacity(colors.len());
    let alpha_scale;
    if missing == 0 {
        if specified <= 0.0 {
            return None;
        }
        alpha_scale = if specified < 100.0 {
            specified / 100.0
        } else {
            1.0
        };
        for (_, percent) in &colors {
            weights.push(percent.unwrap_or(0.0));
        }
    } else if specified > 100.0 {
        alpha_scale = 1.0;
        for (_, percent) in &colors {
            weights.push(percent.unwrap_or(0.0));
        }
    } else {
        alpha_scale = 1.0;
        let share = (100.0 - specified) / missing as f64;
        for (_, percent) in &colors {
            weights.push(percent.unwrap_or(share));
        }
    }
    let entries: Vec<([u8; 4], f64)> = colors
        .iter()
        .zip(weights)
        .map(|((color, _), weight)| (*color, weight))
        .collect();
    let hue_method = match hue {
        Hue::Shorter => 0,
        Hue::Longer => 1,
        Hue::Increasing => 2,
        Hue::Decreasing => 3,
    };
    Some(mix_many(&entries, space.code(), hue_method, alpha_scale))
}

/// Splits one part of a `color-mix()`: a color and an optional percentage.
fn mix_part(text: &str, current: Option<[u8; 4]>) -> Option<([u8; 4], Option<f64>)> {
    let text = text.trim();
    let (color_text, percent) = match text.rsplit_once(char::is_whitespace) {
        Some((head, tail)) if tail.ends_with('%') => {
            let value: f64 = tail.trim_end_matches('%').trim().parse().ok()?;
            if !value.is_finite() || value < 0.0 {
                return None;
            }
            (head.trim(), Some(value))
        }
        _ => (text, None),
    };
    Some((parse_with(color_text, current)?, percent))
}
