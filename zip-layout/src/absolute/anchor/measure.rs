//! Measuring the border box of one anchor element.

use super::lookup::AnchorRect;
use crate::*;
use std::cell::RefCell;
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyles, PropertyId};

thread_local! {
    static VISITING: RefCell<Vec<u32>> = const { RefCell::new(Vec::new()) };
}

/// Keeps a node out of the anchor lookup while its own box is measured.
struct Guard(u32);

impl Drop for Guard {
    fn drop(&mut self) {
        VISITING.with(|stack| {
            let popped = stack.borrow_mut().pop();
            debug_assert_eq!(popped, Some(self.0));
        });
    }
}

/// Measures the border box of one anchor element.
pub(super) fn measure(
    document: &Document,
    styles: &ComputedStyles<'_>,
    flow: &Flow<'_>,
    node: NodeId,
    parent_node: NodeId,
    parent: ContentRect,
    containing: Containing,
) -> Option<AnchorRect> {
    let _ = parent_node;
    let already = VISITING.with(|stack| stack.borrow().contains(&node.get()));
    if already {
        return None;
    }
    VISITING.with(|stack| stack.borrow_mut().push(node.get()));
    let _guard = Guard(node.get());
    let style = styles.get(node);
    let margin_top = margin_px(style, PropertyId::MarginTop, parent.width);
    let parent_height = parent.height.or(containing.height);
    let mut boxes = Vec::new();
    let mut runs = Vec::new();
    let mut rules = Vec::new();
    let mut image_urls = Vec::new();
    let mut svg = Vec::new();
    let mut temp = Flow {
        boxes: &mut boxes,
        runs: &mut runs,
        rules: &mut rules,
        side_borders: false,
        defer_absolute: false,
        viewport: flow.viewport,
        fonts: flow.fonts,
        image_sizes: flow.image_sizes,
        image_urls: &mut image_urls,
        svg: &mut svg,
        clamp: ClampFlow::default(),
        static_positions: Vec::new(),
    };
    let inner_parent = ContentRect {
        x: parent.x,
        y: parent.y,
        width: parent.width,
        height: parent_height,
    };
    let inner_containing = Containing {
        x: parent.x,
        y: parent.y,
        width: parent.width,
        height: parent_height.or(containing.height),
        owner: containing.owner,
    };
    if crate::scheme(style) == Scheme::Absolute {
        let anchor_containing = Containing {
            x: containing.x,
            y: containing.y,
            width: containing.width,
            height: parent_height.or(containing.height),
            owner: containing.owner,
        };
        crate::layout_absolute(
            document,
            node,
            parent_node,
            styles,
            parent.y + margin_top,
            inner_parent,
            anchor_containing,
            &mut temp,
        );
    } else {
        let place = BlockPlace {
            border_top: parent.y + margin_top,
            parent: inner_parent,
            containing: inner_containing,
        };
        crate::flow::layout_block(document, node, styles, place, &mut temp);
    }
    let first = temp.boxes.first().copied()?;
    let mut x = first.x;
    let mut y = first.y;
    let width = first.width;
    let height = first.height;
    if crate::scheme(style) == Scheme::Relative {
        let offsets = crate::offsets(style, parent.width, parent_height);
        x += offsets
            .left
            .or_else(|| offsets.right.map(|value| -value))
            .unwrap_or(0.0);
        y += offsets
            .top
            .or_else(|| offsets.bottom.map(|value| -value))
            .unwrap_or(0.0);
    }
    // A transform on the anchor moves its border box; anchor queries use the
    // transformed box, so map the four corners and take their bounds.
    let mut width = width;
    let mut height = height;
    if let Some(transform) =
        style.and_then(|computed| crate::transform::of(Some(computed), width, height))
    {
        let corners = [(0.0, 0.0), (width, 0.0), (0.0, height), (width, height)];
        let mut x0 = f32::INFINITY;
        let mut y0 = f32::INFINITY;
        let mut x1 = f32::NEG_INFINITY;
        let mut y1 = f32::NEG_INFINITY;
        for (u, v) in corners {
            let px = transform.a * u + transform.c * v + transform.e;
            let py = transform.b * u + transform.d * v + transform.f;
            x0 = x0.min(px);
            y0 = y0.min(py);
            x1 = x1.max(px);
            y1 = y1.max(py);
        }
        if x0.is_finite() && y0.is_finite() && x1.is_finite() && y1.is_finite() {
            x += x0;
            y += y0;
            width = x1 - x0;
            height = y1 - y0;
        }
    }
    let rtl = style.is_some_and(|computed| {
        computed
            .get(PropertyId::Direction)
            .trim()
            .eq_ignore_ascii_case("rtl")
    });
    Some(AnchorRect {
        x,
        y,
        width,
        height,
        rtl,
    })
}
