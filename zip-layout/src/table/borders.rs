//! Border conflict resolution of the collapsing border model.
//!
//! The pass gives the resolved width of each grid edge next to a cell. The
//! layout uses the half width on each side of the edge to size columns and
//! rows and to place a cell's border box around its padding box.

use super::model::{Cell, Model};
use crate::*;
use zip_style::{ComputedStyle, ComputedStyles, PropertyId};

/// Resolved border widths and colors around one cell, in CSS pixels.
#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct CellEdges {
    /// Resolved left border width.
    pub(crate) left: f32,
    /// Resolved right border width.
    pub(crate) right: f32,
    /// Resolved top border width.
    pub(crate) top: f32,
    /// Resolved bottom border width.
    pub(crate) bottom: f32,
    /// Resolved left border color.
    pub(crate) left_color: Option<[u8; 4]>,
    /// Resolved right border color.
    pub(crate) right_color: Option<[u8; 4]>,
    /// Resolved top border color.
    pub(crate) top_color: Option<[u8; 4]>,
    /// Resolved bottom border color.
    pub(crate) bottom_color: Option<[u8; 4]>,
    /// Resolved left border style.
    pub(crate) left_style: Option<BorderStyle>,
    /// Resolved right border style.
    pub(crate) right_style: Option<BorderStyle>,
    /// Resolved top border style.
    pub(crate) top_style: Option<BorderStyle>,
    /// Resolved bottom border style.
    pub(crate) bottom_style: Option<BorderStyle>,
}

impl CellEdges {
    /// Half of the left border width.
    pub(crate) fn half_left(self) -> f32 {
        self.left / 2.0
    }
    /// Half of the right border width.
    pub(crate) fn half_right(self) -> f32 {
        self.right / 2.0
    }
    /// Half of the top border width.
    pub(crate) fn half_top(self) -> f32 {
        self.top / 2.0
    }
    /// Half of the bottom border width.
    pub(crate) fn half_bottom(self) -> f32 {
        self.bottom / 2.0
    }
}

/// Resolved borders of every cell and of the outer table edges.
#[derive(Clone, Debug, Default)]
pub(crate) struct Collapsed {
    /// Per row, per cell resolved widths.
    pub(crate) cells: Vec<Vec<CellEdges>>,
    /// Resolved outer border widths: left, right, top, bottom.
    pub(crate) outer: [f32; 4],
}

/// Reports whether a table style uses the collapsing border model.
pub(crate) fn is_collapsed(style: Option<&ComputedStyle<'_>>) -> bool {
    style.is_some_and(|style| {
        style
            .get(PropertyId::BorderCollapse)
            .trim()
            .eq_ignore_ascii_case("collapse")
    })
}

/// One border that takes part in a conflict.
#[derive(Clone, Copy)]
struct Candidate {
    width: f32,
    hidden: bool,
    rank: u8,
    origin: u8,
    color: Option<[u8; 4]>,
    kind: Option<BorderStyle>,
}

impl Candidate {
    /// Wins when it is hidden, wider, or earlier in the tie break order.
    fn wins_over(self, other: Self) -> bool {
        if self.hidden != other.hidden {
            return self.hidden;
        }
        if self.width != other.width {
            return self.width > other.width;
        }
        if self.rank != other.rank {
            return self.rank > other.rank;
        }
        self.origin > other.origin
    }
}

/// Returns the border candidate of one side of a box.
fn candidate(style: Option<&ComputedStyle<'_>>, side: usize, origin: u8) -> Candidate {
    let styles = [
        PropertyId::BorderTopStyle,
        PropertyId::BorderRightStyle,
        PropertyId::BorderBottomStyle,
        PropertyId::BorderLeftStyle,
    ];
    let Some(style) = style else {
        return Candidate {
            width: 0.0,
            hidden: false,
            rank: 0,
            origin,
            color: None,
            kind: None,
        };
    };
    let hidden = style
        .get(styles[side])
        .trim()
        .eq_ignore_ascii_case("hidden");
    let rank = style_rank(style.get(styles[side]));
    let border = border_sides(Some(style))[side];
    Candidate {
        width: border.width,
        hidden,
        rank,
        origin,
        color: border.color,
        kind: (border.width > 0.0 && !hidden).then(|| kind_of_rank(rank)),
    }
}

