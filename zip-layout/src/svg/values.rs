//! Readers for SVG lengths, viewBox, transforms and paint values.

use super::length::{Matrix, parse_length, parse_numbers};
use crate::types::BlendMode;
use std::collections::HashMap;
use zip_dom::{Document, NodeId};

/// Reads a `stroke-dasharray` value into even dash and gap lengths.
pub(super) fn parse_dashes(text: Option<&str>, basis: f32, font: f32, scale: f32) -> Vec<f32> {
    let Some(text) = text else {
        return Vec::new();
    };
    let text = text.trim();
    if text.is_empty() || text.eq_ignore_ascii_case("none") {
        return Vec::new();
    }
    let mut values = Vec::new();
    for token in split_lengths(text) {
        let Some(value) = parse_length(token, basis, font) else {
            return Vec::new();
        };
        if !value.is_finite() || value < 0.0 {
            return Vec::new();
        }
        values.push(value * scale);
    }
    if values.is_empty() {
        return Vec::new();
    }
    if values.len() % 2 == 1 {
        let copy = values.clone();
        values.extend(copy);
    }
    if values.iter().sum::<f32>() <= 0.0 {
        return Vec::new();
    }
    values
}

/// Splits a length list at commas and whitespace outside parentheses.
///
/// A `calc(...)` term keeps its spaces, so a dash list with a calculated
/// value is read as one term, not as separate broken tokens.
fn split_lengths(text: &str) -> Vec<&str> {
    let mut tokens = Vec::new();
    let mut depth = 0_i32;
    let mut start = 0;
    for (index, character) in text.char_indices() {
        match character {
            '(' => depth += 1,
            ')' => depth -= 1,
            ',' | ' ' | '\t' | '\n' | '\r' if depth == 0 => {
                if start < index {
                    tokens.push(&text[start..index]);
                }
                start = index + character.len_utf8();
            }
            _ => {}
        }
    }
    if start < text.len() {
        tokens.push(&text[start..]);
    }
    tokens
}

/// Reads one length attribute of an element, relative to `basis`.
pub(super) fn attribute_length(
    document: &Document,
    node: NodeId,
    name: &str,
    basis: f32,
    font: f32,
) -> Option<f32> {
    let element = document.node(node)?.data().as_element()?;
    let value = element
        .attributes()
        .iter()
        .find(|attribute| attribute.name().eq_ignore_ascii_case(name))?
        .value();
    parse_length(value, basis, font).filter(|value| *value >= 0.0)
}

/// Decodes percent escapes in a URL fragment.
pub(super) fn percent_decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%'
            && index + 2 < bytes.len()
            && let (Some(high), Some(low)) =
                (hex_value(bytes[index + 1]), hex_value(bytes[index + 2]))
        {
            out.push(high * 16 + low);
            index += 3;
            continue;
        }
        out.push(bytes[index]);
        index += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Reads one hexadecimal digit.
fn hex_value(byte: u8) -> Option<u8> {
    match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        b'A'..=b'F' => Some(byte - b'A' + 10),
        _ => None,
    }
}

/// Returns the world bounds of one rectangle in viewport coordinates.
pub(super) fn clip_bounds(matrix: &Matrix, width: f32, height: f32) -> [f32; 4] {
    let corners = [
        matrix.apply([0.0, 0.0]),
        matrix.apply([width, 0.0]),
        matrix.apply([width, height]),
        matrix.apply([0.0, height]),
    ];
    let mut bounds = [
        f32::INFINITY,
        f32::INFINITY,
        f32::NEG_INFINITY,
        f32::NEG_INFINITY,
    ];
    for corner in corners {
        bounds[0] = bounds[0].min(corner[0]);
        bounds[1] = bounds[1].min(corner[1]);
        bounds[2] = bounds[2].max(corner[0]);
        bounds[3] = bounds[3].max(corner[1]);
    }
    bounds
}

