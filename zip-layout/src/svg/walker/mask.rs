//! Resolution of SVG `mask` references into viewport-space shapes.
//!
//! A mask is resolved when the element that names it finishes its walk, so
//! object bounding box units can use the box of the shapes just emitted. The
//! mask content is walked with its own temporary walker, clipped to the mask
//! region, and stored on the element's shape or group end entry.

use super::super::Walker;
use super::super::length::{Matrix, parse_length};
use super::super::rules::style_of;
use super::super::values::{clip_bounds, percent_decode};
use crate::types::{SvgGroup, SvgMask, SvgShape};
use std::collections::HashMap;
use zip_dom::{Namespace, NodeId};

impl Walker<'_> {
    /// Returns the node of the mask referenced by an element's style, if any.
    pub(in crate::svg) fn mask_node(&self, style: &HashMap<String, String>) -> Option<NodeId> {
        if self.mask_depth >= 4 {
            return None;
        }
        let value = style.get("mask").or_else(|| style.get("mask-image"))?;
        for part in value.split(',') {
            let part = part.trim();
            let Some(start) = part.find("url(") else {
                continue;
            };
            let rest = &part[start + 4..];
            let Some(end) = rest.find(')') else {
                continue;
            };
            let url = rest[..end].trim().trim_matches(['"', '\'']);
            let Some(fragment) = url.strip_prefix('#') else {
                continue;
            };
            let id = percent_decode(fragment);
            let Some(node) = self.document.find_by_id_of(self.document.root(), &id) else {
                continue;
            };
            if self
                .document
                .node(node)
                .and_then(|current| current.data().as_element())
                .is_some_and(|element| {
                    element.namespace() == Namespace::Svg
                        && element.name().eq_ignore_ascii_case("mask")
                })
            {
                return Some(node);
            }
        }
        None
    }

    /// Resolves one mask element against the box of the element that uses it.
    #[allow(clippy::too_many_arguments)]
    pub(in crate::svg) fn resolve_mask(
        &self,
        mask_node: NodeId,
        style: &HashMap<String, String>,
        tag: &str,
        font: f32,
        matrix: &Matrix,
        shapes_start: usize,
        shapes_end: usize,
    ) -> Option<SvgMask> {
        let mask_style = style_of(self.document, mask_node, self.rules, None, None);
        let units_ob = mask_style
            .get("maskunits")
            .is_none_or(|value| !value.trim().eq_ignore_ascii_case("userSpaceOnUse"));
        let content_ob = mask_style
            .get("maskcontentunits")
            .is_some_and(|value| value.trim().eq_ignore_ascii_case("objectBoundingBox"));
        let local_box = self
            .mask_box(tag, style, font, matrix, shapes_start, shapes_end)
            .or_else(|| {
                (units_ob || content_ob).then_some([0.0, 0.0, self.view_width, self.view_height])
            });
        if (units_ob || content_ob) && local_box.is_none() {
            return None;
        }
        let width_basis = if units_ob {
            local_box.map_or(1.0, |box_| box_[2])
        } else {
            self.view_width
        };
        let height_basis = if units_ob {
            local_box.map_or(1.0, |box_| box_[3])
        } else {
            self.view_height
        };
        let region_length = |name: &str, default: f32, horizontal: bool| -> f32 {
            let basis = if horizontal {
                width_basis
            } else {
                height_basis
            };
            let fallback = if units_ob {
                default * basis
            } else if horizontal {
                default * self.view_width
            } else {
                default * self.view_height
            };
            mask_style
                .get(name)
                .and_then(|value| parse_length(value, basis, font))
                .filter(|value| value.is_finite())
                .unwrap_or(fallback)
        };
        let rx = region_length("x", -0.1, true);
        let ry = region_length("y", -0.1, false);
        let rw = region_length("width", 1.2, true);
        let rh = region_length("height", 1.2, false);
        let region_world = if rw > 0.0 && rh > 0.0 {
            clip_bounds(&matrix.multiply(&Matrix::translate(rx, ry)), rw, rh)
        } else {
            [0.0, 0.0, 0.0, 0.0]
        };
        let content_base = if content_ob {
            let box_ = local_box?;
            Matrix::translate(box_[0], box_[1]).multiply(&Matrix::scale(box_[2], box_[3]))
        } else {
            Matrix::identity()
        };
        let content_matrix = matrix.multiply(&content_base);
        let luminance = !mask_style
            .get("mask-type")
            .is_some_and(|value| value.trim().eq_ignore_ascii_case("alpha"))
            && !style
                .get("mask-mode")
                .is_some_and(|value| value.trim().eq_ignore_ascii_case("alpha"));
        let children = self
            .document
            .node(mask_node)
            .map(|node| node.children().to_vec())
            .unwrap_or_default();
        let mut walker = Walker {
            document: self.document,
            rules: self.rules,
            view_width: self.view_width,
            view_height: self.view_height,
            diagonal: self.diagonal,
            image_sizes: self.image_sizes,
            clip: Some(region_world),
            clip_outline: None,
            root_scale: self.root_scale,
            use_depth: self.use_depth,
            context_fill: None,
            context_stroke: None,
            shapes: Vec::new(),
            behind: Vec::new(),
            ahead: Vec::new(),
            foreign: Vec::new(),
            mask_depth: self.mask_depth.saturating_add(1),
        };
        for child in children {
            walker.walk(child, Some(&mask_style), 16.0, content_matrix, false, None);
        }
        let mut shapes = Vec::new();
        let mut behind = walker.behind;
        behind.sort_by_key(|(z, _)| *z);
        for (_, group) in behind {
            shapes.extend(group);
        }
        shapes.append(&mut walker.shapes);
        let mut ahead = walker.ahead;
        ahead.sort_by_key(|(z, _)| *z);
        for (_, group) in ahead {
            shapes.extend(group);
        }
        let shapes: Vec<SvgShape> = shapes
            .into_iter()
            .filter(|shape| shape.group == SvgGroup::Shape)
            .collect();
        Some(SvgMask { shapes, luminance })
    }

    /// Returns the element box in local user units for a mask reference.
    fn mask_box(
        &self,
        tag: &str,
        style: &HashMap<String, String>,
        font: f32,
        matrix: &Matrix,
        shapes_start: usize,
        shapes_end: usize,
    ) -> Option<[f32; 4]> {
        match tag {
            "rect" | "circle" | "ellipse" | "line" | "polyline" | "polygon" | "foreignobject"
            | "image" => {
                let box_ = self.element_box(tag, style, font);
                (box_[2] > 0.0 && box_[3] > 0.0).then_some(box_)
            }
            "svg" => Some([0.0, 0.0, self.view_width, self.view_height]),
            _ => {
                let mut bounds = [
                    f32::INFINITY,
                    f32::INFINITY,
                    f32::NEG_INFINITY,
                    f32::NEG_INFINITY,
                ];
                for shape in self.shapes.get(shapes_start..shapes_end).unwrap_or(&[]) {
                    for point in shape.subpaths.iter().flatten() {
                        bounds[0] = bounds[0].min(point[0]);
                        bounds[1] = bounds[1].min(point[1]);
                        bounds[2] = bounds[2].max(point[0]);
                        bounds[3] = bounds[3].max(point[1]);
                    }
                }
                if bounds[0] > bounds[2] || bounds[1] > bounds[3] {
                    return None;
                }
                let inverse = matrix.inverse()?;
                let corners = [
                    [bounds[0], bounds[1]],
                    [bounds[2], bounds[1]],
                    [bounds[2], bounds[3]],
                    [bounds[0], bounds[3]],
                ]
                .map(|point| inverse.apply(point));
                let mut local = [
                    f32::INFINITY,
                    f32::INFINITY,
                    f32::NEG_INFINITY,
                    f32::NEG_INFINITY,
                ];
                for point in corners {
                    local[0] = local[0].min(point[0]);
                    local[1] = local[1].min(point[1]);
                    local[2] = local[2].max(point[0]);
                    local[3] = local[3].max(point[1]);
                }
                let width = local[2] - local[0];
                let height = local[3] - local[1];
                (width > 0.0 && height > 0.0).then_some([local[0], local[1], width, height])
            }
        }
    }
}
