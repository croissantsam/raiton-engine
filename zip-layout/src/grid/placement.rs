//! Placement of grid items into cells.
//!
//! Each item asks for a start line and an end line on both axes, or for a
//! span. Definite items are placed first, then items with one definite axis,
//! then the fully automatic items in flow order. The grid grows implicit rows
//! and columns as the flow or a definite item asks.

use super::grid_style::{Flow, Line};
use std::collections::HashSet;
use zip_dom::NodeId;

/// One axis of a request, once its lines are resolved.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Axis {
    /// A definite start track and a span in tracks.
    Definite {
        /// Start track, zero based.
        start: usize,
        /// Number of tracks the item spans.
        span: usize,
    },
    /// An automatic start and a span in tracks.
    Auto {
        /// Number of tracks the item spans.
        span: usize,
    },
}

/// One item and its requested placement.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Request {
    /// The element.
    pub(crate) node: NodeId,
    /// Requested rows.
    pub(crate) row: Axis,
    /// Requested columns.
    pub(crate) col: Axis,
    /// The `order` of the item, which sorts the requests.
    pub(crate) order: i32,
}

/// One placed item, with its track range.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Placed {
    /// The element.
    pub(crate) node: NodeId,
    /// Start row track, zero based.
    pub(crate) row: usize,
    /// Number of rows the item spans.
    pub(crate) row_span: usize,
    /// Start column track, zero based.
    pub(crate) col: usize,
    /// Number of columns the item spans.
    pub(crate) col_span: usize,
}

/// The result of placing every item.
pub(crate) struct Grid {
    /// Items in document order.
    pub(crate) items: Vec<Placed>,
    /// Number of rows, explicit and implicit.
    pub(crate) rows: usize,
    /// Number of columns, explicit and implicit.
    pub(crate) cols: usize,
}

/// Resolves the start and end lines of one axis into a placement.
pub(crate) fn resolve(start: Line, end: Line, explicit: usize) -> Axis {
    let start_line = line_number(start, explicit);
    let end_line = line_number(end, explicit);
    match (start, end, start_line, end_line) {
        (_, _, Some(s), Some(e)) => {
            let start = (s - 1).max(0) as usize;
            let end = (e - 1).max(0) as usize;
            Axis::Definite {
                start,
                span: if end > start { end - start } else { 1 },
            }
        }
        (_, _, Some(s), None) => Axis::Definite {
            start: (s - 1).max(0) as usize,
            span: match end {
                Line::Span(span) => span.max(1) as usize,
                _ => 1,
            },
        },
        (Line::Span(span), _, None, Some(e)) => {
            let end = (e - 1).max(0) as usize;
            let start = end.saturating_sub(span as usize);
            Axis::Definite {
                start,
                span: if end > start { end - start } else { 1 },
            }
        }
        (Line::Auto, _, None, Some(e)) => {
            let end = (e - 1).max(0) as usize;
            let start = end.saturating_sub(1);
            Axis::Definite {
                start,
                span: if end > start { end - start } else { 1 },
            }
        }
        (Line::Span(span), _, None, None) => Axis::Auto {
            span: span.max(1) as usize,
        },
        _ => Axis::Auto { span: 1 },
    }
}

/// Returns the line number a placement line names, against the explicit grid.
fn line_number(line: Line, explicit: usize) -> Option<i32> {
    match line {
        Line::Number(number) if number > 0 => Some(number),
        // `-1` is the last line of the explicit grid.
        Line::Number(number) if number < 0 => Some(explicit as i32 + 2 + number),
        _ => None,
    }
}

