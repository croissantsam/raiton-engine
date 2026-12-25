//! The SVG element walker and shape emission.

mod filter;
mod image;
mod markers;
mod mask;
mod paint;
mod shapes;
mod text;
mod use_chain;

use super::gradient::{Paint, parse_paint};
use super::length::{Matrix, parse_length, parse_transform_checked};
use super::rules::style_of;
use super::values::{
    apply_alpha, intersect_clip, isolates, mix_blend_mode, origin_in_box, parse_dashes,
    parse_opacity, property,
};
use super::{ForeignRequest, Walker};
use crate::types::{LineCap, LineJoin, SvgForeign, SvgGroup, SvgShape};
pub(super) use paint::{clip_polygon, normalize_outline};
use std::collections::HashMap;
use zip_dom::{Namespace, NodeId};

impl Walker<'_> {
    pub(super) fn walk(
        &mut self,
        node: NodeId,
        parent_style: Option<&HashMap<String, String>>,
        parent_font: f32,
        parent_matrix: Matrix,
        outer: bool,
        shadow_root: Option<NodeId>,
    ) {
        let Some(element) = self
            .document
            .node(node)
            .and_then(|node| node.data().as_element())
        else {
            return;
        };
        if element.namespace() != Namespace::Svg {
            return;
        }
        let tag = element.name().to_ascii_lowercase();
        let attribute_transform = element
            .attributes()
            .iter()
            .find(|attribute| attribute.name().eq_ignore_ascii_case("transform"))
            .map(|attribute| attribute.value().to_owned());
        let style = style_of(self.document, node, self.rules, parent_style, shadow_root);
        if style
            .get("display")
            .is_some_and(|value| value.trim().eq_ignore_ascii_case("none"))
        {
            return;
        }
        if style
            .get("requiredextensions")
            .is_some_and(|value| value.trim().is_empty())
        {
            return;
        }
        if self.has_empty_filter(&style) {
            return;
        }
        let font = style
            .get("font-size")
            .and_then(|value| parse_length(value, parent_font, parent_font))
            .filter(|value| *value > 0.0)
            .unwrap_or(parent_font);
        if tag == "svg" && !outer {
            self.nested_svg(node, &style, font, parent_matrix, shadow_root);
            return;
        }
        let local = if outer {
            Matrix::identity()
        } else {
            let raw = style
                .get("transform")
                .and_then(|text| parse_transform_checked(text))
                .or_else(|| {
                    attribute_transform
                        .as_deref()
                        .and_then(parse_transform_checked)
                })
                .unwrap_or_else(Matrix::identity);
            if style.contains_key("transform-origin") {
                let fill_box = style.get("transform-box").is_some_and(|value| {
                    let value = value.trim().to_ascii_lowercase();
                    value == "fill-box" || value == "content-box" || value == "border-box"
                });
                let box_ = if fill_box {
                    self.element_box(&tag, &style, font)
                } else {
                    [0.0, 0.0, self.view_width, self.view_height]
                };
                let origin = origin_in_box(
                    style.get("transform-origin").map(String::as_str),
                    box_,
                    font,
                );
                Matrix::translate(origin[0], origin[1])
                    .multiply(&raw)
                    .multiply(&Matrix::translate(-origin[0], -origin[1]))
            } else {
                raw
            }
        };
        let matrix = parent_matrix.multiply(&local);
        let saved_clip = self.clip;
        if let Some(bounds) = self.clip_path_bounds(&tag, &style, &matrix, font) {
            self.clip = intersect_clip(self.clip, bounds);
        }
        let saved_outline = self.clip_outline.clone();
        if let Some(outline) = self.basic_shape_outline(&style, &tag, &matrix, font) {
            let inner = normalize_outline(outline);
            self.clip_outline = Some(match &saved_outline {
                Some(outer) => clip_polygon(outer, &inner),
                None => inner,
            });
        }
        let shape_start = self.shapes.len();
        let container = matches!(tag.as_str(), "svg" | "g" | "a" | "use" | "switch");
        let mask_node = if outer { None } else { self.mask_node(&style) };
        let group_mask = container && mask_node.is_some();
        let layered = (container && !outer && isolates(&style)) || group_mask;
        if layered {
            self.shapes.push(SvgShape {
                group: SvgGroup::Begin,
                ..SvgShape::default()
            });
        }
        let child_start = self.shapes.len();
        let (child_behind, child_ahead) = (self.behind.len(), self.ahead.len());
        match tag.as_str() {
            "svg" | "g" | "a" => {
                let children = self
                    .document
                    .node(node)
                    .map(|node| node.children().to_vec())
                    .unwrap_or_default();
                for child in children {
                    self.walk(child, Some(&style), font, matrix, false, shadow_root);
                }
            }
            "switch" => {
                if let Some(child) = self.switch_child(node, shadow_root) {
                    self.walk(child, Some(&style), font, matrix, false, shadow_root);
                }
            }
            "use" => self.use_element(node, &style, font, matrix),
            "rect" => self.rect(&style, font, matrix),
            "circle" => self.circle(&style, font, matrix),
            "ellipse" => self.ellipse(&style, font, matrix),
            "line" => self.line(&style, font, matrix),
            "polyline" => self.polyline(&style, font, matrix, false),
            "polygon" => self.polyline(&style, font, matrix, true),
            "path" => self.path(&style, font, matrix),
            "text" => self.text(node, &style, font, matrix, shadow_root),
            "image" => self.image(&style, font, matrix),
            "foreignobject" => self.foreign_object(node, &style, font, matrix),
            _ => {}
        }
        if container {
            self.merge_layers(child_start, child_behind, child_ahead);
        }
        if layered {
            let mask = if group_mask {
                mask_node.and_then(|mask_node| {
                    self.resolve_mask(
                        mask_node,
                        &style,
                        &tag,
                        font,
                        &matrix,
                        shape_start,
                        self.shapes.len(),
                    )
                })
            } else {
                None
            };
            self.shapes.push(SvgShape {
                group: SvgGroup::End {
                    blend: if isolates(&style) {
                        mix_blend_mode(&style)
                    } else {
                        crate::types::BlendMode::Normal
                    },
                    opacity: 1.0,
                },
                mask: mask.map(Box::new),
                ..SvgShape::default()
            });
        } else if let Some(mask_node) = mask_node {
            let mask = self.resolve_mask(
                mask_node,
                &style,
                &tag,
                font,
                &matrix,
                shape_start,
                self.shapes.len(),
            );
            if let Some(mask) = mask {
                let mask = Box::new(mask);
                for shape in &mut self.shapes[shape_start..] {
                    if shape.group == SvgGroup::Shape && shape.mask.is_none() {
                        shape.mask = Some(mask.clone());
                    }
                }
            }
        }
        let z_index = style
            .get("z-index")
            .and_then(|value| value.trim().parse::<i32>().ok())
            .filter(|value| *value != 0);
        if let Some(z_index) = z_index
            && self.shapes.len() > shape_start
        {
            let group = self.shapes.split_off(shape_start);
            if z_index < 0 {
                self.behind.push((z_index, group));
            } else {
                self.ahead.push((z_index, group));
            }
        }
        self.clip = saved_clip;
        self.clip_outline = saved_outline;
    }

    /// Picks the first rendered child of a `<switch>` element.
    pub(super) fn switch_child(&self, node: NodeId, shadow_root: Option<NodeId>) -> Option<NodeId> {
        let children = self.document.node(node)?.children().to_vec();
        for child in children {
            let Some(element) = self
                .document
                .node(child)
                .and_then(|current| current.data().as_element())
            else {
                continue;
            };
            if element.namespace() != Namespace::Svg {
                continue;
            }
            let child_style = style_of(self.document, child, self.rules, None, shadow_root);
            if child_style
                .get("requiredextensions")
                .is_some_and(|value| value.trim().is_empty())
            {
                continue;
            }
            if child_style
                .get("display")
                .is_some_and(|value| value.trim().eq_ignore_ascii_case("none"))
            {
                continue;
            }
            return Some(child);
        }
        None
    }

    /// Merges the negative and positive `z-index` layers of one element's
    /// subtree into its shapes at the position of that element.
    ///
    /// The entries that the subtree added to `behind` and `ahead` paint around
    /// its normal shapes, but they stay inside the element's own paint
    /// position. An ancestor element contains the layers of its descendants.
    fn merge_layers(&mut self, start: usize, behind_start: usize, ahead_start: usize) {
        let mut body = self.shapes.split_off(start);
        let mut behind = self.behind.split_off(behind_start);
        let mut ahead = self.ahead.split_off(ahead_start);
        behind.sort_by_key(|(z, _)| *z);
        ahead.sort_by_key(|(z, _)| *z);
        let mut ordered = Vec::new();
        for (_, group) in behind {
            ordered.extend(group);
        }
        ordered.append(&mut body);
        for (_, group) in ahead {
            ordered.extend(group);
        }
        self.shapes.extend(ordered);
    }

    pub(super) fn push(
        &mut self,
        subpaths: Vec<(Vec<[f32; 2]>, bool)>,
        style: &HashMap<String, String>,
        font: f32,
        matrix: Matrix,
    ) {
        let mut local = [
            f32::INFINITY,
            f32::INFINITY,
            f32::NEG_INFINITY,
            f32::NEG_INFINITY,
        ];
        for (subpath, _) in &subpaths {
            for point in subpath {
                local[0] = local[0].min(point[0]);
                local[1] = local[1].min(point[1]);
                local[2] = local[2].max(point[0]);
                local[3] = local[3].max(point[1]);
            }
        }
        let local_bounds = if local[0] <= local[2] {
            [local[0], local[1], local[2] - local[0], local[3] - local[1]]
        } else {
            [0.0, 0.0, 0.0, 0.0]
        };
        let mut transformed = Vec::with_capacity(subpaths.len());
        let mut closed = Vec::with_capacity(subpaths.len());
        for (subpath, is_closed) in subpaths {
            let mut points: Vec<[f32; 2]> = subpath
                .into_iter()
                .map(|point| matrix.apply(point))
                .collect();
            if points.len() > 1 {
                if is_closed && points.len() > 2 {
                    let first = points[0];
                    while points.len() > 2 {
                        let last = points[points.len() - 1];
                        if (last[0] - first[0]).hypot(last[1] - first[1]) <= 1.0e-2 {
                            points.pop();
                        } else {
                            break;
                        }
                    }
                    points.push(first);
                }
                transformed.push(points);
                closed.push(is_closed);
            }
        }
        if let Some(outline) = &self.clip_outline {
            let mut clipped = Vec::with_capacity(transformed.len());
            let mut clipped_closed = Vec::with_capacity(closed.len());
            for (points, is_closed) in transformed.into_iter().zip(closed) {
                let mut ring = points;
                if ring.len() > 1 {
                    let first = ring[0];
                    let last = ring[ring.len() - 1];
                    if (last[0] - first[0]).hypot(last[1] - first[1]) <= 1.0e-3 {
                        ring.pop();
                    }
                }
                let mut result = clip_polygon(&ring, outline);
                if result.len() > 2 {
                    if is_closed {
                        let first = result[0];
                        result.push(first);
                    }
                    clipped.push(result);
                    clipped_closed.push(is_closed);
                }
            }
            transformed = clipped;
            closed = clipped_closed;
        }
        if transformed.is_empty() {
            return;
        }
        let current = style
            .get("color")
            .and_then(|value| parse_paint(value, Some([0, 0, 0, 255])))
            .or(Some([0, 0, 0, 255]));
        let fill_paint = self.context_paint(style, "fill");
        let stroke_paint = self.context_paint(style, "stroke");
        let fill = self.resolve_paint(&fill_paint, current, local_bounds, &matrix);
        let stroke = match self.resolve_paint(&stroke_paint, current, local_bounds, &matrix) {
            Some(Paint::Color(color)) => Some(color),
            Some(Paint::Pattern(pattern)) => pattern.rects.first().map(|rect| rect.color),
            Some(Paint::Gradient(gradient)) => {
                let center = matrix.apply([
                    local_bounds[0] + local_bounds[2] / 2.0,
                    local_bounds[1] + local_bounds[3] / 2.0,
                ]);
                let t = gradient.a * center[0] + gradient.b * center[1] + gradient.c;
                gradient_color(&gradient, t)
            }
            None => None,
        };
        if fill.is_none() && stroke.is_none() {
            return;
        }
        let opacity = style
            .get("opacity")
            .and_then(|value| parse_opacity(value))
            .unwrap_or(1.0);
        let fill_opacity = style
            .get("fill-opacity")
            .and_then(|value| parse_opacity(value))
            .unwrap_or(1.0);
        let stroke_opacity = style
            .get("stroke-opacity")
            .and_then(|value| parse_opacity(value))
            .unwrap_or(1.0);
        let hidden = style.get("visibility").is_some_and(|value| {
            let value = value.trim();
            value.eq_ignore_ascii_case("hidden") || value.eq_ignore_ascii_case("collapse")
        });
        if hidden {
            return;
        }
        let mut fill_pattern = None;
        let fill = match fill {
            Some(Paint::Color(color)) => {
                let color = apply_alpha(color, opacity * fill_opacity);
                (Some(color).filter(|color| color[3] > 0), None)
            }
            Some(Paint::Gradient(mut gradient)) => {
                for stop in &mut gradient.stops {
                    stop.color = apply_alpha(stop.color, opacity * fill_opacity);
                }
                gradient.stops.retain(|stop| stop.color[3] > 0);
                let solid = gradient.stops.first().map(|stop| stop.color);
                (solid, Some(gradient))
            }
            Some(Paint::Pattern(mut pattern)) => {
                for rect in &mut pattern.rects {
                    rect.color = apply_alpha(rect.color, opacity * fill_opacity);
                }
                pattern.rects.retain(|rect| rect.color[3] > 0);
                if pattern.rects.is_empty() {
                    (None, None)
                } else {
                    fill_pattern = Some(pattern);
                    (None, None)
                }
            }
            None => (None, None),
        };
        let (fill, fill_gradient) = fill;
        let non_scaling = style
            .get("vector-effect")
            .is_some_and(|value| value.trim().eq_ignore_ascii_case("non-scaling-stroke"));
        let stroke_scale = if non_scaling {
            self.root_scale
        } else {
            matrix.scale_factor()
        };
        let stroke_width = property(style, "stroke-width", self.diagonal, font)
            .unwrap_or(1.0)
            .max(0.0)
            * stroke_scale;
        let stroke = if stroke_width <= 0.0 {
            None
        } else {
            stroke
                .map(|color| apply_alpha(color, opacity * stroke_opacity))
                .filter(|color| color[3] > 0)
        };
        if fill.is_none() && fill_gradient.is_none() && fill_pattern.is_none() && stroke.is_none() {
            return;
        }
        let linecap = match style
            .get("stroke-linecap")
            .map(|value| value.trim().to_ascii_lowercase())
            .as_deref()
        {
            Some("round") => LineCap::Round,
            Some("square") => LineCap::Square,
            _ => LineCap::Butt,
        };
        let linejoin = match style
            .get("stroke-linejoin")
            .map(|value| value.trim().to_ascii_lowercase())
            .as_deref()
        {
            Some("round") => LineJoin::Round,
            Some("bevel") => LineJoin::Bevel,
            _ => LineJoin::Miter,
        };
        let miter_limit = style
            .get("stroke-miterlimit")
            .and_then(|value| value.trim().parse::<f32>().ok())
            .filter(|value| value.is_finite() && *value >= 1.0)
            .unwrap_or(4.0);
        let scale = matrix.scale_factor();
        let total_length: f32 = transformed
            .iter()
            .flat_map(|subpath| subpath.windows(2))
            .map(|pair| (pair[1][0] - pair[0][0]).hypot(pair[1][1] - pair[0][1]))
            .sum();
        let path_length = style
            .get("path-length")
            .or_else(|| style.get("pathlength"))
            .and_then(|value| {
                let value = value.trim();
                parse_length(value, 1.0, font).or_else(|| value.parse::<f32>().ok())
            })
            .filter(|value| value.is_finite());
        let dash_scale = match path_length {
            Some(value) if value < 0.0 => Some(scale),
            Some(0.0) => None,
            Some(value) if total_length > 0.0 => Some(total_length / value),
            _ => Some(scale),
        };
        let dashes = dash_scale.map_or_else(Vec::new, |dash_scale| {
            parse_dashes(
                style.get("stroke-dasharray").map(String::as_str),
                self.diagonal,
                font,
                dash_scale,
            )
        });
        let dash_offset = style
            .get("stroke-dashoffset")
            .and_then(|value| parse_length(value, self.diagonal, font))
            .filter(|value| value.is_finite())
            .unwrap_or(0.0)
            * dash_scale.unwrap_or(0.0);
        let filter = self.parse_svg_filter(style, font, &matrix, local_bounds);
        self.shapes.push(SvgShape {
            subpaths: transformed,
            closed,
            fill,
            fill_gradient,
            fill_pattern,
            image: None,
            foreign: None,
            stroke,
            stroke_width,
            linecap,
            linejoin,
            miter_limit,
            dashes,
            dash_offset,
            clip: self.clip,
            filter_ops: filter
                .as_ref()
                .map(|data| data.ops.clone())
                .unwrap_or_default(),
            filter_region: filter.as_ref().map_or([0.0; 4], |data| data.region),
            filter_subregions: filter
                .as_ref()
                .map(|data| data.subregions.clone())
                .unwrap_or_default(),
            filter_matrices: filter
                .as_ref()
                .map(|data| data.matrices.clone())
                .unwrap_or_default(),
            filter_linear: filter.as_ref().is_some_and(|data| data.linear),
            blend_mode: mix_blend_mode(style),
            mask: None,
            group: SvgGroup::Shape,
        });
    }

    /// Emits the paint placeholder of one `<foreignObject>` element.
    ///
    /// The HTML content is laid out later, by the page flow, and stored in the
    /// placeholder. The placeholder matrix maps the content pixels to the
    /// viewport. A background color paints as a plain rectangle behind the
    /// content, as the element itself paints behind its children.
    pub(super) fn foreign_object(
        &mut self,
        node: NodeId,
        style: &HashMap<String, String>,
        font: f32,
        matrix: Matrix,
    ) {
        let x = property(style, "x", self.view_width, font).unwrap_or(0.0);
        let y = property(style, "y", self.view_height, font).unwrap_or(0.0);
        let width = property(style, "width", self.view_width, font).unwrap_or(0.0);
        let height = property(style, "height", self.view_height, font).unwrap_or(0.0);
        if width <= 0.0 || height <= 0.0 {
            return;
        }
        let local = matrix.multiply(&Matrix::translate(x, y));
        let corners = [[0.0, 0.0], [width, 0.0], [width, height], [0.0, height]]
            .map(|point| local.apply(point));
        let mut bounds = [
            f32::INFINITY,
            f32::INFINITY,
            f32::NEG_INFINITY,
            f32::NEG_INFINITY,
        ];
        for point in corners {
            bounds[0] = bounds[0].min(point[0]);
            bounds[1] = bounds[1].min(point[1]);
            bounds[2] = bounds[2].max(point[0]);
            bounds[3] = bounds[3].max(point[1]);
        }
        let hidden = style.get("visibility").is_some_and(|value| {
            let value = value.trim();
            value.eq_ignore_ascii_case("hidden") || value.eq_ignore_ascii_case("collapse")
        });
        if hidden {
            return;
        }
        let overflow_visible = style
            .get("overflow")
            .is_some_and(|value| value.trim().eq_ignore_ascii_case("visible"));
        let clip = if overflow_visible {
            self.clip
        } else {
            intersect_clip(self.clip, bounds)
        };
        let opacity = style
            .get("opacity")
            .and_then(|value| parse_opacity(value))
            .unwrap_or(1.0);
        if opacity <= 0.0 {
            return;
        }
        let background = style
            .get("background-color")
            .and_then(|value| crate::color::parse(value.trim()))
            .or_else(|| {
                style
                    .get("background")
                    .and_then(|value| value.split_whitespace().find_map(crate::color::parse))
            })
            .filter(|color| color[3] > 0);
        if let Some(color) = background {
            let mut points = corners.to_vec();
            points.push(corners[0]);
            self.shapes.push(SvgShape {
                subpaths: vec![points],
                closed: vec![true],
                fill: Some(color),
                clip: self.clip,
                ..SvgShape::default()
            });
        }
        let shape = self.shapes.len();
        self.shapes.push(SvgShape {
            foreign: Some(SvgForeign {
                matrix: [local.a, local.b, local.c, local.d, local.e, local.f],
                clip,
                opacity,
                ..SvgForeign::default()
            }),
            ..SvgShape::default()
        });
        self.foreign.push(ForeignRequest {
            node,
            shape,
            width,
            height,
        });
    }
}

/// Returns the stop color of a linear gradient at one parameter value.
fn gradient_color(gradient: &crate::types::SvgGradient, t: f32) -> Option<[u8; 4]> {
    let first = gradient.stops.first()?;
    if t <= first.offset {
        return Some(first.color);
    }
    for pair in gradient.stops.windows(2) {
        let (start, left) = (pair[0].offset, pair[0].color);
        let (end, right) = (pair[1].offset, pair[1].color);
        if t <= end {
            let span = end - start;
            let mix = if span <= 1.0e-6 {
                1.0
            } else {
                ((t - start) / span).clamp(0.0, 1.0)
            };
            let mut color = [0_u8; 4];
            for channel in 0..4 {
                let a = f32::from(left[channel]);
                let b = f32::from(right[channel]);
                color[channel] = (a + (b - a) * mix).round().clamp(0.0, 255.0) as u8;
            }
            return Some(color);
        }
    }
    gradient.stops.last().map(|stop| stop.color)
}
