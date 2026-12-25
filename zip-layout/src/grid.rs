//! A grid container: its items in tracks.
//!
//! The block flow routes a `display: grid` box here, and this module places
//! its items into cells, sizes the tracks, lays out every item and moves it to
//! its cell. The slice covers explicit tracks of a length, a percentage, an
//! `auto` track, an `fr` track and a simple `minmax()`, `repeat()`,
//! `auto-fill` and `auto-fit`, implicit tracks, placement by line number and
//! span, auto-placement in rows or columns with `dense`, gaps, and the
//! `justify`/`align` items, self and content alignment. A subgrid, a named line
//! or a fragmenting grid stays out.

mod abspos;
mod area;
mod items;
mod lanes;
mod place;
mod placement;
mod plan;
mod setup;
mod sizing;
mod static_pos;
mod stretch;
mod tracks;

use crate::grid_style::{self, ContentAlign};
use crate::*;
use plan::GridPlan;
use stretch::{Stretch, relayout_stretched};
use tracks::{GridOptions, TrackAxes, oriented_positions};
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyle, ComputedStyles, PropertyId};

/// Reports whether the content of this box is a grid.
pub(crate) fn is_grid(style: Option<&ComputedStyle<'_>>) -> bool {
    grid_style::is_grid(style)
}

/// Reports whether the style of a box is an inline grid.
pub(crate) fn is_inline_grid(style: Option<&ComputedStyle<'_>>) -> bool {
    style.is_some_and(|style| {
        style
            .get(PropertyId::Display)
            .trim()
            .to_ascii_lowercase()
            .contains("inline")
    })
}

/// Reports whether this grid declares a subgrid track axis.
pub(crate) fn is_subgrid(style: Option<&ComputedStyle<'_>>) -> bool {
    let Some(style) = style else {
        return false;
    };
    [
        style.get(PropertyId::GridTemplateColumns),
        style.get(PropertyId::GridTemplateRows),
    ]
    .iter()
    .any(|value| value.to_ascii_lowercase().contains("subgrid"))
}

/// Reports whether this node or one of its descendants is a subgrid.
///
/// The intrinsic width reader leaves a subgrid to the grid sizing pass, which
/// reads the parent tracks; an inline box that holds one keeps the block
/// width until that pass knows the size.
pub(crate) fn contains_subgrid(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
) -> bool {
    if is_subgrid(styles.get(node)) {
        return true;
    }
    document.node(node).is_some_and(|current| {
        current
            .children()
            .iter()
            .any(|child| contains_subgrid(document, styles, *child))
    })
}

