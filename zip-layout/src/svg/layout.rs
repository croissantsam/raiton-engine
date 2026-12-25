//! Root and inline `<svg>` viewports, viewBox mapping and ancestor transforms.

use super::length::{Matrix, parse_length, parse_transform};
use super::rules::style_of;
use super::values::{clip_bounds, parse_viewbox, transform_origin, viewbox_matrix};
use super::values::{isolates, mix_blend_mode};
use super::walker::{clip_polygon, normalize_outline};
use super::{ForeignRequest, Rule, Walker};
use crate::types::{BlendMode, SvgGroup, SvgPattern, SvgShape};
use std::collections::HashMap;
use zip_dom::{Document, NodeId};

/// Returns the combined CSS transform of the HTML ancestors of one `<svg>`.
pub(super) fn ancestor_transform(document: &Document, root: NodeId, rules: &[Rule]) -> Matrix {
    let mut nodes = Vec::new();
    let mut current = document.node(root).and_then(|node| node.parent());
    while let Some(node) = current {
        if document
            .node(node)
            .and_then(|node| node.data().as_element())
            .is_some()
        {
            nodes.push(node);
        }
        current = document.node(node).and_then(|node| node.parent());
    }
    nodes.reverse();
    let mut matrix = Matrix::identity();
    let mut parent_style: Option<HashMap<String, String>> = None;
    for node in nodes {
        let style = style_of(document, node, rules, parent_style.as_ref(), None);
        let width = style
            .get("width")
            .and_then(|value| parse_length(value, 800.0, 16.0))
            .filter(|value| *value > 0.0)
            .unwrap_or(0.0);
        let height = style
            .get("height")
            .and_then(|value| parse_length(value, 600.0, 16.0))
            .filter(|value| *value > 0.0)
            .unwrap_or(0.0);
        if let Some(text) = style.get("transform")
            && !text.trim().is_empty()
            && !text.trim().eq_ignore_ascii_case("none")
        {
            let raw = parse_transform(text);
            let origin = transform_origin(&style, width, height);
            let local = Matrix::translate(origin[0], origin[1])
                .multiply(&raw)
                .multiply(&Matrix::translate(-origin[0], -origin[1]));
            matrix = matrix.multiply(&local);
        }
        parent_style = Some(style);
    }
    matrix
}

