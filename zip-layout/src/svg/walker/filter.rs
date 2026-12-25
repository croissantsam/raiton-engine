//! Readers for SVG `<filter>` definitions applied to a shape.
//!
//! The reader resolves the `filter` value of an element to its `<filter>`
//! element, reads the filter region and the primitives the painter knows, and
//! converts every length to viewport pixels. A primitive the reader does not
//! understand drops the whole filter, so the element keeps its plain paint
//! instead of a wrong one.

use super::super::Walker;
use super::super::length::{Matrix, parse_length, parse_numbers};
use super::super::rules::style_of;
use super::super::values::{parse_opacity, percent_decode};
use crate::types::FilterOp;
use std::collections::HashMap;
use zip_dom::Namespace;

/// Filter buffers: `SourceGraphic`, `SourceAlpha`, `FillPaint`, `StrokePaint`
/// and one transparent input, before the first primitive result.
const INPUTS: u8 = 5;

/// Parsed filter of one shape, in viewport pixels.
pub(super) struct SvgFilterData {
    /// Primitives in order.
    pub(super) ops: Vec<FilterOp>,
    /// Filter region as left, top, right, bottom.
    pub(super) region: [f32; 4],
    /// Subregion of each primitive as left, top, right, bottom.
    pub(super) subregions: Vec<[f32; 4]>,
    /// 4x5 color matrices indexed by `FilterOp::ColorMatrix`.
    pub(super) matrices: Vec<[f32; 20]>,
    /// True when color primitives work in linearRGB.
    pub(super) linear: bool,
}