/// Returns the border style that matches a conflict priority.
fn kind_of_rank(rank: u8) -> BorderStyle {
    match rank {
        8 => BorderStyle::Double,
        6 => BorderStyle::Dashed,
        5 => BorderStyle::Dotted,
        4 => BorderStyle::Ridge,
        3 => BorderStyle::Outset,
        2 => BorderStyle::Groove,
        1 => BorderStyle::Inset,
        _ => BorderStyle::Solid,
    }
}

/// Returns the conflict priority of one `border-*-style` keyword.
fn style_rank(text: &str) -> u8 {
    let text = text.trim();
    if text.eq_ignore_ascii_case("double") {
        8
    } else if text.eq_ignore_ascii_case("solid") {
        7
    } else if text.eq_ignore_ascii_case("dashed") {
        6
    } else if text.eq_ignore_ascii_case("dotted") {
        5
    } else if text.eq_ignore_ascii_case("ridge") {
        4
    } else if text.eq_ignore_ascii_case("outset") {
        3
    } else if text.eq_ignore_ascii_case("groove") {
        2
    } else if text.eq_ignore_ascii_case("inset") {
        1
    } else {
        0
    }
}

/// Resolves the winning width, color and style of a list of candidates.
fn resolve(candidates: &[Candidate]) -> (f32, Option<[u8; 4]>, Option<BorderStyle>) {
    let mut best: Option<Candidate> = None;
    for candidate in candidates {
        if candidate.hidden {
            return (0.0, None, None);
        }
        best = match best {
            Some(current) if !candidate.wins_over(current) => Some(current),
            _ => Some(*candidate),
        };
    }
    best.map_or((0.0, None, None), |candidate| {
        if candidate.width > 0.0 {
            (candidate.width, candidate.color, candidate.kind)
        } else {
            (0.0, None, None)
        }
    })
}

const CELL: u8 = 6;
const ROW: u8 = 5;
const GROUP: u8 = 4;
const COLUMN: u8 = 3;
const TABLE: u8 = 1;

/// Returns the row group that holds row `row`, with its range.
fn group_of(model: &Model, row: usize) -> Option<(usize, usize, usize, zip_dom::NodeId)> {
    model
        .groups
        .iter()
        .find(|(_, first, count)| row >= *first && row < first + count)
        .map(|(node, first, count)| (*first, *first + *count - 1, *count, *node))
}

/// Finds the leaf column covering column `col` at its left or right side.
fn column_node(model: &Model, col: usize, at_left: bool) -> Option<zip_dom::NodeId> {
    let mut group = None;
    for part in &model.columns {
        let end = part.col + part.span - 1;
        let matches = if at_left { part.col == col } else { end == col };
        if !matches {
            continue;
        }
        if !part.group {
            return Some(part.node);
        }
        group = group.or(Some(part.node));
    }
    group
}

