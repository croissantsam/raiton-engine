//! Marker placement and marker instance painting.

use super::super::Walker;
use super::super::gradient::url_paint;
use super::super::length::Matrix;
use super::super::values::{
    clip_bounds, intersect_clip, parse_marker_angle, parse_viewbox, percent_decode, property,
    viewbox_matrix,
};
use std::collections::HashMap;
use zip_dom::{Namespace, NodeId};

/// The vertex and orientation of one marker instance.
#[derive(Clone, Copy)]
struct MarkerVertex {
    /// Point where the marker is drawn.
    vertex: [f32; 2],
    /// Angle of the element at the vertex, in degrees.
    auto_angle: f32,
    /// True for the start marker of the subpath.
    is_start: bool,
}

impl Walker<'_> {
    /// Paints the start, middle and end markers of one subpath.
    #[allow(clippy::type_complexity)]
    pub(super) fn draw_markers(
        &mut self,
        points: &[[f32; 2]],
        closed: bool,
        tangents: &[(Option<[f32; 2]>, Option<[f32; 2]>)],
        style: &HashMap<String, String>,
        font: f32,
        matrix: Matrix,
    ) {
        let start_marker = self.marker_target(style, "marker-start");
        let mid_marker = self.marker_target(style, "marker-mid");
        let end_marker = self.marker_target(style, "marker-end");
        if start_marker.is_none() && mid_marker.is_none() && end_marker.is_none() {
            return;
        }
        let (clean, clean_tangents): (Vec<[f32; 2]>, Vec<(Option<[f32; 2]>, Option<[f32; 2]>)>) =
            if tangents.is_empty() {
                let mut clean: Vec<[f32; 2]> = Vec::new();
                for &point in points {
                    if clean
                        .last()
                        .is_none_or(|last| (last[0] - point[0]).hypot(last[1] - point[1]) > 1.0e-4)
                    {
                        clean.push(point);
                    }
                }
                if closed
                    && clean.len() > 1
                    && (clean[0][0] - clean[clean.len() - 1][0])
                        .hypot(clean[0][1] - clean[clean.len() - 1][1])
                        <= 1.0e-4
                {
                    clean.pop();
                }
                (clean, vec![(None, None); points.len()])
            } else {
                (
                    points.to_vec(),
                    tangents
                        .iter()
                        .copied()
                        .chain(std::iter::repeat((None, None)))
                        .take(points.len())
                        .collect(),
                )
            };
        let count = clean.len();
        if count == 0 {
            return;
        }
        let normalize = |vector: [f32; 2]| -> Option<[f32; 2]> {
            let length = vector[0].hypot(vector[1]);
            (length > 1.0e-5).then_some([vector[0] / length, vector[1] / length])
        };
        let direction = |from: [f32; 2], to: [f32; 2]| -> Option<[f32; 2]> {
            normalize([to[0] - from[0], to[1] - from[1]])
        };
        let listed_only = !tangents.is_empty();
        let tangent_at =
            |index: usize, fallback: Option<[f32; 2]>, outgoing: bool| -> Option<[f32; 2]> {
                let listed = clean_tangents
                    .get(index)
                    .and_then(
                        |(in_tangent, out_tangent)| {
                            if outgoing { *out_tangent } else { *in_tangent }
                        },
                    );
                if listed_only {
                    listed.and_then(normalize)
                } else {
                    fallback.and_then(normalize)
                }
            };
        let average = |a: Option<[f32; 2]>, b: Option<[f32; 2]>| -> f32 {
            let (mut x, mut y) = (0.0_f32, 0.0_f32);
            for vector in [a, b].into_iter().flatten() {
                x += vector[0];
                y += vector[1];
            }
            if x.hypot(y) <= 1.0e-5 {
                if let Some(vector) = b.or(a) {
                    return vector[1].atan2(vector[0]).to_degrees() + 90.0;
                }
                return 0.0;
            }
            y.atan2(x).to_degrees()
        };
        if let Some(marker) = start_marker {
            let out = if count >= 2 {
                tangent_at(0, direction(clean[0], clean[1]), true)
            } else {
                None
            };
            let into = tangent_at(
                0,
                if closed && count >= 2 {
                    direction(clean[count - 1], clean[0])
                } else {
                    None
                },
                false,
            );
            let angle = if count >= 2 { average(into, out) } else { 0.0 };
            self.render_marker(
                marker,
                MarkerVertex {
                    vertex: clean[0],
                    auto_angle: angle,
                    is_start: true,
                },
                style,
                font,
                matrix,
            );
        }
        if let Some(marker) = mid_marker {
            if count == 1 {
                self.render_marker(
                    marker,
                    MarkerVertex {
                        vertex: clean[0],
                        auto_angle: 0.0,
                        is_start: false,
                    },
                    style,
                    font,
                    matrix,
                );
            } else if closed {
                for index in 1..count {
                    let prev = index - 1;
                    let next = if index + 1 == count { 0 } else { index + 1 };
                    let into = tangent_at(index, direction(clean[prev], clean[index]), false);
                    let out = tangent_at(index, direction(clean[index], clean[next]), true);
                    let angle = average(into, out);
                    self.render_marker(
                        marker,
                        MarkerVertex {
                            vertex: clean[index],
                            auto_angle: angle,
                            is_start: false,
                        },
                        style,
                        font,
                        matrix,
                    );
                }
            } else {
                for index in 1..count.saturating_sub(1) {
                    let into = tangent_at(index, direction(clean[index - 1], clean[index]), false);
                    let out = tangent_at(index, direction(clean[index], clean[index + 1]), true);
                    let angle = average(into, out);
                    self.render_marker(
                        marker,
                        MarkerVertex {
                            vertex: clean[index],
                            auto_angle: angle,
                            is_start: false,
                        },
                        style,
                        font,
                        matrix,
                    );
                }
            }
        }
        if let Some(marker) = end_marker {
            let (point, angle) = if count == 1 {
                (clean[0], 0.0)
            } else if closed {
                let into = tangent_at(0, direction(clean[count - 1], clean[0]), false);
                let out = tangent_at(0, direction(clean[0], clean[1]), true);
                (clean[0], average(into, out))
            } else {
                let into = tangent_at(
                    count - 1,
                    direction(clean[count - 2], clean[count - 1]),
                    false,
                );
                let out = tangent_at(count - 1, None, true);
                (clean[count - 1], average(into, out))
            };
            self.render_marker(
                marker,
                MarkerVertex {
                    vertex: point,
                    auto_angle: angle,
                    is_start: false,
                },
                style,
                font,
                matrix,
            );
        }
    }

    /// Looks up one local marker element named by a marker property.
    fn marker_target(&self, style: &HashMap<String, String>, property: &str) -> Option<NodeId> {
        let value = style.get(property).or_else(|| style.get("marker"))?.trim();
        if value.eq_ignore_ascii_case("none") {
            return None;
        }
        let (url, _) = url_paint(value)?;
        let fragment = url.strip_prefix('#')?;
        let id = percent_decode(fragment);
        let node = self.document.find_by_id_of(self.document.root(), &id)?;
        let element = self.document.node(node)?.data().as_element()?;
        if element.namespace() != Namespace::Svg || !element.name().eq_ignore_ascii_case("marker") {
            return None;
        }
        Some(node)
    }

    /// Paints one marker instance at a vertex with an automatic orientation.
    fn render_marker(
        &mut self,
        marker: NodeId,
        at: MarkerVertex,
        style: &HashMap<String, String>,
        font: f32,
        matrix: Matrix,
    ) {
        let MarkerVertex {
            vertex,
            auto_angle,
            is_start,
        } = at;
        if self.use_depth >= 16 {
            return;
        }
        let marker_style = self.inherited_style(marker);
        let marker_width = property(&marker_style, "markerwidth", self.view_width, font)
            .filter(|value| *value > 0.0)
            .unwrap_or(3.0);
        let marker_height = property(&marker_style, "markerheight", self.view_height, font)
            .filter(|value| *value > 0.0)
            .unwrap_or(3.0);
        let ref_x = property(&marker_style, "refx", self.view_width, font).unwrap_or(0.0);
        let ref_y = property(&marker_style, "refy", self.view_height, font).unwrap_or(0.0);
        let user_units = marker_style
            .get("markerunits")
            .is_some_and(|value| value.trim().eq_ignore_ascii_case("userspaceonuse"));
        let stroke_width = property(style, "stroke-width", self.diagonal, font)
            .unwrap_or(1.0)
            .max(0.0);
        let non_scaling = style
            .get("vector-effect")
            .is_some_and(|value| value.trim().eq_ignore_ascii_case("non-scaling-stroke"));
        let marker_scale = if user_units {
            1.0
        } else if non_scaling {
            let scale = matrix.scale_factor();
            if scale > 1.0e-6 {
                stroke_width * self.root_scale / scale
            } else {
                stroke_width
            }
        } else {
            stroke_width
        };
        let orient = marker_style
            .get("orient")
            .map_or("0".to_owned(), |value| value.trim().to_ascii_lowercase());
        let angle = match orient.as_str() {
            "auto" => auto_angle,
            "auto-start-reverse" => {
                if is_start {
                    auto_angle + 180.0
                } else {
                    auto_angle
                }
            }
            _ => parse_marker_angle(&orient).unwrap_or(0.0),
        }
        .rem_euclid(360.0);
        let base = Matrix::translate(vertex[0], vertex[1])
            .multiply(&Matrix::rotate(angle, 0.0, 0.0))
            .multiply(&Matrix::scale(marker_scale, marker_scale));
        let parsed_viewbox = marker_style
            .get("viewbox")
            .and_then(|value| parse_viewbox(value));
        if parsed_viewbox.is_some_and(|box_| box_[2] <= 0.0 || box_[3] <= 0.0) {
            return;
        }
        let viewbox = parsed_viewbox.filter(|box_| box_[2] > 0.0 && box_[3] > 0.0);
        let (view_width, view_height) =
            viewbox.map_or((marker_width, marker_height), |box_| (box_[2], box_[3]));
        let mapped = viewbox_matrix(
            viewbox,
            marker_width,
            marker_height,
            marker_style.get("preserveaspectratio").map(String::as_str),
        );
        let mapped_reference = mapped.apply([ref_x, ref_y]);
        let shift = Matrix::translate(-mapped_reference[0], -mapped_reference[1]);
        let overflow_visible = marker_style.get("overflow").is_some_and(|value| {
            let value = value.trim();
            value.eq_ignore_ascii_case("visible") || value.eq_ignore_ascii_case("auto")
        });
        let clip = if overflow_visible {
            self.clip
        } else {
            let clip_matrix = matrix.multiply(&base).multiply(&shift);
            intersect_clip(
                self.clip,
                clip_bounds(&clip_matrix, marker_width, marker_height),
            )
        };
        let child_matrix = matrix.multiply(&base).multiply(&shift).multiply(&mapped);
        let diagonal = ((view_width * view_width + view_height * view_height) / 2.0).sqrt();
        let saved = (self.view_width, self.view_height, self.diagonal, self.clip);
        self.view_width = view_width;
        self.view_height = view_height;
        self.diagonal = diagonal;
        self.clip = clip;
        let saved_fill = self.context_fill.clone();
        let saved_stroke = self.context_stroke.clone();
        self.context_fill = Some(self.context_paint(style, "fill"));
        self.context_stroke = Some(self.context_paint(style, "stroke"));
        self.use_depth += 1;
        let children = self
            .document
            .node(marker)
            .map(|node| node.children().to_vec())
            .unwrap_or_default();
        let (child_start, child_behind, child_ahead) =
            (self.shapes.len(), self.behind.len(), self.ahead.len());
        for child in children {
            self.walk(child, Some(&marker_style), font, child_matrix, false, None);
        }
        self.merge_layers(child_start, child_behind, child_ahead);
        self.use_depth -= 1;
        self.context_fill = saved_fill;
        self.context_stroke = saved_stroke;
        self.view_width = saved.0;
        self.view_height = saved.1;
        self.diagonal = saved.2;
        self.clip = saved.3;
    }
}