impl Walker<'_> {
    /// Reads the SVG filter that the element style names, when the reader
    /// understands every primitive of it.
    pub(super) fn parse_svg_filter(
        &self,
        style: &HashMap<String, String>,
        font: f32,
        matrix: &Matrix,
        bbox: [f32; 4],
    ) -> Option<SvgFilterData> {
        let value = style.get("filter")?.trim();
        if value.is_empty() || value.eq_ignore_ascii_case("none") {
            return None;
        }
        let lower = value.to_ascii_lowercase();
        let start = lower.find("url(")?;
        let rest = &value[start + 4..];
        let close = rest.find(')')?;
        // Only a single `url()` reference is understood.
        if rest[close + 1..].trim().contains("url(") {
            return None;
        }
        let url = rest[..close].trim().trim_matches(['"', '\'']);
        let fragment = url.strip_prefix('#')?;
        let id = percent_decode(fragment);
        let node = self.document.find_by_id_of(self.document.root(), &id)?;
        let element = self.document.node(node)?.data().as_element()?;
        if element.namespace() != Namespace::Svg || !element.name().eq_ignore_ascii_case("filter") {
            return None;
        }
        let filter_style = style_of(self.document, node, self.rules, None, None);
        let scale = matrix.scale_factor().max(1.0e-6);
        let object_bbox = !filter_style
            .get("filterunits")
            .is_some_and(|units| units.trim().eq_ignore_ascii_case("userSpaceOnUse"));
        let local_region = if object_bbox {
            let fraction = |name: &str, default: f32| -> f32 {
                match filter_style.get(name) {
                    Some(text) => parse_fraction(text).unwrap_or(default),
                    None => default,
                }
            };
            [
                bbox[0] + fraction("x", -0.1) * bbox[2],
                bbox[1] + fraction("y", -0.1) * bbox[3],
                fraction("width", 1.2) * bbox[2],
                fraction("height", 1.2) * bbox[3],
            ]
        } else {
            let length = |name: &str, default: f32, basis: f32| -> f32 {
                filter_style
                    .get(name)
                    .and_then(|text| parse_length(text, basis, font))
                    .unwrap_or(default)
            };
            let width = self.view_width.max(1.0);
            let height = self.view_height.max(1.0);
            [
                length("x", -0.1 * width, width),
                length("y", -0.1 * height, height),
                length("width", 1.2 * width, width),
                length("height", 1.2 * height, height),
            ]
        };
        let region = map_rect(matrix, local_region);
        if region[2] <= region[0] || region[3] <= region[1] {
            return None;
        }
        let primitive_bbox = !filter_style
            .get("primitiveunits")
            .is_some_and(|units| units.trim().eq_ignore_ascii_case("userSpaceOnUse"));
        let linear = !filter_style
            .get("color-interpolation-filters")
            .is_some_and(|value| value.trim().eq_ignore_ascii_case("sRGB"));
        let children = self
            .document
            .node(node)
            .map(|node| node.children().to_vec())
            .unwrap_or_default();
        let mut ops = Vec::new();
        let mut subregions = Vec::new();
        let mut matrices = Vec::new();
        let mut results: HashMap<String, u8> = HashMap::new();
        for child in children {
            let Some(child_element) = self
                .document
                .node(child)
                .and_then(|node| node.data().as_element())
            else {
                continue;
            };
            if child_element.namespace() != Namespace::Svg {
                continue;
            }
            let tag = child_element.name().to_ascii_lowercase();
            if !tag.starts_with("fe") {
                continue;
            }
            let primitive = style_of(self.document, child, self.rules, None, None);
            let subregion = primitive_subregion(
                &primitive,
                primitive_bbox,
                bbox,
                local_region,
                (self.view_width.max(1.0), self.view_height.max(1.0)),
                font,
            );
            let subregion = map_rect(matrix, subregion);
            let index = ops.len() as u8;
            let default_input = if index == 0 { 0 } else { INPUTS + index - 1 };
            let input = |name: &str| -> u8 { read_input(name, &results, default_input) };
            let first = primitive.get("in").map(String::as_str);
            let second = primitive.get("in2").map(String::as_str);
            let in1 = first.map_or(default_input, input);
            let in2 = second.map_or(default_input, input);
            let op = match tag.as_str() {
                "feflood" => {
                    let color = primitive
                        .get("flood-color")
                        .and_then(|text| crate::color::parse(text))
                        .unwrap_or([0, 0, 0, 255]);
                    let opacity = primitive
                        .get("flood-opacity")
                        .and_then(|text| parse_opacity(text))
                        .unwrap_or(1.0);
                    FilterOp::Flood {
                        color: apply_alpha(color, opacity),
                    }
                }
                "feoffset" => FilterOp::Offset {
                    input: in1,
                    dx: number(&primitive, "dx", 0.0) * scale,
                    dy: number(&primitive, "dy", 0.0) * scale,
                },
                "fegaussianblur" => {
                    let values = primitive
                        .get("stddeviation")
                        .map(|text| parse_numbers(text))
                        .unwrap_or_default();
                    let sx = values.first().copied().unwrap_or(0.0).max(0.0) * scale;
                    let sy = values.get(1).copied().unwrap_or(sx / scale).max(0.0) * scale;
                    FilterOp::SvgBlur { input: in1, sx, sy }
                }
                "fecolormatrix" => {
                    let kind = primitive
                        .get("type")
                        .map(|value| value.trim().to_ascii_lowercase())
                        .unwrap_or_else(|| "matrix".to_owned());
                    let values = primitive
                        .get("values")
                        .map(|text| parse_numbers(text))
                        .unwrap_or_default();
                    let matrix = color_matrix(&kind, &values)?;
                    let matrix_index = u16::try_from(matrices.len()).ok()?;
                    matrices.push(matrix);
                    FilterOp::ColorMatrix {
                        input: in1,
                        index: matrix_index,
                    }
                }
                "fecomposite" => {
                    let operator = match primitive
                        .get("operator")
                        .map(|value| value.trim().to_ascii_lowercase())
                        .as_deref()
                    {
                        Some("in") => 1,
                        Some("out") => 2,
                        Some("atop") => 3,
                        Some("xor") => 4,
                        Some("arithmetic") => 5,
                        _ => 0,
                    };
                    FilterOp::Composite {
                        in1,
                        in2,
                        operator,
                        k: [
                            number(&primitive, "k1", 0.0),
                            number(&primitive, "k2", 0.0),
                            number(&primitive, "k3", 0.0),
                            number(&primitive, "k4", 0.0),
                        ],
                    }
                }
                "femerge" => {
                    let nodes = self
                        .document
                        .node(child)
                        .map(|node| node.children().to_vec())
                        .unwrap_or_default();
                    let mut inputs = [0_u8; 8];
                    let mut count = 0usize;
                    for node_child in nodes {
                        let Some(node_element) = self
                            .document
                            .node(node_child)
                            .and_then(|node| node.data().as_element())
                        else {
                            continue;
                        };
                        if node_element.namespace() != Namespace::Svg
                            || !node_element.name().eq_ignore_ascii_case("feMergeNode")
                        {
                            continue;
                        }
                        if count >= inputs.len() {
                            return None;
                        }
                        let node_style =
                            style_of(self.document, node_child, self.rules, None, None);
                        inputs[count] = node_style
                            .get("in")
                            .map_or(default_input, |name| input(name));
                        count += 1;
                    }
                    if count == 0 {
                        return None;
                    }
                    FilterOp::Merge {
                        inputs,
                        count: count as u8,
                    }
                }
                "feblend" => {
                    let mode = match primitive
                        .get("mode")
                        .map(|value| value.trim().to_ascii_lowercase())
                        .as_deref()
                    {
                        Some("multiply") => 1,
                        Some("screen") => 2,
                        Some("darken") => 3,
                        Some("lighten") => 4,
                        Some("overlay") => 5,
                        Some("color-dodge") => 6,
                        Some("color-burn") => 7,
                        Some("hard-light") => 8,
                        Some("soft-light") => 9,
                        Some("difference") => 10,
                        Some("exclusion") => 11,
                        _ => 0,
                    };
                    FilterOp::Blend { in1, in2, mode }
                }
                "femorphology" => {
                    let dilate = primitive
                        .get("operator")
                        .is_none_or(|value| !value.trim().eq_ignore_ascii_case("erode"));
                    let values = primitive
                        .get("radius")
                        .map(|text| parse_numbers(text))
                        .unwrap_or_default();
                    let rx = values.first().copied().unwrap_or(0.0).max(0.0) * scale;
                    let ry = values
                        .get(1)
                        .map(|value| value * scale)
                        .unwrap_or(rx)
                        .max(0.0);
                    FilterOp::Morphology {
                        input: in1,
                        dilate,
                        rx,
                        ry,
                    }
                }
                "fetile" => FilterOp::Tile { input: in1 },
                "fedropshadow" => {
                    let values = primitive
                        .get("stddeviation")
                        .map(|text| parse_numbers(text))
                        .unwrap_or_default();
                    let sx = values.first().copied().unwrap_or(2.0).max(0.0) * scale;
                    let sy = values.get(1).copied().unwrap_or(sx / scale).max(0.0) * scale;
                    let color = primitive
                        .get("flood-color")
                        .and_then(|text| crate::color::parse(text))
                        .unwrap_or([0, 0, 0, 255]);
                    let opacity = primitive
                        .get("flood-opacity")
                        .and_then(|text| parse_opacity(text))
                        .unwrap_or(1.0);
                    FilterOp::SvgDropShadow {
                        input: in1,
                        dx: number(&primitive, "dx", 2.0) * scale,
                        dy: number(&primitive, "dy", 2.0) * scale,
                        sx,
                        sy,
                        color: apply_alpha(color, opacity),
                    }
                }
                "fedisplacementmap" => {
                    let channel = |name: &str| -> u8 {
                        match primitive
                            .get(name)
                            .map(|value| value.trim().to_ascii_lowercase())
                            .as_deref()
                        {
                            Some("r") => 0,
                            Some("g") => 1,
                            Some("b") => 2,
                            Some("a") => 3,
                            _ => 3,
                        }
                    };
                    let x_channel = channel("xchannelselector");
                    let y_channel = channel("ychannelselector");
                    FilterOp::DisplacementMap {
                        in1,
                        in2,
                        x_channel,
                        y_channel,
                        scale: number(&primitive, "scale", 0.0) * scale,
                    }
                }
                _ => return None,
            };
            if let Some(name) = primitive.get("result") {
                let name = name.trim();
                if !name.is_empty() && !name.eq_ignore_ascii_case("SourceGraphic") {
                    results.insert(name.to_owned(), INPUTS + index);
                }
            }
            ops.push(op);
            subregions.push(subregion);
        }
        if ops.is_empty() {
            return None;
        }
        Some(SvgFilterData {
            ops,
            region,
            subregions,
            matrices,
            linear,
        })
    }
}

