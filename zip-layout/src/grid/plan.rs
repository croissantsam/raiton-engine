//! Placement, track collapse and first sizing of a grid plan.

use super::placement::{self, Placed, Request};
use super::setup::GridSetup;
use super::sizing::{size_columns, size_rows};
use super::tracks::{collapse, dropped_tracks, extend_tracks, intrinsic_widths, mapped};
use crate::grid_style::{self, ContentAlign, Track};
use crate::*;
use zip_dom::Document;
use zip_style::{ComputedStyle, ComputedStyles};

/// The placed and sized tracks of one grid container.
pub(super) struct GridPlan {
    /// The placed items and the track counts.
    pub(super) grid: placement::Grid,
    /// Explicit and implicit column tracks, after collapse.
    pub(super) columns: Vec<Track>,
    /// Old to new column index map.
    pub(super) col_map: Vec<usize>,
    /// Explicit and implicit row tracks, after collapse.
    pub(super) rows: Vec<Track>,
    /// Old to new row index map.
    pub(super) row_map: Vec<usize>,
    /// Used column sizes.
    pub(super) column_sizes: Vec<f32>,
    /// Provisional row sizes, in a vertical writing mode.
    pub(super) provisional_rows: Vec<f32>,
    /// Line names of the column axis.
    pub(super) column_lines: Vec<Vec<String>>,
    /// Line names of the row axis.
    pub(super) row_lines: Vec<Vec<String>>,
    /// Number of explicit column tracks.
    pub(super) explicit_cols: usize,
    /// Number of explicit row tracks.
    pub(super) explicit_rows: usize,
    /// True when the items are placed in column lanes.
    pub(super) column_lanes: bool,
    /// True when the items are placed in row lanes.
    pub(super) row_lanes: bool,
    /// True when the container uses a vertical writing mode.
    pub(super) vertical_writing: bool,
    /// True when the vertical block axis starts on the right.
    pub(super) block_right: bool,
    /// True when the container runs right to left.
    pub(super) rtl: bool,
    /// True when items stack backwards within their lane.
    pub(super) fill_reverse: bool,
    /// True when lanes are placed in reverse visual order.
    pub(super) track_reverse: bool,
    /// True when items backfill skipped gaps.
    pub(super) lanes_dense: bool,
    /// Tie threshold for lane selection, in CSS pixels.
    pub(super) fit_tolerance: f32,
    /// Gap between adjacent columns.
    pub(super) column_gap: f32,
    /// Gap between adjacent rows.
    pub(super) row_gap: f32,
    /// Definite block size, when one exists.
    pub(super) track_block: Option<f32>,
    /// Inline size of the content box.
    pub(super) inline_size: f32,
    /// True when the inline size is definite.
    pub(super) inline_definite: bool,
    /// Alignment of the items along the inline axis.
    pub(super) justify_items: grid_style::Alignment,
    /// Alignment of the items along the block axis.
    pub(super) align_items: grid_style::Alignment,
    /// Distribution of the tracks along the inline axis.
    pub(super) justify_content: ContentAlign,
    /// Distribution of the tracks along the block axis.
    pub(super) align_content: ContentAlign,
}

