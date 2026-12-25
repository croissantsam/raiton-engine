//! Painting of SVG `<text>` elements with Ahem glyph boxes.
//!
//! The layout slice does not shape real fonts. An Ahem glyph is a plain square
//! of one em, from 0.8 em above the baseline to 0.2 em below it. Each glyph
//! becomes one filled shape and keeps every SVG paint feature: fill, opacity,
//! clip, transform, gradients and filters.
//!
//! The slice covers `text`, `tspan` and `textPath`, with `x`, `y`, `dx`, `dy`
//! lists, `text-anchor`, `textLength`, `lengthAdjust`, `dominant-baseline`,
//! `font-size`, `font-size-adjust`, `letter-spacing`, `word-spacing` and
//! vertical writing modes. `rotate` and `text-decoration` are not painted.

use super::super::Walker;
use super::super::length::{Matrix, parse_length, parse_numbers};
use super::super::path::parse_path;
use super::super::rules::style_of;
use super::super::selectors::matches_shadow;
use super::super::values::percent_decode;
use std::collections::HashMap;
use zip_dom::{Namespace, NodeId};

/// One character of text with its resolved style and optional text path.
struct Item {
    ch: char,
    style: HashMap<String, String>,
    path: Option<PathRun>,
}

/// A polyline that places glyphs along its length.
#[derive(Clone)]
struct PathRun {
    points: Vec<[f32; 2]>,
    start_offset: f32,
}