/// Intersects two clip rectangles, keeping the outer block when there is one.
pub(super) fn intersect_clip(outer: Option<[f32; 4]>, inner: [f32; 4]) -> Option<[f32; 4]> {
    Some(match outer {
        Some(outer) => [
            outer[0].max(inner[0]),
            outer[1].max(inner[1]),
            outer[2].min(inner[2]),
            outer[3].min(inner[3]),
        ],
        None => inner,
    })
}

/// Reads `transform-origin` offsets inside one reference box, defaulting to its origin.
///
/// A value outside the CSS `transform-origin` grammar falls back to the origin
/// of the box, as the SVG presentation attribute asks.
pub(super) fn origin_in_box(text: Option<&str>, box_: [f32; 4], font: f32) -> [f32; 2] {
    let [box_x, box_y, box_width, box_height] = box_;
    let default = [box_x, box_y];
    let Some(text) = text else {
        return default;
    };
    let words: Vec<&str> = text.split_whitespace().collect();
    if words.is_empty() || words.len() > 2 {
        return default;
    }
    let fraction_of =
        |value: f32, basis: f32| -> f32 { if basis > 0.0 { value / basis } else { 0.0 } };
    let h_frac = |lower: &str| -> Option<f32> {
        match lower {
            "left" => Some(0.0),
            "center" => Some(0.5),
            "right" => Some(1.0),
            _ => None,
        }
    };
    let v_frac = |lower: &str| -> Option<f32> {
        match lower {
            "top" => Some(0.0),
            "center" => Some(0.5),
            "bottom" => Some(1.0),
            _ => None,
        }
    };
    if words.len() == 1 {
        let lower = words[0].to_ascii_lowercase();
        let (x, y) = if let Some(y) = match lower.as_str() {
            "top" => Some(0.0),
            "bottom" => Some(1.0),
            _ => None,
        } {
            (0.5, y)
        } else if let Some(x) = h_frac(&lower) {
            (x, 0.5)
        } else if let Some(value) = parse_length(words[0], box_width, font) {
            (fraction_of(value, box_width), 0.5)
        } else {
            return default;
        };
        return [box_x + x * box_width, box_y + y * box_height];
    }
    let lower0 = words[0].to_ascii_lowercase();
    let lower1 = words[1].to_ascii_lowercase();
    let h_only = |lower: &str| matches!(lower, "left" | "right");
    let v_only = |lower: &str| matches!(lower, "top" | "bottom");
    let is_kw0 = h_frac(&lower0).is_some() || v_frac(&lower0).is_some();
    let is_kw1 = h_frac(&lower1).is_some() || v_frac(&lower1).is_some();
    let len0 = parse_length(words[0], box_width, font);
    let len1 = parse_length(words[1], box_height, font);
    let (fx, fy) = if is_kw0 && is_kw1 {
        if h_only(&lower0) {
            let Some(y) = v_frac(&lower1) else {
                return default;
            };
            (h_frac(&lower0).unwrap_or(0.5), y)
        } else if v_only(&lower0) {
            let Some(x) = h_frac(&lower1) else {
                return default;
            };
            (x, v_frac(&lower0).unwrap_or(0.0))
        } else if h_only(&lower1) {
            (h_frac(&lower1).unwrap_or(0.5), 0.5)
        } else if v_only(&lower1) {
            (0.5, v_frac(&lower1).unwrap_or(0.5))
        } else {
            (0.5, 0.5)
        }
    } else {
        if v_only(&lower0) || h_only(&lower1) {
            return default;
        }
        let Some(x) = h_frac(&lower0).or_else(|| len0.map(|value| fraction_of(value, box_width)))
        else {
            return default;
        };
        let Some(y) = v_frac(&lower1).or_else(|| len1.map(|value| fraction_of(value, box_height)))
        else {
            return default;
        };
        (x, y)
    };
    [box_x + fx * box_width, box_y + fy * box_height]
}

