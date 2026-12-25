//! Cell geometry, measurement, placement and table-part boxes.

use super::super::borders::{self, CellEdges};
use super::super::model::Cell;
use super::super::{align_offset, cell_outer};
use crate::*;
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyle, ComputedStyles, PropertyId};

/// The place and size of one cell's border box, in table coordinates.
pub(super) struct CellGeometry {
    pub(super) x: f32,
    pub(super) y: f32,
    pub(super) width: f32,
    pub(super) grid_left: f32,
    pub(super) grid_right: f32,
    pub(super) edges: Option<CellEdges>,
}

/// Computes the horizontal place and the border-box width of one cell.
#[allow(clippy::too_many_arguments)]
pub(super) fn cell_geometry(
    styles: &ComputedStyles<'_>,
    cell: &Cell,
    row_index: usize,
    position: usize,
    widths: &[f32],
    xs: &[f32],
    row_y: f32,
    space_h: f32,
    collapsed: Option<&borders::Collapsed>,
) -> CellGeometry {
    let style = styles.get(cell.node);
    let col = cell.col.min(widths.len().saturating_sub(1));
    let span = cell.span.min(widths.len().saturating_sub(col)).max(1);
    let last = (col + span - 1).min(widths.len().saturating_sub(1));
    let grid_left = xs.get(col).copied().unwrap_or(0.0);
    let grid_right = xs.get(last).copied().unwrap_or(grid_left)
        + widths.get(last).copied().unwrap_or(0.0)
        + space_h * (span as f32 - 1.0);
    let Some(collapsed) = collapsed else {
        let width = cell_outer(widths, cell, space_h);
        return CellGeometry {
            x: grid_left,
            y: row_y,
            width,
            grid_left,
            grid_right,
            edges: None,
        };
    };
    let edges = borders::cell_edges(Some(collapsed), row_index, position);
    let own = borders::own_borders(style);
    let pad_left = grid_left + edges.half_left();
    let pad_right = grid_right - edges.half_right();
    CellGeometry {
        x: pad_left - own[3],
        y: row_y + edges.half_top() - own[0],
        width: (pad_right - pad_left) + own[3] + own[1],
        grid_left,
        grid_right,
        edges: Some(edges),
    }
}

/// Reports whether a cell aligns its content on the row baseline.
pub(super) fn is_baseline(style: Option<&ComputedStyle<'_>>) -> bool {
    style.is_none_or(|style| {
        let value = style.get(PropertyId::VerticalAlign).trim();
        value.is_empty() || value.eq_ignore_ascii_case("baseline")
    })
}

/// Lays out one caption at `y` and returns its border-box height.
pub(super) fn caption_box(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    content: ContentRect,
    containing: Containing,
    y: f32,
    flow: &mut Flow<'_>,
) -> f32 {
    let style = styles.get(node);
    let margin_top = vertical_margin(style, PropertyId::MarginTop, content.width);
    let margin_bottom = vertical_margin(style, PropertyId::MarginBottom, content.width);
    let box_start = flow.boxes.len();
    let run_start = flow.runs.len();
    let height = layout_block_bounded(
        document,
        node,
        styles,
        BlockPlace {
            border_top: y + margin_top,
            parent: ContentRect {
                x: content.x,
                y: y + margin_top,
                width: content.width,
                height: None,
            },
            containing,
        },
        BlockSize {
            width: None,
            height: None,
        },
        flow,
    );
    // A caption is positioned relative to the table wrapper, so its relative
    // offsets move the caption box and its content after layout.
    if scheme(style) == Scheme::Relative {
        let offsets = offsets(style, content.width, content.height);
        let (dx, dy) = relative_delta(&offsets);
        crate::shift(&mut flow.boxes[box_start..], dx, dy);
        crate::shift_runs(&mut flow.runs[run_start..], dx, dy);
    }
    margin_top + height + margin_bottom
}

/// Measures the border-box height one cell needs at `outer_width`.
///
/// The cell lays out into the flow and the boxes and runs it adds are removed
/// again, so only the height stays.
#[allow(clippy::too_many_arguments)]
pub(super) fn measure_cell(
    document: &Document,
    styles: &ComputedStyles<'_>,
    cell: &Cell,
    x: f32,
    y: f32,
    outer_width: f32,
    containing: Containing,
    flow: &mut Flow<'_>,
) -> (f32, Option<f32>) {
    let saved = (
        flow.boxes.len(),
        flow.runs.len(),
        flow.rules.len(),
        flow.svg.len(),
        flow.image_urls.len(),
    );
    let style = styles.get(cell.node);
    let edges = horizontal(style, outer_width, 0.0).horizontal_edges();
    let inner = (outer_width - edges).max(0.0);
    let height = layout_block_bounded(
        document,
        cell.node,
        styles,
        BlockPlace {
            border_top: y,
            parent: ContentRect {
                x,
                y,
                width: outer_width,
                height: None,
            },
            containing,
        },
        BlockSize {
            width: Some(inner),
            height: None,
        },
        flow,
    );
    let baseline = flow.runs[saved.1..]
        .iter()
        .filter(|run| run.height > 0.0)
        .map(|run| {
            let ratio = run
                .glyph
                .map_or(0.8, |glyph| flow.fonts.baseline_ratio(glyph.font));
            run.y + ratio * run.height - y
        })
        .next();
    flow.boxes.truncate(saved.0);
    flow.runs.truncate(saved.1);
    flow.rules.truncate(saved.2);
    flow.svg.truncate(saved.3);
    flow.image_urls.truncate(saved.4);
    (height, baseline)
}

