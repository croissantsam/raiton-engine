//! Row intrinsics and row-lane stacking of a grid-lanes container.

use super::super::items::ItemBox;
use super::super::placement::{self, Grid, Placed, Request};
use super::super::tracks::{height_contributions, mapped, span_size};
use super::columns::{earliest_fit, pick_lane};
use crate::grid_style::{self, ContentAlign};
use crate::*;
use zip_dom::Document;
use zip_style::{ComputedStyles, PropertyId};

/// Measures the row contributions of the laid-out items.
#[allow(clippy::too_many_arguments)]
pub(in crate::grid) fn row_intrinsics(
    styles: &ComputedStyles<'_>,
    flow: &Flow<'_>,
    boxes: &[ItemBox],
    requests: &[Request],
    col_map: &[usize],
    row_map: &[usize],
    column_sizes: &[f32],
    column_gap: f32,
    rows_len: usize,
    all_positions: bool,
) -> Vec<(usize, usize, f32, f32)> {
    let mut row_intrinsics = Vec::new();
    for item in boxes {
        let Some(block) = flow.boxes.get(item.start) else {
            continue;
        };
        let style = styles.get(item.placed.node);
        let base = span_size(
            column_sizes,
            mapped(col_map, item.placed.col),
            item.placed.col_span,
            column_gap,
        );
        let (min, max) = height_contributions(style, block.height, base);
        let span = item.placed.row_span.max(1).min(rows_len.max(1));
        // An auto-placed item of a grid-lanes container contributes to every
        // lane it could occupy (CSS Grid Layout Level 3, grid axis track
        // sizing). An explicitly placed item contributes only to its lanes.
        let automatic = requests
            .iter()
            .find(|request| request.node == item.placed.node)
            .is_some_and(|request| matches!(request.row, placement::Axis::Auto { .. }));
        if all_positions && automatic && rows_len >= span {
            for start in 0..=rows_len - span {
                row_intrinsics.push((mapped(row_map, start), span, min, max));
            }
        } else {
            row_intrinsics.push((
                mapped(row_map, item.placed.row),
                item.placed.row_span,
                min,
                max,
            ));
        }
    }
    row_intrinsics
}

/// Measures the inline width of a row-lanes grid when its lanes stack
/// without a definite inline size, as for `min-content` and `max-content`.
pub(in crate::grid) fn row_lanes_intrinsic_width(
    requests: &[Request],
    widths: &[f32],
    lane_count: usize,
    column_gap: f32,
    fit_tolerance: f32,
    dense: bool,
) -> f32 {
    let lane_count = lane_count.max(1);
    let mut used = vec![0.0_f32; lane_count];
    let mut occupied: Vec<Vec<(f32, f32)>> = vec![Vec::new(); lane_count];
    let mut cursor = 0usize;
    let mut right = 0.0_f32;
    for (index, request) in requests.iter().enumerate() {
        let outer = widths.get(index).copied().unwrap_or(0.0);
        let span = match request.row {
            placement::Axis::Definite { span, .. } | placement::Axis::Auto { span } => {
                span.max(1).min(lane_count)
            }
        };
        let (start, offset) = match request.row {
            placement::Axis::Definite { start, .. } => {
                let start = start.min(lane_count - span);
                let offset = if dense {
                    earliest_fit(&occupied, start, span, outer, column_gap)
                } else {
                    used[start..start + span]
                        .iter()
                        .copied()
                        .fold(0.0_f32, f32::max)
                };
                (start, offset)
            }
            placement::Axis::Auto { .. } => {
                let scores: Vec<f32> = (0..=lane_count - span)
                    .map(|candidate| {
                        if dense {
                            earliest_fit(&occupied, candidate, span, outer, column_gap)
                        } else {
                            used[candidate..candidate + span]
                                .iter()
                                .copied()
                                .fold(0.0_f32, f32::max)
                        }
                    })
                    .collect();
                let pick = if dense {
                    pick_lane(&scores, 0, fit_tolerance)
                } else {
                    pick_lane(&scores, cursor, fit_tolerance)
                };
                cursor = (pick + span).min(lane_count);
                (pick, scores[pick])
            }
        };
        let next = offset + outer + column_gap;
        for lane in used.iter_mut().skip(start).take(span) {
            *lane = (*lane).max(next);
        }
        for lane in occupied.iter_mut().skip(start).take(span) {
            lane.push((offset, next));
            lane.sort_by(|a, b| a.0.total_cmp(&b.0));
        }
        right = right.max(offset + outer);
    }
    right.max(0.0)
}