/// Resolves the collapsed border widths of a table model.
pub(crate) fn resolve_borders(
    styles: &ComputedStyles<'_>,
    model: &Model,
    table: Option<zip_dom::NodeId>,
) -> Collapsed {
    let table_style = table.and_then(|node| styles.get(node));
    let table_sides = border_sides(table_style);
    let side_of =
        |style: Option<&ComputedStyle<'_>>, side: usize, origin: u8| candidate(style, side, origin);
    let mut out = Collapsed {
        cells: Vec::with_capacity(model.rows.len()),
        outer: [0.0; 4],
    };
    let mut outer_left = Vec::new();
    let mut outer_right = Vec::new();
    let mut outer_top = Vec::new();
    let mut outer_bottom = Vec::new();
    for (row_index, row) in model.rows.iter().enumerate() {
        let mut edges_row = Vec::with_capacity(row.cells.len());
        for cell in &row.cells {
            let style = styles.get(cell.node);
            let end_row = (row_index + cell.row_span.saturating_sub(1))
                .min(model.rows.len().saturating_sub(1));
            let mut left = vec![side_of(style, 3, CELL)];
            let mut right = vec![side_of(style, 1, CELL)];
            let mut top = vec![side_of(style, 0, CELL)];
            let mut bottom = vec![side_of(style, 2, CELL)];
            // Neighbor cells in the same row. The leftmost cell wins a tie
            // on a vertical edge, so the left neighbor comes before this
            // cell's own left side and the right neighbor after its right.
            for other in &row.cells {
                if other.node == cell.node && other.col == cell.col {
                    continue;
                }
                if other.col + other.span == cell.col {
                    left.insert(0, side_of(styles.get(other.node), 1, CELL));
                }
                if other.col == cell.col + cell.span {
                    right.push(side_of(styles.get(other.node), 3, CELL));
                }
            }
            // Rows and row groups. The topmost border wins a tie.
            if let Some(node) = row.node {
                let row_style = styles.get(node);
                if cell.col == 0 {
                    left.push(side_of(row_style, 3, ROW));
                }
                if cell.col + cell.span == model.cols {
                    right.push(side_of(row_style, 1, ROW));
                }
                top.push(side_of(row_style, 0, ROW));
            }
            if let Some(end_node) = model.rows[end_row].node {
                bottom.push(side_of(styles.get(end_node), 2, ROW));
            }
            if row_index > 0 {
                let above = row_index - 1;
                if let Some(node) = model.rows[above].node {
                    top.push(side_of(styles.get(node), 2, ROW));
                }
                if let Some((_, last, _, node)) = group_of(model, above)
                    && last == above
                {
                    top.push(side_of(styles.get(node), 2, GROUP));
                }
            }
            if end_row + 1 < model.rows.len() {
                let below = end_row + 1;
                if let Some(node) = model.rows[below].node {
                    bottom.push(side_of(styles.get(node), 0, ROW));
                }
                if let Some((first, _, _, node)) = group_of(model, below)
                    && first == below
                {
                    bottom.push(side_of(styles.get(node), 0, GROUP));
                }
            }
            if let Some((first, _, _, node)) = group_of(model, row_index) {
                let group_style = styles.get(node);
                if cell.col == 0 {
                    left.push(side_of(group_style, 3, GROUP));
                }
                if cell.col + cell.span == model.cols {
                    right.push(side_of(group_style, 1, GROUP));
                }
                if row_index == first {
                    top.push(side_of(group_style, 0, GROUP));
                }
            }
            if let Some((_, last, _, node)) = group_of(model, end_row)
                && last == end_row
            {
                bottom.push(side_of(styles.get(node), 2, GROUP));
            }
            // Columns.
            if let Some(node) = column_node(model, cell.col, true) {
                left.push(side_of(styles.get(node), 3, COLUMN));
            }
            if let Some(node) = column_node(model, cell.col + cell.span - 1, false) {
                right.push(side_of(styles.get(node), 1, COLUMN));
            }
            // Neighbor cells in the rows above and below. The topmost cell
            // wins a tie, so an above neighbor comes before this cell's top.
            if row_index > 0 {
                for other in model.rows[row_index - 1].cells.iter().rev() {
                    let covers =
                        other.col < cell.col + cell.span && cell.col < other.col + other.span;
                    if covers {
                        top.insert(0, side_of(styles.get(other.node), 2, CELL));
                    }
                }
            }
            if end_row + 1 < model.rows.len() {
                for other in &model.rows[end_row + 1].cells {
                    let covers =
                        other.col < cell.col + cell.span && cell.col < other.col + other.span;
                    if covers {
                        bottom.push(side_of(styles.get(other.node), 0, CELL));
                    }
                }
            }
            // Table border on the outer edges.
            if cell.col == 0 {
                if table.is_some() {
                    left.push(side_of(table_style, 3, TABLE));
                }
                outer_left.extend_from_slice(&left);
            }
            if cell.col + cell.span == model.cols {
                if table.is_some() {
                    right.push(side_of(table_style, 1, TABLE));
                }
                outer_right.extend_from_slice(&right);
            }
            if row_index == 0 {
                if table.is_some() {
                    top.push(side_of(table_style, 0, TABLE));
                }
                outer_top.extend_from_slice(&top);
            }
            if end_row + 1 == model.rows.len() {
                if table.is_some() {
                    bottom.push(side_of(table_style, 2, TABLE));
                }
                outer_bottom.extend_from_slice(&bottom);
            }
            let (left, left_color, left_style) = resolve(&left);
            let (right, right_color, right_style) = resolve(&right);
            let (top, top_color, top_style) = resolve(&top);
            let (bottom, bottom_color, bottom_style) = resolve(&bottom);
            edges_row.push(CellEdges {
                left,
                right,
                top,
                bottom,
                left_color,
                right_color,
                top_color,
                bottom_color,
                left_style,
                right_style,
                top_style,
                bottom_style,
            });
        }
        out.cells.push(edges_row);
    }
    let outer_fallback = |side: usize| Candidate {
        width: table_sides[side].width,
        hidden: false,
        rank: 0,
        origin: TABLE,
        color: table_sides[side].color,
        kind: Some(border_kind(table_style)),
    };
    out.outer = [
        if outer_left.is_empty() {
            resolve(&[outer_fallback(3)]).0
        } else {
            resolve(&outer_left).0
        },
        if outer_right.is_empty() {
            resolve(&[outer_fallback(1)]).0
        } else {
            resolve(&outer_right).0
        },
        if outer_top.is_empty() {
            resolve(&[outer_fallback(0)]).0
        } else {
            resolve(&outer_top).0
        },
        if outer_bottom.is_empty() {
            resolve(&[outer_fallback(2)]).0
        } else {
            resolve(&outer_bottom).0
        },
    ];
    out
}