impl Walker<'_> {
    /// Emits the glyphs of one `<text>` element.
    pub(super) fn text(
        &mut self,
        node: NodeId,
        style: &HashMap<String, String>,
        font: f32,
        matrix: Matrix,
        shadow_root: Option<NodeId>,
    ) {
        if !is_ahem(style) {
            return;
        }
        let mut items = Vec::new();
        self.collect_text(node, style.clone(), shadow_root, &mut items, None);
        let mut glyphs: Vec<Item> = Vec::new();
        let mut pending_space: Option<Item> = None;
        for mut item in items {
            if item.ch.is_whitespace() {
                if !glyphs.is_empty() && pending_space.is_none() {
                    item.ch = ' ';
                    pending_space = Some(item);
                }
            } else {
                if let Some(space) = pending_space.take() {
                    glyphs.push(space);
                }
                glyphs.push(item);
            }
        }
        if glyphs.is_empty() {
            return;
        }
        let mut first_letter: HashMap<String, String> = HashMap::new();
        for rule in self.rules {
            let mut matched = false;
            for selector in &rule.selectors {
                let base = selector.trim();
                if base.len() > 14
                    && base[base.len() - 14..].eq_ignore_ascii_case("::first-letter")
                    && matches_shadow(
                        self.document,
                        node,
                        base[..base.len() - 14].trim(),
                        shadow_root,
                    )
                    .unwrap_or(false)
                {
                    matched = true;
                    break;
                }
            }
            if matched {
                for (name, value) in &rule.declarations {
                    first_letter.insert(name.clone(), value.clone());
                }
                first_letter.remove("font-size-adjust");
            }
        }
        if !first_letter.is_empty() {
            for (name, value) in &first_letter {
                glyphs[0].style.insert(name.clone(), value.clone());
            }
        }
        let n = glyphs.len();
        let ems: Vec<f32> = glyphs
            .iter()
            .map(|item| {
                let size = item
                    .style
                    .get("font-size")
                    .and_then(|value| parse_length(value, font, font))
                    .or_else(|| {
                        item.style
                            .get("font")
                            .and_then(|value| shorthand_size(value, font))
                    })
                    .filter(|value| *value > 0.0)
                    .unwrap_or(font);
                let adjust = item
                    .style
                    .get("font-size-adjust")
                    .and_then(|value| value.trim().parse::<f32>().ok())
                    .filter(|value| *value > 0.0);
                match adjust {
                    Some(adjust) => size * adjust / 0.8,
                    None => size,
                }
            })
            .collect();
        let letter_spacing = |style: &HashMap<String, String>| -> f32 {
            style
                .get("letter-spacing")
                .and_then(|value| parse_length(value, font, font))
                .unwrap_or(0.0)
        };
        let word_spacing = |style: &HashMap<String, String>| -> f32 {
            style
                .get("word-spacing")
                .and_then(|value| parse_length(value, font, font))
                .unwrap_or(0.0)
        };
        let advances: Vec<f32> = glyphs
            .iter()
            .enumerate()
            .map(|(index, item)| {
                let mut advance = ems[index] + letter_spacing(&item.style);
                if item.ch.is_whitespace() {
                    advance += word_spacing(&item.style);
                }
                advance
            })
            .collect();
        let natural: f32 = advances.iter().sum();
        let text_length = style
            .get("textlength")
            .and_then(|value| parse_length(value, self.view_width, font))
            .filter(|value| *value >= 0.0);
        let adjust_glyphs = style
            .get("lengthadjust")
            .is_some_and(|value| value.trim().eq_ignore_ascii_case("spacingandglyphs"));
        let mut scale = 1.0;
        let mut gap_extra = 0.0;
        if let Some(target) = text_length {
            if adjust_glyphs {
                if natural > 0.0 {
                    scale = target / natural;
                }
            } else if n > 1 {
                gap_extra = (target - natural) / (n - 1) as f32;
            }
        }
        let total = text_length.unwrap_or(natural);
        let anchor = style
            .get("text-anchor")
            .map(|value| value.trim().to_ascii_lowercase())
            .unwrap_or_default();
        let offset = match anchor.as_str() {
            "middle" => total / 2.0,
            "end" => total,
            _ => 0.0,
        };
        let writing_mode = style
            .get("writing-mode")
            .map(|value| value.trim().to_ascii_lowercase())
            .unwrap_or_default();
        let vertical = writing_mode.starts_with("vertical")
            || writing_mode == "tb"
            || writing_mode == "tb-rl"
            || writing_mode == "tb-lr";
        let xs = length_list(style, "x", self.view_width, font);
        let ys = length_list(style, "y", self.view_height, font);
        let dxs = length_list(style, "dx", self.view_width, font);
        let dys = length_list(style, "dy", self.view_height, font);
        let mut pen = if vertical {
            ys.first().copied().unwrap_or(0.0)
        } else {
            xs.first().copied().unwrap_or(0.0)
        } - offset;
        let mut cur_y = ys.first().copied().unwrap_or(0.0);
        let cur_x = xs.first().copied().unwrap_or(0.0);
        let mut path_dist = 0.0_f32;
        let mut path_key: Option<([f32; 2], usize, f32)> = None;
        for (index, item) in glyphs.iter().enumerate() {
            let em = ems[index];
            let advance = advances[index] * scale + if index + 1 < n { gap_extra } else { 0.0 };
            let glyph_w = em * scale;
            if let Some(path) = &item.path {
                let key = (
                    path.points.first().copied().unwrap_or([0.0, 0.0]),
                    path.points.len(),
                    path.start_offset,
                );
                if path_key != Some(key) {
                    path_key = Some(key);
                    path_dist = path.start_offset;
                }
                if !item.ch.is_whitespace() {
                    let points = path.points.clone();
                    let half = glyph_w / 2.0;
                    let (origin, angle) = locate(&points, path_dist + half);
                    let cos = angle.cos();
                    let sin = angle.sin();
                    let corners = [
                        (-half, -0.8 * em),
                        (half, -0.8 * em),
                        (half, 0.2 * em),
                        (-half, 0.2 * em),
                    ];
                    let polygon: Vec<[f32; 2]> = corners
                        .iter()
                        .map(|(x, y)| {
                            [origin[0] + cos * x - sin * y, origin[1] + sin * x + cos * y]
                        })
                        .collect();
                    self.push(vec![(polygon, true)], &item.style, font, matrix);
                }
                path_dist += advance;
                continue;
            }
            let style_i = &item.style;
            if vertical {
                let gy = if index < ys.len() { ys[index] } else { pen };
                let gy = gy + dys.get(index).copied().unwrap_or(0.0);
                let center = cur_x + dxs.get(index).copied().unwrap_or(0.0);
                if !item.ch.is_whitespace() {
                    let polygon = vec![
                        [center - 0.5 * em, gy],
                        [center + 0.5 * em, gy],
                        [center + 0.5 * em, gy + glyph_w],
                        [center - 0.5 * em, gy + glyph_w],
                    ];
                    self.push(vec![(polygon, true)], style_i, font, matrix);
                }
                pen = gy + advance;
                continue;
            }
            let gx = if index < xs.len() {
                xs[index] - offset
            } else {
                pen
            };
            let gx = gx + dxs.get(index).copied().unwrap_or(0.0);
            if index < ys.len() && index > 0 {
                cur_y = ys[index];
            }
            let baseline =
                cur_y + dys.get(index).copied().unwrap_or(0.0) + baseline_shift(style_i, em);
            if !item.ch.is_whitespace() {
                let polygon = vec![
                    [gx, baseline - 0.8 * em],
                    [gx + glyph_w, baseline - 0.8 * em],
                    [gx + glyph_w, baseline + 0.2 * em],
                    [gx, baseline + 0.2 * em],
                ];
                self.push(vec![(polygon, true)], style_i, font, matrix);
            }
            pen = gx + advance;
        }
    }

    /// Collects the characters of a `<text>` subtree in document order.
    fn collect_text(
        &self,
        node: NodeId,
        style: HashMap<String, String>,
        shadow_root: Option<NodeId>,
        out: &mut Vec<Item>,
        path: Option<PathRun>,
    ) {
        let Some(current) = self.document.node(node) else {
            return;
        };
        for child in current.children().to_vec() {
            let Some(child_node) = self.document.node(child) else {
                continue;
            };
            if let Some(text) = child_node.data().as_text() {
                for ch in text.chars() {
                    out.push(Item {
                        ch,
                        style: style.clone(),
                        path: path.clone(),
                    });
                }
                continue;
            }
            let Some(element) = child_node.data().as_element() else {
                continue;
            };
            if element.namespace() != Namespace::Svg {
                continue;
            }
            let tag = element.name().to_ascii_lowercase();
            if tag != "tspan" && tag != "textpath" && tag != "a" && tag != "tref" {
                continue;
            }
            let mut child_style =
                style_of(self.document, child, self.rules, Some(&style), shadow_root);
            let parent_opacity = style
                .get("opacity")
                .and_then(|value| value.trim().parse::<f32>().ok())
                .unwrap_or(1.0);
            let own_opacity = child_style
                .get("opacity")
                .and_then(|value| value.trim().parse::<f32>().ok())
                .unwrap_or(1.0);
            let combined = parent_opacity * own_opacity;
            if combined != 1.0 {
                child_style.insert("opacity".to_owned(), format!("{combined}"));
            } else {
                child_style.remove("opacity");
            }
            if child_style
                .get("display")
                .is_some_and(|value| value.trim().eq_ignore_ascii_case("none"))
            {
                continue;
            }
            if tag == "textpath" {
                let Some(run) = self.text_path(&child_style) else {
                    continue;
                };
                self.collect_text(child, child_style, shadow_root, out, Some(run));
                continue;
            }
            self.collect_text(child, child_style, shadow_root, out, path.clone());
        }
    }

    /// Builds the polyline of one `<textPath>` element.
    fn text_path(&self, style: &HashMap<String, String>) -> Option<PathRun> {
        let start_offset = style
            .get("startoffset")
            .and_then(|value| parse_length(value, self.view_width, 16.0))
            .unwrap_or(0.0);
        let right = style
            .get("side")
            .is_some_and(|value| value.trim().eq_ignore_ascii_case("right"));
        let mut points = if let Some(data) = style.get("path") {
            flatten_path(data)
        } else {
            let href = style.get("href")?.trim();
            let fragment = href.strip_prefix('#')?;
            let id = percent_decode(fragment);
            let node = self.document.find_by_id_of(self.document.root(), &id)?;
            self.polyline_of(node)
        };
        if points.len() < 2 {
            return None;
        }
        if right {
            points.reverse();
        }
        Some(PathRun {
            points,
            start_offset,
        })
    }

    /// Converts one referenced shape element into a polyline.
    fn polyline_of(&self, node: NodeId) -> Vec<[f32; 2]> {
        let Some(element) = self
            .document
            .node(node)
            .and_then(|current| current.data().as_element())
        else {
            return Vec::new();
        };
        let tag = element.name().to_ascii_lowercase();
        let style = style_of(self.document, node, self.rules, None, None);
        let length = |name: &str, basis: f32| -> Option<f32> {
            style
                .get(name)
                .and_then(|value| parse_length(value, basis, 16.0))
        };
        match tag.as_str() {
            "path" => style
                .get("d")
                .map(|data| flatten_path(data))
                .unwrap_or_default(),
            "rect" => {
                let x = length("x", self.view_width).unwrap_or(0.0);
                let y = length("y", self.view_height).unwrap_or(0.0);
                let w = length("width", self.view_width).unwrap_or(0.0);
                let h = length("height", self.view_height).unwrap_or(0.0);
                vec![[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]]
            }
            "line" => vec![
                [
                    length("x1", self.view_width).unwrap_or(0.0),
                    length("y1", self.view_height).unwrap_or(0.0),
                ],
                [
                    length("x2", self.view_width).unwrap_or(0.0),
                    length("y2", self.view_height).unwrap_or(0.0),
                ],
            ],
            "polyline" | "polygon" => style
                .get("points")
                .map(|value| {
                    parse_numbers(value)
                        .chunks_exact(2)
                        .map(|pair| [pair[0], pair[1]])
                        .collect()
                })
                .unwrap_or_default(),
            "circle" | "ellipse" => {
                let cx = length("cx", self.view_width).unwrap_or(0.0);
                let cy = length("cy", self.view_height).unwrap_or(0.0);
                let (rx, ry) = if tag == "circle" {
                    let r = length("r", self.diagonal).unwrap_or(0.0);
                    (r, r)
                } else {
                    let auto = |value: Option<&String>| {
                        value.is_none_or(|value| value.trim().eq_ignore_ascii_case("auto"))
                    };
                    let raw_rx = style.get("rx");
                    let raw_ry = style.get("ry");
                    let rx = if auto(raw_rx) {
                        None
                    } else {
                        length("rx", self.view_width)
                    };
                    let ry = if auto(raw_ry) {
                        None
                    } else {
                        length("ry", self.view_height)
                    };
                    match (rx, ry) {
                        (Some(rx), Some(ry)) => (rx, ry),
                        (Some(rx), None) => (rx, rx),
                        (None, Some(ry)) => (ry, ry),
                        (None, None) => (0.0, 0.0),
                    }
                };
                let steps = 48;
                (0..=steps)
                    .map(|step| {
                        let angle = step as f32 / steps as f32 * std::f32::consts::TAU;
                        [cx + rx * angle.cos(), cy + ry * angle.sin()]
                    })
                    .collect()
            }
            _ => Vec::new(),
        }
    }
}

