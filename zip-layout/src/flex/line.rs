//! One line of a flex container: the main-axis sharing and the cross placement.

use super::items::{Item, main_size, row_outer, vertical_outer};
use crate::flex_style::{Align, Axis, resolve, rtl, share};
use crate::*;
use zip_dom::Document;
use zip_style::{ComputedStyle, ComputedStyles};

mod align;
mod geometry;
mod place;
mod replaced;
mod sizing;

pub(super) use align::relayout_stretched;
pub(super) use geometry::{item_end, move_item};
use place::place;
use sizing::resolve_row_sizes;

/// The inputs of one item placement pass on a line.
struct Placement {
    /// The axis that the line runs along.
    axis: Axis,
    /// The container content box.
    content: ContentRect,
    /// The box that owns the containing block.
    containing: Containing,
    /// Start of the first item along the main axis.
    start: f32,
    /// Extra space between adjacent items.
    between: f32,
    /// Gap between adjacent items along the main axis.
    main_gap: f32,
    /// Gap between adjacent lines along the cross axis.
    cross_gap: f32,
    /// Cross-axis alignment of the items.
    align: Align,
    /// Share of the free space that each auto margin takes.
    each_auto: f32,
    /// True when cross alignment falls back to start on overflow.
    align_safe: bool,
}

/// Lays out every item on one line and returns the container content height.
pub(super) fn layout(
    document: &Document,
    box_style: Option<&ComputedStyle<'_>>,
    styles: &ComputedStyles<'_>,
    flow: &mut Flow<'_>,
    items: &mut [Item],
    options: super::FlexLayout,
) -> f32 {
    let super::FlexLayout {
        content,
        containing,
        axis,
        justify,
        align,
        main_gap,
        cross_gap,
        align_safe,
        ..
    } = options;
    let rtl_dir = rtl(box_style);
    let main_start_left = axis.reversed() == rtl_dir;
    let reverse_items = if axis.is_row() {
        !main_start_left
    } else {
        axis.reversed()
    };
    if reverse_items {
        items.reverse();
    }
    let visible = items.iter().filter(|item| !item.collapsed).count();
    // Only a row container knows the main size of its items before they are
    // laid out; a column shares no free space until item heights are measured.
    let available = main_size(content, axis);
    if axis.is_row() {
        resolve_row_sizes(items, styles, available, content.width, main_gap, visible);
    }
    let used: f32 = items
        .iter()
        .filter(|item| !item.collapsed)
        .map(|item| {
            if axis.is_row() {
                row_outer(item, styles.get(item.node), content.width)
            } else {
                vertical_outer(styles.get(item.node), item, content.width)
            }
        })
        .sum::<f32>()
        + main_gap * visible.saturating_sub(1) as f32;
    let leftover = if axis.is_row() {
        (available - used).max(0.0)
    } else {
        0.0
    };
    // An `auto` margin on the main axis takes the free space, and then
    // `justify-content` has nothing left to share.
    let autos = if axis.is_row() {
        items
            .iter()
            .filter(|item| !item.collapsed)
            .map(|item| usize::from(item.auto_left) + usize::from(item.auto_right))
            .sum::<usize>() as f32
    } else {
        0.0
    };
    let packing = resolve(justify, axis.is_row(), rtl_dir, axis.reversed());
    let (start, between) = if autos > 0.0 {
        (0.0, 0.0)
    } else {
        share(packing, leftover, visible)
    };
    let each = if autos > 0.0 { leftover / autos } else { 0.0 };
    place(
        document,
        box_style,
        styles,
        flow,
        items,
        Placement {
            axis,
            content,
            containing,
            start,
            between,
            main_gap,
            cross_gap,
            align,
            each_auto: each,
            align_safe,
        },
    )
}