/// Reports whether a cell holds a nested table that paints above this table's
/// collapsed border: an inline-table, or a positioned table.
fn has_hoisted_table(document: &Document, styles: &ComputedStyles<'_>, node: NodeId) -> bool {
    let Some(current) = document.node(node) else {
        return false;
    };
    for child in current.children().iter().copied() {
        let Some(style) = styles.get(child) else {
            continue;
        };
        let display = style.get(PropertyId::Display);
        let display = display.trim();
        let position = style.get(PropertyId::Position);
        let position = position.trim();
        let positioned = position.eq_ignore_ascii_case("relative")
            || position.eq_ignore_ascii_case("absolute")
            || position.eq_ignore_ascii_case("fixed")
            || position.eq_ignore_ascii_case("sticky");
        if (display.eq_ignore_ascii_case("table") || display.eq_ignore_ascii_case("inline-table"))
            && (positioned || display.eq_ignore_ascii_case("inline-table"))
        {
            return true;
        }
        if has_hoisted_table(document, styles, child) {
            return true;
        }
    }
    false
}

/// Lays out one cell at its final place and height.
#[allow(clippy::too_many_arguments)]
pub(super) fn place_cell(
    document: &Document,
    styles: &ComputedStyles<'_>,
    cell: &Cell,
    x: f32,
    y: f32,
    outer_width: f32,
    row_height: f32,
    natural: f32,
    baseline_shift: Option<f32>,
    paint: Option<([f32; 4], CellEdges)>,
    containing: Containing,
    flow: &mut Flow<'_>,
) -> Option<(usize, [f32; 4], CellEdges, usize)> {
    let style = styles.get(cell.node);
    let edges = horizontal(style, outer_width, 0.0).horizontal_edges();
    let inner = (outer_width - edges).max(0.0);
    let box_start = flow.boxes.len();
    let run_start = flow.runs.len();
    layout_block_bounded(
        document,
        cell.node,
        styles,
        BlockPlace {
            border_top: y,
            parent: ContentRect {
                x,
                y,
                width: outer_width,
                height: Some(row_height),
            },
            containing,
        },
        BlockSize {
            width: Some(inner),
            height: Some(row_height),
        },
        flow,
    );
    let offset =
        baseline_shift.unwrap_or_else(|| align_offset(style, (row_height - natural).max(0.0)));
    if offset > 0.0 && flow.boxes.len() > box_start {
        shift(&mut flow.boxes[box_start + 1..], 0.0, offset);
        shift_runs(&mut flow.runs[run_start..], 0.0, offset);
    }
    if let Some((frame, edges)) = paint
        && let Some(cell_box) = flow.boxes.get_mut(box_start)
    {
        cell_box.x = frame[0];
        cell_box.y = frame[1];
        cell_box.width = frame[2];
        cell_box.height = frame[3];
        cell_box.border_width = 0.0;
        cell_box.border_color = None;
        cell_box.border_style = BorderStyle::None;
        cell_box.border_left = None;
        cell_box.border_right = None;
        cell_box.border_top = None;
        cell_box.border_bottom = None;
        let insert = if has_hoisted_table(document, styles, cell.node) {
            (box_start + 1).min(flow.boxes.len())
        } else {
            flow.boxes.len()
        };
        return Some((box_start, frame, edges, insert));
    }
    None
}

/// Pushes one table part box. In the collapsing model the resolved cell
/// borders paint the borders of the part, so its own border frame is dropped
/// and its area becomes the grid area the table pass gave it.
#[allow(clippy::too_many_arguments)]
pub(super) fn layout_column_part(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    x: f32,
    y: f32,
    width: f32,
    height: f32,
    collapsed: Option<&borders::Collapsed>,
    flow: &mut Flow<'_>,
) {
    let start = flow.boxes.len();
    layout_part(document, styles, node, x, y, width, height, flow);
    let _ = collapsed;
    // Rows, row groups, columns and column groups take no border of their own
    // in either border model; the cell borders paint the grid, and the table
    // pass gives each part its grid area.
    for part in &mut flow.boxes[start..] {
        part.x = x;
        part.y = y;
        part.width = width;
        part.height = height;
        part.border_width = 0.0;
        part.border_color = None;
        part.border_style = BorderStyle::None;
        part.border_left = None;
        part.border_right = None;
        part.border_top = None;
        part.border_bottom = None;
    }
}