/// Places every request, in document order, and expands the implicit grid.
pub(crate) fn place(
    requests: &[Request],
    explicit_cols: usize,
    explicit_rows: usize,
    flow: Flow,
) -> Grid {
    let mut results: Vec<Option<Placed>> = vec![None; requests.len()];
    let mut occupied: HashSet<(usize, usize)> = HashSet::new();
    let mut used_cols = explicit_cols;
    let mut used_rows = explicit_rows;

    // Definite on both axes.
    for (index, request) in requests.iter().enumerate() {
        if let (
            Axis::Definite {
                start: row,
                span: row_span,
            },
            Axis::Definite {
                start: col,
                span: col_span,
            },
        ) = (request.row, request.col)
        {
            occupy(&mut occupied, row, col, row_span, col_span);
            results[index] = Some(Placed {
                node: request.node,
                row,
                row_span,
                col,
                col_span,
            });
            used_rows = used_rows.max(row + row_span);
            used_cols = used_cols.max(col + col_span);
        }
    }
    // Definite row, automatic column.
    for (index, request) in requests.iter().enumerate() {
        if results[index].is_some() {
            continue;
        }
        if let Axis::Definite {
            start: row,
            span: row_span,
        } = request.row
            && let Axis::Auto { span: col_span } = request.col
        {
            let mut col = 0;
            while !fits(&occupied, row, col, row_span, col_span) {
                col += 1;
            }
            occupy(&mut occupied, row, col, row_span, col_span);
            results[index] = Some(Placed {
                node: request.node,
                row,
                row_span,
                col,
                col_span,
            });
            used_rows = used_rows.max(row + row_span);
            used_cols = used_cols.max(col + col_span);
        }
    }
    // Definite column, automatic row and fully automatic items share one
    // order-modified document pass: a definite-column item uses the cursor
    // position, so an earlier auto item keeps its cell.
    let bound_cols = if flow.column {
        None
    } else {
        Some(used_cols.max(1))
    };
    let bound_rows = if flow.column {
        Some(used_rows.max(1))
    } else {
        None
    };
    let mut cursor = (0usize, 0usize);
    for (index, request) in requests.iter().enumerate() {
        if results[index].is_some() {
            continue;
        }
        match (request.row, request.col) {
            (
                Axis::Auto { span: row_span },
                Axis::Definite {
                    start: col,
                    span: col_span,
                },
            ) => {
                let mut start = if flow.dense { (0, 0) } else { cursor };
                if flow.column {
                    if col < start.1 {
                        start.1 = col;
                    }
                } else if col < start.1 {
                    start = (start.0 + 1, col);
                } else {
                    start.1 = col;
                }
                let row_limit = bound_rows.unwrap_or(usize::MAX);
                let mut row = start.0;
                while row < row_limit && !fits(&occupied, row, col, row_span, col_span) {
                    row += 1;
                }
                occupy(&mut occupied, row, col, row_span, col_span);
                results[index] = Some(Placed {
                    node: request.node,
                    row,
                    row_span,
                    col,
                    col_span,
                });
                used_rows = used_rows.max(row + row_span);
                used_cols = used_cols.max(col + col_span);
                cursor = if flow.column {
                    (row + row_span, col)
                } else {
                    (row, col + col_span)
                };
            }
            (Axis::Auto { span: row_span }, Axis::Auto { span: col_span }) => {
                let start = if flow.dense { (0, 0) } else { cursor };
                let placed = if flow.column {
                    scan_column(&occupied, start, row_span, col_span, bound_rows)
                } else {
                    scan_row(&occupied, start, row_span, col_span, bound_cols)
                };
                let Some((row, col)) = placed else {
                    continue;
                };
                occupy(&mut occupied, row, col, row_span, col_span);
                results[index] = Some(Placed {
                    node: request.node,
                    row,
                    row_span,
                    col,
                    col_span,
                });
                used_rows = used_rows.max(row + row_span);
                used_cols = used_cols.max(col + col_span);
                cursor = if flow.column {
                    (row + row_span, col)
                } else {
                    (row, col + col_span)
                };
            }
            _ => {}
        }
    }
    let items: Vec<Placed> = results.into_iter().flatten().collect();
    Grid {
        items,
        rows: used_rows.max(explicit_rows),
        cols: used_cols.max(explicit_cols),
    }
}

/// Scans row-major from `start` for the first free place of one span.
fn scan_row(
    occupied: &HashSet<(usize, usize)>,
    start: (usize, usize),
    row_span: usize,
    col_span: usize,
    bound_cols: Option<usize>,
) -> Option<(usize, usize)> {
    let limit = bound_cols.unwrap_or(usize::MAX);
    if col_span > limit {
        // A span wider than the implicit column count grows it instead.
        let row = start.0;
        let mut col = 0;
        while !fits(occupied, row, col, row_span, col_span) {
            col += 1;
            if col > 1024 {
                return None;
            }
        }
        return Some((row, col));
    }
    for row in start.0..start.0 + 1024 {
        let first = if row == start.0 { start.1 } else { 0 };
        if first + col_span > limit {
            continue;
        }
        for col in first..=limit - col_span {
            if fits(occupied, row, col, row_span, col_span) {
                return Some((row, col));
            }
        }
    }
    None
}

/// Scans column-major from `start` for the first free place of one span.
fn scan_column(
    occupied: &HashSet<(usize, usize)>,
    start: (usize, usize),
    row_span: usize,
    col_span: usize,
    bound_rows: Option<usize>,
) -> Option<(usize, usize)> {
    let limit = bound_rows.unwrap_or(usize::MAX);
    if row_span > limit {
        let col = start.1;
        let mut row = 0;
        while !fits(occupied, row, col, row_span, col_span) {
            row += 1;
            if row > 1024 {
                return None;
            }
        }
        return Some((row, col));
    }
    for col in start.1..start.1 + 1024 {
        let first = if col == start.1 { start.0 } else { 0 };
        if first + row_span > limit {
            continue;
        }
        for row in first..=limit - row_span {
            if fits(occupied, row, col, row_span, col_span) {
                return Some((row, col));
            }
        }
    }
    None
}

/// Reports whether every cell of a span is free.
fn fits(
    occupied: &HashSet<(usize, usize)>,
    row: usize,
    col: usize,
    row_span: usize,
    col_span: usize,
) -> bool {
    for r in row..row + row_span {
        for c in col..col + col_span {
            if occupied.contains(&(r, c)) {
                return false;
            }
        }
    }
    true
}

/// Marks every cell of a span as occupied.
fn occupy(
    occupied: &mut HashSet<(usize, usize)>,
    row: usize,
    col: usize,
    row_span: usize,
    col_span: usize,
) {
    for r in row..row + row_span {
        for c in col..col + col_span {
            occupied.insert((r, c));
        }
    }
}