/// Flattens one `d` attribute into a single polyline.
fn flatten_path(data: &str) -> Vec<[f32; 2]> {
    let mut points = Vec::new();
    for subpath in parse_path(data) {
        points.extend(subpath.points);
    }
    points
}

/// Returns the point and tangent angle at one distance along a polyline.
fn locate(points: &[[f32; 2]], distance: f32) -> ([f32; 2], f32) {
    if points.len() < 2 {
        return (points.first().copied().unwrap_or([0.0, 0.0]), 0.0);
    }
    let mut remaining = distance.max(0.0);
    for pair in points.windows(2) {
        let (a, b) = (pair[0], pair[1]);
        let dx = b[0] - a[0];
        let dy = b[1] - a[1];
        let length = dx.hypot(dy);
        if length <= 1.0e-6 {
            continue;
        }
        if remaining <= length {
            let t = remaining / length;
            return ([a[0] + dx * t, a[1] + dy * t], dy.atan2(dx));
        }
        remaining -= length;
    }
    let last = points[points.len() - 1];
    let previous = points[points.len() - 2];
    let dx = last[0] - previous[0];
    let dy = last[1] - previous[1];
    (last, dy.atan2(dx))
}

/// Parses a whitespace or comma separated list of lengths.
fn length_list(style: &HashMap<String, String>, name: &str, basis: f32, font: f32) -> Vec<f32> {
    let Some(value) = style.get(name) else {
        return Vec::new();
    };
    value
        .split(|character: char| character.is_whitespace() || character == ',')
        .filter(|token| !token.is_empty())
        .filter_map(|token| parse_length(token, basis, font))
        .collect()
}

