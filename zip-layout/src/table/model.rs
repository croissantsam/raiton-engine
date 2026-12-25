//! The rows, cells, columns and captions of one table.
//!
//! The table pass reads the box tree of a `display: table` box into a small
//! model: rows hold cells with their column index and span, row groups hold a
//! range of rows, columns hold their column index and span, and captions keep
//! their side. An element that is not a table part stops the walk.

use super::borders;
use crate::*;
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyle, ComputedStyles, PropertyId};

/// One cell of a row.
#[derive(Clone, Copy)]
pub(crate) struct Cell {
    /// Element of the cell.
    pub(crate) node: NodeId,
    /// First column of the cell.
    pub(crate) col: usize,
    /// Number of columns the cell spans.
    pub(crate) span: usize,
    /// Number of rows the cell spans.
    pub(crate) row_span: usize,
}

/// One row of the table.
pub(crate) struct Row {
    /// Element of an explicit row, when the row is not anonymous.
    pub(crate) node: Option<NodeId>,
    /// Cells of the row, in column order.
    pub(crate) cells: Vec<Cell>,
}

/// One column or column group, in column order.
pub(crate) struct ColumnPart {
    /// Element of the column or column group.
    pub(crate) node: NodeId,
    /// First column it covers.
    pub(crate) col: usize,
    /// Number of columns it covers.
    pub(crate) span: usize,
    /// True when `visibility: collapse` removes the column from layout.
    pub(crate) collapsed: bool,
    /// True for a column group, false for a single column.
    pub(crate) group: bool,
}

/// A caption of the table.
pub(crate) struct Caption {
    /// Element of the caption.
    pub(crate) node: NodeId,
    /// True when `caption-side` puts it below the rows.
    pub(crate) bottom: bool,
}

/// Row group: element and its first row and row count.
pub(crate) type RowGroup = (NodeId, usize, usize);

/// The parts of one table.
pub(crate) struct Model {
    /// Rows, in document order.
    pub(crate) rows: Vec<Row>,
    /// Row groups.
    pub(crate) groups: Vec<RowGroup>,
    /// Columns and column groups.
    pub(crate) columns: Vec<ColumnPart>,
    /// Captions.
    pub(crate) captions: Vec<Caption>,
    /// Number of columns.
    pub(crate) cols: usize,
}

/// Reports whether a style makes a table box.
pub(crate) fn is_table(style: Option<&ComputedStyle<'_>>) -> bool {
    display_is(style, &["table", "inline-table"])
}

/// Reports whether a style makes a table-internal box: a row, row group,
/// cell, column, column group or caption.
pub(crate) fn is_internal(style: Option<&ComputedStyle<'_>>) -> bool {
    is_row_group(style) || is_row(style) || is_cell(style) || is_caption(style) || is_column(style)
}

/// Reports whether a style makes a row group box.
fn is_row_group(style: Option<&ComputedStyle<'_>>) -> bool {
    display_is(
        style,
        &[
            "table-row-group",
            "table-header-group",
            "table-footer-group",
        ],
    )
}

/// Reports whether a style makes a row box.
fn is_row(style: Option<&ComputedStyle<'_>>) -> bool {
    display_is(style, &["table-row"])
}

/// Reports whether a style makes a cell box.
fn is_cell(style: Option<&ComputedStyle<'_>>) -> bool {
    display_is(style, &["table-cell"])
}

/// Reports whether a style makes a caption box.
fn is_caption(style: Option<&ComputedStyle<'_>>) -> bool {
    display_is(style, &["table-caption"])
}

/// Reports whether a style makes a column or column group box.
fn is_column(style: Option<&ComputedStyle<'_>>) -> bool {
    display_is(style, &["table-column", "table-column-group"])
}

/// Reports whether the display of a style is one of `names`.
fn display_is(style: Option<&ComputedStyle<'_>>, names: &[&str]) -> bool {
    style.is_some_and(|style| {
        let display = style.get(PropertyId::Display).trim();
        names.iter().any(|name| display.eq_ignore_ascii_case(name))
    })
}

/// Reads one HTML attribute of an element as an unsigned number.
fn attribute_number(document: &Document, node: NodeId, name: &str) -> Option<usize> {
    let element = document.node(node)?.as_element()?;
    element
        .attributes()
        .iter()
        .find(|attribute| attribute.name().eq_ignore_ascii_case(name))
        .and_then(|attribute| attribute.value().trim().parse().ok())
}

/// Reads the span of a cell or column: one by default, at least one.
fn span_attribute(document: &Document, node: NodeId, name: &str) -> usize {
    attribute_number(document, node, name)
        .unwrap_or(1)
        .clamp(1, 1000)
}

