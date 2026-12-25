//! High precision color stops for the color functions outside sRGB.
//!
//! A gradient interpolates the declared colors before it maps them to sRGB.
//! Keeping the declared channels and their space avoids clipping a wide gamut
//! color to 8-bit sRGB before it is mixed.

use super::calc;
use super::interpolate::{interpolate_hue, wide_channels};
use super::prelude::interpolation_prelude;
use super::syntax::{function_call, split_values, top_level_parts};
use super::{Hue, Space, WideColor, parse_with};

/// Reads one color function into its declared channels, when it is a CSS
/// Color 4 wide-gamut function. Other colors return `None`; the 8-bit sRGB
/// reader handles them exactly.
pub(super) fn parse(text: &str, current: Option<[u8; 4]>) -> Option<WideColor> {
    let text = text.trim();
    let (name, args) = function_call(text)?;
    let lower = name.to_ascii_lowercase();
    if lower == "color-mix" {
        return parse_mix(args, current);
    }
    let (main, alpha_text) = split_alpha(args);
    let tokens = split_values(main);
    let (space, scales, angle) = if lower == "color" {
        let (space_name, values) = tokens.split_first()?;
        let code = space_code(space_name)?;
        return read_channels(code, values, [(1.0, 1.0); 3], false, alpha_text);
    } else {
        match lower.as_str() {
            "lab" => (4_u8, [(100.0, 1.0), (125.0, 1.0), (125.0, 1.0)], false),
            "lch" => (5_u8, [(100.0, 1.0), (150.0, 1.0), (360.0, 1.0)], true),
            "oklab" => (2_u8, [(1.0, 1.0), (0.4, 1.0), (0.4, 1.0)], false),
            "oklch" => (3_u8, [(1.0, 1.0), (0.4, 1.0), (360.0, 1.0)], true),
            _ => return None,
        }
    };
    read_channels(space, &tokens, scales, angle, alpha_text)
}

/// Maps a `color(<space> ...)` name to its gradient space code.
fn space_code(name: &str) -> Option<u8> {
    let words = [
        ("srgb", 0_u8),
        ("srgb-linear", 6),
        ("display-p3", 7),
        ("a98-rgb", 9),
        ("prophoto-rgb", 11),
        ("rec2020", 13),
        ("xyz-d65", 15),
        ("xyz-d50", 16),
        ("xyz", 15),
    ];
    words
        .iter()
        .find(|(known, _)| known.eq_ignore_ascii_case(name))
        .map(|(_, code)| *code)
}

/// Splits the main part from an optional alpha after a top-level `/`.
fn split_alpha(args: &str) -> (&str, Option<&str>) {
    let mut depth = 0_usize;
    for (index, character) in args.char_indices() {
        match character {
            '(' => depth += 1,
            ')' => depth = depth.saturating_sub(1),
            '/' if depth == 0 => {
                return (
                    args.get(..index).unwrap_or(args).trim(),
                    args.get(index + 1..).map(str::trim),
                );
            }
            _ => {}
        }
    }
    (args.trim(), None)
}

/// Reads three channels and an alpha into a wide stop color.
fn read_channels(
    space: u8,
    tokens: &[&str],
    scales: [(f64, f64); 3],
    angle: bool,
    alpha_text: Option<&str>,
) -> Option<WideColor> {
    if tokens.len() != 3 {
        return None;
    }
    let mut channels = [0.0_f64; 3];
    for (index, token) in tokens.iter().enumerate() {
        channels[index] = read_channel(token, scales[index], angle && index == 2)?;
    }
    let alpha = match alpha_text {
        Some(text) => read_alpha(text)?,
        None => 1.0,
    };
    Some(WideColor {
        space,
        channels,
        alpha,
    })
}

