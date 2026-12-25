//! A table box: its columns, rows, cells and captions.
//!
//! The block flow routes a `display: table` or `display: inline-table` box
//! here. The table pass reads the rows, cells, columns and captions into the
//! model of `model.rs`, sizes the columns, measures the height each row needs,
//! then lays out the parts in paint order: column groups and columns, row
//! groups and rows, cells, and captions.
//!
//! The slice covers the separate border model with `border-spacing`, the
//! automatic and fixed table layout algorithms, `colspan`, a definite table
//! width, a shrink-to-fit table width, and `vertical-align` of a cell by
//! shifting its content. Collapsed borders, `rowspan`, vertical alignment on
//! the baseline and anonymous table boxes stay out.

mod borders;
mod layout;
mod model;

use crate::*;
use model::{Cell, Model};
pub(crate) use model::{is_internal, is_table};
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyle, ComputedStyles, PropertyId};

/// Returns the shrink-to-fit content width of an automatic-width table box.
///
/// The width sums the maximum outer width of every column and the border
/// spacing between and around the columns. A cell that spans several columns
/// shares its width across them. The table border and padding stay out: the
/// block sizing pass subtracts them when it needs the border box.
pub(crate) fn intrinsic_width(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    available: f32,
    fonts: &crate::font::FontSet,
) -> f32 {
    let model = model::collect(document, styles, node);
    let collapsed = borders::is_collapsed(styles.get(node))
        .then(|| borders::resolve_borders(styles, &model, Some(node)));
    let (space_h, _) = model::spacing(styles.get(node), available);
    let mut widest = 0.0f32;
    for caption in &model.captions {
        let style = styles.get(caption.node);
        let edges = horizontal(style, available, 0.0).horizontal_edges();
        let text_width = text::max_content_width(document, styles, caption.node, available, fonts);
        let content_width =
            length_px(style, PropertyId::Width, available).map_or(text_width, |width| {
                if border_box(style) {
                    (width - edges).max(0.0)
                } else {
                    width
                }
            });
        let margins = margin_px(style, PropertyId::MarginLeft, available)
            + margin_px(style, PropertyId::MarginRight, available);
        widest = widest.max(content_width + edges + margins);
    }
    if model.cols > 0 {
        let mut widths = vec![0.0f32; model.cols];
        if model::fixed_layout(styles.get(node)) {
            for part in &model.columns {
                if part.col >= model.cols {
                    continue;
                }
                let span = part.span.min(model.cols - part.col).max(1);
                let border_extra = match &collapsed {
                    Some(_) => model::full_border_lr(styles, part.node, available) / 2.0,
                    None => model::full_border_lr(styles, part.node, available),
                };
                if let Some(width) =
                    model::specified_width(styles, part.node, available, border_extra)
                {
                    let portion = width / span as f32;
                    for width in &mut widths[part.col..part.col + span] {
                        *width = width.max(portion);
                    }
                }
            }
        }
        for (row_index, row) in model.rows.iter().enumerate() {
            for (position, cell) in row.cells.iter().enumerate() {
                if model.column_collapsed(cell.col) {
                    continue;
                }
                let border_extra = match &collapsed {
                    Some(collapsed) => {
                        borders::cell_horizontal_half(Some(collapsed), row_index, position)
                    }
                    None => model::full_border_lr(styles, cell.node, available),
                };
                let (_, maximum) =
                    model::cell_widths(document, styles, cell.node, available, fonts, border_extra);
                share(&mut widths, cell, maximum, space_h);
            }
        }
        let sum: f32 = widths
            .iter()
            .enumerate()
            .filter(|(column, _)| !model.column_collapsed(*column))
            .map(|(_, width)| *width)
            .sum();
        let grid = sum + space_h * (model.cols as f32 + 1.0);
        widest = widest.max(match &collapsed {
            Some(collapsed) => {
                let edges = horizontal(styles.get(node), available, 0.0).horizontal_edges();
                (grid + collapsed.outer[0] / 2.0 + collapsed.outer[1] / 2.0 - edges).max(0.0)
            }
            None => grid,
        });
    }
    // Inline content directly in the table box is wrapped in an anonymous
    // cell and row, so it also gives the table a width. When the table has
    // rows, the cells give the width; the intrinsic measure of the table box
    // would also count the borders and padding of the cells a second time.
    if model.rows.is_empty() {
        widest = widest.max(text::max_content_width_contents(
            document, styles, node, available, fonts,
        ));
    }
    widest
}