/// Returns the collapsed edges of one cell, when the table collapses borders.
pub(crate) fn cell_edges(collapsed: Option<&Collapsed>, row: usize, position: usize) -> CellEdges {
    collapsed
        .and_then(|collapsed| collapsed.cells.get(row))
        .and_then(|row| row.get(position))
        .copied()
        .unwrap_or_default()
}

/// Returns the maximum width of a cell's left and right borders for intrinsic
/// sizing: the half of each resolved border next to the cell.
pub(crate) fn cell_horizontal_half(
    collapsed: Option<&Collapsed>,
    row: usize,
    position: usize,
) -> f32 {
    let edges = cell_edges(collapsed, row, position);
    edges.half_left() + edges.half_right()
}

/// Reports whether a style hides its box with `visibility: hidden` or
/// `visibility: collapse`.
pub(crate) fn hidden_or_collapsed(style: Option<&ComputedStyle<'_>>) -> bool {
    style.is_some_and(|style| {
        let value = style.get(PropertyId::Visibility).trim();
        value.eq_ignore_ascii_case("hidden") || value.eq_ignore_ascii_case("collapse")
    })
}

/// Reports whether a style collapses its box with `visibility: collapse`.
pub(crate) fn is_visibility_collapse(style: Option<&ComputedStyle<'_>>) -> bool {
    style.is_some_and(|style| {
        style
            .get(PropertyId::Visibility)
            .trim()
            .eq_ignore_ascii_case("collapse")
    })
}

/// Reports whether a cell hides its background and borders with
/// `empty-cells: hide`.
pub(crate) fn hides_empty_cell(
    document: &zip_dom::Document,
    styles: &ComputedStyles<'_>,
    node: zip_dom::NodeId,
) -> bool {
    let style = styles.get(node);
    let hide = style.is_some_and(|style| {
        style
            .get(PropertyId::EmptyCells)
            .trim()
            .eq_ignore_ascii_case("hide")
    });
    if !hide {
        return false;
    }
    is_empty(document, node)
}

/// Reports whether a cell has no visible content.
pub(crate) fn is_empty(document: &zip_dom::Document, node: zip_dom::NodeId) -> bool {
    let Some(current) = document.node(node) else {
        return true;
    };
    for child in current.children().iter().copied() {
        if document
            .node(child)
            .and_then(|node| node.data().as_element())
            .is_some()
        {
            return false;
        }
        if let Some(text) = document.node(child).and_then(|node| node.data().as_text()) {
            if !text.trim().is_empty() {
                return false;
            }
        }
    }
    true
}

/// Returns the own border widths of a cell used for placement.
pub(crate) fn own_borders(style: Option<&ComputedStyle<'_>>) -> [f32; 4] {
    let sides = border_sides(style);
    [
        sides[0].width,
        sides[1].width,
        sides[2].width,
        sides[3].width,
    ]
}

/// Returns whether a cell is an empty cell that hides its box.
pub(crate) fn cell_empty_hidden(
    document: &zip_dom::Document,
    styles: &ComputedStyles<'_>,
    cell: &Cell,
) -> bool {
    hides_empty_cell(document, styles, cell.node)
}