/// Reads one channel value as a number, a percentage, an angle or a math
/// function.
fn read_channel(token: &str, (percent_base, number_base): (f64, f64), angle: bool) -> Option<f64> {
    let token = token.trim();
    if token.eq_ignore_ascii_case("none") {
        return Some(0.0);
    }
    if token.to_ascii_lowercase().starts_with("calc(") {
        let value = calc::eval_number(token, 16.0, 19.2)?;
        return Some(value);
    }
    let number = if let Some(value) = token.strip_suffix('%') {
        value.trim().parse::<f64>().ok()? / 100.0 * percent_base
    } else if angle {
        if let Some(value) = token.strip_suffix("deg") {
            value.trim().parse::<f64>().ok()?
        } else if let Some(value) = token.strip_suffix("rad") {
            value.trim().parse::<f64>().ok()?.to_degrees()
        } else if let Some(value) = token.strip_suffix("grad") {
            value.trim().parse::<f64>().ok()? * 0.9
        } else if let Some(value) = token.strip_suffix("turn") {
            value.trim().parse::<f64>().ok()? * 360.0
        } else {
            token.parse::<f64>().ok()? * number_base
        }
    } else {
        token.parse::<f64>().ok()? * number_base
    };
    number.is_finite().then_some(number)
}

/// Reads an alpha value as a fraction from 0 to 1.
fn read_alpha(text: &str) -> Option<f64> {
    let text = text.trim();
    let value = if let Some(number) = text.strip_suffix('%') {
        number.trim().parse::<f64>().ok()? / 100.0
    } else {
        text.parse::<f64>().ok()?
    };
    value.is_finite().then(|| value.clamp(0.0, 1.0))
}

/// Reads `color-mix(in space, color [p%], ...)` into the mixed channels of its
/// interpolation space, before any sRGB rounding.
fn parse_mix(args: &str, current: Option<[u8; 4]>) -> Option<WideColor> {
    let parts = top_level_parts(args);
    if parts.len() < 2 {
        return None;
    }
    let (direction, space, hue) = interpolation_prelude(parts[0])?;
    if !direction.is_empty() {
        return None;
    }
    let target = space.code();
    let mut colors: Vec<(WideColor, Option<f64>)> = Vec::new();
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
    let total: f64 = weights.iter().sum();
    if total <= 0.0 || !total.is_finite() {
        return None;
    }
    let weights: Vec<f64> = weights.iter().map(|weight| weight / total).collect();
    let channels: Vec<[f64; 3]> = colors
        .iter()
        .map(|(color, _)| wide_channels(*color, target))
        .collect();
    let alpha: f64 = colors
        .iter()
        .zip(&weights)
        .map(|((color, _), weight)| weight * color.alpha)
        .sum();
    if alpha <= 0.0 {
        return Some(WideColor {
            space: target,
            channels: [0.0; 3],
            alpha: 0.0,
        });
    }
    let hue_method = match hue {
        Hue::Shorter => 0,
        Hue::Longer => 1,
        Hue::Increasing => 2,
        Hue::Decreasing => 3,
    };
    let hue_index = if matches!(space, Space::Hsl | Space::Hwb) {
        0
    } else if matches!(space, Space::Lch | Space::Oklch) {
        2
    } else {
        usize::MAX
    };
    let mut mixed = [0.0_f64; 3];
    for (index, slot) in mixed.iter_mut().enumerate() {
        if index == hue_index {
            let mut value = channels[0][index];
            let mut used = weights[0];
            for (color, weight) in channels.iter().zip(&weights).skip(1) {
                let ratio = if used + weight > 0.0 {
                    weight / (used + weight)
                } else {
                    0.0
                };
                value = interpolate_hue(value, color[index], ratio, hue_method);
                used += weight;
            }
            *slot = value;
        } else {
            *slot = colors
                .iter()
                .zip(&weights)
                .zip(&channels)
                .map(|(((color, _), weight), color_channels)| {
                    weight * color.alpha * color_channels[index]
                })
                .sum::<f64>()
                / alpha;
        }
    }
    Some(WideColor {
        space: target,
        channels: mixed,
        alpha: (alpha * alpha_scale).clamp(0.0, 1.0),
    })
}

/// Splits one `color-mix()` part into a wide color and an optional percentage.
fn mix_part(text: &str, current: Option<[u8; 4]>) -> Option<(WideColor, Option<f64>)> {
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
    let wide = match parse(color_text, current) {
        Some(wide) => wide,
        None => {
            let color = parse_with(color_text, current)?;
            WideColor {
                space: 0,
                channels: [
                    f64::from(color[0]) / 255.0,
                    f64::from(color[1]) / 255.0,
                    f64::from(color[2]) / 255.0,
                ],
                alpha: f64::from(color[3]) / 255.0,
            }
        }
    };
    Some((wide, percent))
}
