//! Color interpolation in the spaces of CSS Color 4.
//!
//! Stops and `color-mix()` colors are converted from 8-bit sRGB into the
//! interpolation space, mixed with premultiplied alpha, and converted back.
//! The space codes are the ones [`super::Gradient::interpolation`] returns.

use super::relative::convert::{
    A98_TO_XYZ, D50_TO_D65, D65_TO_D50, P3_TO_XYZ, PROPHOTO_TO_XYZ_D50, REC2020_TO_XYZ,
    SRGB_TO_XYZ, decode_a98, decode_prophoto, decode_rec2020, decode_srgb, encode_a98,
    encode_prophoto, encode_rec2020, encode_srgb, hsl_to_rgb, hwb_to_rgb, inv, lab_to_lch,
    lab_to_xyz50, lch_to_lab, mul, oklab_to_xyz, rgb_to_hsl, rgb_to_hwb, xyz_to_oklab, xyz_to_srgb,
    xyz50_to_lab,
};
use super::{GradientStop, WideColor};

/// Space codes, matching `Gradient::interpolation`.
const SRGB: u8 = 0;
const HSL: u8 = 1;
const OKLAB: u8 = 2;
const OKLCH: u8 = 3;
const LAB: u8 = 4;
const LCH: u8 = 5;
const SRGB_LINEAR: u8 = 6;
const DISPLAY_P3: u8 = 7;
const DISPLAY_P3_LINEAR: u8 = 8;
const A98_RGB: u8 = 9;
const A98_RGB_LINEAR: u8 = 10;
const PROPHOTO_RGB: u8 = 11;
const PROPHOTO_RGB_LINEAR: u8 = 12;
const REC2020: u8 = 13;
const REC2020_LINEAR: u8 = 14;
const XYZ_D65: u8 = 15;
const XYZ_D50: u8 = 16;
const HWB: u8 = 17;

/// Interpolates two 8-bit sRGB colors at `ratio` in one space.
pub(crate) fn mix(from: [u8; 4], to: [u8; 4], ratio: f32, space: u8, hue_method: u8) -> [u8; 4] {
    let ratio = if ratio.is_finite() {
        f64::from(ratio.clamp(0.0, 1.0))
    } else {
        0.0
    };
    mix_many(&[(from, 1.0 - ratio), (to, ratio)], space, hue_method, 1.0)
}

/// Interpolates any number of weighted colors in one space.
///
/// `entries` holds colors with non-negative weights; the alpha result is
/// multiplied by `alpha_scale`, which `color-mix()` uses for totals below 100%.
pub(crate) fn mix_many(
    entries: &[([u8; 4], f64)],
    space: u8,
    hue_method: u8,
    alpha_scale: f64,
) -> [u8; 4] {
    let total: f64 = entries.iter().map(|(_, weight)| weight.max(0.0)).sum();
    if entries.is_empty() || total <= 0.0 || !total.is_finite() {
        return [0, 0, 0, 0];
    }
    let weights: Vec<f64> = entries
        .iter()
        .map(|(_, weight)| weight.max(0.0) / total)
        .collect();
    let alphas: Vec<f64> = entries
        .iter()
        .map(|(color, _)| f64::from(color[3]) / 255.0)
        .collect();
    let channels: Vec<[f64; 3]> = entries
        .iter()
        .map(|(color, _)| to_space(space, *color))
        .collect();
    mix_channels(&channels, &alphas, &weights, space, hue_method, alpha_scale)
}

/// Interpolates two gradient stops, keeping wide-gamut channels.
pub(crate) fn mix_stops(
    from: &GradientStop,
    to: &GradientStop,
    ratio: f32,
    space: u8,
    hue_method: u8,
) -> [u8; 4] {
    let ratio = if ratio.is_finite() {
        f64::from(ratio.clamp(0.0, 1.0))
    } else {
        0.0
    };
    let channels = [stop_channels(from, space), stop_channels(to, space)];
    let alphas = [stop_alpha(from), stop_alpha(to)];
    let weights = [1.0 - ratio, ratio];
    mix_channels(&channels, &alphas, &weights, space, hue_method, 1.0)
}

/// Channels of one stop in the interpolation space.
fn stop_channels(stop: &GradientStop, space: u8) -> [f64; 3] {
    match stop.wide {
        Some(wide) => {
            let encoded = wide_to_srgb(wide.space, wide.channels);
            encoded_to_space(space, encoded)
        }
        None => to_space(space, stop.color),
    }
}

/// Alpha of one stop as a fraction.
fn stop_alpha(stop: &GradientStop) -> f64 {
    match stop.wide {
        Some(wide) => wide.alpha,
        None => f64::from(stop.color[3]) / 255.0,
    }
}