/// Places the items, collapses tracks and sizes the first pass of the grid.
#[allow(clippy::too_many_arguments)]
pub(super) fn plan(
    document: &Document,
    styles: &ComputedStyles<'_>,
    content: ContentRect,
    style: Option<&ComputedStyle<'_>>,
    fonts: &FontSet,
    setup: GridSetup,
    requests: &[Request],
) -> GridPlan {
    let GridSetup {
        vertical_writing,
        block_right,
        rtl,
        inline_size,
        inline_definite,
        track_block,
        column_gap,
        row_gap,
        mut columns,
        column_fit,
        column_lines,
        explicit_cols,
        mut rows,
        row_fit,
        row_lines,
        explicit_rows,
        auto_cols,
        auto_rows,
        flow_dir,
        column_lanes,
        row_lanes,
        fill_reverse,
        track_reverse,
        lanes_dense,
        fit_tolerance,
    } = setup;
    let grid = if row_lanes {
        let placed_lanes = requests
            .iter()
            .filter_map(|request| match request.row {
                placement::Axis::Definite { start, span } => Some(start + span.max(1)),
                placement::Axis::Auto { .. } => None,
            })
            .max()
            .unwrap_or(0);
        let lane_count = explicit_rows.max(placed_lanes).max(1);
        let mut items = Vec::with_capacity(requests.len());
        let mut max_row = explicit_rows;
        let mut max_col = 1usize;
        for (index, request) in requests.iter().enumerate() {
            let (row, row_span) = match request.row {
                placement::Axis::Definite { start, span } => {
                    let span = span.max(1).min(lane_count);
                    (start.min(lane_count - span), span)
                }
                placement::Axis::Auto { span } => {
                    let span = span.max(1).min(lane_count);
                    let choices = lane_count - span + 1;
                    ((index % choices).min(lane_count - span), span)
                }
            };
            let col_span = match request.col {
                placement::Axis::Definite { span, .. } | placement::Axis::Auto { span } => {
                    span.max(1)
                }
            };
            max_row = max_row.max(row + row_span);
            max_col = max_col.max(col_span);
            items.push(Placed {
                node: request.node,
                row,
                row_span,
                col: 0,
                col_span,
            });
        }
        placement::Grid {
            items,
            rows: max_row,
            cols: max_col,
        }
    } else {
        placement::place(requests, explicit_cols, explicit_rows, flow_dir)
    };
    extend_tracks(&mut columns, grid.cols, &auto_cols);
    extend_tracks(&mut rows, grid.rows, &auto_rows);
    // An `auto-fit` track with no item in or across it collapses to nothing,
    // and the gutters around it coincide. Dropping it from the list does both.
    let drop_cols = dropped_tracks(
        &column_fit,
        explicit_cols,
        columns.len(),
        grid.items.iter().map(|item| (item.col, item.col_span)),
    );
    let drop_rows = dropped_tracks(
        &row_fit,
        explicit_rows,
        rows.len(),
        grid.items.iter().map(|item| (item.row, item.row_span)),
    );
    let (columns, col_map) = collapse(columns, &drop_cols);
    let (rows, row_map) = collapse(rows, &drop_rows);

    // Intrinsic widths of the items feed the `auto` columns. In a grid-lanes
    // container every auto-placed item contributes at every position it can
    // span in the grid axis.
    let auto_repeat_cols = style.is_some_and(|style| {
        let template = style
            .get(PropertyId::GridTemplateColumns)
            .to_ascii_lowercase();
        template.contains("auto-fill") || template.contains("auto-fit")
    });
    let independent_cols = column_lanes
        && auto_repeat_cols
        && columns
            .iter()
            .all(|track| matches!(track, Track::Auto { .. }))
        && requests
            .iter()
            .all(|request| matches!(request.col, placement::Axis::Auto { .. }));
    let mut intrinsics = Vec::new();
    for placed in &grid.items {
        let (min, max) = intrinsic_widths(document, styles, placed.node, content.width, fonts);
        let span = placed.col_span.max(1).min(columns.len().max(1));
        if independent_cols && columns.len() >= span {
            for start in 0..=columns.len() - span {
                intrinsics.push((mapped(&col_map, start), span, min, max));
            }
        } else {
            intrinsics.push((mapped(&col_map, placed.col), placed.col_span, min, max));
        }
    }
    let justify_content = grid_style::justify_content(style);
    let align_content = grid_style::align_content(style);
    let justify_items = grid_style::justify_items(style);
    let align_items = grid_style::align_items(style);
    let column_sizes = if vertical_writing {
        Vec::new()
    } else {
        size_columns(
            &columns,
            inline_size,
            column_gap,
            &intrinsics,
            inline_definite,
            justify_content == ContentAlign::Stretch,
            independent_cols,
        )
    };
    // Vertical writing swaps the tracks on the two physical axes; rows need a
    // provisional size to give the items their physical width.
    let provisional_rows = if vertical_writing {
        size_rows(
            &rows,
            row_gap,
            &[],
            Some(content.width),
            align_content == ContentAlign::Stretch,
            false,
        )
    } else {
        Vec::new()
    };

    GridPlan {
        grid,
        columns,
        col_map,
        rows,
        row_map,
        column_sizes,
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
        row_gap,
        track_block,
        inline_size,
        inline_definite,
        justify_items,
        align_items,
        justify_content,
        align_content,
    }
}
