//! Spanning children and break-avoid packing of a multi-column container.

use super::fragments;
use super::spanner;
use crate::*;
use zip_dom::{Document, NodeId};
use zip_style::ComputedStyles;

/// Lays out a multi-column container whose block content is only spanners.
///
/// A spanner spans every column, so each one is laid out at the full content
/// width and the container stacks them in order, collapsing their margins.
pub(super) fn layout_spanners(
    document: &Document,
    styles: &ComputedStyles<'_>,
    parent: NodeId,
    spanners: &[NodeId],
    content: ContentRect,
    containing: Containing,
    flow: &mut Flow<'_>,
) -> f32 {
    let mut boxes = Vec::new();
    let mut runs = Vec::new();
    let mut rules = Vec::new();
    let mut top = content.y;
    let mut pending_bottom: Option<f32> = None;
    {
        let mut local = Flow {
            boxes: &mut boxes,
            runs: &mut runs,
            rules: &mut rules,
            side_borders: flow.side_borders,
            defer_absolute: flow.defer_absolute,
            viewport: flow.viewport,
            fonts: flow.fonts,
            image_sizes: flow.image_sizes,
            image_urls: flow.image_urls,
            svg: flow.svg,
            clamp: ClampFlow::default(),
            static_positions: Vec::new(),
        };
        for &child in spanners {
            let child_style = styles.get(child);
            if scheme(child_style) == Scheme::Absolute {
                continue;
            }
            let margin_top = outer_top_margin(document, child, styles, content.width);
            let margin = match pending_bottom {
                Some(previous) => crate::margin::collapse(previous, margin_top),
                None => margin_top,
            };
            let border_top = top + margin;
            let start = local.boxes.len();
            let height = layout_block(
                document,
                child,
                styles,
                BlockPlace {
                    border_top,
                    parent: content,
                    containing,
                },
                &mut local,
            );
            let opacity = spanner::wrapper_opacity(document, styles, parent, child);
            let filters = spanner::wrapper_filter(document, styles, parent, child);
            if let Some(block) = local.boxes.get_mut(start) {
                block.opacity *= opacity;
                for op in filters {
                    if matches!(op, FilterOp::None) {
                        continue;
                    }
                    if let Some(slot) = block
                        .filter
                        .iter_mut()
                        .find(|slot| matches!(slot, FilterOp::None))
                    {
                        *slot = op;
                    }
                }
            }
            let margin_bottom =
                vertical_margin(child_style, PropertyId::MarginBottom, content.width);
            top = border_top + height;
            pending_bottom = Some(margin_bottom);
        }
        flow.static_positions
            .extend(local.static_positions.iter().copied());
        if let Some(node) = document.node(parent) {
            for child in node.children() {
                if scheme(styles.get(*child)) == Scheme::Absolute {
                    layout_absolute(
                        document, *child, parent, styles, content.y, content, containing, flow,
                    );
                }
            }
        }
    }
    flow.boxes.extend(boxes);
    flow.runs.extend(runs);
    flow.rules.extend(rules);
    (top - content.y).max(0.0)
}

/// Returns the smallest column height that packs the break-avoid groups of a
/// multi-column box into `count` columns in order.
/// Returns the smallest column height that packs the break-avoid groups of a
/// multi-column box into `count` columns in order.
pub(super) fn break_avoid_pack_height(spans: &[fragments::Span], count: usize) -> f32 {
    let mut groups = Vec::with_capacity(spans.len());
    let mut current = 0.0f32;
    for (index, span) in spans.iter().enumerate() {
        let joins = index > 0
            && (span.before == fragments::Break::Avoid
                || spans[index - 1].after == fragments::Break::Avoid);
        if joins {
            current += span.height;
        } else {
            if index > 0 {
                groups.push(current);
            }
            current = span.height;
        }
    }
    groups.push(current);
    let total: f32 = groups.iter().sum();
    let widest = groups.iter().copied().fold(0.0f32, f32::max);
    let columns = |height: f32| -> usize {
        let mut used = 1usize;
        let mut filled = 0.0f32;
        for group in &groups {
            if filled > 0.0 && filled + group > height + 0.001 {
                used += 1;
                filled = 0.0;
            }
            filled += group;
        }
        used
    };
    let mut low = widest.max(total / count as f32);
    let mut high = total.max(low);
    for _ in 0..24 {
        let middle = (low + high) / 2.0;
        if columns(middle) <= count {
            high = middle;
        } else {
            low = middle;
        }
    }
    high
}