/// Reads `transform-origin` against a viewport, defaulting to its centre.
pub(super) fn transform_origin(
    style: &HashMap<String, String>,
    width: f32,
    height: f32,
) -> [f32; 2] {
    let Some(text) = style.get("transform-origin") else {
        return [width / 2.0, height / 2.0];
    };
    let words: Vec<&str> = text.split_whitespace().collect();
    if words.is_empty() {
        return [width / 2.0, height / 2.0];
    }
    let coordinate =
        |word: &str, basis: f32, keyword_start: f32, keyword_end: f32| -> Option<f32> {
            let lower = word.to_ascii_lowercase();
            match lower.as_str() {
                "left" | "top" => Some(keyword_start),
                "center" => Some(basis / 2.0),
                "right" | "bottom" => Some(keyword_end),
                _ => {
                    if let Some(percent) = lower.strip_suffix('%') {
                        percent
                            .trim()
                            .parse::<f32>()
                            .ok()
                            .map(|v| v / 100.0 * basis)
                    } else if let Some(px) = lower.strip_suffix("px") {
                        px.trim().parse::<f32>().ok()
                    } else {
                        lower.parse::<f32>().ok()
                    }
                }
            }
        };
    if words.len() == 1 {
        let lower = words[0].to_ascii_lowercase();
        if lower == "top" || lower == "bottom" {
            let y = coordinate(words[0], height, 0.0, height).unwrap_or(height / 2.0);
            return [width / 2.0, y];
        }
        let x = coordinate(words[0], width, 0.0, width).unwrap_or(width / 2.0);
        return [x, height / 2.0];
    }
    let x = coordinate(words[0], width, 0.0, width).unwrap_or(width / 2.0);
    let y = coordinate(words[1], height, 0.0, height).unwrap_or(height / 2.0);
    [x, y]
}

/// Reads one geometry property from the resolved style map.
pub(super) fn property(
    style: &HashMap<String, String>,
    name: &str,
    basis: f32,
    font: f32,
) -> Option<f32> {
    let value = style.get(name)?;
    parse_length(value, basis, font)
}

/// Parses one `viewBox` attribute into its four numbers.
pub(super) fn parse_viewbox(text: &str) -> Option<[f32; 4]> {
    let numbers = parse_numbers(text);
    if numbers.len() != 4 || numbers[2] < 0.0 || numbers[3] < 0.0 {
        return None;
    }
    Some([numbers[0], numbers[1], numbers[2], numbers[3]])
}

/// Builds the matrix that maps viewBox user units to the root viewport.
pub(super) fn viewbox_matrix(
    viewbox: Option<[f32; 4]>,
    width: f32,
    height: f32,
    preserve: Option<&str>,
) -> Matrix {
    let Some([min_x, min_y, box_width, box_height]) = viewbox else {
        return Matrix::identity();
    };
    let mut none = false;
    let mut slice = false;
    let mut align = String::from("xmidymid");
    if let Some(preserve) = preserve {
        for token in preserve.split_whitespace() {
            let lower = token.to_ascii_lowercase();
            if lower == "none" {
                none = true;
            } else if lower == "slice" {
                slice = true;
            } else if lower.starts_with("xmin")
                || lower.starts_with("xmid")
                || lower.starts_with("xmax")
            {
                align = lower;
            }
        }
    }
    if none {
        let scale_x = width / box_width;
        let scale_y = height / box_height;
        return Matrix {
            a: scale_x,
            b: 0.0,
            c: 0.0,
            d: scale_y,
            e: -min_x * scale_x,
            f: -min_y * scale_y,
        };
    }
    let scale_x = width / box_width;
    let scale_y = height / box_height;
    let scale = if slice {
        scale_x.max(scale_y)
    } else {
        scale_x.min(scale_y)
    };
    let extra_x = width - box_width * scale;
    let extra_y = height - box_height * scale;
    let offset_x = if align.starts_with("xmin") {
        0.0
    } else if align.starts_with("xmax") {
        extra_x
    } else {
        extra_x / 2.0
    };
    let offset_y = if align.ends_with("ymin") {
        0.0
    } else if align.ends_with("ymax") {
        extra_y
    } else {
        extra_y / 2.0
    };
    Matrix {
        a: scale,
        b: 0.0,
        c: 0.0,
        d: scale,
        e: offset_x - min_x * scale,
        f: offset_y - min_y * scale,
    }
}

