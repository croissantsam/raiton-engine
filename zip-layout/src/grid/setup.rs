//! Reading the grid container setup from the style.

use super::is_subgrid;
use crate::grid_style::{self, Track};
use crate::*;
use zip_style::{ComputedStyle, PropertyId};

/// The writing mode, tracks and gaps of one grid container.
pub(super) struct GridSetup {
    /// True when the container uses a vertical writing mode.
    pub(super) vertical_writing: bool,
    /// True when the vertical block axis starts on the right.
    pub(super) block_right: bool,
    /// True when the container runs right to left.
    pub(super) rtl: bool,
    /// Inline size of the content box.
    pub(super) inline_size: f32,
    /// True when the inline size is definite.
    pub(super) inline_definite: bool,
    /// Definite block size, when one exists.
    pub(super) track_block: Option<f32>,
    /// Gap between adjacent columns.
    pub(super) column_gap: f32,
    /// Gap between adjacent rows.
    pub(super) row_gap: f32,
    /// Explicit column tracks.
    pub(super) columns: Vec<Track>,
    /// Marks of the `auto-fit` column tracks.
    pub(super) column_fit: Vec<bool>,
    /// Line names of the column axis.
    pub(super) column_lines: Vec<Vec<String>>,
    /// Number of explicit column tracks.
    pub(super) explicit_cols: usize,
    /// Explicit row tracks.
    pub(super) rows: Vec<Track>,
    /// Marks of the `auto-fit` row tracks.
    pub(super) row_fit: Vec<bool>,
    /// Line names of the row axis.
    pub(super) row_lines: Vec<Vec<String>>,
    /// Number of explicit row tracks.
    pub(super) explicit_rows: usize,
    /// Implicit column tracks.
    pub(super) auto_cols: Vec<Track>,
    /// Implicit row tracks.
    pub(super) auto_rows: Vec<Track>,
    /// The auto-placement flow.
    pub(super) flow_dir: grid_style::Flow,
    /// True when the items are placed in column lanes.
    pub(super) column_lanes: bool,
    /// True when the items are placed in row lanes.
    pub(super) row_lanes: bool,
    /// True when items stack backwards within their lane.
    pub(super) fill_reverse: bool,
    /// True when lanes are placed in reverse visual order.
    pub(super) track_reverse: bool,
    /// True when items backfill skipped gaps.
    pub(super) lanes_dense: bool,
    /// Tie threshold for lane selection, in CSS pixels.
    pub(super) fit_tolerance: f32,
}

