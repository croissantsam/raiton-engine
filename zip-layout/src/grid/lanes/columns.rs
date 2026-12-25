//! Column-lane stacking and the vertical-writing column sizing of a grid-lanes
//! container.

use super::super::items::ItemBox;
use super::super::placement::{self, Grid, Placed, Request};
use super::super::sizing::size_columns;
use super::super::tracks::{mapped, span_size};
use crate::grid_style::{ContentAlign, Track};
use crate::*;
use zip_style::{ComputedStyles, PropertyId};

/// Re-sizes the columns of a vertical-writing grid from the laid-out items.
#[allow(clippy::too_many_arguments)]
pub(in crate::grid) fn column_sizes_for_vertical(
    styles: &ComputedStyles<'_>,
    flow: &Flow<'_>,
    boxes: &[ItemBox],
    col_map: &[usize],
    row_map: &[usize],
    provisional_rows: &[f32],
    row_gap: f32,
    columns: &[Track],
    inline_size: f32,
    column_gap: f32,
    inline_definite: bool,
    justify_content: ContentAlign,
) -> Vec<f32> {
    let mut column_intrinsics = Vec::new();
    for item in boxes {
        let Some(block) = flow.boxes.get(item.start) else {
            continue;
        };
        let style = styles.get(item.placed.node);
        let base = span_size(
            provisional_rows,
            mapped(row_map, item.placed.row),
            item.placed.row_span,
            row_gap,
        );
        let outer = block.height
            + vertical_margin(style, PropertyId::MarginTop, base)
            + vertical_margin(style, PropertyId::MarginBottom, base);
        column_intrinsics.push((
            mapped(col_map, item.placed.col),
            item.placed.col_span,
            outer.max(0.0),
            outer.max(0.0),
        ));
    }
    size_columns(
        columns,
        inline_size,
        column_gap,
        &column_intrinsics,
        inline_definite,
        justify_content == ContentAlign::Stretch,
        false,
    )
}

/// Picks the lane start line of one auto-placed lane item.
///
/// `scores` gives the running position of every candidate line. Lines within
/// `tolerance` of the shortest position are tied; the first tied line at or
/// after `cursor` wins, and when none is, the first tied line wins.
pub(in crate::grid) fn pick_lane(scores: &[f32], cursor: usize, tolerance: f32) -> usize {
    let shortest = scores.iter().copied().fold(f32::INFINITY, f32::min);
    let threshold = if tolerance.is_finite() {
        shortest + tolerance + 0.001
    } else {
        f32::INFINITY
    };
    scores
        .iter()
        .enumerate()
        .filter(|(_, score)| **score <= threshold)
        .map(|(lane, _)| lane)
        .find(|lane| *lane >= cursor)
        .or_else(|| scores.iter().position(|score| *score <= threshold))
        .unwrap_or(0)
}

/// Returns the earliest vertical position at which an item of `height` fits
/// across the lanes `start..start + span`, with `gap` after the previous item.
pub(in crate::grid) fn earliest_fit(
    occupied: &[Vec<(f32, f32)>],
    start: usize,
    span: usize,
    height: f32,
    gap: f32,
) -> f32 {
    let mut intervals: Vec<(f32, f32)> = Vec::new();
    for lane in occupied.iter().skip(start).take(span) {
        intervals.extend_from_slice(lane);
    }
    intervals.sort_by(|a, b| a.0.total_cmp(&b.0));
    let mut y = 0.0_f32;
    for (top, end) in intervals {
        if end <= y + 0.001 {
            continue;
        }
        if y + height + gap <= top + 0.001 {
            return y;
        }
        y = y.max(end);
    }
    y
}

