//! Placement of the items of one flex line.

use super::Placement;
use super::align::align_items;
use super::replaced::{replaced_column_height, replaced_row_height};
use super::sizing::column_fit_width;
use crate::flex::items::{Item, aspect_height_floor, outer_height, row_outer, vertical_outer};
use crate::flex::rules;
use crate::flex_style::{Align, align_self, rtl};
use crate::*;
use zip_dom::Document;
use zip_style::{ComputedStyle, ComputedStyles};

/// Lays out the items at their places and returns the container content height.
pub(super) fn place(
    document: &Document,
    box_style: Option<&ComputedStyle<'_>>,
    styles: &ComputedStyles<'_>,
    flow: &mut Flow<'_>,
    items: &mut [Item],
    placement: Placement,
) -> f32 {
    let Placement {
        axis,
        content,
        containing,
        start,
        between,
        main_gap,
        cross_gap,
        align,
        each_auto,
        align_safe,
    } = placement;
    let mut cursor = start;
    let mut first = true;
    for item in items.iter_mut() {
        if item.collapsed {
            item.start = flow.boxes.len();
            item.run = flow.runs.len();
            let parent = ContentRect {
                x: content.x + cursor,
                y: content.y,
                width: content.width,
                height: content.height,
            };
            item.height = layout_block(
                document,
                item.node,
                styles,
                BlockPlace {
                    border_top: content.y,
                    parent,
                    containing,
                },
                flow,
            );
            flow.boxes.truncate(item.start);
            flow.runs.truncate(item.run);
            continue;
        }
        if !first {
            cursor += main_gap + between;
        }
        first = false;
        if axis.is_row() && item.auto_left {
            cursor += each_auto;
        }
        let style = styles.get(item.node);
        let margin_top = vertical_margin(style, PropertyId::MarginTop, content.width);
        let (parent, top) = if axis.is_row() {
            (
                ContentRect {
                    x: content.x + cursor,
                    y: content.y,
                    width: item.main,
                    height: content.height,
                },
                content.y,
            )
        } else {
            (
                ContentRect {
                    x: content.x,
                    y: content.y + cursor,
                    width: content.width,
                    height: content.height,
                },
                content.y + cursor + margin_top,
            )
        };
        item.start = flow.boxes.len();
        item.run = flow.runs.len();
        let imposed = if axis.is_row() {
            Some(item.main)
        } else {
            column_fit_width(document, styles, item, style, content, flow, align)
        };
        let row_height = if axis.is_row()
            && (content.height.is_none() || align_self(style, align) != Align::Stretch)
        {
            replaced_row_height(document, item, content, style, flow)
        } else {
            None
        };
        // A replaced column item with an automatic height keeps its ratio:
        // a width from column-fit or min/max transfers to the height.
        let column_height = if !axis.is_row()
            && item.main_height.is_none()
            && item.replaced
            && content.height.is_none()
            && matches!(length(style, PropertyId::Height), Some(Length::Auto) | None)
        {
            imposed.and_then(|width| {
                replaced_column_height(document, item, style, content, flow, width)
            })
        } else {
            None
        };
        let main_height = item.main_height.map(|height| {
            let mut used = height.max(item.minimum);
            if let Some(maximum) = item.max_main {
                used = used.min(maximum);
            }
            used
        });
        item.height = if let Some(height) = main_height {
            layout_block_bounded(
                document,
                item.node,
                styles,
                BlockPlace {
                    border_top: top,
                    parent,
                    containing,
                },
                BlockSize {
                    width: None,
                    height: Some(height),
                },
                flow,
            )
        } else if let Some(height) = row_height.or(column_height) {
            layout_block_bounded(
                document,
                item.node,
                styles,
                BlockPlace {
                    border_top: top,
                    parent,
                    containing,
                },
                BlockSize {
                    width: imposed,
                    height: Some(height),
                },
                flow,
            )
        } else {
            layout_block_sized(
                document,
                item.node,
                styles,
                BlockPlace {
                    border_top: top,
                    parent,
                    containing,
                },
                imposed,
                flow,
            )
        };
        if axis.is_row() && (item.auto_left || item.auto_right) {
            // The block pass resolves auto margins inside the item's width;
            // the line already gave that space to the margin, so undo it.
            let resolved = horizontal(style, item.main, 0.0);
            let dx = item.metrics.margin_left - resolved.margin_left;
            if dx != 0.0 {
                shift(&mut flow.boxes[item.start..], dx, 0.0);
                shift_runs(&mut flow.runs[item.run..], dx, 0.0);
            }
        }
        if axis.is_row()
            && (item.keyword_min.is_some() || item.keyword_max.is_some())
            && let Some(block) = flow.boxes.get_mut(item.start)
        {
            let target = item.main + item.metrics.horizontal_edges();
            if (block.width - target).abs() > 0.5 {
                block.width = target;
            }
        }
        if !axis.is_row() {
            if (item.auto_left || item.auto_right)
                && let Some(block) = flow.boxes.get(item.start)
            {
                let dx = block.x - (content.x + item.metrics.margin_left);
                if dx != 0.0 {
                    shift(&mut flow.boxes[item.start..], -dx, 0.0);
                    shift_runs(&mut flow.runs[item.run..], -dx, 0.0);
                }
            }
            if let Some(block) = flow.boxes.get(item.start) {
                let edges = item.metrics.horizontal_edges();
                item.metrics.content_width = (block.width - edges).max(0.0);
            }
        }
        if scheme(style) == Scheme::Relative {
            let offsets = offsets(style, content.width, content.height);
            let (dx, dy) = relative_delta(&offsets);
            shift(&mut flow.boxes[item.start..], dx, dy);
            shift_runs(&mut flow.runs[item.run..], dx, dy);
        }
        cursor += if axis.is_row() {
            row_outer(item, styles.get(item.node), content.width)
        } else {
            vertical_outer(styles.get(item.node), item, content.width)
        };
        if axis.is_row() && item.auto_right {
            cursor += each_auto;
        }
    }

    let (line, stretch_line) = if axis.is_row() {
        let tallest = items
            .iter()
            .map(|item| {
                let style = styles.get(item.node);
                let outer = outer_height(item, style, content.width);
                let margins = outer - item.height;
                let base = content.height.unwrap_or(0.0);
                let mut clamped = outer;
                if let Some(minimum) = length_px(style, PropertyId::MinHeight, base) {
                    clamped = clamped.max(minimum.max(0.0) + margins);
                }
                if let Some(maximum) = length_px(style, PropertyId::MaxHeight, base) {
                    clamped = clamped.min(maximum.max(0.0) + margins);
                }
                clamped
            })
            .fold(0.0f32, f32::max);
        match content.height {
            Some(height) => {
                let used = if aspect_height_floor(box_style) {
                    height.max(tallest)
                } else {
                    height
                };
                (used, used)
            }
            None => {
                let minimum = length_px(box_style, PropertyId::MinHeight, 0.0)
                    .unwrap_or(0.0)
                    .max(0.0);
                let maximum =
                    length_px(box_style, PropertyId::MaxHeight, 0.0).map(|value| value.max(0.0));
                let mut used = tallest.max(minimum);
                if let Some(maximum) = maximum {
                    used = used.min(maximum);
                }
                (used, used)
            }
        }
    } else {
        (cursor - start, cursor - start)
    };
    let line = align_items(
        document,
        containing,
        styles,
        content,
        flow,
        items,
        axis,
        stretch_line,
        align,
        align_safe,
    )
    .max(line);
    let indices: Vec<usize> = (0..items.len()).collect();
    let total = items
        .iter()
        .filter(|item| !item.collapsed)
        .count()
        .saturating_sub(1);
    let mut next = 0;
    let line_items = rules::LineItems {
        styles,
        items,
        base: content.width,
    };
    if axis.is_row() {
        let reverse = axis.reversed() ^ rtl(box_style);
        rules::row_line(
            flow,
            box_style,
            line_items,
            &indices,
            rules::RowLine {
                top: content.y,
                height: line,
                first: true,
                last: true,
                cross_gap,
                cross_top: 0.0,
                cross_bottom: 0.0,
                reverse,
                total,
            },
            &mut next,
        );
    } else {
        rules::column_line(
            flow,
            box_style,
            line_items,
            &indices,
            rules::ColumnLine {
                start: content.x,
                width: content.width,
                reverse: axis.reversed(),
                total,
            },
            &mut next,
        );
    }
    line
}