/// Returns the intrinsic content width of a row-lanes grid container, summing
/// the items that stack in each lane. `None` leaves the generic sizing path.
pub(crate) fn intrinsic_width(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    available: f32,
    fonts: &FontSet,
    maximum: bool,
) -> Option<f32> {
    let style = styles.get(node)?;
    let display = style.get(PropertyId::Display).to_ascii_lowercase();
    if !is_grid(Some(style)) {
        return None;
    }
    if is_subgrid(Some(style)) && !display.contains("grid-lanes") {
        let columns = style.get(PropertyId::GridTemplateColumns);
        let writing = style.get(PropertyId::WritingMode);
        let vertical = writing.contains("vertical") || writing.contains("sideways");
        if !columns.trim().eq_ignore_ascii_case("none") || vertical {
            return None;
        }
    }
    if !display.contains("grid-lanes") {
        return regular_intrinsic_width(document, styles, node, style, available, fonts, maximum);
    }
    if is_subgrid(Some(style)) {
        return regular_intrinsic_width(document, styles, node, style, available, fonts, maximum);
    }
    let definite_height = crate::length_px(Some(style), PropertyId::Height, available.max(0.0));
    let parent_block = document
        .node(node)
        .and_then(|node| node.parent())
        .and_then(|node| {
            let parent_style = styles.get(node)?;
            let declared = parent_style.get(PropertyId::Height);
            if declared.contains('%') {
                return None;
            }
            crate::length_px(Some(parent_style), PropertyId::Height, 0.0)
        });
    let setup = setup::setup(
        Some(style),
        ContentRect {
            x: 0.0,
            y: 0.0,
            width: available.max(0.0),
            height: definite_height,
        },
        None,
        None,
        parent_block,
    );
    if !setup.row_lanes {
        return regular_intrinsic_width(document, styles, node, style, available, fonts, maximum);
    }
    let requests = items::collect_requests(
        document,
        node,
        styles,
        Some(style),
        setup.explicit_rows,
        setup.explicit_cols,
        &setup.row_lines,
        &setup.column_lines,
    );
    let base = available.max(0.0);
    let mut widths = Vec::with_capacity(requests.len());
    for request in &requests {
        let computed = styles.get(request.node);
        let margins = crate::margin_px(computed, PropertyId::MarginLeft, base)
            + crate::margin_px(computed, PropertyId::MarginRight, base);
        let metrics = horizontal(computed, base, 0.0);
        let edges = metrics.horizontal_edges();
        let declared = computed
            .map_or("", |style| style.get(PropertyId::Width))
            .trim();
        let content = if declared.eq_ignore_ascii_case("min-content") {
            text::min_content_width(document, styles, request.node, base, fonts)
        } else if declared.eq_ignore_ascii_case("max-content")
            || declared.eq_ignore_ascii_case("fit-content")
        {
            text::max_content_width(document, styles, request.node, base, fonts)
        } else {
            match crate::length(computed, PropertyId::Width) {
                Some(crate::Length::Auto) | None => {
                    let intrinsic = if maximum {
                        text::max_content_width(document, styles, request.node, base, fonts)
                    } else {
                        text::min_content_width(document, styles, request.node, base, fonts)
                    };
                    intrinsic + edges
                }
                Some(_) => metrics.content_width + edges,
            }
        };
        widths.push((content + margins).max(0.0));
    }
    Some(lanes::row_lanes_intrinsic_width(
        &requests,
        &widths,
        setup.explicit_rows.max(1),
        setup.column_gap,
        setup.fit_tolerance,
        setup.lanes_dense,
    ))
}

/// Returns the intrinsic content width of a regular grid container, summing
/// the contributions of its columns for `min-content` or `max-content`.
fn regular_intrinsic_width(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    style: &ComputedStyle<'_>,
    available: f32,
    fonts: &FontSet,
    maximum: bool,
) -> Option<f32> {
    let template = style
        .get(PropertyId::GridTemplateColumns)
        .to_ascii_lowercase();
    if template.contains("auto-fill")
        || template.contains("auto-fit")
        || template.contains("subgrid")
    {
        return None;
    }
    if style
        .get(PropertyId::WritingMode)
        .to_ascii_lowercase()
        .contains("vertical")
    {
        return None;
    }
    let base = available.max(0.0);
    // A percentage track has no definite size during intrinsic sizing, so it
    // counts as `auto`, as the track reader does for a definite false pass.
    let gap = grid_style::gap(Some(style), true, 0.0, None);
    let (mut columns, _column_fit, column_lines) = grid_style::named_tracks_sized(
        Some(style),
        PropertyId::GridTemplateColumns,
        0.0,
        false,
        gap,
        None,
        None,
    );
    let explicit_cols = columns.len();
    let row_gap = grid_style::gap(Some(style), false, 0.0, None);
    let (_rows, _row_fit, row_lines) = grid_style::named_tracks_sized(
        Some(style),
        PropertyId::GridTemplateRows,
        0.0,
        false,
        row_gap,
        None,
        None,
    );
    let explicit_rows = _rows.len();
    let auto_cols = grid_style::auto_tracks(Some(style), PropertyId::GridAutoColumns, 0.0);
    let flow_dir = grid_style::flow(Some(style));
    let requests = items::collect_requests(
        document,
        node,
        styles,
        Some(style),
        explicit_rows,
        explicit_cols,
        &row_lines,
        &column_lines,
    );
    let placed = placement::place(&requests, explicit_cols, explicit_rows, flow_dir);
    tracks::extend_tracks(&mut columns, placed.cols, &auto_cols);
    if columns.is_empty() {
        return Some(0.0);
    }
    let intrinsics: Vec<(usize, usize, f32, f32)> = placed
        .items
        .iter()
        .map(|item| {
            let (min, max) = tracks::intrinsic_widths(document, styles, item.node, base, fonts);
            let span = item.col_span.max(1);
            if maximum {
                (item.col, span, min, max)
            } else {
                (item.col, span, min, min)
            }
        })
        .collect();
    let sizes = sizing::size_columns(&columns, 0.0, gap, &intrinsics, false, false, false);
    let total = sizes.iter().sum::<f32>() + gap * (sizes.len().saturating_sub(1)) as f32;
    Some(total.max(0.0))
}