/// Reads the font size of a CSS `font` shorthand value.
fn shorthand_size(value: &str, font: f32) -> Option<f32> {
    let before = value.split('/').next().unwrap_or(value);
    for token in before.split_whitespace() {
        if let Some(size) = parse_length(token, font, font)
            && size > 0.0
        {
            return Some(size);
        }
    }
    None
}

/// Reports whether a style names the Ahem font, the font whose glyphs are boxes.
fn is_ahem(style: &HashMap<String, String>) -> bool {
    ["font-family", "font"].iter().any(|name| {
        style.get(*name).is_some_and(|value| {
            value
                .split(|character: char| character.is_whitespace() || character == ',')
                .any(|token| {
                    token
                        .trim_matches(|character| character == '\'' || character == '"')
                        .eq_ignore_ascii_case("ahem")
                })
        })
    })
}

/// Returns the baseline shift of one dominant baseline value, in user units.
fn baseline_shift(style: &HashMap<String, String>, em: f32) -> f32 {
    let value = style
        .get("dominant-baseline")
        .map(|value| value.trim().to_ascii_lowercase())
        .unwrap_or_default();
    match value.as_str() {
        "hanging" | "text-before-edge" | "text-top" => 0.8 * em,
        "central" => 0.3 * em,
        "middle" => 0.4 * em,
        "text-after-edge" | "text-bottom" => -0.2 * em,
        "ideographic" => 0.2 * em,
        _ => 0.0,
    }
}