/// Mixes prepared channels and alphas with normalized weights.
fn mix_channels(
    channels: &[[f64; 3]],
    alphas: &[f64],
    weights: &[f64],
    space: u8,
    hue_method: u8,
    alpha_scale: f64,
) -> [u8; 4] {
    let alpha: f64 = weights
        .iter()
        .zip(alphas)
        .map(|(weight, color_alpha)| weight * color_alpha)
        .sum();
    if alpha <= 0.0 {
        return [0, 0, 0, 0];
    }
    let hue_index = if is_polar(space) {
        if matches!(space, HSL | HWB) { 0 } else { 2 }
    } else {
        usize::MAX
    };
    let mut mixed = [0.0_f64; 3];
    for (index, slot) in mixed.iter_mut().enumerate() {
        if index == hue_index {
            let mut hue = channels[0][index];
            let mut used = weights[0];
            for (color, weight) in channels.iter().zip(weights).skip(1) {
                let ratio = if used + weight > 0.0 {
                    weight / (used + weight)
                } else {
                    0.0
                };
                hue = interpolate_hue(hue, color[index], ratio, hue_method);
                used += weight;
            }
            *slot = hue;
        } else {
            let premultiplied: f64 = weights
                .iter()
                .zip(alphas)
                .zip(channels)
                .map(|((weight, color_alpha), color)| weight * color_alpha * color[index])
                .sum();
            *slot = premultiplied / alpha;
        }
    }
    let rgb = from_space(space, mixed);
    let out_alpha = (alpha * alpha_scale.clamp(0.0, 1.0) * 255.0).round();
    [
        quantize(rgb[0]),
        quantize(rgb[1]),
        quantize(rgb[2]),
        out_alpha.clamp(0.0, 255.0) as u8,
    ]
}

/// Channels of a wide color in one target interpolation space.
pub(super) fn wide_channels(wide: WideColor, target: u8) -> [f64; 3] {
    let encoded = wide_to_srgb(wide.space, wide.channels);
    encoded_to_space(target, encoded)
}

/// Converts declared wide-gamut channels to encoded sRGB without clipping.
fn wide_to_srgb(space: u8, channels: [f64; 3]) -> [f64; 3] {
    match space {
        HSL => hsl_to_rgb(channels),
        HWB => hwb_to_rgb(channels),
        OKLAB => xyz_to_srgb(oklab_to_xyz(channels)),
        OKLCH => xyz_to_srgb(oklab_to_xyz(lch_to_lab(channels))),
        LAB => xyz_to_srgb(mul(D50_TO_D65, lab_to_xyz50(channels))),
        LCH => xyz_to_srgb(mul(D50_TO_D65, lab_to_xyz50(lch_to_lab(channels)))),
        SRGB_LINEAR => channels.map(encode_srgb),
        DISPLAY_P3 => xyz_to_srgb(mul(P3_TO_XYZ, channels.map(decode_srgb))),
        A98_RGB => xyz_to_srgb(mul(A98_TO_XYZ, channels.map(decode_a98))),
        PROPHOTO_RGB => {
            let xyz50 = mul(PROPHOTO_TO_XYZ_D50, channels.map(decode_prophoto));
            xyz_to_srgb(mul(D50_TO_D65, xyz50))
        }
        REC2020 => xyz_to_srgb(mul(REC2020_TO_XYZ, channels.map(decode_rec2020))),
        XYZ_D65 => xyz_to_srgb(channels),
        XYZ_D50 => xyz_to_srgb(mul(D50_TO_D65, channels)),
        _ => channels,
    }
}

/// Reports whether a space is polar and interpolates a hue channel.
fn is_polar(space: u8) -> bool {
    matches!(space, HSL | HWB | OKLCH | LCH)
}

/// Rounds a channel in 0 to 1 into 8 bits, clamped to the gamut.
fn quantize(value: f64) -> u8 {
    if value.is_nan() {
        return 0;
    }
    (value.clamp(0.0, 1.0) * 255.0).round() as u8
}

/// Interpolates two hues in degrees with the CSS hue methods.
pub(super) fn interpolate_hue(from: f64, to: f64, ratio: f64, method: u8) -> f64 {
    let from = from.rem_euclid(360.0);
    let to = to.rem_euclid(360.0);
    let diff = to - from;
    let (from, to) = match method {
        1 => {
            if diff > 0.0 && diff < 180.0 {
                (from + 360.0, to)
            } else if diff > -180.0 && diff <= 0.0 {
                (from, to + 360.0)
            } else {
                (from, to)
            }
        }
        2 => {
            if to < from {
                (from, to + 360.0)
            } else {
                (from, to)
            }
        }
        3 => {
            if from < to {
                (from + 360.0, to)
            } else {
                (from, to)
            }
        }
        _ => {
            if diff > 180.0 {
                (from + 360.0, to)
            } else if diff < -180.0 {
                (from, to + 360.0)
            } else {
                (from, to)
            }
        }
    };
    (from + (to - from) * ratio).rem_euclid(360.0)
}