/// Reads the grid container setup.
pub(super) fn setup(
    style: Option<&ComputedStyle<'_>>,
    content: ContentRect,
    column_repeat: Option<&super::lanes::AutoRepeat>,
    row_repeat: Option<&super::lanes::AutoRepeat>,
    parent_block: Option<f32>,
) -> GridSetup {
    let writing = style.map_or(String::new(), |style| {
        style
            .get(PropertyId::WritingMode)
            .trim()
            .to_ascii_lowercase()
    });
    let vertical_writing = matches!(
        writing.as_str(),
        "vertical-rl" | "vertical-lr" | "sideways-rl" | "sideways-lr"
    ) && !is_subgrid(style);
    let block_right = vertical_writing && matches!(writing.as_str(), "vertical-rl" | "sideways-rl");
    let rtl = style.is_some_and(|style| {
        style
            .get(PropertyId::Direction)
            .trim()
            .eq_ignore_ascii_case("rtl")
    });
    let inline_size = if vertical_writing {
        content.height.unwrap_or(0.0)
    } else {
        content.width
    };
    let width_intrinsic = style.is_some_and(|style| {
        let width = style.get(PropertyId::Width).trim();
        width.eq_ignore_ascii_case("min-content")
            || width.eq_ignore_ascii_case("max-content")
            || width.eq_ignore_ascii_case("fit-content")
    });
    let inline_definite = if vertical_writing {
        content.height.is_some()
    } else {
        !width_intrinsic
    };
    let contained = crate::contain_intrinsic_size(style);
    let block_available = if vertical_writing {
        Some(content.width)
    } else {
        content.height
    };
    let contained_block = contained.map(
        |(width, height)| {
            if vertical_writing { width } else { height }
        },
    );
    let track_block = block_available.or(contained_block);
    let block_size = track_block.unwrap_or(0.0);
    let block_definite = track_block.is_some();
    let column_gap = if vertical_writing {
        grid_style::gap(style, true, inline_size, None)
    } else {
        grid_style::gap(style, true, content.width, content.height)
    };
    let row_gap = if vertical_writing {
        grid_style::gap(style, false, content.width, Some(block_size))
    } else {
        grid_style::gap(style, false, content.width, content.height)
    };
    let (columns, column_fit, column_lines) = grid_style::named_tracks_sized(
        style,
        PropertyId::GridTemplateColumns,
        inline_size,
        inline_definite,
        column_gap,
        column_repeat.map(|repeat| repeat.entries.as_slice()),
        column_repeat.map(|repeat| repeat.limit),
    );
    let explicit_cols = columns.len();
    let (rows, row_fit, row_lines) = grid_style::named_tracks_sized(
        style,
        PropertyId::GridTemplateRows,
        block_size,
        block_definite,
        row_gap,
        row_repeat.map(|repeat| repeat.entries.as_slice()),
        row_repeat.map(|repeat| repeat.limit),
    );
    let explicit_rows = rows.len();
    let auto_cols = grid_style::auto_tracks(style, PropertyId::GridAutoColumns, inline_size);
    let auto_rows = grid_style::auto_tracks(style, PropertyId::GridAutoRows, block_size);
    let flow_dir = grid_style::flow(style);
    let grid_lanes = style.is_some_and(|style| {
        style
            .get(PropertyId::Display)
            .to_ascii_lowercase()
            .contains("grid-lanes")
    });
    let direction = grid_style::lanes_direction(style);
    // A lane axis needs explicit tracks on that axis. With no explicit tracks
    // at all, or only tracks on the other axis, the container uses the normal
    // grid placement.
    let column_lanes = !vertical_writing
        && grid_lanes
        && explicit_cols > 0
        && (direction.axis != Some(false) || explicit_rows == 0);
    // Explicit row placement can create implicit lanes even when the row
    // template names no tracks, as long as the lane axis is the row axis.
    let row_lanes = !vertical_writing
        && grid_lanes
        && !column_lanes
        && (explicit_rows > 0 || direction.axis == Some(false));
    let grid_axis_size = if vertical_writing {
        0.0
    } else if column_lanes {
        content.width
    } else if row_lanes {
        // A percentage `fit-tolerance` resolves against the used block size
        // of the row grid. When the block size is automatic, the explicit
        // row tracks give its intrinsic size; an aspect ratio or a stretched
        // block size grows it, and `min-block-size`/`max-block-size` clamp it.
        let intrinsic_rows = rows
            .iter()
            .map(|track| match track {
                Track::Px(value) => value.max(0.0),
                Track::Flex { min, .. } => min.max(0.0),
                Track::Auto { min, .. } => min.max(0.0),
            })
            .sum::<f32>()
            + row_gap * rows.len().saturating_sub(1) as f32;
        let height_auto = matches!(length(style, PropertyId::Height), Some(Length::Auto) | None);
        let basis = match content.height {
            Some(height) if height_auto => height.max(intrinsic_rows),
            Some(height) => height,
            None => intrinsic_rows,
        };
        crate::flow::clamp_height(style, parent_block, content.width, basis)
    } else {
        content.height.unwrap_or(0.0)
    };
    let fit_tolerance = grid_style::fit_tolerance(style, grid_axis_size);
    let lanes_dense = grid_style::lanes_dense(style);
    let fill_reverse = direction.fill_reverse;
    let track_reverse = direction.track_reverse;

    GridSetup {
        vertical_writing,
        block_right,
        rtl,
        inline_size,
        inline_definite,
        track_block,
        column_gap,
        row_gap,
        columns,
        column_fit,
        column_lines,
        explicit_cols,
        rows,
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
    }
}