/// Raises the width of each column a cell covers to its share of `width`.
///
/// A cell that spans several columns also covers the border spacing between
/// them, so that spacing comes out of the width before it is shared.
fn share(widths: &mut [f32], cell: &Cell, width: f32, space_h: f32) {
    if widths.is_empty() {
        return;
    }
    let col = cell.col.min(widths.len() - 1);
    let span = cell.span.min(widths.len() - col).max(1);
    let target = (width - space_h * (span as f32 - 1.0)).max(0.0);
    let columns = &mut widths[col..col + span];
    let current: f32 = columns.iter().sum();
    if target <= current {
        return;
    }
    // A spanning cell only needs the columns it covers to add up to its
    // width. Columns that already have width take the extra in proportion
    // to it; empty columns share the extra equally.
    let deficit = target - current;
    if current > 0.0 {
        for column in columns {
            *column += deficit * (*column / current);
        }
    } else {
        let each = deficit / span as f32;
        for column in columns {
            *column += each;
        }
    }
}

/// Like `share`, for a cell with a specified width: its missing width goes to
/// columns that have no width yet, so a fixed column beside it keeps its size.
fn share_specified(widths: &mut [f32], cell: &Cell, width: f32, space_h: f32) {
    if widths.is_empty() {
        return;
    }
    let col = cell.col.min(widths.len() - 1);
    let span = cell.span.min(widths.len() - col).max(1);
    let target = (width - space_h * (span as f32 - 1.0)).max(0.0);
    let columns = &mut widths[col..col + span];
    let current: f32 = columns.iter().sum();
    if target <= current {
        return;
    }
    let deficit = target - current;
    let free = columns.iter().filter(|width| **width <= 0.0).count();
    if free > 0 {
        let each = deficit / free as f32;
        for column in columns.iter_mut().filter(|width| **width <= 0.0) {
            *column = each;
        }
    } else {
        let each = deficit / span as f32;
        for column in columns {
            *column += each;
        }
    }
}

/// Returns the max-content width of the anonymous tables that the direct
/// table-internal children of `node` form, in `available`.
///
/// A box that shrinks to fit and holds a run of table-internal children sees
/// that run as one anonymous table box, so its intrinsic width is the width of
/// the widest such table.
pub(crate) fn anonymous_intrinsic_width(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    available: f32,
    fonts: &crate::font::FontSet,
) -> f32 {
    let children = crate::flow::inline_blocks::children(document, styles, node);
    let mut widest = 0.0f32;
    let mut start = 0usize;
    while start < children.len() {
        let child = children[start];
        let style = styles.get(child);
        if is_internal(style) && float::side(style).is_none() && scheme(style) != Scheme::Absolute {
            let mut end = start + 1;
            while end < children.len() {
                let next_style = styles.get(children[end]);
                if !is_internal(next_style)
                    || float::side(next_style).is_some()
                    || scheme(next_style) == Scheme::Absolute
                {
                    break;
                }
                end += 1;
            }
            widest = widest.max(intrinsic_width_children(
                document,
                styles,
                &children[start..end],
                available,
                fonts,
            ));
            start = end;
        } else {
            start += 1;
        }
    }
    widest
}

