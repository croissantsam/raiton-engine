//! Items of a grid container: collection, temporary layout and placement.

use super::area::axis_from;
use super::is_grid;
use super::placement::{self, Placed, Request};
use super::tracks::{mapped, span_size};
use crate::grid_style::{self, Align};
use crate::*;
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyle, ComputedStyles, PropertyId};

/// What one laid-out item needs to be moved to its cell.
pub(super) struct ItemBox {
    /// The placed item.
    pub(super) placed: Placed,
    /// First box of the item in `Flow::boxes`.
    pub(super) start: usize,
    /// End of the boxes of the item.
    pub(super) end: usize,
    /// First run of the item in `Flow::runs`.
    pub(super) run_start: usize,
    /// End of the runs of the item.
    pub(super) run_end: usize,
    /// First gap rule of the item in `Flow::rules`.
    pub(super) rule_start: usize,
    /// End of the gap rules of the item.
    pub(super) rule_end: usize,
    /// Content width the item was laid out with at its temporary origin.
    pub(super) layout_width: f32,
}

/// Collects the in-flow items of the grid in `order`.
#[allow(clippy::too_many_arguments)]
pub(super) fn collect_requests(
    document: &Document,
    parent: NodeId,
    styles: &ComputedStyles<'_>,
    style: Option<&ComputedStyle<'_>>,
    explicit_rows: usize,
    explicit_cols: usize,
    row_lines: &[Vec<String>],
    column_lines: &[Vec<String>],
) -> Vec<Request> {
    let Some(parent_node) = document.node(parent) else {
        return Vec::new();
    };
    let mut requests = Vec::new();
    for child in parent_node.children() {
        if !is_item(document, *child) {
            continue;
        }
        let child_style = styles.get(*child);
        if scheme(child_style) == Scheme::Absolute {
            continue;
        }
        let areas = grid_style::areas(style);
        let row = axis_from(
            child_style,
            PropertyId::GridRowStart,
            PropertyId::GridRowEnd,
            explicit_rows,
            &areas,
            row_lines,
            true,
        );
        let col = axis_from(
            child_style,
            PropertyId::GridColumnStart,
            PropertyId::GridColumnEnd,
            explicit_cols,
            &areas,
            column_lines,
            false,
        );
        requests.push(Request {
            node: *child,
            row,
            col,
            order: order_value(child_style),
        });
    }
    // `order` reorders the items for placement and for painting; a stable sort
    // keeps document order for equal values.
    requests.sort_by_key(|request| request.order);
    requests
}

/// Lays out every item at a temporary origin, with the width of its cell.
#[allow(clippy::too_many_arguments)]
pub(super) fn layout_items(
    document: &Document,
    styles: &ComputedStyles<'_>,
    flow: &mut Flow<'_>,
    grid: &placement::Grid,
    col_map: &[usize],
    row_map: &[usize],
    column_sizes: &[f32],
    provisional_rows: &[f32],
    column_gap: f32,
    row_gap: f32,
    vertical_writing: bool,
    row_lanes: bool,
    align_items: grid_style::Alignment,
    justify_items: grid_style::Alignment,
    content: ContentRect,
    containing: Containing,
) -> Vec<ItemBox> {
    // Lay out every item at a temporary origin, with the width of its cell.
    let mut boxes = Vec::with_capacity(grid.items.len());
    for placed in &grid.items {
        let cell_width = if vertical_writing {
            span_size(
                provisional_rows,
                mapped(row_map, placed.row),
                placed.row_span,
                row_gap,
            )
        } else {
            span_size(
                column_sizes,
                mapped(col_map, placed.col),
                placed.col_span,
                column_gap,
            )
        };
        let mut layout_width = cell_width;
        {
            let child_style = styles.get(placed.node);
            let width_auto = child_style.is_none_or(|child_style| {
                matches!(
                    length(Some(child_style), PropertyId::Width),
                    None | Some(Length::Auto)
                )
            });
            let auto_margin = child_style.is_some_and(|style| {
                matches!(
                    length(Some(style), PropertyId::MarginLeft),
                    Some(Length::Auto)
                ) || matches!(
                    length(Some(style), PropertyId::MarginRight),
                    Some(Length::Auto)
                )
            });
            let x_align = if vertical_writing {
                grid_style::align_self(child_style, align_items)
            } else {
                grid_style::justify_self(child_style, justify_items)
            };
            if (vertical_writing || row_lanes)
                && let Some(keyword) = crate::style::width_keyword(child_style)
            {
                let available = cell_width.max(0.0);
                let maximum =
                    text::max_content_width(document, styles, placed.node, available, flow.fonts);
                let minimum =
                    text::min_content_width(document, styles, placed.node, available, flow.fonts);
                layout_width = if keyword.eq_ignore_ascii_case("min-content") {
                    minimum
                } else if keyword.eq_ignore_ascii_case("fit-content") {
                    minimum.max(maximum.min(available))
                } else {
                    maximum
                };
            } else if width_auto
                && ((row_lanes
                    && !crate::grid::is_subgrid(child_style)
                    && !flex_style::writing_vertical(child_style))
                    || ((vertical_writing || !is_grid(child_style))
                        && (x_align.align != Align::Stretch || auto_margin)))
            {
                let available = cell_width.max(0.0);
                let preferred =
                    text::max_content_width(document, styles, placed.node, available, flow.fonts);
                let minimum =
                    text::min_content_width(document, styles, placed.node, available, flow.fonts);
                layout_width = minimum.max(available).min(preferred);
            }
        }
        let start = flow.boxes.len();
        let run_start = flow.runs.len();
        let rule_start = flow.rules.len();
        let parent_rect = ContentRect {
            x: content.x,
            y: content.y,
            width: layout_width,
            height: None,
        };
        layout_block_item(
            document,
            placed.node,
            styles,
            BlockPlace {
                border_top: content.y,
                parent: parent_rect,
                containing,
            },
            flow,
        );
        boxes.push(ItemBox {
            placed: *placed,
            start,
            end: flow.boxes.len(),
            run_start,
            run_end: flow.runs.len(),
            rule_start,
            rule_end: flow.rules.len(),
            layout_width,
        });
    }

    boxes
}

/// Reads `order` of one item; an unreadable value counts as zero.
fn order_value(style: Option<&ComputedStyle<'_>>) -> i32 {
    style
        .map(|style| style.get(PropertyId::Order))
        .and_then(|text| text.trim().parse::<i32>().ok())
        .unwrap_or(0)
}

/// Reports whether a child of a grid container is an item.
///
/// CSS blockifies every in-flow child of a grid container, so an element needs
/// no `display: block` here. Text is not turned into an anonymous item yet.
pub(super) fn is_item(document: &Document, node: NodeId) -> bool {
    const SILENT: [&str; 8] = [
        "script", "style", "template", "noscript", "title", "head", "link", "meta",
    ];
    let Some(element) = document
        .node(node)
        .and_then(|node| node.data().as_element())
    else {
        return false;
    };
    let name = element.qualified_name();
    !SILENT.iter().any(|tag| tag.eq_ignore_ascii_case(&name))
}
