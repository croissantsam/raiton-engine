//! Layout of the HTML content of `<foreignObject>` elements.
//!
//! The SVG walker records one request per foreignObject element, with the
//! shape index that holds its placeholder. This pass runs the HTML block flow
//! on the foreignObject children with the page's computed styles and stores the
//! resulting boxes, runs and rules in that placeholder. The flow uses local
//! pixels: the placeholder matrix maps them to the viewport at paint time.

use crate::flow::{ClampFlow, Containing, Flow, layout_children};
use crate::types::{Layout, SvgShape};
use crate::{ContentRect, FontSet, ImageSize};
use std::collections::HashMap;
use zip_base::ViewportSize;
use zip_dom::{Document, NodeId};
use zip_style::ComputedStyles;

/// A `<foreignObject>` element whose HTML children still need layout.
pub(crate) struct ForeignRequest {
    /// The foreignObject element node.
    pub(crate) node: NodeId,
    /// Index of its placeholder shape in the SVG shape list.
    pub(crate) shape: usize,
    /// Width of its content box in local pixels.
    pub(crate) width: f32,
    /// Height of its content box in local pixels.
    pub(crate) height: f32,
}

/// Lays out the HTML content of every requested foreignObject element.
#[allow(clippy::too_many_arguments)]
pub(crate) fn fill_foreign(
    document: &Document,
    styles: &ComputedStyles<'_>,
    shapes: &mut [SvgShape],
    requests: &[ForeignRequest],
    viewport: ViewportSize,
    fonts: &FontSet,
    image_sizes: &HashMap<String, ImageSize>,
    image_urls: &mut Vec<String>,
) {
    for request in requests {
        let Some(shape) = shapes.get_mut(request.shape) else {
            continue;
        };
        let Some(foreign) = shape.foreign.as_mut() else {
            continue;
        };
        let mut boxes = Vec::new();
        let mut runs = Vec::new();
        let mut rules = Vec::new();
        let mut inner_svg = Vec::new();
        let mut flow = Flow {
            boxes: &mut boxes,
            runs: &mut runs,
            rules: &mut rules,
            side_borders: true,
            defer_absolute: true,
            viewport,
            fonts,
            image_sizes,
            image_urls,
            svg: &mut inner_svg,
            clamp: ClampFlow::default(),
            static_positions: Vec::new(),
        };
        let content = ContentRect {
            x: 0.0,
            y: 0.0,
            width: request.width,
            height: Some(request.height),
        };
        let containing = Containing {
            x: 0.0,
            y: 0.0,
            width: request.width,
            height: Some(request.height),
            owner: crate::ContainingBlock::Viewport,
        };
        let children_height = layout_children(
            document,
            request.node,
            styles,
            content,
            true,
            containing,
            &mut flow,
        );
        let empty = crate::float::Floats::new();
        crate::text::layout_inline_in(
            crate::text::InlineContent {
                document,
                styles,
                node: request.node,
                x: 0.0,
                y: children_height,
                width: request.width,
                fonts,
                images: Some(image_sizes),
            },
            containing,
            &empty,
            &empty,
            None,
            &mut flow,
        );
        foreign.blend_mode = crate::style::blend_mode(styles.get(request.node));
        *foreign.layout = Layout {
            children: boxes,
            text: runs,
            rules,
            svg: inner_svg,
            ..Layout::default()
        };
    }
}