/// Converts one 8-bit sRGB color into the channels of an interpolation space.
fn to_space(space: u8, color: [u8; 4]) -> [f64; 3] {
    let encoded = [
        f64::from(color[0]) / 255.0,
        f64::from(color[1]) / 255.0,
        f64::from(color[2]) / 255.0,
    ];
    encoded_to_space(space, encoded)
}

/// Converts encoded sRGB channels into one interpolation space.
fn encoded_to_space(space: u8, encoded: [f64; 3]) -> [f64; 3] {
    let linear = encoded.map(decode_srgb);
    let xyz = mul(SRGB_TO_XYZ, linear);
    let xyz50 = mul(D65_TO_D50, xyz);
    match space {
        SRGB => encoded,
        SRGB_LINEAR => linear,
        HSL => rgb_to_hsl(encoded),
        HWB => rgb_to_hwb(encoded),
        DISPLAY_P3 => mul(inv(P3_TO_XYZ), xyz).map(encode_srgb),
        DISPLAY_P3_LINEAR => mul(inv(P3_TO_XYZ), xyz),
        A98_RGB => mul(inv(A98_TO_XYZ), xyz).map(encode_a98),
        A98_RGB_LINEAR => mul(inv(A98_TO_XYZ), xyz),
        PROPHOTO_RGB => mul(inv(PROPHOTO_TO_XYZ_D50), xyz50).map(encode_prophoto),
        PROPHOTO_RGB_LINEAR => mul(inv(PROPHOTO_TO_XYZ_D50), xyz50),
        REC2020 => mul(inv(REC2020_TO_XYZ), xyz).map(encode_rec2020),
        REC2020_LINEAR => mul(inv(REC2020_TO_XYZ), xyz),
        XYZ_D65 => xyz,
        XYZ_D50 => xyz50,
        LAB => xyz50_to_lab(xyz50),
        LCH => lab_to_lch(xyz50_to_lab(xyz50)),
        OKLAB => xyz_to_oklab(xyz),
        OKLCH => lab_to_lch(xyz_to_oklab(xyz)),
        _ => encoded,
    }
}

/// Converts mixed channels of a space back into sRGB from 0 to 1.
fn from_space(space: u8, channels: [f64; 3]) -> [f64; 3] {
    match space {
        SRGB => channels,
        SRGB_LINEAR => channels.map(encode_srgb),
        HSL => hsl_to_rgb(channels),
        HWB => hwb_to_rgb(channels),
        DISPLAY_P3 => xyz_to_srgb(mul(P3_TO_XYZ, channels.map(decode_srgb))),
        DISPLAY_P3_LINEAR => xyz_to_srgb(mul(P3_TO_XYZ, channels)),
        A98_RGB => xyz_to_srgb(mul(A98_TO_XYZ, channels.map(decode_a98))),
        A98_RGB_LINEAR => xyz_to_srgb(mul(A98_TO_XYZ, channels)),
        PROPHOTO_RGB => {
            let xyz50 = mul(PROPHOTO_TO_XYZ_D50, channels.map(decode_prophoto));
            xyz_to_srgb(mul(D50_TO_D65, xyz50))
        }
        PROPHOTO_RGB_LINEAR => {
            let xyz50 = mul(PROPHOTO_TO_XYZ_D50, channels);
            xyz_to_srgb(mul(D50_TO_D65, xyz50))
        }
        REC2020 => xyz_to_srgb(mul(REC2020_TO_XYZ, channels.map(decode_rec2020))),
        REC2020_LINEAR => xyz_to_srgb(mul(REC2020_TO_XYZ, channels)),
        XYZ_D65 => xyz_to_srgb(channels),
        XYZ_D50 => xyz_to_srgb(mul(D50_TO_D65, channels)),
        LAB => xyz_to_srgb(mul(D50_TO_D65, lab_to_xyz50(channels))),
        LCH => xyz_to_srgb(mul(D50_TO_D65, lab_to_xyz50(lch_to_lab(channels)))),
        OKLAB => xyz_to_srgb(oklab_to_xyz(channels)),
        OKLCH => xyz_to_srgb(oklab_to_xyz(lch_to_lab(channels))),
        _ => channels,
    }
}