/// Reads the `rowspan` attribute of a cell. Zero means all remaining rows.
fn row_span_attribute(document: &Document, node: NodeId) -> usize {
    match attribute_number(document, node, "rowspan") {
        None => 1,
        Some(0) => 0,
        Some(value) => value.clamp(1, 1000),
    }
}

/// Collects the model of the table box `node`.
pub(crate) fn collect(document: &Document, styles: &ComputedStyles<'_>, node: NodeId) -> Model {
    let children: Vec<NodeId> = document
        .node(node)
        .map(|current| current.children().to_vec())
        .unwrap_or_default();
    let fixed = fixed_layout(styles.get(node));
    collect_children(document, styles, &children, fixed)
}

/// Collects the model of an anonymous table whose children are `children`.
pub(crate) fn collect_children(
    document: &Document,
    styles: &ComputedStyles<'_>,
    children: &[NodeId],
    fixed: bool,
) -> Model {
    let mut model = Model {
        rows: Vec::new(),
        groups: Vec::new(),
        columns: Vec::new(),
        captions: Vec::new(),
        cols: 0,
    };
    let mut next_column = 0usize;
    let mut pending: Vec<Cell> = Vec::new();
    for child in children.iter().copied() {
        if document
            .node(child)
            .and_then(|node| node.as_element())
            .is_none()
        {
            continue;
        }
        let style = styles.get(child);
        if is_hidden(style)
            || is_non_rendered(document, child)
            || scheme(style) == Scheme::Absolute
            || float::side(style).is_some()
        {
            continue;
        }
        if is_row_group(style) {
            flush_anonymous(&mut model.rows, &mut pending);
            if borders::is_visibility_collapse(style) {
                continue;
            }
            let first = model.rows.len();
            collect_row_group(document, styles, child, &mut model.rows);
            let count = model.rows.len() - first;
            if count > 0 {
                model.groups.push((child, first, count));
            }
        } else if is_row(style) {
            flush_anonymous(&mut model.rows, &mut pending);
            if !borders::is_visibility_collapse(style) {
                model.rows.push(collect_row(document, styles, child));
            }
        } else if is_caption(style) {
            flush_anonymous(&mut model.rows, &mut pending);
            let bottom = style.is_some_and(|style| {
                style
                    .get(PropertyId::CaptionSide)
                    .trim()
                    .to_ascii_lowercase()
                    .contains("bottom")
            });
            model.captions.push(Caption {
                node: child,
                bottom,
            });
        } else if is_column(style) {
            collect_columns(document, styles, child, &mut model, &mut next_column);
        } else {
            // Any other box of a table is wrapped in an anonymous cell and row.
            push_cell(&mut pending, document, child);
        }
    }
    flush_anonymous(&mut model.rows, &mut pending);
    order_row_groups(document, &mut model, styles);
    place_cells(&mut model.rows, &model.groups);
    // In fixed table layout an explicit column grid bounds the columns; a
    // colspan larger than the grid does not create new columns. Otherwise the
    // cells define the grid columns.
    let mut cell_cols = 0usize;
    for row in &model.rows {
        for cell in &row.cells {
            cell_cols = cell_cols.max(cell.col + cell.span);
        }
    }
    model.cols = if fixed && next_column > 0 {
        next_column
    } else {
        cell_cols
    };
    model
}

