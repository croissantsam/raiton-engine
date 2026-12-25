//! Placing the parts of a table box.
//!
//! The pass sizes the columns, measures the height every cell needs at its
//! column width, then emits the parts in paint order. A measurement lays the
//! cell out in the flow and takes the boxes and runs back, so a cell appears
//! in the page once, at its final size and place.

use super::borders::{self};
use super::column_widths;
use super::model::{self, Model};
use crate::*;
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyles, PropertyId};

mod cells;
mod flow;
mod rows;

use cells::{caption_box, cell_geometry, is_baseline, layout_column_part, place_cell};
use flow::{out_of_flow, out_of_flow_children};
use rows::measure_rows;

/// Lays out one table box and returns its used content height.
#[allow(clippy::too_many_arguments)]
pub(super) fn run(
    document: &Document,
    styles: &ComputedStyles<'_>,
    table_node: Option<NodeId>,
    children: &[NodeId],
    model: &Model,
    content: ContentRect,
    containing: Containing,
    flow: &mut Flow<'_>,
) -> f32 {
    let table_style = table_node.and_then(|node| styles.get(node));
    // An anonymous table box has no node of its own: it takes the inherited
    // `border-collapse` and `border-spacing` of its parent through its children.
    let inherited = table_style.or_else(|| children.first().and_then(|node| styles.get(*node)));
    let collapsed = borders::is_collapsed(inherited)
        .then(|| borders::resolve_borders(styles, model, table_node));
    let (space_h, space_v) = model::spacing(inherited, content.width);
    let metrics = horizontal(table_style, content.width, 0.0);
    let grid_x0 = match &collapsed {
        Some(collapsed) => {
            content.x - metrics.padding_left - metrics.border_left + collapsed.outer[0] / 2.0
        }
        None => content.x,
    };
    let grid_y0 = match &collapsed {
        Some(collapsed) => {
            content.y - metrics.padding_top - metrics.border_top + collapsed.outer[2] / 2.0
        }
        None => content.y,
    };
    let mut y = content.y;
    for caption in &model.captions {
        if !caption.bottom {
            y += caption_box(document, styles, caption.node, content, containing, y, flow);
        }
    }
    // A floated or positioned child of a table box is out of the table model:
    // CSS 9.7 blockifies it, so it lays out as a block box of its own.
    let mut floats = float::Floats::new();
    out_of_flow_children(
        document,
        table_node,
        styles,
        children,
        y,
        content,
        containing,
        &mut floats,
        flow,
    );
    for (node, _, _) in &model.groups {
        out_of_flow(
            document,
            styles,
            *node,
            y,
            content,
            containing,
            &mut floats,
            flow,
        );
    }
    for row in &model.rows {
        if let Some(node) = row.node {
            out_of_flow(
                document,
                styles,
                node,
                y,
                content,
                containing,
                &mut floats,
                flow,
            );
        }
    }
    let cols = model.cols;
    let rows_count = model.rows.len();
    let mut final_height;
    if cols != 0 && rows_count != 0 {
        let available = match &collapsed {
            Some(collapsed) => {
                content.width
                    + metrics.border_left
                    + metrics.border_right
                    + metrics.padding_left
                    + metrics.padding_right
                    - collapsed.outer[0] / 2.0
                    - collapsed.outer[1] / 2.0
            }
            None => content.width,
        };
        let widths = column_widths(
            document,
            styles,
            model,
            available,
            space_h,
            table_style,
            flow.fonts,
            collapsed.as_ref(),
        );
        let mut xs = Vec::with_capacity(cols);
        let mut cursor = grid_x0 + space_h;
        for width in &widths {
            xs.push(cursor);
            cursor += width + space_h;
        }
        let rows_top = match &collapsed {
            Some(_) => grid_y0 + (y - content.y),
            None => y + space_v,
        };
        let rows = measure_rows(
            document,
            styles,
            model,
            &widths,
            &xs,
            rows_top,
            space_h,
            space_v,
            collapsed.as_ref(),
            content,
            containing,
            flow,
        );
        let row_ys = rows.ys;
        let row_heights = rows.heights;
        let row_baselines = rows.baselines;
        let naturals = rows.naturals;
        let cell_baselines = rows.cell_baselines;
        let sum: f32 = row_heights.iter().sum();
        // Columns paint below rows and cells.
        let grid_height = row_ys[rows_count - 1] + row_heights[rows_count - 1] - rows_top;
        for part in &model.columns {
            if part.col >= cols {
                continue;
            }
            let style = styles.get(part.node);
            if borders::hidden_or_collapsed(style) {
                continue;
            }
            let col = part.col;
            let span = part.span.min(cols - col).max(1);
            let last = col + span - 1;
            let left = xs[col];
            let right = xs[last] + widths[last];
            layout_column_part(
                document,
                styles,
                part.node,
                left,
                rows_top,
                right - left,
                grid_height,
                collapsed.as_ref(),
                flow,
            );
        }
        for (node, first, count) in &model.groups {
            if *count == 0 || *first + *count > rows_count {
                continue;
            }
            if borders::hidden_or_collapsed(styles.get(*node)) {
                continue;
            }
            let top = row_ys[*first];
            let last = *first + *count - 1;
            let height = row_ys[last] + row_heights[last] - top;
            let left = xs[0];
            let right = xs[cols - 1] + widths[cols - 1];
            layout_column_part(
                document,
                styles,
                *node,
                left,
                top,
                right - left,
                height,
                collapsed.as_ref(),
                flow,
            );
        }
        let table_hoists_borders = table_style.is_some_and(|style| {
            let display = style.get(PropertyId::Display);
            let position = style.get(PropertyId::Position);
            display.trim().eq_ignore_ascii_case("inline-table")
                || matches!(
                    position.trim().to_ascii_lowercase().as_str(),
                    "relative" | "absolute" | "fixed" | "sticky"
                )
        });
        for (index, row) in model.rows.iter().enumerate() {
            let row_y = row_ys[index];
            let row_hidden = row
                .node
                .is_some_and(|node| borders::hidden_or_collapsed(styles.get(node)));
            if let Some(node) = row.node
                && !row_hidden
            {
                let left = xs[0];
                let right = xs[cols - 1] + widths[cols - 1];
                layout_column_part(
                    document,
                    styles,
                    node,
                    left,
                    row_y,
                    right - left,
                    row_heights[index],
                    collapsed.as_ref(),
                    flow,
                );
            }
            if row_hidden {
                continue;
            }
            for (position, cell) in row.cells.iter().enumerate() {
                let style = styles.get(cell.node);
                if borders::hidden_or_collapsed(style)
                    || model.column_collapsed(cell.col)
                    || (collapsed.is_none() && borders::cell_empty_hidden(document, styles, cell))
                {
                    continue;
                }
                let geometry = cell_geometry(
                    styles,
                    cell,
                    index,
                    position,
                    &widths,
                    &xs,
                    row_y,
                    space_h,
                    collapsed.as_ref(),
                );
                if geometry.width <= 0.0 && collapsed.is_none() {
                    continue;
                }
                let span_end = (index + cell.row_span.max(1)).min(rows_count);
                let span_bottom = row_ys[span_end - 1] + row_heights[span_end - 1];
                let cell_height = (span_bottom - row_y).max(0.0);
                let (box_height, natural) = match &geometry.edges {
                    Some(edges) => {
                        let own = borders::own_borders(style);
                        let pad_top = row_y + edges.half_top();
                        let pad_bottom = span_bottom - edges.half_bottom();
                        (
                            (pad_bottom - pad_top) + own[0] + own[2],
                            naturals[index][position],
                        )
                    }
                    None => (cell_height, naturals[index][position]),
                };
                let baseline_shift = match (cell_baselines[index][position], row_baselines[index]) {
                    (Some(cell_baseline), Some(row_baseline)) if is_baseline(style) => {
                        Some(row_baseline - cell_baseline)
                    }
                    _ => None,
                };
                let paint = geometry.edges.map(|edges| {
                    let frame = [
                        geometry.grid_left - edges.half_left(),
                        row_y - edges.half_top(),
                        geometry.grid_right - geometry.grid_left
                            + edges.half_left()
                            + edges.half_right(),
                        cell_height + edges.half_top() + edges.half_bottom(),
                    ];
                    (frame, edges)
                });
                if let Some((source, frame, edges, insert)) = place_cell(
                    document,
                    styles,
                    cell,
                    geometry.x,
                    geometry.y,
                    geometry.width,
                    box_height,
                    natural,
                    baseline_shift,
                    paint,
                    containing,
                    flow,
                ) {
                    let mut border_box = flow.boxes[source];
                    border_box.x = frame[0];
                    border_box.y = frame[1];
                    border_box.width = frame[2];
                    border_box.height = frame[3];
                    border_box.background = None;
                    border_box.background_clip_text = false;
                    border_box.gradient = None;
                    border_box.gradient2 = None;
                    border_box.layer = None;
                    border_box.layer2 = None;
                    border_box.background_image = None;
                    border_box.background_image2 = None;
                    border_box.content_image = None;
                    border_box.shadow = None;
                    border_box.outline = None;
                    border_box.clip_path = None;
                    border_box.mask_gradient = None;
                    border_box.filter = [FilterOp::None; 4];
                    border_box.backdrop_filter = [FilterOp::None; 4];
                    border_box.blend_mode = BlendMode::Normal;
                    border_box.opacity = 1.0;
                    border_box.transform = None;
                    border_box.border_radius = 0.0;
                    border_box.border_radii = [[0.0; 2]; 4];
                    border_box.corner_shape = CornerShape::Round;
                    border_box.z_index = i32::from(table_hoists_borders);
                    border_box.border_width = 0.0;
                    border_box.border_color = None;
                    border_box.border_style = BorderStyle::None;
                    border_box.border_left = None;
                    border_box.border_right = None;
                    border_box.border_top = None;
                    border_box.border_bottom = None;
                    let uniform = edges.left == edges.top
                        && edges.left == edges.right
                        && edges.left == edges.bottom
                        && edges.left_color == edges.top_color
                        && edges.left_color == edges.right_color
                        && edges.left_color == edges.bottom_color
                        && edges.left_style == edges.top_style
                        && edges.left_style == edges.right_style
                        && edges.left_style == edges.bottom_style
                        && matches!(edges.left_style, Some(BorderStyle::Double));
                    if uniform
                        && let (Some(color), Some(kind)) = (edges.left_color, edges.left_style)
                    {
                        border_box.border_width = edges.left;
                        border_box.border_color = Some(color);
                        border_box.border_style = kind;
                    } else {
                        let slot = |width: f32, color: Option<[u8; 4]>| {
                            (width > 0.0)
                                .then_some(color)
                                .flatten()
                                .map(|color| (width, color))
                        };
                        border_box.border_left = slot(edges.left, edges.left_color);
                        border_box.border_right = slot(edges.right, edges.right_color);
                        border_box.border_top = slot(edges.top, edges.top_color);
                        border_box.border_bottom = slot(edges.bottom, edges.bottom_color);
                    }
                    let at = insert.min(flow.boxes.len());
                    flow.boxes.insert(at, border_box);
                }
            }
        }
        final_height = match &collapsed {
            Some(collapsed) => {
                y = rows_top + sum + space_v * rows_count as f32;
                let edges_v = metrics.padding_top
                    + metrics.padding_bottom
                    + metrics.border_top
                    + metrics.border_bottom;
                (y - grid_y0) + collapsed.outer[2] / 2.0 + collapsed.outer[3] / 2.0 - edges_v
            }
            None => {
                y = rows_top + sum + space_v * rows_count as f32;
                y - content.y
            }
        };
    } else {
        final_height = y - content.y;
    }
    for caption in &model.captions {
        if caption.bottom {
            let style = styles.get(caption.node);
            if borders::hidden_or_collapsed(style) {
                continue;
            }
            let gap = caption_box(document, styles, caption.node, content, containing, y, flow);
            y += gap;
            final_height += gap;
        }
    }
    final_height.max(0.0)
}
