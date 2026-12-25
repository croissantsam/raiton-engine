//! Relayout of grid items that stretch to their cell.

use super::items::ItemBox;
use super::tracks::{GridOptions, TrackAxes, mapped, span_size};
use crate::grid_style::{self, Align};
use crate::*;
use zip_dom::Document;
use zip_style::{ComputedStyle, ComputedStyles, PropertyId};

/// The inputs of one stretched relayout pass.
pub(super) struct Stretch<'a, 'b> {
    /// The document whose nodes are laid out.
    pub(super) document: &'a Document,
    /// The style of the grid container, when it has one.
    pub(super) container_style: Option<&'a ComputedStyle<'b>>,
    /// Computed styles of the page nodes.
    pub(super) styles: &'a ComputedStyles<'b>,
    /// The box that owns the containing block.
    pub(super) containing: Containing,
    /// The content box of the grid container.
    pub(super) content: ContentRect,
    /// The column and row tracks of the grid.
    pub(super) axes: TrackAxes<'a>,
    /// The writing mode and alignment of the container.
    pub(super) options: GridOptions,
}

/// Re-lays out every auto-height flex or grid item that the grid stretches to
/// its cell, with that cell height now definite.
///
/// The item is laid out at its temporary origin like the first pass, appended
/// to the flow, and then the whole item subtree is spliced into the old place
/// so paint order and the item ranges stay right.
pub(super) fn relayout_stretched(
    stretch: &Stretch<'_, '_>,
    flow: &mut Flow<'_>,
    boxes: &mut [ItemBox],
) {
    let Stretch {
        document,
        container_style,
        styles,
        containing,
        content,
        axes,
        options,
    } = *stretch;
    let TrackAxes {
        columns: column_sizes,
        rows: row_sizes,
        col_map,
        row_map,
        column_gap,
        row_gap,
    } = axes;
    let GridOptions {
        vertical_writing,
        column_lanes,
        align_items,
        justify_items,
    } = options;
    // Each replacement holds the new box, run and rule ranges of one item.
    let mut replacements: Vec<Option<[(usize, usize); 3]>> = vec![None; boxes.len()];
    let mut changed = false;
    for (index, item) in boxes.iter().enumerate() {
        let placed = item.placed;
        let child_style = styles.get(placed.node);
        if !crate::flex::is_flex(child_style) {
            continue;
        }
        let cell_col = mapped(col_map, placed.col);
        let cell_row = mapped(row_map, placed.row);
        let (cell_width, cell_height) = if vertical_writing {
            (
                span_size(row_sizes, cell_row, placed.row_span, row_gap),
                span_size(column_sizes, cell_col, placed.col_span, column_gap),
            )
        } else {
            (
                span_size(column_sizes, cell_col, placed.col_span, column_gap),
                span_size(row_sizes, cell_row, placed.row_span, row_gap),
            )
        };
        let margin_top = vertical_margin(child_style, PropertyId::MarginTop, cell_width);
        let margin_bottom = vertical_margin(child_style, PropertyId::MarginBottom, cell_width);
        let logical_height = if vertical_writing {
            grid_style::justify_self(child_style, justify_items)
        } else {
            grid_style::align_self(child_style, align_items)
        };
        let height_auto = child_style.is_none_or(|style| {
            let text = style.get(PropertyId::Height).trim();
            text.is_empty() || text.eq_ignore_ascii_case("auto")
        });
        let Some(block) = flow.boxes.get(item.start) else {
            continue;
        };
        let box_height = block.height;
        if logical_height.align != Align::Stretch
            || (column_lanes && !stacking_stretches(child_style, container_style))
            || !height_auto
            || !(clips(child_style)
                || crate::aspect::read(child_style).is_some()
                || cell_height - margin_top - margin_bottom > box_height)
        {
            continue;
        }
        let target = (cell_height - margin_top - margin_bottom).max(0.0);
        if (target - box_height).abs() <= 0.01 {
            continue;
        }
        let start = flow.boxes.len();
        let run_start = flow.runs.len();
        let rule_start = flow.rules.len();
        let parent_rect = ContentRect {
            x: content.x,
            y: content.y,
            width: item.layout_width,
            height: None,
        };
        layout_block_item_bounded(
            document,
            placed.node,
            styles,
            BlockPlace {
                border_top: content.y,
                parent: parent_rect,
                containing,
            },
            BlockSize {
                width: None,
                height: Some(target),
            },
            flow,
        );
        replacements[index] = Some([
            (start, flow.boxes.len()),
            (run_start, flow.runs.len()),
            (rule_start, flow.rules.len()),
        ]);
        changed = true;
    }
    if !changed {
        return;
    }
    let Some(first) = boxes.first() else {
        return;
    };
    let prefix_boxes = first.start;
    let prefix_runs = first.run_start;
    let prefix_rules = first.rule_start;
    let old_boxes = std::mem::take(flow.boxes);
    let old_runs = std::mem::take(flow.runs);
    let old_rules = std::mem::take(flow.rules);
    let mut new_boxes = Vec::with_capacity(old_boxes.len());
    let mut new_runs = Vec::with_capacity(old_runs.len());
    let mut new_rules = Vec::with_capacity(old_rules.len());
    new_boxes.extend_from_slice(&old_boxes[..prefix_boxes]);
    new_runs.extend_from_slice(&old_runs[..prefix_runs]);
    new_rules.extend_from_slice(&old_rules[..prefix_rules]);
    for (index, item) in boxes.iter_mut().enumerate() {
        let (boxes_range, runs_range, rules_range) = match replacements[index] {
            Some([box_range, run_range, rule_range]) => (box_range, run_range, rule_range),
            None => (
                (item.start, item.end),
                (item.run_start, item.run_end),
                (item.rule_start, item.rule_end),
            ),
        };
        item.start = new_boxes.len();
        new_boxes.extend_from_slice(&old_boxes[boxes_range.0..boxes_range.1]);
        item.end = new_boxes.len();
        item.run_start = new_runs.len();
        new_runs.extend_from_slice(&old_runs[runs_range.0..runs_range.1]);
        item.run_end = new_runs.len();
        item.rule_start = new_rules.len();
        new_rules.extend_from_slice(&old_rules[rules_range.0..rules_range.1]);
        item.rule_end = new_rules.len();
    }
    *flow.boxes = new_boxes;
    *flow.runs = new_runs;
    *flow.rules = new_rules;
}

/// Reports whether a column-lanes item stretches along the stacking axis.
///
/// The default `normal` alignment behaves as `start` there, so only an
/// explicit `stretch` on the item or the container stretches the box.
pub(super) fn stacking_stretches(
    item: Option<&ComputedStyle<'_>>,
    container: Option<&ComputedStyle<'_>>,
) -> bool {
    let word = |text: &str| {
        text.split_whitespace()
            .last()
            .is_some_and(|last| last.eq_ignore_ascii_case("stretch"))
    };
    let own = item.map_or("", |style| style.get(PropertyId::AlignSelf));
    let own = own.trim();
    if !own.is_empty() && !own.eq_ignore_ascii_case("auto") {
        return word(own);
    }
    word(container.map_or("", |style| style.get(PropertyId::AlignItems)))
}