/// Moves header groups to the top of the table and footer groups to the
/// bottom, keeping the order of the rows that stay in the middle.
fn order_row_groups(document: &Document, model: &mut Model, styles: &ComputedStyles<'_>) {
    if model.groups.is_empty() {
        return;
    }
    let kind = |node: NodeId| -> u8 {
        let tag = document
            .node(node)
            .and_then(|node| node.as_element())
            .map(|element| element.qualified_name().to_ascii_lowercase())
            .unwrap_or_default();
        let display = styles.get(node).map_or("", |style| {
            let value = style.get(PropertyId::Display);
            if value.eq_ignore_ascii_case("table-header-group") || tag == "thead" {
                "head"
            } else if value.eq_ignore_ascii_case("table-footer-group") || tag == "tfoot" {
                "foot"
            } else {
                "body"
            }
        });
        match display {
            "head" => 0,
            "foot" => 2,
            _ => 1,
        }
    };
    enum Segment {
        Row(usize),
        Group(usize),
    }
    let mut segments = Vec::new();
    let mut group_of = vec![None; model.rows.len()];
    for (index, (_, first, count)) in model.groups.iter().enumerate() {
        for row in *first..first + count {
            if let Some(slot) = group_of.get_mut(row) {
                *slot = Some(index);
            }
        }
    }
    let mut row = 0usize;
    while row < model.rows.len() {
        if let Some(index) = group_of[row] {
            let (_, first, count) = model.groups[index];
            segments.push(Segment::Group(index));
            row = first + count;
        } else {
            segments.push(Segment::Row(row));
            row += 1;
        }
    }
    // Only the first header group goes to the top and only the first footer
    // group goes to the bottom. Other groups with the same display stay in
    // document order as body rows.
    let mut kinds: Vec<u8> = vec![1; model.groups.len()];
    let mut head_seen = false;
    let mut foot_seen = false;
    for (index, (node, _, _)) in model.groups.iter().enumerate() {
        match kind(*node) {
            0 if !head_seen => {
                head_seen = true;
                kinds[index] = 0;
            }
            2 if !foot_seen => {
                foot_seen = true;
                kinds[index] = 2;
            }
            _ => {}
        }
    }
    let order = |segment: &Segment| -> u8 {
        match segment {
            Segment::Row(_) => 1,
            Segment::Group(index) => kinds[*index],
        }
    };
    segments.sort_by_key(order);
    let old_rows = std::mem::take(&mut model.rows);
    let old_groups = std::mem::take(&mut model.groups);
    let mut slots: Vec<Option<Row>> = old_rows.into_iter().map(Some).collect();
    let mut new_groups = Vec::new();
    for segment in segments {
        match segment {
            Segment::Row(index) => {
                if let Some(Some(row)) = slots.get_mut(index).map(Option::take) {
                    model.rows.push(row);
                }
            }
            Segment::Group(index) => {
                let (node, first, count) = &old_groups[index];
                let start = model.rows.len();
                for row in *first..first + count {
                    if let Some(Some(found)) = slots.get_mut(row).map(Option::take) {
                        model.rows.push(found);
                    }
                }
                let added = model.rows.len() - start;
                if added > 0 {
                    new_groups.push((*node, start, added));
                }
            }
        }
    }
    model.groups = new_groups;
}

/// Assigns each cell its first column in the row grid, skipping columns
/// occupied by cells with a rowspan from an earlier row.
fn place_cells(rows: &mut [Row], groups: &[RowGroup]) {
    let count = rows.len();
    let mut group_end: Vec<usize> = vec![count; count];
    for (_, first, group_rows) in groups {
        let end = (*first + *group_rows).min(count);
        for slot in group_end.iter_mut().take(end).skip((*first).min(count)) {
            *slot = end;
        }
    }
    let mut occupied: Vec<Vec<bool>> = vec![Vec::new(); count];
    for row_index in 0..count {
        let mut col = 0usize;
        for cell_index in 0..rows[row_index].cells.len() {
            while occupied[row_index].get(col).copied().unwrap_or(false) {
                col += 1;
            }
            let cell = &mut rows[row_index].cells[cell_index];
            let remaining = group_end[row_index].saturating_sub(row_index).max(1);
            let request = if cell.row_span == 0 {
                remaining
            } else {
                cell.row_span
            };
            cell.row_span = request.clamp(1, remaining.max(1));
            cell.col = col;
            let need = col + cell.span;
            for row_flags in &mut occupied[row_index..row_index + cell.row_span] {
                if row_flags.len() < need {
                    row_flags.resize(need, false);
                }
                row_flags[col..need].fill(true);
            }
            col += cell.span;
        }
    }
}

/// Reports whether a style hides its box from layout.
fn is_hidden(style: Option<&ComputedStyle<'_>>) -> bool {
    display_is(style, &["none"])
}

/// Reports whether an element never generates a box, such as `script` or
/// `style`. The user agent sheet hides these elements; until it does, the table
/// model skips them so they do not become an anonymous cell.
fn is_non_rendered(document: &Document, node: NodeId) -> bool {
    let Some(element) = document.node(node).and_then(|node| node.as_element()) else {
        return false;
    };
    [
        "script", "style", "template", "head", "title", "meta", "link", "base", "param", "source",
        "track",
    ]
    .iter()
    .any(|name| element.qualified_name().eq_ignore_ascii_case(name))
}

/// Adds one cell to a row, with its column after the cells already there.
fn push_cell(cells: &mut Vec<Cell>, document: &Document, node: NodeId) {
    let col = cells.last().map_or(0, |cell| cell.col + cell.span);
    let span = span_attribute(document, node, "colspan");
    let row_span = row_span_attribute(document, node);
    cells.push(Cell {
        node,
        col,
        span,
        row_span,
    });
}