/// Returns the max-content width of an anonymous table over `children`.
pub(crate) fn intrinsic_width_children(
    document: &Document,
    styles: &ComputedStyles<'_>,
    children: &[NodeId],
    available: f32,
    fonts: &crate::font::FontSet,
) -> f32 {
    let model = model::collect_children(document, styles, children, false);
    // An anonymous table box inherits `border-collapse` and `border-spacing`
    // from its parent, which its children carry through inheritance.
    let inherited = children.first().and_then(|node| styles.get(*node));
    let collapsed =
        borders::is_collapsed(inherited).then(|| borders::resolve_borders(styles, &model, None));
    let (space_h, _) = model::spacing(inherited, available);
    let mut widest = 0.0f32;
    for caption in &model.captions {
        let style = styles.get(caption.node);
        let edges = horizontal(style, available, 0.0).horizontal_edges();
        let text_width = text::max_content_width(document, styles, caption.node, available, fonts);
        let content_width =
            length_px(style, PropertyId::Width, available).map_or(text_width, |width| {
                if border_box(style) {
                    (width - edges).max(0.0)
                } else {
                    width
                }
            });
        let margins = margin_px(style, PropertyId::MarginLeft, available)
            + margin_px(style, PropertyId::MarginRight, available);
        widest = widest.max(content_width + edges + margins);
    }
    if model.cols > 0 {
        let mut widths = vec![0.0f32; model.cols];
        for (row_index, row) in model.rows.iter().enumerate() {
            for (position, cell) in row.cells.iter().enumerate() {
                if model.column_collapsed(cell.col) {
                    continue;
                }
                let border_extra = match &collapsed {
                    Some(collapsed) => {
                        borders::cell_horizontal_half(Some(collapsed), row_index, position)
                    }
                    None => model::full_border_lr(styles, cell.node, available),
                };
                let (_, maximum) =
                    model::cell_widths(document, styles, cell.node, available, fonts, border_extra);
                share(&mut widths, cell, maximum, space_h);
            }
        }
        let sum: f32 = widths
            .iter()
            .enumerate()
            .filter(|(column, _)| !model.column_collapsed(*column))
            .map(|(_, width)| *width)
            .sum();
        let grid = sum + space_h * (model.cols as f32 + 1.0);
        widest = widest.max(match &collapsed {
            Some(collapsed) => {
                (grid + collapsed.outer[0] / 2.0 + collapsed.outer[1] / 2.0).max(0.0)
            }
            None => grid,
        });
    }
    widest
}

/// Returns the minimum content width of one cell that has only whitespace text
/// and atomic inline children. A line can break between two atomic inlines, so
/// the widest child sets the minimum, not their sum.
fn cell_min_content_width(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    available: f32,
    fonts: &crate::font::FontSet,
) -> f32 {
    let content = text::min_content_width(document, styles, node, available.max(0.0), fonts);
    let Some(current) = document.node(node) else {
        return content;
    };
    let mut widest = 0.0f32;
    let mut atomic = 0usize;
    for child in current.children().iter().copied() {
        if document
            .node(child)
            .and_then(|node| node.data().as_element())
            .is_none()
        {
            continue;
        }
        let style = styles.get(child);
        let display = style.map_or("", |computed| computed.get(PropertyId::Display));
        let inline_block = display.eq_ignore_ascii_case("inline-block")
            || display.eq_ignore_ascii_case("inline-table");
        if !inline_block {
            return content;
        }
        atomic += 1;
        let metrics = horizontal(style, available, 0.0);
        let border_extra = metrics.border_left + metrics.border_right;
        let margins = metrics.margin_left + margin_px(style, PropertyId::MarginRight, available);
        let (child_width, _) =
            model::cell_widths(document, styles, child, available, fonts, border_extra);
        widest = widest.max(child_width + margins);
    }
    if atomic == 0 {
        return content;
    }
    // Non-whitespace text beside the atomic children can make the minimum
    // larger, so keep the larger value only when it is smaller than the sum.
    if widest < content {
        let text_only = current.children().iter().any(|child| {
            document
                .node(*child)
                .and_then(|node| node.data().as_text())
                .is_some_and(|text| !text.trim().is_empty())
        });
        if text_only {
            return content;
        }
    }
    widest.max(0.0)
}

/// Returns the minimum content width of one table box in `available` CSS
/// pixels: the sum of the columns' minimum content widths and the border
/// spacing between them. A specified width below this value must grow to it.
pub(crate) fn min_intrinsic_width(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    available: f32,
    fonts: &crate::font::FontSet,
) -> f32 {
    let model = model::collect(document, styles, node);
    let (space_h, _) = model::spacing(styles.get(node), available);
    if model.cols == 0 {
        return 0.0;
    }
    let mut widths = vec![0.0f32; model.cols];
    for row in &model.rows {
        for cell in &row.cells {
            if model.column_collapsed(cell.col) {
                continue;
            }
            let border_extra = model::full_border_lr(styles, cell.node, available);
            let cell_style = styles.get(cell.node);
            let percent_width = cell_style
                .is_some_and(|computed| computed.get(PropertyId::Width).trim().ends_with('%'));
            // A percentage cell width takes part in the used width of the
            // table but not in its minimum content width; the content of the
            // cell sets the minimum instead.
            let minimum = if percent_width {
                let metrics = horizontal(cell_style, available, 0.0);
                let edges = metrics.padding_left + metrics.padding_right + border_extra;
                (cell_min_content_width(document, styles, cell.node, available, fonts) + edges)
                    .max(0.0)
            } else {
                model::cell_widths(document, styles, cell.node, available, fonts, border_extra).0
            };
            share(&mut widths, cell, minimum, 0.0);
        }
    }
    let sum: f32 = widths
        .iter()
        .enumerate()
        .filter(|(column, _)| !model.column_collapsed(*column))
        .map(|(_, width)| *width)
        .sum();
    (sum + space_h * (model.cols as f32 + 1.0)).max(0.0)
}

