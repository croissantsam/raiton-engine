//! Absolutely positioned children of a grid container.

use super::area::{AreaAxis, area_axis};
use super::static_pos::{
    AxisAlignment, Directions, StaticRange, abspos_axis, aligned_axis_position,
};
use crate::grid_style;
use crate::*;
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyle, ComputedStyles, PropertyId};

/// Lays out the absolutely positioned children of a grid container.
#[allow(clippy::too_many_arguments)]
pub(super) fn place_absolute_children(
    document: &Document,
    parent: NodeId,
    styles: &ComputedStyles<'_>,
    style: Option<&ComputedStyle<'_>>,
    content: ContentRect,
    containing: Containing,
    flow: &mut Flow<'_>,
    column_sizes: &[f32],
    row_sizes: &[f32],
    column_positions: &[f32],
    row_positions: &[f32],
    column_lines: &[Vec<String>],
    row_lines: &[Vec<String>],
    explicit_cols: usize,
    explicit_rows: usize,
    vertical_writing: bool,
    block_right: bool,
    rtl: bool,
    align_items: grid_style::Alignment,
    justify_items: grid_style::Alignment,
    total_columns: f32,
    total_height: f32,
) {
    let Some(parent_node) = document.node(parent) else {
        return;
    };
    let viewport = Some(flow.viewport);
    // The static position of an absolutely positioned child is the position
    // it would take as the sole item of the grid area its placement names,
    // or of the content box when the grid container is not its containing
    // block. Its self alignment places the box in that rectangle. When the
    // grid container is the containing block, that same grid area is also the
    // containing block of the child: an `auto` line takes the padding edge,
    // as the augmented grid of CSS Grid §9.1 says.
    let content_height = content.height.unwrap_or(if vertical_writing {
        total_columns
    } else {
        total_height
    });
    let padding_left = content.x - containing.x;
    let padding_right = containing.x + containing.width - (content.x + content.width);
    let padding_top = content.y - containing.y;
    let padding_bottom = horizontal_in(style, content.width, 0.0, viewport).padding_bottom;
    let grid_is_containing = matches!(scheme(style), Scheme::Relative | Scheme::Absolute);
    let areas = grid_style::areas(style);
    for child in parent_node.children() {
        if scheme(styles.get(*child)) != Scheme::Absolute {
            continue;
        }
        let child_style = styles.get(*child);
        let fixed = child_style.is_some_and(|style| {
            style
                .get(PropertyId::Position)
                .trim()
                .eq_ignore_ascii_case("fixed")
        });
        let mut rect = ContentRect {
            x: content.x,
            y: content.y,
            width: content.width,
            height: Some(content_height),
        };
        let mut child_containing = containing;
        if grid_is_containing && !fixed {
            let col_start = child_style
                .map_or("auto", |style| style.get(PropertyId::GridColumnStart))
                .trim();
            let col_end = child_style
                .map_or("auto", |style| style.get(PropertyId::GridColumnEnd))
                .trim();
            let row_start = child_style
                .map_or("auto", |style| style.get(PropertyId::GridRowStart))
                .trim();
            let row_end = child_style
                .map_or("auto", |style| style.get(PropertyId::GridRowEnd))
                .trim();
            let (x0, x1) = if vertical_writing {
                let (pad_start, pad_end) = if block_right {
                    (padding_right, padding_left)
                } else {
                    (padding_left, padding_right)
                };
                area_axis(AreaAxis {
                    start_text: row_start,
                    end_text: row_end,
                    areas: &areas,
                    line_names: row_lines,
                    row_axis: true,
                    positions: row_positions,
                    sizes: row_sizes,
                    origin: content.x,
                    extent: content.width,
                    pad_start,
                    pad_end,
                    reverse: block_right,
                    explicit: explicit_rows,
                })
            } else {
                let (pad_start, pad_end) = if rtl {
                    (padding_right, padding_left)
                } else {
                    (padding_left, padding_right)
                };
                area_axis(AreaAxis {
                    start_text: col_start,
                    end_text: col_end,
                    areas: &areas,
                    line_names: column_lines,
                    row_axis: false,
                    positions: column_positions,
                    sizes: column_sizes,
                    origin: content.x,
                    extent: content.width,
                    pad_start,
                    pad_end,
                    reverse: rtl,
                    explicit: explicit_cols,
                })
            };
            let (y0, y1) = if vertical_writing {
                let (pad_start, pad_end) = if rtl {
                    (padding_bottom, padding_top)
                } else {
                    (padding_top, padding_bottom)
                };
                area_axis(AreaAxis {
                    start_text: col_start,
                    end_text: col_end,
                    areas: &areas,
                    line_names: column_lines,
                    row_axis: false,
                    positions: column_positions,
                    sizes: column_sizes,
                    origin: content.y,
                    extent: content_height,
                    pad_start,
                    pad_end,
                    reverse: rtl,
                    explicit: explicit_cols,
                })
            } else {
                area_axis(AreaAxis {
                    start_text: row_start,
                    end_text: row_end,
                    areas: &areas,
                    line_names: row_lines,
                    row_axis: true,
                    positions: row_positions,
                    sizes: row_sizes,
                    origin: content.y,
                    extent: content_height,
                    pad_start: padding_top,
                    pad_end: padding_bottom,
                    reverse: false,
                    explicit: explicit_rows,
                })
            };
            rect = ContentRect {
                x: x0,
                y: y0,
                width: (x1 - x0).max(0.0),
                height: Some((y1 - y0).max(0.0)),
            };
            child_containing = Containing {
                x: rect.x,
                y: rect.y,
                width: rect.width,
                height: rect.height,
                owner: containing.owner,
            };
        }
        let start = flow.boxes.len();
        let run_start = flow.runs.len();
        layout_absolute(
            document,
            *child,
            parent,
            styles,
            rect.y,
            rect,
            child_containing,
            flow,
        );
        let Some(block) = flow.boxes.get(start).copied() else {
            continue;
        };
        let offsets = offsets(child_style, child_containing.width, child_containing.height);
        let base = child_containing.width;
        let margin_left = margin_px(child_style, PropertyId::MarginLeft, base);
        let margin_right = margin_px(child_style, PropertyId::MarginRight, base);
        let margin_top = margin_px(child_style, PropertyId::MarginTop, base);
        let margin_bottom = margin_px(child_style, PropertyId::MarginBottom, base);
        let mut dx = 0.0;
        let mut dy = 0.0;
        let item_rtl = child_style.is_some_and(|style| {
            style
                .get(PropertyId::Direction)
                .trim()
                .eq_ignore_ascii_case("rtl")
        });
        let item_writing = child_style.map_or(String::new(), |style| {
            style
                .get(PropertyId::WritingMode)
                .trim()
                .to_ascii_lowercase()
        });
        let item_vertical = matches!(
            item_writing.as_str(),
            "vertical-rl" | "vertical-lr" | "sideways-rl" | "sideways-lr"
        );
        let item_block_right =
            item_vertical && matches!(item_writing.as_str(), "vertical-rl" | "sideways-rl");
        if offsets.left.is_none() && offsets.right.is_none() {
            let (property, fallback) = if vertical_writing {
                (PropertyId::AlignSelf, align_items)
            } else {
                (PropertyId::JustifySelf, justify_items)
            };
            let (align, safe, start_low) = abspos_axis(
                child_style,
                property,
                fallback,
                false,
                Directions {
                    container_vertical: vertical_writing,
                    container_block_right: block_right,
                    container_rtl: rtl,
                    item_vertical,
                    item_block_right,
                    item_rtl,
                },
            );
            let margin_box = margin_left + block.width + margin_right;
            let target = aligned_axis_position(
                StaticRange {
                    spr0: rect.x,
                    spr1: rect.x + rect.width,
                    cb0: containing.x,
                    cb1: Some(containing.x + containing.width),
                },
                AxisAlignment {
                    align,
                    safe,
                    size: margin_box,
                    start_low,
                },
            );
            dx = target - (block.x - margin_left);
        }
        if offsets.top.is_none() && offsets.bottom.is_none() {
            let (property, fallback) = if vertical_writing {
                (PropertyId::JustifySelf, justify_items)
            } else {
                (PropertyId::AlignSelf, align_items)
            };
            let (align, safe, start_low) = abspos_axis(
                child_style,
                property,
                fallback,
                true,
                Directions {
                    container_vertical: vertical_writing,
                    container_block_right: block_right,
                    container_rtl: rtl,
                    item_vertical,
                    item_block_right,
                    item_rtl,
                },
            );
            let spr_height = rect.height.unwrap_or(content_height);
            let margin_box = margin_top + block.height + margin_bottom;
            let target = aligned_axis_position(
                StaticRange {
                    spr0: rect.y,
                    spr1: rect.y + spr_height,
                    cb0: containing.y,
                    cb1: containing.height.map(|height| containing.y + height),
                },
                AxisAlignment {
                    align,
                    safe,
                    size: margin_box,
                    start_low,
                },
            );
            dy = target - (block.y - margin_top);
        }
        if dx != 0.0 || dy != 0.0 {
            shift(&mut flow.boxes[start..], dx, dy);
            shift_runs(&mut flow.runs[run_start..], dx, dy);
        }
    }
}