/// Closes the anonymous row of pending cells, when there is one.
fn flush_anonymous(rows: &mut Vec<Row>, pending: &mut Vec<Cell>) {
    if pending.is_empty() {
        return;
    }
    rows.push(Row {
        node: None,
        cells: std::mem::take(pending),
    });
}

/// Collects the rows of a row group, with anonymous rows around loose cells.
fn collect_row_group(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    rows: &mut Vec<Row>,
) {
    let mut pending: Vec<Cell> = Vec::new();
    let Some(current) = document.node(node) else {
        return;
    };
    for child in current.children().iter().copied() {
        if document
            .node(child)
            .and_then(|node| node.as_element())
            .is_none()
        {
            continue;
        }
        let style = styles.get(child);
        if is_hidden(style)
            || is_non_rendered(document, child)
            || scheme(style) == Scheme::Absolute
            || float::side(style).is_some()
        {
            continue;
        }
        if is_row(style) {
            flush_anonymous(rows, &mut pending);
            if !borders::is_visibility_collapse(style) {
                rows.push(collect_row(document, styles, child));
            }
        } else if is_row_group(style) {
            // A nested row group is not a table child: its anonymous rows
            // join the anonymous row this group builds around its loose cells.
            let mut inner = Vec::new();
            collect_row_group(document, styles, child, &mut inner);
            if inner.iter().all(|row| row.node.is_none()) {
                for row in inner {
                    for mut cell in row.cells {
                        cell.col = pending
                            .last()
                            .map_or(0, |previous| previous.col + previous.span);
                        pending.push(cell);
                    }
                }
            } else {
                flush_anonymous(rows, &mut pending);
                rows.extend(inner);
            }
        } else if !is_caption(style) && !is_column(style) {
            push_cell(&mut pending, document, child);
        }
    }
    // A row group with inline content and no rows wraps that content in one
    // anonymous row and cell. The row group itself supplies the cell style
    // and its inline children are laid out as block content.
    if rows.is_empty() && pending.is_empty() && has_inline_content(document, styles, node) {
        rows.push(Row {
            node: None,
            cells: vec![Cell {
                node,
                col: 0,
                span: 1,
                row_span: 1,
            }],
        });
        return;
    }
    flush_anonymous(rows, &mut pending);
}

/// Reports whether an element has direct text or inline children.
fn has_inline_content(document: &Document, styles: &ComputedStyles<'_>, node: NodeId) -> bool {
    let Some(current) = document.node(node) else {
        return false;
    };
    for child in current.children().iter().copied() {
        if let Some(text) = document.node(child).and_then(|node| node.data().as_text())
            && !text.trim().is_empty()
        {
            return true;
        }
        let style = styles.get(child);
        if style.is_some()
            && !is_row_group(style)
            && !is_row(style)
            && !is_caption(style)
            && !is_column(style)
            && !is_hidden(style)
        {
            return true;
        }
    }
    false
}

/// Collects one row and its cells.
fn collect_row(document: &Document, styles: &ComputedStyles<'_>, node: NodeId) -> Row {
    let mut cells = Vec::new();
    if let Some(current) = document.node(node) {
        for child in current.children().iter().copied() {
            if document
                .node(child)
                .and_then(|node| node.as_element())
                .is_none()
            {
                continue;
            }
            let style = styles.get(child);
            if is_hidden(style)
                || is_non_rendered(document, child)
                || scheme(style) == Scheme::Absolute
                || float::side(style).is_some()
                || is_caption(style)
                || is_column(style)
            {
                continue;
            }
            // A cell keeps its place, and any other box inside a row is
            // wrapped in an anonymous cell, including a nested row or group.
            push_cell(&mut cells, document, child);
        }
    }
    Row {
        node: Some(node),
        cells,
    }
}