/// Lays out the grid children of one node and returns the used content height.
pub(crate) fn layout_grid(
    document: &Document,
    parent: NodeId,
    styles: &ComputedStyles<'_>,
    content: ContentRect,
    containing: Containing,
    flow: &mut Flow<'_>,
) -> f32 {
    if document.node(parent).is_none() {
        return 0.0;
    }
    let style = styles.get(parent);
    let repeat_sizes = style.and_then(|style| {
        let display = style.get(PropertyId::Display).to_ascii_lowercase();
        if !display.contains("grid-lanes") || is_subgrid(Some(style)) {
            return None;
        }
        grid_style::auto_repeat_listing(style.get(PropertyId::GridTemplateColumns))?;
        let gap = grid_style::gap(Some(style), true, content.width, content.height);
        lanes::auto_repeat_sizes(
            document,
            styles,
            parent,
            Some(style),
            flow.fonts,
            content.width,
            gap,
        )
    });
    let row_repeat_sizes = style.and_then(|style| {
        let display = style.get(PropertyId::Display).to_ascii_lowercase();
        if !display.contains("grid-lanes") || is_subgrid(Some(style)) {
            return None;
        }
        grid_style::auto_repeat_listing(style.get(PropertyId::GridTemplateRows))?;
        let gap = grid_style::gap(Some(style), false, content.width, content.height);
        lanes::auto_repeat_row_sizes(
            document,
            styles,
            parent,
            Some(style),
            flow.fonts,
            flow.viewport,
            flow.image_sizes,
            content,
            containing,
            gap,
        )
    });
    let parent_block = document
        .node(parent)
        .and_then(|node| node.parent())
        .and_then(|node| {
            let parent_style = styles.get(node)?;
            let declared = parent_style.get(PropertyId::Height);
            if declared.contains('%') {
                return None;
            }
            crate::length_px(Some(parent_style), PropertyId::Height, 0.0)
        });
    let setup = setup::setup(
        style,
        content,
        repeat_sizes.as_ref(),
        row_repeat_sizes.as_ref(),
        parent_block,
    );
    let requests = items::collect_requests(
        document,
        parent,
        styles,
        style,
        setup.explicit_rows,
        setup.explicit_cols,
        &setup.row_lines,
        &setup.column_lines,
    );
    let plan = plan::plan(
        document, styles, content, style, flow.fonts, setup, &requests,
    );
    let GridPlan {
        grid,
        mut col_map,
        mut row_map,
        mut column_sizes,
        provisional_rows,
        column_lines,
        row_lines,
        explicit_cols,
        explicit_rows,
        column_lanes,
        row_lanes,
        vertical_writing,
        block_right,
        rtl,
        fill_reverse,
        track_reverse,
        lanes_dense,
        fit_tolerance,
        column_gap,
        mut row_gap,
        track_block,
        inline_size,
        inline_definite,
        justify_items,
        align_items,
        mut justify_content,
        mut align_content,
        rows,
        columns,
    } = plan;
    // `flow-start` and `flow-end` follow the lane flow, so a reversed lane or
    // stacking axis exchanges them for content alignment.
    let flow_justify = grid_style::content_flow(style, PropertyId::JustifyContent);
    let flow_align = grid_style::content_flow(style, PropertyId::AlignContent);
    if flow_justify && ((column_lanes && track_reverse) ^ (row_lanes && fill_reverse)) {
        justify_content = grid_style::swap_content(justify_content);
    }
    if flow_align && ((column_lanes && fill_reverse) ^ (row_lanes && track_reverse)) {
        align_content = grid_style::swap_content(align_content);
    }
    let mut grid = grid;
    let viewport = Some(flow.viewport);
    let mut boxes = items::layout_items(
        document,
        styles,
        flow,
        &grid,
        &col_map,
        &row_map,
        &column_sizes,
        &provisional_rows,
        column_gap,
        row_gap,
        vertical_writing,
        row_lanes,
        align_items,
        justify_items,
        content,
        containing,
    );
    if vertical_writing {
        column_sizes = lanes::column_sizes_for_vertical(
            styles,
            flow,
            &boxes,
            &col_map,
            &row_map,
            &provisional_rows,
            row_gap,
            &columns,
            inline_size,
            column_gap,
            inline_definite,
            justify_content,
        );
    }
    let lane_rows = if column_lanes {
        lanes::stack_column_lanes(
            styles,
            flow,
            content,
            &mut grid,
            &mut boxes,
            &requests,
            &column_sizes,
            &col_map,
            columns.len(),
            column_gap,
            row_gap,
            &mut row_map,
            fill_reverse,
            fit_tolerance,
            lanes_dense,
            align_content,
        )
    } else {
        None
    };
    // `track-reverse` reverses the order of the lanes inside the used track
    // range; map each logical lane span to its physical lane start.
    if column_lanes && track_reverse && !column_sizes.is_empty() {
        let lane_count = column_sizes.len();
        column_sizes.reverse();
        for (index, placed) in grid.items.iter_mut().enumerate() {
            let span = placed.col_span.max(1).min(lane_count);
            let start = placed.col.min(lane_count - span);
            let physical = lane_count - start - span;
            placed.col = physical;
            if let Some(item) = boxes.get_mut(index) {
                item.placed.col = physical;
            }
        }
    }
    let percent_height = requests.iter().any(|request| {
        styles.get(request.node).is_some_and(|style| {
            let height = style.get(PropertyId::Height).trim();
            height.ends_with('%') && height != "0%"
        })
    });
    let all_positions = row_lanes
        && !percent_height
        && requests
            .iter()
            .all(|request| matches!(request.row, placement::Axis::Auto { .. }));
    let row_intrinsics = if !vertical_writing && !column_lanes {
        lanes::row_intrinsics(
            styles,
            flow,
            &boxes,
            &requests,
            &col_map,
            &row_map,
            &column_sizes,
            column_gap,
            row_map.len(),
            all_positions,
        )
    } else {
        Vec::new()
    };
    let mut row_sizes = if let Some((ref heights, _, _)) = lane_rows {
        heights.clone()
    } else {
        sizing::size_rows(
            &rows,
            row_gap,
            &row_intrinsics,
            track_block,
            align_content == ContentAlign::Stretch
                && !(row_lanes && percent_height && row_repeat_sizes.is_some()),
            all_positions,
        )
    };
    let total_height = if let Some((_, ref positions, _)) = lane_rows {
        (positions.last().copied().unwrap_or(0.0) - content.y).max(0.0)
    } else {
        tracks::span_total(&row_sizes, row_gap)
    };
    // A percentage row gap contributes zero to intrinsic sizing, then resolves
    // against the used content height once that height is known.
    if !vertical_writing {
        let base_height = content.height.unwrap_or(total_height);
        let used_height =
            crate::flow::clamp_height(style, content.height, content.width, base_height);
        let resolved = crate::grid_style::gap(style, false, content.width, Some(used_height));
        if (resolved - row_gap).abs() > 0.001 {
            row_gap = resolved;
        }
    }
    let mut total_columns = tracks::span_total(&column_sizes, column_gap);
    let mut row_lane_columns: Option<(Vec<f32>, Vec<f32>)> = None;
    if row_lanes {
        let (total, lanes_columns) = lanes::stack_row_lanes(
            document,
            styles,
            flow,
            content,
            &mut grid,
            &mut boxes,
            &requests,
            column_gap,
            &mut col_map,
            &mut row_map,
            &mut column_sizes,
            rows.len(),
            fill_reverse,
            fit_tolerance,
            lanes_dense,
            justify_content,
            justify_items,
        );
        total_columns = total;
        row_lane_columns = lanes_columns;
    }
    let placement_col_map: Vec<usize> = if column_lanes || row_lanes {
        let len = if row_lanes {
            grid.items.len()
        } else {
            column_sizes.len()
        };
        (0..len.max(1)).collect()
    } else {
        col_map.clone()
    };
    let placement_row_map: Vec<usize> = if column_lanes || row_lanes {
        let len = if column_lanes {
            grid.items.len()
        } else {
            row_sizes.len()
        };
        (0..len.max(1)).collect()
    } else {
        row_map.clone()
    };
    if row_lanes && track_reverse && !rows.is_empty() {
        row_sizes.reverse();
        let lane_count = rows.len();
        for (index, placed) in grid.items.iter_mut().enumerate() {
            let span = placed.row_span.max(1).min(lane_count);
            let start = placed.row.min(lane_count - span);
            let physical = lane_count - start - span;
            placed.row = physical;
            if let Some(item) = boxes.get_mut(index) {
                item.placed.row = physical;
            }
        }
    }
    // Along the physical axes the inline direction (`rtl`) and the vertical
    // block direction (`vertical-rl`) reverse which side is the start.
    let x_reverse = if vertical_writing { block_right } else { rtl };
    let y_reverse = if vertical_writing { rtl } else { false };
    let column_available = if vertical_writing {
        content.height.unwrap_or(total_columns)
    } else {
        content.width
    };
    let column_origin = if vertical_writing {
        content.y
    } else {
        content.x
    };
    let column_positions = if let Some((_, ref positions)) = row_lane_columns {
        positions.clone()
    } else {
        oriented_positions(
            &column_sizes,
            column_gap,
            column_origin,
            column_available,
            justify_content,
            if vertical_writing {
                y_reverse
            } else {
                x_reverse
            },
        )
    };
    let row_available = if vertical_writing {
        content.width
    } else {
        content.height.unwrap_or(total_height)
    };
    let row_origin = if vertical_writing {
        content.x
    } else {
        content.y
    };
    let row_positions = if let Some((_, ref positions, _)) = lane_rows {
        positions.clone()
    } else {
        oriented_positions(
            &row_sizes,
            row_gap,
            row_origin,
            row_available,
            align_content,
            if vertical_writing {
                x_reverse
            } else {
                y_reverse
            },
        )
    };

    // A stretched flex or grid item receives a definite height only now, so
    // its content has to be laid out again to fill that height. Redo those
    // items at their temporary origin and splice the new subtree in place, so
    // the placement pass below moves the whole box as one.
    relayout_stretched(
        &Stretch {
            document,
            container_style: style,
            styles,
            containing,
            content,
            axes: TrackAxes {
                columns: &column_sizes,
                rows: &row_sizes,
                col_map: &placement_col_map,
                row_map: &placement_row_map,
                column_gap,
                row_gap,
            },
            options: GridOptions {
                vertical_writing,
                column_lanes,
                align_items,
                justify_items,
            },
        },
        flow,
        &mut boxes,
    );

    let baseline_offsets = place::baseline_offsets(
        styles,
        flow,
        &boxes,
        &row_positions,
        &row_sizes,
        &column_sizes,
        &placement_col_map,
        &placement_row_map,
        column_gap,
        vertical_writing,
        align_items,
        content,
    );
    place::place_items(
        document,
        styles,
        style,
        flow,
        &boxes,
        &column_sizes,
        &row_sizes,
        &placement_col_map,
        &placement_row_map,
        column_gap,
        row_gap,
        &column_positions,
        &row_positions,
        vertical_writing,
        block_right,
        rtl,
        column_lanes,
        row_lanes,
        fill_reverse,
        track_reverse,
        align_items,
        justify_items,
        &baseline_offsets,
        content,
        viewport,
    );
    abspos::place_absolute_children(
        document,
        parent,
        styles,
        style,
        content,
        containing,
        flow,
        &column_sizes,
        &row_sizes,
        &column_positions,
        &row_positions,
        &column_lines,
        &row_lines,
        explicit_cols,
        explicit_rows,
        vertical_writing,
        block_right,
        rtl,
        align_items,
        justify_items,
        total_columns,
        total_height,
    );
    if vertical_writing {
        total_columns
    } else {
        total_height
    }
}