/// Maps one `url()` input name to its buffer index.
fn read_input(name: &str, results: &HashMap<String, u8>, default: u8) -> u8 {
    let name = name.trim();
    if name.eq_ignore_ascii_case("SourceGraphic") {
        return 0;
    }
    if name.eq_ignore_ascii_case("SourceAlpha") {
        return 1;
    }
    if name.eq_ignore_ascii_case("FillPaint") {
        return 2;
    }
    if name.eq_ignore_ascii_case("StrokePaint") {
        return 3;
    }
    if name.eq_ignore_ascii_case("BackgroundImage")
        || name.eq_ignore_ascii_case("BackgroundAlpha")
        || name.eq_ignore_ascii_case("none")
    {
        return 4;
    }
    results.get(name).copied().unwrap_or(default)
}

/// Reads one numeric attribute of a primitive.
fn number(style: &HashMap<String, String>, name: &str, default: f32) -> f32 {
    style
        .get(name)
        .and_then(|text| text.trim().parse::<f32>().ok())
        .filter(|value| value.is_finite())
        .unwrap_or(default)
}

/// Reads an object-bounding-box fraction or percentage.
fn parse_fraction(text: &str) -> Option<f32> {
    let text = text.trim();
    if let Some(percent) = text.strip_suffix('%') {
        return percent
            .trim()
            .parse::<f32>()
            .ok()
            .map(|value| value / 100.0);
    }
    text.parse::<f32>().ok()
}

