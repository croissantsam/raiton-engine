//! `<use>` expansion, `<switch>` targets and nested `<svg>` viewports.

use super::super::Walker;
use super::super::length::{Matrix, parse_transform};
use super::super::rules::style_of;
use super::super::values::{
    attribute_length, clip_bounds, intersect_clip, parse_viewbox, percent_decode, property,
    transform_origin, viewbox_matrix,
};
use std::collections::HashMap;
use zip_dom::{Namespace, NodeId};

impl Walker<'_> {
    /// Lays out a `<use>` element that names a local fragment.
    pub(super) fn use_element(
        &mut self,
        node: NodeId,
        style: &HashMap<String, String>,
        font: f32,
        matrix: Matrix,
    ) {
        if self.use_depth >= 16 {
            return;
        }
        let Some(href) = style
            .get("href")
            .or_else(|| style.get("xlink:href"))
            .map(|value| value.trim())
        else {
            return;
        };
        let Some(fragment) = href.strip_prefix('#') else {
            return;
        };
        let id = percent_decode(fragment);
        let Some(target) = self.document.find_by_id_of(self.document.root(), &id) else {
            return;
        };
        let x = property(style, "x", self.view_width, font).unwrap_or(0.0);
        let y = property(style, "y", self.view_height, font).unwrap_or(0.0);
        let translated = matrix.multiply(&Matrix::translate(x, y));
        let saved_fill = self.context_fill.clone();
        let saved_stroke = self.context_stroke.clone();
        self.context_fill = Some(self.context_paint(style, "fill"));
        self.context_stroke = Some(self.context_paint(style, "stroke"));
        self.use_depth += 1;
        self.use_target(node, target, style, font, translated);
        self.use_depth -= 1;
        self.context_fill = saved_fill;
        self.context_stroke = saved_stroke;
    }

    /// Renders the target element of one `<use>`.
    fn use_target(
        &mut self,
        use_node: NodeId,
        target: NodeId,
        use_style: &HashMap<String, String>,
        font: f32,
        matrix: Matrix,
    ) {
        let Some(element) = self
            .document
            .node(target)
            .and_then(|node| node.data().as_element())
        else {
            return;
        };
        if element.namespace() != Namespace::Svg {
            return;
        }
        let tag = element.name().to_ascii_lowercase();
        let target_style = style_of(
            self.document,
            target,
            self.rules,
            Some(use_style),
            Some(target),
        );
        if target_style
            .get("display")
            .is_some_and(|value| value.trim().eq_ignore_ascii_case("none"))
        {
            return;
        }
        match tag.as_str() {
            "symbol" | "svg" => {
                self.use_viewport(use_node, target, &target_style, font, matrix);
            }
            "switch" => {
                if let Some(child) = self.switch_child(target, Some(target)) {
                    self.walk(
                        child,
                        Some(&target_style),
                        font,
                        matrix,
                        false,
                        Some(target),
                    );
                }
            }
            _ => self.walk(target, Some(use_style), font, matrix, false, Some(target)),
        }
    }

    /// Lays out a referenced `<symbol>` or `<svg>` as a viewport.
    fn use_viewport(
        &mut self,
        use_node: NodeId,
        target: NodeId,
        target_style: &HashMap<String, String>,
        font: f32,
        viewport_world: Matrix,
    ) {
        let use_width = attribute_length(self.document, use_node, "width", self.view_width, font);
        let use_height =
            attribute_length(self.document, use_node, "height", self.view_height, font);
        let target_width = attribute_length(self.document, target, "width", self.view_width, font);
        let target_height =
            attribute_length(self.document, target, "height", self.view_height, font);
        let width = use_width.or(target_width).unwrap_or(self.view_width);
        let height = use_height.or(target_height).unwrap_or(self.view_height);
        if width <= 0.0 || height <= 0.0 {
            return;
        }
        let viewbox = target_style
            .get("viewbox")
            .and_then(|value| parse_viewbox(value));
        if viewbox.is_some_and(|box_| box_[2] <= 0.0 || box_[3] <= 0.0) {
            return;
        }
        let (view_width, view_height) = viewbox.map_or((width, height), |box_| (box_[2], box_[3]));
        let mapped = viewbox_matrix(
            viewbox,
            width,
            height,
            target_style.get("preserveaspectratio").map(String::as_str),
        );
        let matrix = viewport_world.multiply(&mapped);
        let diagonal = ((view_width * view_width + view_height * view_height) / 2.0).sqrt();
        let overflow_visible = target_style
            .get("overflow")
            .is_some_and(|value| value.trim().eq_ignore_ascii_case("visible"));
        let clip = if overflow_visible {
            self.clip
        } else {
            intersect_clip(self.clip, clip_bounds(&viewport_world, width, height))
        };
        let saved = (
            self.view_width,
            self.view_height,
            self.diagonal,
            self.clip,
            self.clip_outline.clone(),
        );
        self.view_width = view_width;
        self.view_height = view_height;
        self.diagonal = diagonal;
        self.clip = clip;
        let children = self
            .document
            .node(target)
            .map(|node| node.children().to_vec())
            .unwrap_or_default();
        let (child_start, child_behind, child_ahead) =
            (self.shapes.len(), self.behind.len(), self.ahead.len());
        for child in children {
            self.walk(child, Some(target_style), font, matrix, false, Some(target));
        }
        self.merge_layers(child_start, child_behind, child_ahead);
        self.view_width = saved.0;
        self.view_height = saved.1;
        self.diagonal = saved.2;
        self.clip = saved.3;
        self.clip_outline = saved.4;
    }

    /// Lays out a nested `<svg>` element as a new viewport.
    pub(super) fn nested_svg(
        &mut self,
        node: NodeId,
        style: &HashMap<String, String>,
        font: f32,
        parent_matrix: Matrix,
        shadow_root: Option<NodeId>,
    ) {
        let x = property(style, "x", self.view_width, font).unwrap_or(0.0);
        let y = property(style, "y", self.view_height, font).unwrap_or(0.0);
        let width = attribute_length(self.document, node, "width", self.view_width, font)
            .unwrap_or(self.view_width);
        let height = attribute_length(self.document, node, "height", self.view_height, font)
            .unwrap_or(self.view_height);
        if width <= 0.0 || height <= 0.0 {
            return;
        }
        let viewbox = style.get("viewbox").and_then(|value| parse_viewbox(value));
        if viewbox.is_some_and(|box_| box_[2] <= 0.0 || box_[3] <= 0.0) {
            return;
        }
        let (view_width, view_height) = viewbox.map_or((width, height), |box_| (box_[2], box_[3]));
        let mapped = viewbox_matrix(
            viewbox,
            width,
            height,
            style.get("preserveaspectratio").map(String::as_str),
        );
        let raw_transform = style
            .get("transform")
            .map_or_else(Matrix::identity, |text| parse_transform(text));
        let local = if style.contains_key("transform-origin") {
            let offset = transform_origin(style, width, height);
            let pivot = [x + offset[0], y + offset[1]];
            Matrix::translate(pivot[0], pivot[1])
                .multiply(&raw_transform)
                .multiply(&Matrix::translate(-pivot[0], -pivot[1]))
        } else {
            raw_transform
        };
        let viewport_world = parent_matrix
            .multiply(&local)
            .multiply(&Matrix::translate(x, y));
        let matrix = viewport_world.multiply(&mapped);
        let diagonal = ((view_width * view_width + view_height * view_height) / 2.0).sqrt();
        let overflow_visible = style
            .get("overflow")
            .is_some_and(|value| value.trim().eq_ignore_ascii_case("visible"));
        let clip = if overflow_visible {
            self.clip
        } else {
            intersect_clip(self.clip, clip_bounds(&viewport_world, width, height))
        };
        let saved = (
            self.view_width,
            self.view_height,
            self.diagonal,
            self.clip,
            self.clip_outline.clone(),
        );
        self.view_width = view_width;
        self.view_height = view_height;
        self.diagonal = diagonal;
        self.clip = clip;
        let mask_node = self.mask_node(style);
        if mask_node.is_some() {
            self.shapes.push(crate::types::SvgShape {
                group: crate::types::SvgGroup::Begin,
                ..crate::types::SvgShape::default()
            });
        }
        let children = self
            .document
            .node(node)
            .map(|node| node.children().to_vec())
            .unwrap_or_default();
        let (child_start, child_behind, child_ahead) =
            (self.shapes.len(), self.behind.len(), self.ahead.len());
        for child in children {
            self.walk(child, Some(style), font, matrix, false, shadow_root);
        }
        self.merge_layers(child_start, child_behind, child_ahead);
        if let Some(mask_node) = mask_node {
            let mask = self.resolve_mask(
                mask_node,
                style,
                "svg",
                font,
                &matrix,
                child_start,
                self.shapes.len(),
            );
            self.shapes.push(crate::types::SvgShape {
                group: crate::types::SvgGroup::End {
                    blend: crate::types::BlendMode::Normal,
                    opacity: 1.0,
                },
                mask: mask.map(Box::new),
                ..crate::types::SvgShape::default()
            });
        }
        self.view_width = saved.0;
        self.view_height = saved.1;
        self.diagonal = saved.2;
        self.clip = saved.3;
        self.clip_outline = saved.4;
    }
}