/// Reads an opacity value, as a number or a percentage, clamped to 0..1.
pub(super) fn parse_opacity(text: &str) -> Option<f32> {
    let text = text.trim();
    let value = if let Some(percent) = text.strip_suffix('%') {
        percent.trim().parse::<f32>().ok()? / 100.0
    } else {
        text.parse::<f32>().ok()?
    };
    Some(value.clamp(0.0, 1.0))
}

/// Multiplies the alpha of a color by one factor.
pub(super) fn apply_alpha(color: [u8; 4], factor: f32) -> [u8; 4] {
    if factor >= 1.0 {
        return color;
    }
    let alpha = (f32::from(color[3]) * factor.clamp(0.0, 1.0)).round() as u8;
    [color[0], color[1], color[2], alpha]
}

/// Reads `mix-blend-mode` from an SVG style map.
pub(super) fn mix_blend_mode(style: &HashMap<String, String>) -> BlendMode {
    match style
        .get("mix-blend-mode")
        .map(|value| value.trim().to_ascii_lowercase())
        .as_deref()
    {
        Some("multiply") => BlendMode::Multiply,
        Some("screen") => BlendMode::Screen,
        Some("overlay") => BlendMode::Overlay,
        Some("darken") => BlendMode::Darken,
        Some("lighten") => BlendMode::Lighten,
        Some("color-dodge") => BlendMode::ColorDodge,
        Some("color-burn") => BlendMode::ColorBurn,
        Some("hard-light") => BlendMode::HardLight,
        Some("soft-light") => BlendMode::SoftLight,
        Some("difference") => BlendMode::Difference,
        Some("exclusion") => BlendMode::Exclusion,
        Some("hue") => BlendMode::Hue,
        Some("saturation") => BlendMode::Saturation,
        Some("color") => BlendMode::Color,
        Some("luminosity") => BlendMode::Luminosity,
        _ => BlendMode::Normal,
    }
}

/// Reports whether an SVG container element opens an isolated group.
///
/// `isolation: isolate`, a non-normal `mix-blend-mode` and a `will-change`
/// that names a grouping property all create a group. Stacking contexts from
/// `transform`, `z-index`, `clip-path` and `mask` alone do not isolate in SVG.
pub(super) fn isolates(style: &HashMap<String, String>) -> bool {
    if mix_blend_mode(style) != BlendMode::Normal {
        return true;
    }
    if style
        .get("isolation")
        .is_some_and(|value| value.trim().eq_ignore_ascii_case("isolate"))
    {
        return true;
    }
    style.get("will-change").is_some_and(|value| {
        value
            .split([',', ' ', '\t', '\n'])
            .map(str::trim)
            .filter(|word| !word.is_empty())
            .any(|word| {
                [
                    "opacity",
                    "mix-blend-mode",
                    "isolation",
                    "filter",
                    "mask",
                    "mask-image",
                    "clip-path",
                ]
                .iter()
                .any(|name| word.eq_ignore_ascii_case(name))
            })
    })
}

/// Parses a marker `orient` angle with optional CSS angle units.
pub(super) fn parse_marker_angle(text: &str) -> Option<f32> {
    let text = text.trim();
    if let Some(value) = text.strip_suffix("deg") {
        value.trim().parse::<f32>().ok()
    } else if let Some(value) = text.strip_suffix("rad") {
        value.trim().parse::<f32>().ok().map(f32::to_degrees)
    } else if let Some(value) = text.strip_suffix("turn") {
        value.trim().parse::<f32>().ok().map(|value| value * 360.0)
    } else if let Some(value) = text.strip_suffix("grad") {
        value.trim().parse::<f32>().ok().map(|value| value * 0.9)
    } else {
        text.parse::<f32>().ok()
    }
}