/// Lays out the rows and captions of one table box and returns the used
/// content height of the table.
pub(crate) fn layout_table(
    document: &Document,
    parent: NodeId,
    styles: &ComputedStyles<'_>,
    content: ContentRect,
    containing: Containing,
    flow: &mut Flow<'_>,
) -> f32 {
    let model = model::collect(document, styles, parent);
    let children: Vec<NodeId> = document
        .node(parent)
        .map(|current| current.children().to_vec())
        .unwrap_or_default();
    layout::run(
        document,
        styles,
        Some(parent),
        &children,
        &model,
        content,
        containing,
        flow,
    )
}

/// Lays out an anonymous table over `children` and returns its used height.
pub(crate) fn layout_anonymous_table(
    document: &Document,
    styles: &ComputedStyles<'_>,
    children: &[NodeId],
    content: ContentRect,
    containing: Containing,
    flow: &mut Flow<'_>,
) -> f32 {
    let model = model::collect_children(document, styles, children, false);
    layout::run(
        document, styles, None, children, &model, content, containing, flow,
    )
}

/// Returns the column widths of a table of `cols` columns in `available`.
#[allow(clippy::too_many_arguments)]
pub(super) fn column_widths(
    document: &Document,
    styles: &ComputedStyles<'_>,
    model: &Model,
    available: f32,
    space_h: f32,
    table_style: Option<&ComputedStyle<'_>>,
    fonts: &crate::font::FontSet,
    collapsed: Option<&borders::Collapsed>,
) -> Vec<f32> {
    let cols = model.cols;
    let usable = (available - space_h * (cols as f32 + 1.0)).max(0.0);
    if model::fixed_layout(table_style) && model::definite_width(table_style) {
        // The fixed layout algorithm takes the declared width as the border
        // box of the table, so its borders and padding come out of `usable`.
        let edges = if collapsed.is_some() {
            0.0
        } else {
            horizontal(table_style, available, 0.0).horizontal_edges()
        };
        return fixed_widths(styles, model, (usable - edges).max(0.0), collapsed);
    }
    let mut minimum = vec![0.0f32; cols];
    let mut maximum = vec![0.0f32; cols];
    if table_style.is_some_and(|style| model::fixed_layout(Some(style))) {
        for part in &model.columns {
            if part.col >= cols {
                continue;
            }
            let span = part.span.min(cols - part.col).max(1);
            let border_extra = match collapsed {
                Some(_) => model::full_border_lr(styles, part.node, available) / 2.0,
                None => model::full_border_lr(styles, part.node, available),
            };
            if let Some(width) = model::specified_width(styles, part.node, available, border_extra)
            {
                let portion = width / span as f32;
                for index in part.col..part.col + span {
                    minimum[index] = minimum[index].max(portion);
                    maximum[index] = maximum[index].max(portion);
                }
            }
        }
    }
    // Single-column cells set their column widths first. A cell that spans
    // columns then gives its extra width to the columns beside it that have
    // no width yet.
    for spanned in [false, true] {
        for (row_index, row) in model.rows.iter().enumerate() {
            for (position, cell) in row.cells.iter().enumerate() {
                if model.column_collapsed(cell.col) || (cell.span > 1) != spanned {
                    continue;
                }
                let border_extra = match collapsed {
                    Some(collapsed) => {
                        borders::cell_horizontal_half(Some(collapsed), row_index, position)
                    }
                    None => model::full_border_lr(styles, cell.node, available),
                };
                let (low, high) =
                    model::cell_widths(document, styles, cell.node, available, fonts, border_extra);
                if model::specified_width(styles, cell.node, available, border_extra).is_some() {
                    share_specified(&mut minimum, cell, low, space_h);
                    share_specified(&mut maximum, cell, high, space_h);
                } else {
                    share(&mut minimum, cell, low, space_h);
                    share(&mut maximum, cell, high, space_h);
                }
            }
        }
    }
    let total_minimum: f32 = minimum.iter().sum();
    let total_maximum: f32 = maximum.iter().sum();
    let mut widths = vec![0.0f32; cols];
    if total_maximum <= usable {
        let extra = usable - total_maximum;
        for (index, width) in widths.iter_mut().enumerate() {
            let portion = if total_maximum > 0.0 {
                maximum[index] / total_maximum
            } else {
                1.0 / cols as f32
            };
            *width = maximum[index] + extra * portion;
        }
    } else if total_minimum >= usable {
        widths.copy_from_slice(&minimum);
    } else {
        let flex: f32 = (0..cols).map(|index| maximum[index] - minimum[index]).sum();
        let extra = usable - total_minimum;
        for (index, width) in widths.iter_mut().enumerate() {
            let difference = maximum[index] - minimum[index];
            let portion = if flex > 0.0 {
                difference / flex
            } else {
                1.0 / cols as f32
            };
            *width = minimum[index] + extra * portion;
        }
    }
    for (column, width) in widths.iter_mut().enumerate() {
        if model.column_collapsed(column) {
            *width = 0.0;
        }
    }
    widths
}