/// Packs the items of a row-lanes grid along their lanes.
#[allow(clippy::too_many_arguments, clippy::type_complexity)]
pub(in crate::grid) fn stack_row_lanes(
    document: &Document,
    styles: &ComputedStyles<'_>,
    flow: &mut Flow<'_>,
    content: ContentRect,
    grid: &mut Grid,
    boxes: &mut [ItemBox],
    requests: &[Request],
    column_gap: f32,
    col_map: &mut Vec<usize>,
    row_map: &mut Vec<usize>,
    column_sizes: &mut Vec<f32>,
    rows_len: usize,
    fill_reverse: bool,
    fit_tolerance: f32,
    dense: bool,
    justify_content: ContentAlign,
    justify_items: crate::grid_style::Alignment,
) -> (f32, Option<(Vec<f32>, Vec<f32>)>) {
    let lane_count = rows_len.max(1);
    let mut used = vec![0.0_f32; lane_count];
    let mut occupied: Vec<Vec<(f32, f32)>> = vec![Vec::new(); lane_count];
    let mut cursor = 0usize;
    let mut widths = vec![0.0_f32; grid.items.len()];
    let mut lefts = vec![0.0_f32; grid.items.len()];
    let mut total_right = 0.0_f32;
    let mut updates: Vec<(usize, Placed)> = Vec::with_capacity(grid.items.len());
    let collapsed = |index: usize| -> usize {
        match row_map.get(index) {
            Some(mapped) => *mapped,
            None => {
                let kept = row_map.last().map_or(0, |last| last + 1);
                kept + index.saturating_sub(row_map.len())
            }
        }
    };
    for (index, item) in boxes.iter().enumerate() {
        let placed = item.placed;
        let span = placed.row_span.max(1).min(lane_count);
        let style = styles.get(placed.node);
        let Some(block) = flow.boxes.get(item.start) else {
            continue;
        };
        let base = content.width;
        let left_margin = margin_px(style, PropertyId::MarginLeft, base);
        let right_margin = margin_px(style, PropertyId::MarginRight, base);
        let outer = (block.width + left_margin + right_margin).max(0.0);
        let (start, offset) = match requests.get(index).map(|request| request.row) {
            Some(placement::Axis::Definite {
                start: start_old, ..
            }) => {
                let start = collapsed(start_old).min(lane_count - span);
                let offset = if dense {
                    earliest_fit(&occupied, start, span, outer, column_gap)
                } else {
                    used[start..start + span]
                        .iter()
                        .copied()
                        .fold(0.0_f32, f32::max)
                };
                (start, offset)
            }
            _ => {
                let scores: Vec<f32> = (0..=lane_count - span)
                    .map(|candidate| {
                        if dense {
                            earliest_fit(&occupied, candidate, span, outer, column_gap)
                        } else {
                            used[candidate..candidate + span]
                                .iter()
                                .copied()
                                .fold(0.0_f32, f32::max)
                        }
                    })
                    .collect();
                let pick = if dense {
                    pick_lane(&scores, 0, fit_tolerance)
                } else {
                    pick_lane(&scores, cursor, fit_tolerance)
                };
                cursor = (pick + span).min(lane_count);
                (pick, scores[pick])
            }
        };
        let next = offset + outer + column_gap;
        for lane in used.iter_mut().skip(start).take(span) {
            *lane = (*lane).max(next);
        }
        for lane in occupied.iter_mut().skip(start).take(span) {
            lane.push((offset, next));
            lane.sort_by(|a, b| a.0.total_cmp(&b.0));
        }
        total_right = total_right.max(offset + outer);
        widths[index] = outer;
        lefts[index] = offset;
        updates.push((
            index,
            Placed {
                node: placed.node,
                row: start,
                row_span: span,
                col: index,
                col_span: 1,
            },
        ));
    }
    for (index, updated) in updates {
        grid.items[index] = updated;
        boxes[index].placed = updated;
    }
    // The last item of each lane takes the remaining inline space: it can
    // stretch if its width is automatic, or align within that space.
    for index in 0..grid.items.len() {
        let placed = boxes[index].placed;
        let start = placed.row.min(lane_count.saturating_sub(1));
        let span = placed.row_span.max(1).min(lane_count - start);
        let next_left = (0..grid.items.len())
            .filter(|&other| {
                if other == index {
                    return false;
                }
                let oh = boxes[other].placed;
                let os = oh.row.min(lane_count.saturating_sub(1));
                let oe = (os + oh.row_span.max(1)).min(lane_count);
                os < start + span && start < oe && lefts[other] > lefts[index] + 0.001
            })
            .map(|other| lefts[other])
            .fold(None, |best: Option<f32>, left| {
                Some(best.map_or(left, |value| value.min(left)))
            });
        let cell_right = next_left.map_or(content.width, |left| left - column_gap);
        let style = styles.get(placed.node);
        let width_auto = crate::style::width_keyword(style).is_none()
            && matches!(length(style, PropertyId::Width), None | Some(Length::Auto));
        let auto_margin = matches!(length(style, PropertyId::MarginLeft), Some(Length::Auto))
            || matches!(length(style, PropertyId::MarginRight), Some(Length::Auto));
        let alignment = grid_style::justify_self(style, justify_items);
        // The offsets are mirrored afterwards, so align to the opposite edge
        // first when the lanes fill in reverse.
        let align = if fill_reverse && !alignment.flow {
            match alignment.align {
                grid_style::Align::Start => grid_style::Align::End,
                grid_style::Align::End => grid_style::Align::Start,
                other => other,
            }
        } else {
            alignment.align
        };
        let free = cell_right - lefts[index] - widths[index];
        if auto_margin || free <= 0.001 {
            continue;
        }
        let replaced = crate::image::is_image_element(document, placed.node)
            || crate::image::is_svg_element(document, placed.node);
        match align {
            grid_style::Align::Stretch
                if width_auto && !replaced && !crate::grid::is_subgrid(style) =>
            {
                let left_margin = margin_px(style, PropertyId::MarginLeft, content.width);
                let right_margin = margin_px(style, PropertyId::MarginRight, content.width);
                let stretched = widths[index] + free;
                if let Some(block) = flow.boxes.get_mut(boxes[index].start) {
                    block.width = (stretched - left_margin - right_margin).max(0.0);
                }
                widths[index] = stretched;
            }
            grid_style::Align::End => lefts[index] += free,
            grid_style::Align::Center => lefts[index] += free / 2.0,
            _ => {}
        }
        total_right = lefts
            .iter()
            .zip(widths.iter())
            .map(|(left, width)| left + width)
            .fold(0.0_f32, f32::max);
    }
    // Mirror the inline offsets when the lanes fill in reverse, then place the
    // whole set of tracks with `justify-content`.
    if fill_reverse {
        for (left, width) in lefts.iter_mut().zip(widths.iter()) {
            *left = (total_right - *left - *width).max(0.0);
        }
    }
    let used_width = lefts
        .iter()
        .zip(widths.iter())
        .map(|(left, width)| left + width)
        .fold(0.0_f32, f32::max);
    let content_align = if fill_reverse && justify_content == ContentAlign::Stretch {
        ContentAlign::End
    } else {
        justify_content
    };
    let free = (content.width - used_width).max(0.0);
    let (shift, _) = crate::grid_style::share(content_align, free, 1);
    for left in lefts.iter_mut() {
        *left = content.x + *left + shift;
    }
    *col_map = (0..grid.items.len()).collect();
    *row_map = (0..rows_len.max(1)).collect();
    *column_sizes = widths.clone();
    let total_columns = used_width.max(total_right.min(used_width));
    let row_lane_columns = Some((widths, lefts));
    (total_columns, row_lane_columns)
}
