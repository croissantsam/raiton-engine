//! Row measurement of a table: heights, baselines and positions.

use super::super::borders;
use super::super::model::Model;
use super::cells::{cell_geometry, is_baseline, measure_cell};
use crate::*;
use zip_dom::Document;
use zip_style::ComputedStyles;

/// The measured rows of a table, in row order.
pub(super) struct RowMetrics {
    /// Top of each row.
    pub(super) ys: Vec<f32>,
    /// Height of each row.
    pub(super) heights: Vec<f32>,
    /// Row baseline of each row, when a cell aligns on it.
    pub(super) baselines: Vec<Option<f32>>,
    /// Natural height of each cell of each row.
    pub(super) naturals: Vec<Vec<f32>>,
    /// Baseline of each cell of each row.
    pub(super) cell_baselines: Vec<Vec<Option<f32>>>,
}

/// Measures every row of a table at its column widths.
#[allow(clippy::too_many_arguments)]
pub(super) fn measure_rows(
    document: &Document,
    styles: &ComputedStyles<'_>,
    model: &Model,
    widths: &[f32],
    xs: &[f32],
    rows_top: f32,
    space_h: f32,
    space_v: f32,
    collapsed: Option<&borders::Collapsed>,
    content: ContentRect,
    containing: Containing,
    flow: &mut Flow<'_>,
) -> RowMetrics {
    let rows_count = model.rows.len();
    let mut row_ys = Vec::with_capacity(rows_count);
    let mut row_heights = Vec::with_capacity(rows_count);
    let mut row_baselines: Vec<Option<f32>> = Vec::with_capacity(rows_count);
    let mut naturals: Vec<Vec<f32>> = Vec::with_capacity(rows_count);
    let mut cell_baselines: Vec<Vec<Option<f32>>> = Vec::with_capacity(rows_count);
    let mut row_span_bands: Vec<(usize, usize, f32)> = Vec::new();
    let mut cursor_y = rows_top;
    for (row_index, row) in model.rows.iter().enumerate() {
        let mut height = 0.0f32;
        let mut natural = Vec::with_capacity(row.cells.len());
        let mut baselines = Vec::with_capacity(row.cells.len());
        for (position, cell) in row.cells.iter().enumerate() {
            if model.column_collapsed(cell.col) {
                natural.push(0.0);
                baselines.push(None);
                continue;
            }
            let geometry = cell_geometry(
                styles, cell, row_index, position, widths, xs, cursor_y, space_h, collapsed,
            );
            let (measured, baseline) = measure_cell(
                document,
                styles,
                cell,
                geometry.x,
                geometry.y,
                geometry.width,
                containing,
                flow,
            );
            let band = match &geometry.edges {
                Some(edges) => {
                    let own = borders::own_borders(styles.get(cell.node));
                    (measured - own[0] - own[2] + edges.half_top() + edges.half_bottom()).max(0.0)
                }
                None => measured,
            };
            height = height.max(band);
            if cell.row_span > 1 {
                row_span_bands.push((row_index, cell.row_span, band));
            }
            natural.push(band);
            baselines.push(baseline);
        }
        // Cells with `vertical-align: baseline` share the highest first
        // baseline in the row.
        let row_baseline = row
            .cells
            .iter()
            .zip(&baselines)
            .filter(|(cell, _)| is_baseline(styles.get(cell.node)))
            .filter_map(|(_, baseline)| *baseline)
            .fold(None, |best: Option<f32>, value| {
                Some(best.map_or(value, |current| current.max(value)))
            });
        if let Some(baseline) = row_baseline {
            for (index, value) in baselines.iter().enumerate() {
                if !is_baseline(styles.get(row.cells[index].node)) {
                    continue;
                }
                if let Some(cell_baseline) = *value {
                    height = height.max(baseline + natural[index] - cell_baseline);
                }
            }
        }
        if let Some(node) = row.node {
            let row_style = styles.get(node);
            if let Some(declared) = used_height_in(row_style, content.height, Some(flow.viewport)) {
                height = height.max(declared + vertical_edges(row_style, content.width));
            }
        }
        row_ys.push(cursor_y);
        row_heights.push(height);
        row_baselines.push(row_baseline);
        naturals.push(natural);
        cell_baselines.push(baselines);
        cursor_y += height + space_v;
    }
    // A cell that spans rows needs room for its content across those
    // rows. When the spanned rows are too short, the last row grows.
    for (row_index, span_rows, band) in row_span_bands {
        let end = (row_index + span_rows).min(rows_count);
        if end <= row_index + 1 {
            continue;
        }
        let covered: f32 = row_heights[row_index..end].iter().sum::<f32>()
            + space_v * (end - row_index - 1) as f32;
        if band > covered {
            row_heights[end - 1] += band - covered;
        }
    }
    // A table height is a minimum: rows share the height the rows do not
    // already use.
    if let Some(total) = content.height
        && collapsed.is_none()
        && rows_count > 0
    {
        let target = (total - space_v * (rows_count as f32 + 1.0)).max(0.0);
        let current: f32 = row_heights.iter().sum();
        if target > current {
            let each = (target - current) / rows_count as f32;
            for height in &mut row_heights {
                *height += each;
            }
        }
    }
    // Row positions follow the final row heights.
    row_ys.clear();
    let mut row_top = rows_top;
    for height in &row_heights {
        row_ys.push(row_top);
        row_top += height + space_v;
    }
    RowMetrics {
        ys: row_ys,
        heights: row_heights,
        baselines: row_baselines,
        naturals,
        cell_baselines,
    }
}