/// Maps every shape through the CSS transform of an HTML ancestor.
pub(super) fn transform_shapes(shapes: &mut [SvgShape], matrix: &Matrix) {
    let scale = matrix.scale_factor();
    let inverse = matrix.inverse();
    for shape in shapes {
        for point in shape.subpaths.iter_mut().flatten() {
            *point = matrix.apply(*point);
        }
        if let (Some(gradient), Some(inverse)) = (&mut shape.fill_gradient, &inverse) {
            // The transformed parameter at p is the old parameter at M^-1 p.
            let origin = inverse.apply([0.0, 0.0]);
            let across = inverse.apply([1.0, 0.0]);
            let down = inverse.apply([0.0, 1.0]);
            let (a, b, c) = (gradient.a, gradient.b, gradient.c);
            let parameter = |point: [f32; 2]| -> f32 { a * point[0] + b * point[1] + c };
            let base = parameter(origin);
            gradient.a = parameter(across) - base;
            gradient.b = parameter(down) - base;
            gradient.c = base;
        }
        if let (Some(pattern), Some(inverse)) = (&mut shape.fill_pattern, &inverse) {
            // The transformed local point is the old local point at M^-1 p.
            let origin = inverse.apply([0.0, 0.0]);
            let across = inverse.apply([1.0, 0.0]);
            let down = inverse.apply([0.0, 1.0]);
            let mapping = |pattern: &SvgPattern, point: [f32; 2]| -> [f32; 2] {
                [
                    pattern.a * point[0] + pattern.c * point[1] + pattern.e,
                    pattern.b * point[0] + pattern.d * point[1] + pattern.f,
                ]
            };
            let base = mapping(pattern, origin);
            let right = mapping(pattern, across);
            let bottom = mapping(pattern, down);
            pattern.a = right[0] - base[0];
            pattern.c = bottom[0] - base[0];
            pattern.e = base[0];
            pattern.b = right[1] - base[1];
            pattern.d = bottom[1] - base[1];
            pattern.f = base[1];
        }
        shape.stroke_width *= scale;
        if let Some([left, top, right, bottom]) = shape.clip {
            let corners = [
                matrix.apply([left, top]),
                matrix.apply([right, top]),
                matrix.apply([right, bottom]),
                matrix.apply([left, bottom]),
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
            shape.clip = Some(bounds);
        }
    }
}

/// Walks one root or inline `<svg>` element from a viewport size.
#[allow(clippy::too_many_arguments)]
pub(super) fn layout_root(
    document: &Document,
    rules: &[Rule],
    root: NodeId,
    root_style: &HashMap<String, String>,
    width: f32,
    height: f32,
    origin: [f32; 2],
    image_sizes: &HashMap<String, crate::ImageSize>,
) -> (Vec<SvgShape>, Vec<ForeignRequest>) {
    let viewbox = root_style
        .get("viewbox")
        .and_then(|value| parse_viewbox(value));
    if viewbox.is_some_and(|box_| box_[2] <= 0.0 || box_[3] <= 0.0) {
        return (Vec::new(), Vec::new());
    }
    let (view_width, view_height) = viewbox.map_or((width, height), |box_| (box_[2], box_[3]));
    let mapped = viewbox_matrix(
        viewbox,
        width,
        height,
        root_style.get("preserveaspectratio").map(String::as_str),
    );
    let raw_transform = root_style
        .get("transform")
        .map_or_else(Matrix::identity, |text| parse_transform(text));
    let origin_offset = transform_origin(root_style, width, height);
    let pivot = [origin[0] + origin_offset[0], origin[1] + origin_offset[1]];
    let transform_world = Matrix::translate(pivot[0], pivot[1])
        .multiply(&raw_transform)
        .multiply(&Matrix::translate(-pivot[0], -pivot[1]));
    let zoom = root_style
        .get("zoom")
        .and_then(|value| {
            let value = value.trim();
            if let Some(percent) = value.strip_suffix('%') {
                percent.trim().parse::<f32>().ok().map(|v| v / 100.0)
            } else {
                value.parse::<f32>().ok()
            }
        })
        .filter(|value| value.is_finite() && *value > 0.0)
        .unwrap_or(1.0);
    let zoom_world = if (zoom - 1.0).abs() > 1.0e-6 {
        Matrix::translate(origin[0], origin[1])
            .multiply(&Matrix::scale(zoom, zoom))
            .multiply(&Matrix::translate(-origin[0], -origin[1]))
    } else {
        Matrix::identity()
    };
    let root_scale = transform_world.scale_factor() * zoom;
    let placed = Matrix::translate(origin[0], origin[1]);
    let clip_matrix = transform_world.multiply(&zoom_world).multiply(&placed);
    // `currentScale` magnifies the content of the outermost SVG root like a
    // zoom; it is not an attribute, so the realm sends it as a value.
    let current_scale = root_style
        .get("currentscale")
        .and_then(|value| value.trim().parse::<f32>().ok())
        .filter(|value| value.is_finite() && *value > 0.0)
        .unwrap_or(1.0);
    let root_matrix = clip_matrix
        .multiply(&mapped)
        .multiply(&Matrix::scale(current_scale, current_scale));
    let diagonal = ((view_width * view_width + view_height * view_height) / 2.0).sqrt();
    let overflow_visible = root_style
        .get("overflow")
        .is_some_and(|value| value.trim().eq_ignore_ascii_case("visible"));
    let clip = if overflow_visible {
        None
    } else {
        Some(clip_bounds(&clip_matrix, width, height))
    };
    let mut walker = Walker {
        document,
        rules,
        view_width,
        view_height,
        diagonal,
        image_sizes,
        clip,
        clip_outline: None,
        root_scale,
        use_depth: 0,
        context_fill: None,
        context_stroke: None,
        shapes: Vec::new(),
        behind: Vec::new(),
        ahead: Vec::new(),
        foreign: Vec::new(),
        mask_depth: 0,
    };
    walker.walk(root, Some(root_style), 16.0, root_matrix, true, None);
    let root_group = root_group_blend(root_style);
    let root_mask = walker
        .mask_node(root_style)
        .and_then(|mask_node| {
            walker.resolve_mask(
                mask_node,
                root_style,
                "svg",
                16.0,
                &root_matrix,
                0,
                walker.shapes.len(),
            )
        })
        .map(Box::new);
    let mut ordered = Vec::with_capacity(walker.shapes.len() + 3);
    if root_group.is_some() || root_mask.is_some() {
        ordered.push(SvgShape {
            group: SvgGroup::Begin,
            ..SvgShape::default()
        });
    }
    let background = root_style
        .get("background-color")
        .or_else(|| root_style.get("background"))
        .and_then(|value| value.split_whitespace().find_map(crate::color::parse));
    if let Some(color) = background.filter(|color| color[3] > 0) {
        let left = origin[0];
        let top = origin[1];
        let right = origin[0] + width.max(0.0);
        let bottom = origin[1] + height.max(0.0);
        let mut corners = vec![[left, top], [right, top], [right, bottom], [left, bottom]];
        if let Some(outline) = walker
            .basic_shape_outline(root_style, "svg", &root_matrix, 16.0)
            .map(normalize_outline)
        {
            corners = clip_polygon(&corners, &outline);
        }
        if corners.len() > 2 {
            ordered.push(SvgShape {
                subpaths: vec![corners],
                closed: vec![true],
                fill: Some(color),
                ..SvgShape::default()
            });
        }
    }
    let mut behind = walker.behind;
    behind.sort_by_key(|(z, _)| *z);
    for (_, group) in behind {
        ordered.extend(group);
    }
    let shape_offset = ordered.len();
    ordered.append(&mut walker.shapes);
    for request in &mut walker.foreign {
        request.shape += shape_offset;
    }
    let mut ahead = walker.ahead;
    ahead.sort_by_key(|(z, _)| *z);
    for (_, group) in ahead {
        ordered.extend(group);
    }
    if root_group.is_some() || root_mask.is_some() {
        ordered.push(SvgShape {
            group: SvgGroup::End {
                blend: root_group.unwrap_or(BlendMode::Normal),
                opacity: 1.0,
            },
            mask: root_mask,
            ..SvgShape::default()
        });
    }
    (ordered, walker.foreign)
}

/// Returns the blend mode of an isolated group on the root `<svg>` element.
///
/// The group exists when the element has a grouping property, including the
/// CSS rules that make the outermost `<svg>` a stacking context of its page.
/// `Some(BlendMode::Normal)` means an isolated group with no blend mode.
pub(super) fn root_group_blend(style: &HashMap<String, String>) -> Option<BlendMode> {
    let contain = style.get("contain").is_some_and(|value| {
        value.split_whitespace().any(|word| {
            ["paint", "layout", "strict", "content"]
                .iter()
                .any(|name| word.eq_ignore_ascii_case(name))
        })
    });
    let sticky = style
        .get("position")
        .is_some_and(|value| value.trim().eq_ignore_ascii_case("sticky"));
    let indexed = style.get("z-index").is_some_and(|value| {
        let value = value.trim();
        !value.is_empty() && !value.eq_ignore_ascii_case("auto") && value.parse::<i32>().is_ok()
    });
    let transformed = style.get("transform").is_some_and(|value| {
        let value = value.trim();
        !value.is_empty() && !value.eq_ignore_ascii_case("none")
    });
    if isolates(style) || contain || sticky || indexed || transformed {
        Some(mix_blend_mode(style))
    } else {
        None
    }
}