/// Collects a column or column group and the columns it holds.
fn collect_columns(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    model: &mut Model,
    next_column: &mut usize,
) {
    let start = *next_column;
    let start_index = model.columns.len();
    let mut has_child = false;
    if let Some(current) = document.node(node) {
        for child in current.children().iter().copied() {
            if document
                .node(child)
                .and_then(|node| node.as_element())
                .is_none()
            {
                continue;
            }
            if !is_column(styles.get(child)) {
                continue;
            }
            let span = span_attribute(document, child, "span");
            let collapsed = borders::is_visibility_collapse(styles.get(child))
                || borders::is_visibility_collapse(styles.get(node));
            model.columns.push(ColumnPart {
                node: child,
                col: *next_column,
                span,
                collapsed,
                group: false,
            });
            *next_column += span;
            has_child = true;
        }
    }
    if has_child {
        // A column group with columns keeps its own box below them, so its
        // background and borders cover the columns it holds.
        model.columns.insert(
            start_index,
            ColumnPart {
                node,
                col: start,
                span: next_column.saturating_sub(start),
                collapsed: borders::is_visibility_collapse(styles.get(node)),
                group: true,
            },
        );
    } else {
        let span = span_attribute(document, node, "span");
        model.columns.push(ColumnPart {
            node,
            col: *next_column,
            span,
            collapsed: borders::is_visibility_collapse(styles.get(node)),
            group: display_is(styles.get(node), &["table-column-group"]),
        });
        *next_column += span;
    }
}

/// Returns the horizontal and vertical border spacing of a table box.
pub(crate) fn spacing(style: Option<&ComputedStyle<'_>>, base: f32) -> (f32, f32) {
    let Some(style) = style else {
        return (0.0, 0.0);
    };
    if style
        .get(PropertyId::BorderCollapse)
        .trim()
        .eq_ignore_ascii_case("collapse")
    {
        return (0.0, 0.0);
    }
    let font = font_size_px(style);
    let mut words = style.get(PropertyId::BorderSpacing).split_whitespace();
    // `border-spacing` takes lengths only: a percentage is invalid and leaves
    // the declaration out.
    let resolve = |word: &str| match Length::read(word, font) {
        Some(Length::Px(value)) => value.max(0.0),
        Some(Length::Calc { px, percent: 0.0 }) => px.max(0.0),
        _ => 0.0,
    };
    let _ = base;
    let horizontal = words.next().map_or(0.0, resolve);
    let vertical = words.next().map_or(horizontal, resolve);
    (horizontal, vertical)
}

/// Returns the minimum and maximum outer widths of one cell.
///
/// The outer width includes the padding and border of the cell. A declared
/// `width` gives both bounds; an automatic width takes the intrinsic widths
/// of the content of the cell.
pub(crate) fn cell_widths(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    base: f32,
    fonts: &crate::font::FontSet,
    border_extra: f32,
) -> (f32, f32) {
    let style = styles.get(node);
    let metrics = horizontal(style, base, 0.0);
    let edges = metrics.padding_left + metrics.padding_right + border_extra;
    if let Some(width) = length_px(style, PropertyId::Width, base) {
        let outer = if border_box(style) {
            width
        } else {
            width + edges
        };
        return (outer.max(0.0), outer.max(0.0));
    }
    let minimum = text::min_content_width(document, styles, node, base.max(0.0), fonts);
    let maximum = text::max_content_width(document, styles, node, base.max(0.0), fonts);
    let minimum = (minimum + edges).max(0.0);
    let maximum = (maximum + edges).max(minimum);
    (minimum, maximum)
}

/// Returns the full horizontal border width of one box.
pub(crate) fn full_border_lr(styles: &ComputedStyles<'_>, node: NodeId, base: f32) -> f32 {
    let metrics = horizontal(styles.get(node), base, 0.0);
    metrics.border_left + metrics.border_right
}

/// Returns the specified outer width of one cell, when it declares one.
pub(crate) fn specified_width(
    styles: &ComputedStyles<'_>,
    node: NodeId,
    base: f32,
    border_extra: f32,
) -> Option<f32> {
    let style = styles.get(node);
    let metrics = horizontal(style, base, 0.0);
    let edges = metrics.padding_left + metrics.padding_right + border_extra;
    let width = length_px(style, PropertyId::Width, base)?;
    Some(if border_box(style) {
        width
    } else {
        width + edges
    })
}

/// Reports whether the table uses the fixed layout algorithm.
pub(crate) fn fixed_layout(style: Option<&ComputedStyle<'_>>) -> bool {
    style.is_some_and(|style| {
        style
            .get(PropertyId::TableLayout)
            .trim()
            .eq_ignore_ascii_case("fixed")
    })
}

/// Reports whether the style declares a definite width.
pub(crate) fn definite_width(style: Option<&ComputedStyle<'_>>) -> bool {
    matches!(length(style, PropertyId::Width), Some(value) if !matches!(value, Length::Auto))
}

impl Model {
    /// Reports whether a column is collapsed by `visibility: collapse`.
    pub(crate) fn column_collapsed(&self, column: usize) -> bool {
        self.columns
            .iter()
            .any(|part| part.collapsed && column >= part.col && column < part.col + part.span)
    }
}