/// Computes the 4x5 matrix of one `feColorMatrix` type.
fn color_matrix(kind: &str, values: &[f32]) -> Option<[f32; 20]> {
    match kind {
        "saturate" => {
            let s = values.first().copied().unwrap_or(1.0);
            Some([
                0.213 + 0.787 * s,
                0.715 - 0.715 * s,
                0.072 - 0.072 * s,
                0.0,
                0.0,
                0.213 - 0.213 * s,
                0.715 + 0.285 * s,
                0.072 - 0.072 * s,
                0.0,
                0.0,
                0.213 - 0.213 * s,
                0.715 - 0.715 * s,
                0.072 + 0.928 * s,
                0.0,
                0.0,
                0.0,
                0.0,
                0.0,
                1.0,
                0.0,
            ])
        }
        "huerotate" => {
            let degrees = values.first().copied().unwrap_or(0.0);
            let radians = degrees.to_radians();
            let (sin, cos) = radians.sin_cos();
            Some([
                0.213 + cos * 0.787 - sin * 0.213,
                0.715 - cos * 0.715 - sin * 0.715,
                0.072 - cos * 0.072 + sin * 0.928,
                0.0,
                0.0,
                0.213 - cos * 0.213 + sin * 0.143,
                0.715 + cos * 0.285 + sin * 0.140,
                0.072 - cos * 0.072 - sin * 0.283,
                0.0,
                0.0,
                0.213 - cos * 0.213 - sin * 0.787,
                0.715 - cos * 0.715 + sin * 0.715,
                0.072 + cos * 0.928 + sin * 0.072,
                0.0,
                0.0,
                0.0,
                0.0,
                0.0,
                1.0,
                0.0,
            ])
        }
        "luminancetoalpha" => Some([
            0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.2125,
            0.7154, 0.0721, 0.0, 0.0,
        ]),
        _ => {
            if values.len() < 20 {
                return None;
            }
            let mut matrix = [0.0_f32; 20];
            matrix.copy_from_slice(&values[..20]);
            Some(matrix)
        }
    }
}

/// Reads the subregion of one primitive in local user units.
fn primitive_subregion(
    style: &HashMap<String, String>,
    object_bbox: bool,
    bbox: [f32; 4],
    region: [f32; 4],
    viewport: (f32, f32),
    font: f32,
) -> [f32; 4] {
    let width = region[2];
    let height = region[3];
    let read = |name: &str, default: f32, horizontal: bool, size: f32| -> f32 {
        let Some(text) = style.get(name) else {
            return default;
        };
        let text = text.trim();
        let origin = if horizontal { region[0] } else { region[1] };
        if let Some(percent) = text.strip_suffix('%') {
            if let Ok(value) = percent.trim().parse::<f32>() {
                return origin + value / 100.0 * size;
            }
            return default;
        }
        if object_bbox {
            let base = if horizontal { bbox[0] } else { bbox[1] };
            parse_fraction(text).map_or(default, |value| base + value * size)
        } else {
            let basis = if horizontal { viewport.0 } else { viewport.1 };
            parse_length(text, basis, font).unwrap_or(default)
        }
    };
    let x = read("x", region[0], true, width);
    let y = read("y", region[1], false, height);
    let w = read("width", width, true, width);
    let h = read("height", height, false, height);
    [x, y, w, h]
}

/// Maps a local rectangle `[x, y, w, h]` through a matrix to viewport bounds.
fn map_rect(matrix: &Matrix, rect: [f32; 4]) -> [f32; 4] {
    let [x, y, w, h] = rect;
    let corners = [
        matrix.apply([x, y]),
        matrix.apply([x + w, y]),
        matrix.apply([x + w, y + h]),
        matrix.apply([x, y + h]),
    ];
    let mut left = f32::INFINITY;
    let mut top = f32::INFINITY;
    let mut right = f32::NEG_INFINITY;
    let mut bottom = f32::NEG_INFINITY;
    for corner in corners {
        left = left.min(corner[0]);
        top = top.min(corner[1]);
        right = right.max(corner[0]);
        bottom = bottom.max(corner[1]);
    }
    [left, top, right, bottom]
}

/// Scales a color's alpha by one opacity factor.
fn apply_alpha(color: [u8; 4], opacity: f32) -> [u8; 4] {
    let alpha = f32::from(color[3]) * opacity.clamp(0.0, 1.0);
    [
        color[0],
        color[1],
        color[2],
        alpha.round().clamp(0.0, 255.0) as u8,
    ]
}
