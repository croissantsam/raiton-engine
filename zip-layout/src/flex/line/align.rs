//! Cross-axis alignment and stretched relayout of the items of a line.

use super::geometry::{item_end, move_item};
use crate::flex::items::{Item, baseline_in_box, outer_height};
use crate::flex_style::{Align, Axis, align_self, right_margin};
use crate::*;
use zip_dom::Document;
use zip_style::ComputedStyles;

/// Lays out a stretched row item again with its final border-box height.
///
/// The new boxes take the place of the old ones in the paint order, and the
/// start indexes of the later items move by the difference in box count.
#[allow(clippy::too_many_arguments)]
pub(crate) fn relayout_stretched(
    document: &Document,
    styles: &ComputedStyles<'_>,
    flow: &mut Flow<'_>,
    items: &mut [Item],
    index: usize,
    height: f32,
    content: ContentRect,
    containing: Containing,
) -> f32 {
    let item = items[index];
    let (old_end_boxes, old_end_runs) = item_end(flow, items, index);
    let Some(root) = flow.boxes.get(item.start) else {
        return item.height;
    };
    let margin_left = horizontal(styles.get(item.node), item.main, 0.0).margin_left;
    let parent = ContentRect {
        x: root.x - margin_left,
        y: content.y,
        width: item.main,
        height: content.height,
    };
    let old_boxes_len = flow.boxes.len();
    let old_runs_len = flow.runs.len();
    let used = layout_block_bounded(
        document,
        item.node,
        styles,
        BlockPlace {
            border_top: content.y,
            parent,
            containing,
        },
        BlockSize {
            width: Some(item.main),
            height: Some(height),
        },
        flow,
    );
    let new_boxes = flow.boxes.split_off(old_boxes_len);
    let new_runs = flow.runs.split_off(old_runs_len);
    let delta_boxes = new_boxes.len() as isize - (old_end_boxes - item.start) as isize;
    let delta_runs = new_runs.len() as isize - (old_end_runs - item.run) as isize;
    flow.boxes.splice(item.start..old_end_boxes, new_boxes);
    flow.runs.splice(item.run..old_end_runs, new_runs);
    for other in items.iter_mut().skip(index + 1) {
        if other.start >= old_end_boxes {
            other.start = (other.start as isize + delta_boxes).max(0) as usize;
            other.run = (other.run as isize + delta_runs).max(0) as usize;
        }
    }
    items[index].height = used;
    used
}

/// Places every item on the cross axis and returns the line cross size.
#[allow(clippy::too_many_arguments)]
pub(super) fn align_items(
    document: &Document,
    containing: Containing,
    styles: &ComputedStyles<'_>,
    content: ContentRect,
    flow: &mut Flow<'_>,
    items: &mut [Item],
    axis: Axis,
    line: f32,
    align: Align,
    safe: bool,
) -> f32 {
    // Baseline alignment needs every baseline before any item moves.
    let mut baselines: Vec<Option<f32>> = vec![None; items.len()];
    let mut target = f32::NEG_INFINITY;
    if axis.is_row() {
        for (index, item) in items.iter().enumerate() {
            let style = styles.get(item.node);
            if item.collapsed || align_self(style, align) != Align::Baseline {
                continue;
            }
            let end = item_end(flow, items, index);
            let margin_top = vertical_margin(style, PropertyId::MarginTop, content.width);
            let base = margin_top + baseline_in_box(flow, item, end);
            baselines[index] = Some(base);
            target = target.max(base);
        }
    }
    let mut line = line;
    if target.is_finite() {
        for (index, item) in items.iter().enumerate() {
            if let Some(base) = baselines[index] {
                let style = styles.get(item.node);
                let outer = outer_height(item, style, content.width);
                line = line.max((target - base) + outer);
            }
        }
    }
    for index in 0..items.len() {
        let item = items[index];
        let end = item_end(flow, items, index);
        let style = styles.get(item.node);
        let outer = outer_height(&item, style, content.width);
        let end = (end.0.max(item.start), end.1.max(item.run));
        let mut end = end;
        if axis.is_row() {
            let margin_top = vertical_margin(style, PropertyId::MarginTop, content.width);
            if item.auto_top || item.auto_bottom {
                let free = (line - outer).max(0.0);
                let shift = match (item.auto_top, item.auto_bottom) {
                    (true, true) => free / 2.0,
                    (true, false) => free,
                    _ => 0.0,
                };
                move_item(flow, &item, end, 0.0, margin_top + shift);
                continue;
            }
            match align_self(style, align) {
                Align::Start => move_item(flow, &item, end, 0.0, margin_top),
                Align::Center => {
                    let offset = if safe && outer > line {
                        0.0
                    } else {
                        (line - outer) / 2.0
                    };
                    move_item(flow, &item, end, 0.0, offset + margin_top);
                }
                Align::End => {
                    let offset = if safe && outer > line {
                        0.0
                    } else {
                        line - outer
                    };
                    move_item(flow, &item, end, 0.0, offset + margin_top);
                }
                Align::Baseline => {
                    let extra = baselines[index].map_or(0.0, |base| target - base);
                    move_item(flow, &item, end, 0.0, margin_top + extra);
                }
                Align::Stretch => {
                    if !item.collapsed
                        && matches!(item.declared_height, Some(Length::Auto) | None)
                        && !item.auto_top
                        && !item.auto_bottom
                    {
                        let margins = outer - item.height;
                        let target = (line - margins).max(0.0);
                        if crate::aspect::read(style).is_some() || item.replaced {
                            if let Some(block) = flow.boxes.get_mut(item.start) {
                                block.height = target;
                            }
                            items[index].height = target;
                        } else if line > outer && target > item.height + 0.001 {
                            relayout_stretched(
                                document, styles, flow, items, index, target, content, containing,
                            );
                            // A keyword width limit wins over the block pass's
                            // numeric clamp, so restore the flex main size.
                            let item = items[index];
                            if let Some(block) = flow.boxes.get_mut(item.start) {
                                let target = item.main + item.metrics.horizontal_edges();
                                if (block.width - target).abs() > 0.5 {
                                    block.width = target;
                                }
                            }
                            end = item_end(flow, items, index);
                        }
                    }
                    let item = items[index];
                    move_item(flow, &item, end, 0.0, margin_top);
                }
            }
        } else {
            let margin_x = item.metrics.margin_left + right_margin(style, content.width);
            let outer_width =
                margin_x + item.metrics.horizontal_edges() + item.metrics.content_width;
            let space = (content.width - outer_width).max(0.0);
            if item.auto_left || item.auto_right {
                let shift_x = match (item.auto_left, item.auto_right) {
                    (true, true) => space / 2.0,
                    _ => space,
                };
                move_item(flow, &item, end, shift_x, 0.0);
                continue;
            }
            match align_self(style, align) {
                Align::Start | Align::Baseline => {}
                Align::Center => move_item(flow, &item, end, space / 2.0, 0.0),
                Align::End => move_item(flow, &item, end, space, 0.0),
                Align::Stretch => {
                    if matches!(length(style, PropertyId::Width), Some(Length::Auto) | None)
                        && item.keyword_max.is_none()
                        && let Some(block) = flow.boxes.get_mut(item.start)
                    {
                        block.width += space;
                    }
                }
            }
        }
    }
    line
}