/// Returns the column widths of the fixed table layout algorithm.
///
/// Only the cells of the first row give widths. A column without a declared
/// width shares what the declared columns leave.
fn fixed_widths(
    styles: &ComputedStyles<'_>,
    model: &Model,
    usable: f32,
    collapsed: Option<&borders::Collapsed>,
) -> Vec<f32> {
    let cols = model.cols;
    let mut widths = vec![0.0f32; cols];
    let mut automatic = vec![true; cols];
    // A column or column group with a width gives its columns a fixed share.
    for part in &model.columns {
        if part.col >= cols {
            continue;
        }
        let span = part.span.min(cols - part.col).max(1);
        let extra = match collapsed {
            Some(_) => model::full_border_lr(styles, part.node, usable) / 2.0,
            None => model::full_border_lr(styles, part.node, usable),
        };
        if let Some(width) = model::specified_width(styles, part.node, usable, extra) {
            let portion = width / span as f32;
            for index in part.col..part.col + span {
                widths[index] = portion;
                automatic[index] = false;
            }
        }
    }
    // A cell of the first row with a width overrides the column width.
    if let Some(row) = model.rows.first() {
        for (position, cell) in row.cells.iter().enumerate() {
            let col = cell.col.min(cols.saturating_sub(1));
            let span = cell.span.min(cols - col).max(1);
            let extra = match collapsed {
                Some(collapsed) => borders::cell_horizontal_half(Some(collapsed), 0, position),
                None => model::full_border_lr(styles, cell.node, usable),
            };
            if let Some(width) = model::specified_width(styles, cell.node, usable, extra) {
                let portion = width / span as f32;
                for index in col..col + span {
                    widths[index] = portion;
                    automatic[index] = false;
                }
            }
        }
    }
    let taken: f32 = widths.iter().sum();
    let free = (usable - taken).max(0.0);
    let count = automatic.iter().filter(|auto| **auto).count();
    let share = if count > 0 { free / count as f32 } else { 0.0 };
    for (index, width) in widths.iter_mut().enumerate() {
        if automatic[index] {
            *width = share;
        }
    }
    widths
}

/// Returns the outer width of one cell that covers its columns.
pub(super) fn cell_outer(widths: &[f32], cell: &Cell, space_h: f32) -> f32 {
    let cols = widths.len();
    if cols == 0 {
        return 0.0;
    }
    let col = cell.col.min(cols - 1);
    let span = cell.span.min(cols - col).max(1);
    let sum: f32 = widths[col..col + span].iter().sum();
    sum + space_h * (span as f32 - 1.0)
}

/// Returns how far a cell moves its content down in its row: zero for top,
/// one half for middle and the whole free height for bottom.
pub(super) fn align_offset(style: Option<&ComputedStyle<'_>>, free: f32) -> f32 {
    let Some(style) = style else {
        return 0.0;
    };
    let value = style.get(PropertyId::VerticalAlign).trim();
    if value.eq_ignore_ascii_case("middle") {
        free / 2.0
    } else if value.eq_ignore_ascii_case("bottom") {
        free
    } else {
        0.0
    }
}