/// Stacks the items of a column-lanes grid in the shortest lane.
#[allow(clippy::too_many_arguments)]
pub(in crate::grid) fn stack_column_lanes(
    styles: &ComputedStyles<'_>,
    flow: &Flow<'_>,
    content: ContentRect,
    grid: &mut Grid,
    boxes: &mut [ItemBox],
    requests: &[Request],
    column_sizes: &[f32],
    col_map: &[usize],
    columns_len: usize,
    column_gap: f32,
    row_gap: f32,
    row_map: &mut Vec<usize>,
    fill_reverse: bool,
    fit_tolerance: f32,
    dense: bool,
    align_content: ContentAlign,
) -> Option<(Vec<f32>, Vec<f32>, Vec<usize>)> {
    let lane_count = columns_len.max(1);
    let mut next_top = vec![0.0_f32; lane_count];
    let mut sparse_cursor = 0usize;
    let mut heights = vec![0.0_f32; grid.items.len()];
    let mut tops = vec![0.0_f32; grid.items.len()];
    let mut rel_tops = vec![0.0_f32; grid.items.len()];
    let mut lane_ranges = vec![(0usize, 1usize); grid.items.len()];
    let mut updates: Vec<(usize, Placed)> = Vec::with_capacity(grid.items.len());
    let mut total_bottom = 0.0_f32;
    let mut total_top = 0.0_f32;
    // Occupied vertical ranges of every lane, used by dense packing to find
    // the earliest hole that fits an item.
    let mut occupied: Vec<Vec<(f32, f32)>> = vec![Vec::new(); lane_count];
    // Maps an index in the uncollapsed track list to the collapsed lane list.
    // Indices past the list are implicit tracks after the last kept line.
    let collapsed = |index: usize| -> usize {
        match col_map.get(index) {
            Some(mapped) => *mapped,
            None => {
                let kept = col_map.last().map_or(0, |last| last + 1);
                kept + index.saturating_sub(col_map.len())
            }
        }
    };
    for (index, item) in boxes.iter().enumerate() {
        let placed = item.placed;
        let span = placed.col_span.max(1).min(lane_count);
        let style = styles.get(placed.node);
        let Some(block) = flow.boxes.get(item.start) else {
            continue;
        };
        let (start, top) = match requests.get(index).map(|request| request.col) {
            Some(placement::Axis::Definite {
                start: start_old, ..
            }) => {
                let start = collapsed(start_old).min(lane_count - span);
                let base = span_size(column_sizes, start, span, column_gap);
                let outer = (block.height
                    + vertical_margin(style, PropertyId::MarginTop, base)
                    + vertical_margin(style, PropertyId::MarginBottom, base))
                .max(0.0);
                let top = if dense {
                    earliest_fit(&occupied, start, span, outer, row_gap)
                } else {
                    next_top[start..start + span]
                        .iter()
                        .copied()
                        .fold(0.0_f32, f32::max)
                };
                (start, top)
            }
            _ => {
                // The sparse placement picks the lane the item would take
                // without dense packing; dense packing may only move the item
                // into an earlier lane whose track size is the same.
                let sparse_scores: Vec<f32> = (0..=lane_count - span)
                    .map(|candidate| {
                        next_top[candidate..candidate + span]
                            .iter()
                            .copied()
                            .fold(0.0_f32, f32::max)
                    })
                    .collect();
                let sparse_pick = pick_lane(&sparse_scores, sparse_cursor, fit_tolerance);
                sparse_cursor = (sparse_pick + span).min(lane_count);
                if dense {
                    let target = span_size(column_sizes, sparse_pick, span, column_gap);
                    let mut scores: Vec<f32> = Vec::with_capacity(lane_count - span + 1);
                    for candidate in 0..=lane_count - span {
                        let base = span_size(column_sizes, candidate, span, column_gap);
                        let score = if (base - target).abs() > 0.01 {
                            f32::INFINITY
                        } else {
                            let height = (block.height
                                + vertical_margin(style, PropertyId::MarginTop, base)
                                + vertical_margin(style, PropertyId::MarginBottom, base))
                            .max(0.0);
                            earliest_fit(&occupied, candidate, span, height, row_gap)
                        };
                        scores.push(score);
                    }
                    let pick = pick_lane(&scores, 0, fit_tolerance);
                    (pick, scores[pick])
                } else {
                    (sparse_pick, sparse_scores[sparse_pick])
                }
            }
        };
        let base = span_size(column_sizes, start, span, column_gap);
        let outer = (block.height
            + vertical_margin(style, PropertyId::MarginTop, base)
            + vertical_margin(style, PropertyId::MarginBottom, base))
        .max(0.0);
        let next = top + outer + row_gap;
        for lane in next_top.iter_mut().skip(start).take(span) {
            *lane = (*lane).max(next);
        }
        for lane in occupied.iter_mut().skip(start).take(span) {
            lane.push((top, next));
            lane.sort_by(|a, b| a.0.total_cmp(&b.0));
        }
        total_bottom = total_bottom.max(top + outer);
        heights[index] = outer;
        tops[index] = content.y + top;
        rel_tops[index] = top;
        lane_ranges[index] = (start, span);
        updates.push((
            index,
            Placed {
                node: placed.node,
                row: index,
                row_span: 1,
                col: start,
                col_span: span,
            },
        ));
    }
    // In a reversed stacking axis, the alignment cell of each item is the
    // mirror of its forward cell: the forward cell runs from the item's
    // stacking position down to the next item in the lane (or the container
    // end), and the reversal flips its edges. Compute those cells before the
    // positions are mirrored.
    let mut reverse_cells: Option<(Vec<f32>, Vec<f32>)> = None;
    if fill_reverse {
        let base = content
            .height
            .map_or(total_bottom, |height| height.max(total_bottom));
        let mut cell_tops = vec![0.0_f32; grid.items.len()];
        let mut cell_heights = heights.clone();
        for index in 0..grid.items.len() {
            let (start, span) = lane_ranges[index];
            let mut next_top: Option<f32> = None;
            for later in 0..grid.items.len() {
                if later == index {
                    continue;
                }
                let (other_start, other_span) = lane_ranges[later];
                if other_start < start + span
                    && start < other_start + other_span
                    && rel_tops[later] > rel_tops[index] + 0.001
                {
                    next_top = Some(match next_top {
                        Some(current) => current.min(rel_tops[later]),
                        None => rel_tops[later],
                    });
                }
            }
            let bottom = match next_top {
                Some(top) => top - row_gap,
                None => base,
            };
            cell_tops[index] = base - bottom;
            cell_heights[index] = (bottom - rel_tops[index]).max(heights[index]);
        }
        reverse_cells = Some((cell_tops, cell_heights));
    }
    if fill_reverse {
        // Stacking runs from the end edge: mirror every item in the used
        // stacking range, which holds any overflow past the container height.
        // `align-content` then places that range inside the height.
        let span_size_y = content
            .height
            .map_or(total_bottom, |height| height.max(total_bottom));
        let mut min_top = f32::INFINITY;
        let mut max_bottom = 0.0_f32;
        for (index, top) in rel_tops.iter_mut().enumerate() {
            *top = span_size_y - *top - heights[index];
            min_top = min_top.min(*top);
            max_bottom = max_bottom.max(*top + heights[index]);
            tops[index] = content.y + *top;
        }
        total_top = min_top;
        total_bottom = max_bottom;
    }
    // In a reversed stacking axis, the default `normal`/`stretch` alignment
    // keeps the items at the end edge where the fill started.
    let content_align = if fill_reverse && align_content == ContentAlign::Stretch {
        ContentAlign::End
    } else {
        align_content
    };
    // `align-content` shifts the whole block of items along the stacking
    // axis inside a definite container height.
    let mut align_shift = 0.0_f32;
    {
        let min_rel = rel_tops.iter().copied().fold(f32::INFINITY, f32::min);
        // An item that overflows the mirrored stacking range sits above the
        // top edge; content alignment keeps that overflow pinned at the top.
        let min_rel = if fill_reverse {
            min_rel.max(0.0)
        } else {
            min_rel
        };
        let max_rel = rel_tops
            .iter()
            .zip(heights.iter())
            .map(|(top, height)| top + height)
            .fold(f32::NEG_INFINITY, f32::max);
        let used = (max_rel - min_rel).max(0.0);
        let free = content
            .height
            .map_or(0.0, |height| (height - used).max(0.0));
        let (offset, _) = crate::grid_style::share(content_align, free, 1);
        if min_rel != 0.0 || offset != 0.0 {
            align_shift = offset - min_rel;
            for (index, top) in rel_tops.iter_mut().enumerate() {
                *top = *top - min_rel + offset;
                tops[index] = content.y + *top;
            }
            total_top = min_rel - offset;
            total_bottom = used + offset;
        }
    }
    let _ = total_top;
    for (index, updated) in updates {
        grid.items[index] = updated;
        boxes[index].placed = updated;
    }
    // Alignment in the stacking axis uses the space up to the next item
    // in the lane, or up to the bottom of the grid for the last item. With
    // `fill-reverse`, the mirrored forward cells take that role instead.
    let mut aligned_heights = heights.clone();
    if let Some((cell_tops, cell_heights)) = reverse_cells {
        aligned_heights = cell_heights;
        for (index, top) in cell_tops.iter().enumerate() {
            rel_tops[index] = *top + align_shift;
            tops[index] = content.y + rel_tops[index];
        }
    } else {
        for index in 0..grid.items.len() {
            let (start, span) = lane_ranges[index];
            let mut next_top: Option<f32> = None;
            for later in 0..grid.items.len() {
                if later == index {
                    continue;
                }
                let (other_start, other_span) = lane_ranges[later];
                if other_start < start + span
                    && start < other_start + other_span
                    && rel_tops[later] > rel_tops[index] + 0.001
                {
                    next_top = Some(match next_top {
                        Some(current) => current.min(rel_tops[later]),
                        None => rel_tops[later],
                    });
                }
            }
            let bottom = match next_top {
                Some(top) => top - row_gap,
                None => content.height.unwrap_or(total_bottom),
            };
            aligned_heights[index] = (bottom - rel_tops[index]).max(heights[index]);
        }
    }
    let map: Vec<usize> = (0..grid.items.len()).collect();
    *row_map = map.clone();
    let total_used = content
        .height
        .map_or(total_bottom, |height| height.max(total_bottom));
    let mut positions = tops.clone();
    positions.push(content.y + total_used);
    Some((aligned_heights, positions, map))
}
