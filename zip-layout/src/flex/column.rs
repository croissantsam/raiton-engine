//! A wrapping column container: its items in lines across the inline axis.
//!
//! The main axis is vertical, so a line ends when the height of its items plus
//! the row gap passes the content height. The height of an item is known only
//! after its own layout, so every item is laid out once at the origin and then
//! moved to its place. A container whose height is `auto` has no main size to
//! break against, so it stays on one line. The cross axis runs across, so
//! `align-content` places the lines from left to right and `align-items` and
//! `align-self` place an item inside its line.

use super::items::{Item, cross_outer, vertical_outer};
use super::line::{item_end, move_item};
use super::rules;

mod lines;

use crate::flex_style::{Align, Lines, align_self, line_share, resolve, right_margin, rtl, share};
use crate::*;
use lines::{auto_balance_lines, balance_lines, break_lines};
use zip_dom::Document;
use zip_style::{ComputedStyle, ComputedStyles};

/// Where one line of a wrapping column landed on the inline axis.
struct LineInfo {
    /// Cross size of the line, after `align-content` stretched it.
    cross: f32,
    /// Distance from the left of the container content box to the line.
    left: f32,
}

/// Lays out a wrapping column container and returns the container content height.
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
        wrap,
        content_align,
        main_gap,
        cross_gap,
        content_safe,
        max_height,
        ..
    } = options;
    let break_limit = content.height.or(max_height);
    // An item whose width is automatic and whose `align-self` is not
    // `stretch` takes a fit-content width: its content width clamped between
    // the minimum and the maximum content size, against the line's cross size.
    let mut fit_ranges: Vec<Option<(f32, f32)>> = vec![None; items.len()];
    let mut first_widths: Vec<Option<f32>> = vec![None; items.len()];
    for (index, item) in items.iter().enumerate() {
        let style = styles.get(item.node);
        let auto_width = matches!(length(style, PropertyId::Width), Some(Length::Auto) | None);
        let has_keywords = item.keyword_min.is_some() || item.keyword_max.is_some();
        let stretch =
            align_self(style, align) == Align::Stretch && !item.auto_left && !item.auto_right;
        if auto_width
            && stretch
            && !has_keywords
            && (crate::image::is_image_element(document, item.node)
                || crate::image::is_svg_element(document, item.node))
        {
            let edges = item.metrics.horizontal_edges();
            let margins = item.metrics.margin_left + right_margin(style, content.width);
            let (min_outer, max_outer) = keyword_limits(item, style, content.width, edges, margins);
            let outer = (content.width - margins)
                .max(0.0)
                .max(min_outer)
                .min(max_outer);
            first_widths[index] = Some((outer - edges - margins).max(0.0));
            fit_ranges[index] = Some((outer, outer));
            continue;
        }
        if !auto_width || (stretch && !has_keywords) {
            continue;
        }
        // A replaced item gets its width from its own content and ratio, which
        // the text intrinsic measures cannot see.
        if crate::image::is_image_element(document, item.node)
            || crate::image::is_svg_element(document, item.node)
        {
            let edges = item.metrics.horizontal_edges();
            let margins = item.metrics.margin_left + right_margin(style, content.width);
            let natural = if crate::image::is_svg_element(document, item.node) {
                crate::svg::inline_svg_size(
                    document,
                    item.node,
                    style,
                    content.width,
                    content.height,
                    flow.viewport,
                    edges,
                )
                .0
            } else {
                crate::image::replaced_size(
                    document,
                    item.node,
                    style,
                    crate::image::ReplacedBox {
                        base_width: content.width,
                        base_height: content.height,
                        viewport: flow.viewport,
                        edges,
                    },
                    flow.image_sizes,
                )
                .map_or(0.0, |(width, _)| width)
            };
            let (min_outer, max_outer) = keyword_limits(item, style, content.width, edges, margins);
            let outer = (natural.max(0.0) + edges + margins)
                .min(content.width)
                .max(min_outer)
                .min(max_outer);
            first_widths[index] = Some((outer - edges - margins).max(0.0));
            fit_ranges[index] = Some((outer, outer));
            continue;
        }
        let edges = item.metrics.horizontal_edges();
        let margins = item.metrics.margin_left + right_margin(style, content.width);
        let minimum =
            super::intrinsic::min_width(document, styles, item.node, content.width, flow.fonts)
                + edges
                + margins;
        let maximum = super::intrinsic::intrinsic_width(
            document,
            styles,
            item.node,
            content.width,
            flow.fonts,
            true,
        ) + edges
            + margins;
        let minimum = minimum.max(0.0);
        let maximum = maximum.max(minimum);
        fit_ranges[index] = Some((minimum, maximum));
        let (min_outer, max_outer) = keyword_limits(item, style, content.width, edges, margins);
        let outer = maximum
            .min(minimum.max(content.width))
            .max(min_outer)
            .min(max_outer);
        first_widths[index] = Some((outer - edges - margins).max(0.0));
    }
    // Measure every item first: its height decides where a line ends.
    let base_boxes = flow.boxes.len();
    let base_runs = flow.runs.len();
    for (index, item) in items.iter_mut().enumerate() {
        let parent = ContentRect {
            x: content.x,
            y: content.y,
            width: content.width,
            height: content.height,
        };
        item.start = flow.boxes.len();
        item.run = flow.runs.len();
        let imposed = item
            .main_height
            .map(|height| clamp_column_height(item, height));
        item.height = match (first_widths[index], imposed) {
            (width, height) if width.is_some() || height.is_some() => layout_block_bounded(
                document,
                item.node,
                styles,
                BlockPlace {
                    border_top: content.y,
                    parent,
                    containing,
                },
                BlockSize { width, height },
                flow,
            ),
            _ => layout_block(
                document,
                item.node,
                styles,
                BlockPlace {
                    border_top: content.y,
                    parent,
                    containing,
                },
                flow,
            ),
        };
        undo_auto_margins(flow, item, content.x);
        if let Some(block) = flow.boxes.get(item.start) {
            let edges = item.metrics.horizontal_edges();
            item.metrics.content_width = (block.width - edges).max(0.0);
        }
        let style = styles.get(item.node);
        if scheme(style) == Scheme::Relative {
            let offsets = offsets(style, content.width, content.height);
            let (dx, dy) = relative_delta(&offsets);
            shift(&mut flow.boxes[item.start..], dx, dy);
            shift_runs(&mut flow.runs[item.run..], dx, dy);
        }
    }

    let min_lines = crate::flex_style::line_count(box_style).unwrap_or(1);
    let groups = if !wrap.wraps() {
        vec![(0..items.len()).collect()]
    } else {
        match break_limit {
            Some(available) if wrap.balanced() => {
                balance_lines(items, styles, content.width, available, main_gap, min_lines)
            }
            None if wrap.balanced() && min_lines > 1 => {
                auto_balance_lines(items, styles, content.width, main_gap, min_lines)
            }
            _ => break_lines(items, styles, content.width, break_limit, main_gap),
        }
    };
    let natural_main = groups
        .iter()
        .map(|group| {
            group
                .iter()
                .map(|&index| {
                    vertical_outer(styles.get(items[index].node), &items[index], content.width)
                })
                .sum::<f32>()
                + main_gap * group.len().saturating_sub(1) as f32
        })
        .fold(0.0f32, f32::max);
    let ceiling = max_height.unwrap_or(f32::INFINITY);
    let container_main = content
        .height
        .map_or(natural_main, |height| height.min(ceiling))
        .min(ceiling);
    // A column line shares its main-axis free space by growing or shrinking
    // its items, keeping each item between its minimum and maximum height. A
    // size that changes needs the item laid out again.
    let mut targets: Vec<Option<f32>> = vec![None; items.len()];
    let mut changed = false;
    if content.height.is_some() || natural_main > container_main + 0.001 {
        let available = container_main;
        for group in &groups {
            let gaps = main_gap * group.len().saturating_sub(1) as f32;
            let mut sizes: Vec<f32> = group
                .iter()
                .map(|&index| {
                    let outer =
                        vertical_outer(styles.get(items[index].node), &items[index], content.width);
                    let fixed = outer - items[index].height;
                    clamp_column_height(&items[index], items[index].height) + fixed
                })
                .collect();
            for _ in 0..8 {
                let used: f32 = sizes.iter().sum::<f32>() + gaps;
                let free = available - used;
                if free.abs() <= 0.01 {
                    break;
                }
                let mut moved = false;
                if free < 0.0 {
                    let total: f32 = group
                        .iter()
                        .zip(&sizes)
                        .map(|(&index, &size)| {
                            let floor = column_floor(&items[index], styles, content.width);
                            if items[index].shrink > 0.0 && size > floor + 0.01 {
                                items[index].shrink * size
                            } else {
                                0.0
                            }
                        })
                        .sum();
                    if total <= 0.0 {
                        break;
                    }
                    for ((&index, size), size_item) in
                        group.iter().zip(sizes.iter_mut()).zip(group.iter())
                    {
                        let _ = size_item;
                        let floor = column_floor(&items[index], styles, content.width);
                        if items[index].shrink <= 0.0 || *size <= floor + 0.01 {
                            continue;
                        }
                        let take = (-free) * items[index].shrink * *size / total;
                        let next = (*size - take).max(floor);
                        if (next - *size).abs() > 0.01 {
                            moved = true;
                        }
                        *size = next;
                    }
                } else {
                    let total: f32 = group.iter().map(|&index| items[index].grow).sum();
                    if total <= 0.0 {
                        break;
                    }
                    for (&index, size) in group.iter().zip(sizes.iter_mut()) {
                        if items[index].grow <= 0.0 {
                            continue;
                        }
                        let share = if total < 1.0 {
                            free * items[index].grow
                        } else {
                            free * items[index].grow / total
                        };
                        let mut next = *size + share;
                        let cap = column_ceiling(&items[index], styles, content.width);
                        next = next.min(cap);
                        if (next - *size).abs() > 0.01 {
                            moved = true;
                        }
                        *size = next;
                    }
                }
                if !moved {
                    break;
                }
            }
            for (&index, size) in group.iter().zip(sizes.iter()) {
                let outer =
                    vertical_outer(styles.get(items[index].node), &items[index], content.width);
                let fixed = outer - items[index].height;
                let target = (size - fixed).max(0.0);
                if (target - items[index].height).abs() > 0.01 {
                    targets[index] = Some(target);
                    changed = true;
                }
            }
        }
    }
    if changed {
        flow.boxes.truncate(base_boxes);
        flow.runs.truncate(base_runs);
        for (index, item) in items.iter_mut().enumerate() {
            let parent = ContentRect {
                x: content.x,
                y: content.y,
                width: content.width,
                height: content.height,
            };
            item.start = flow.boxes.len();
            item.run = flow.runs.len();
            item.height = match targets[index] {
                Some(target) => layout_block_bounded(
                    document,
                    item.node,
                    styles,
                    BlockPlace {
                        border_top: content.y,
                        parent,
                        containing,
                    },
                    BlockSize {
                        width: first_widths[index],
                        height: Some(target),
                    },
                    flow,
                ),
                None => layout_block(
                    document,
                    item.node,
                    styles,
                    BlockPlace {
                        border_top: content.y,
                        parent,
                        containing,
                    },
                    flow,
                ),
            };
            undo_auto_margins(flow, item, content.x);
            let style = styles.get(item.node);
            if scheme(style) == Scheme::Relative {
                let offsets = offsets(style, content.width, content.height);
                let (dx, dy) = relative_delta(&offsets);
                shift(&mut flow.boxes[item.start..], dx, dy);
                shift_runs(&mut flow.runs[item.run..], dx, dy);
            }
        }
    }
    let mut infos: Vec<LineInfo> = Vec::with_capacity(groups.len());
    for group in &groups {
        // A single-line container has no wrap, so its line takes the
        // container's definite inner cross size, not the widest item.
        let cross = if wrap.wraps() {
            group
                .iter()
                .map(|&index| {
                    cross_outer(&items[index], styles.get(items[index].node), content.width)
                })
                .fold(0.0f32, f32::max)
        } else {
            content.width
        };
        infos.push(LineInfo { cross, left: 0.0 });
    }

    // `align-content` shares the inline free space between the lines.
    let count = infos.len();
    let total_cross = infos.iter().map(|line| line.cross).sum::<f32>()
        + cross_gap * count.saturating_sub(1) as f32;
    let free = content.width - total_cross;
    if content_align == Lines::Stretch && free > 0.0 {
        for line in &mut infos[..] {
            line.cross += free / count as f32;
        }
    }
    let safe_overflow = content_safe && total_cross > content.width + 0.001;
    let (offset, extra) = if safe_overflow {
        (0.0, 0.0)
    } else {
        line_share(content_align, free, count)
    };
    // The cross axis of a vertical writing mode is the block axis, which
    // for `vertical-rl` and `sideways-rl` starts on the right.
    let cross_reverse = if crate::flex_style::writing_vertical(box_style) {
        crate::flex_style::block_start_right(box_style)
    } else {
        rtl(box_style)
    } ^ wrap.reversed();
    let mut position = offset;
    for line in &mut infos[..] {
        line.left = if safe_overflow {
            position
        } else if cross_reverse {
            (content.width - position - line.cross).max(0.0)
        } else {
            position
        };
        position += line.cross + cross_gap + extra;
    }

    // Once a line knows its cross size, an item that shrinks to fit resolves
    // its width again against the line, keeping the main size it measured.
    let mut refit: Vec<Option<f32>> = vec![None; items.len()];
    let mut width_changed = false;
    for (group, info) in groups.iter().zip(infos.iter()) {
        for &index in group {
            let Some((minimum, maximum)) = fit_ranges[index] else {
                continue;
            };
            let style = styles.get(items[index].node);
            let edges = items[index].metrics.horizontal_edges();
            let margins = items[index].metrics.margin_left + right_margin(style, content.width);
            let outer = maximum.min(minimum.max(info.cross));
            let width = (outer - edges - margins).max(0.0);
            if (width - items[index].metrics.content_width).abs() > 0.01 {
                refit[index] = Some(width);
                width_changed = true;
            }
        }
    }
    if width_changed {
        flow.boxes.truncate(base_boxes);
        flow.runs.truncate(base_runs);
        for (index, item) in items.iter_mut().enumerate() {
            let parent = ContentRect {
                x: content.x,
                y: content.y,
                width: content.width,
                height: content.height,
            };
            let width = refit[index].or(first_widths[index]);
            let height = item.height;
            item.start = flow.boxes.len();
            item.run = flow.runs.len();
            item.height = match width {
                Some(width) => layout_block_bounded(
                    document,
                    item.node,
                    styles,
                    BlockPlace {
                        border_top: content.y,
                        parent,
                        containing,
                    },
                    BlockSize {
                        width: Some(width),
                        height: Some(height),
                    },
                    flow,
                ),
                None => layout_block(
                    document,
                    item.node,
                    styles,
                    BlockPlace {
                        border_top: content.y,
                        parent,
                        containing,
                    },
                    flow,
                ),
            };
            undo_auto_margins(flow, item, content.x);
            if let Some(block) = flow.boxes.get(item.start) {
                let edges = item.metrics.horizontal_edges();
                item.metrics.content_width = (block.width - edges).max(0.0);
            }
            let style = styles.get(item.node);
            if scheme(style) == Scheme::Relative {
                let offsets = offsets(style, content.width, content.height);
                let (dx, dy) = relative_delta(&offsets);
                shift(&mut flow.boxes[item.start..], dx, dy);
                shift_runs(&mut flow.runs[item.run..], dx, dy);
            }
        }
    }
    let mut tallest = 0.0f32;
    for (group, info) in groups.iter().zip(infos.iter()) {
        let gaps = main_gap * group.len().saturating_sub(1) as f32;
        let fixed = group
            .iter()
            .map(|&index| {
                vertical_outer(styles.get(items[index].node), &items[index], content.width)
            })
            .sum::<f32>()
            + gaps;
        let available = container_main;
        let free_main = (available - fixed).max(0.0);
        // An `auto` margin on the main axis takes the free space first.
        let autos = group
            .iter()
            .map(|&index| {
                usize::from(items[index].auto_top) + usize::from(items[index].auto_bottom)
            })
            .sum::<usize>() as f32;
        let packing = resolve(justify, false, rtl(box_style), axis.reversed());
        let (start, between) = if autos > 0.0 {
            (0.0, 0.0)
        } else {
            share(packing, free_main, group.len())
        };
        let each = if autos > 0.0 { free_main / autos } else { 0.0 };
        let mut cursor = start;
        for position in 0..group.len() {
            let index = if axis.reversed() {
                group[group.len() - 1 - position]
            } else {
                group[position]
            };
            if position > 0 {
                cursor += main_gap + between;
            }
            if items[index].auto_top {
                cursor += each;
            }
            let style = styles.get(items[index].node);
            let end = item_end(flow, items, index);
            let outer = cross_outer(&items[index], style, content.width);
            let span = (info.cross - outer).max(0.0);
            let auto_shift = match (items[index].auto_left, items[index].auto_right) {
                (true, true) => span / 2.0,
                (true, false) => span,
                _ => 0.0,
            };
            let reverse_cross = if crate::flex_style::writing_vertical(box_style) {
                crate::flex_style::block_start_right(box_style)
            } else {
                rtl(box_style)
            };
            let dx = auto_shift
                + match align_self(style, align) {
                    Align::Start | Align::Baseline => {
                        if reverse_cross {
                            (info.cross - outer).max(0.0)
                        } else {
                            0.0
                        }
                    }
                    Align::Center => (info.cross - outer) / 2.0,
                    Align::End => {
                        if reverse_cross {
                            0.0
                        } else {
                            (info.cross - outer).max(0.0)
                        }
                    }
                    Align::Stretch => {
                        if info.cross > outer
                            && matches!(length(style, PropertyId::Width), Some(Length::Auto) | None)
                            && !items[index].auto_left
                            && !items[index].auto_right
                            && items[index].keyword_max.is_none()
                            && let Some(block) = flow.boxes.get_mut(items[index].start)
                        {
                            block.width += info.cross - outer;
                        }
                        0.0
                    }
                };
            let margin_top = vertical_margin(style, PropertyId::MarginTop, content.width);
            move_item(
                flow,
                &items[index],
                end,
                info.left + dx,
                cursor + margin_top,
            );
            cursor += vertical_outer(style, &items[index], content.width);
            if items[index].auto_bottom {
                cursor += each;
            }
        }
        tallest = tallest.max(cursor - start);
    }
    let _ = tallest;
    let height = container_main;
    let total_main: usize = groups
        .iter()
        .map(|group| {
            group
                .iter()
                .filter(|&&index| !items[index].collapsed)
                .count()
                .saturating_sub(1)
        })
        .sum();
    let reverse_main = axis.reversed();
    let mut next_main = 0;
    let mut extents = Vec::with_capacity(infos.len());
    let line_items = rules::LineItems {
        styles,
        items,
        base: content.width,
    };
    for (group, info) in groups.iter().zip(infos.iter()) {
        let left = content.x + info.left;
        rules::column_line(
            flow,
            box_style,
            line_items,
            group,
            rules::ColumnLine {
                start: left,
                width: info.cross,
                reverse: reverse_main,
                total: total_main,
            },
            &mut next_main,
        );
        extents.push((left, info.cross));
    }
    rules::between_columns(flow, box_style, &extents, content.y, height);
    height
}

/// Returns the outer minimum and maximum width of one column item, from its
/// declared `min-width` and `max-width`.
fn keyword_limits(
    item: &Item,
    style: Option<&ComputedStyle<'_>>,
    base: f32,
    edges: f32,
    margins: f32,
) -> (f32, f32) {
    let (mut minimum, mut maximum) = width_limits(style, base, edges, margins);
    if let Some(limit) = item.keyword_min {
        minimum = minimum.max((limit + edges + margins).max(0.0));
    }
    if let Some(limit) = item.keyword_max {
        maximum = maximum.min((limit + edges + margins).max(0.0));
    }
    (minimum, maximum.max(minimum))
}

fn width_limits(
    style: Option<&ComputedStyle<'_>>,
    base: f32,
    edges: f32,
    margins: f32,
) -> (f32, f32) {
    let convert = |value: f32| {
        if border_box(style) {
            (value + margins).max(0.0)
        } else {
            (value + edges + margins).max(0.0)
        }
    };
    let minimum = length_px(style, PropertyId::MinWidth, base)
        .filter(|value| value.is_finite())
        .map_or(0.0, convert);
    let maximum = length_px(style, PropertyId::MaxWidth, base)
        .filter(|value| value.is_finite())
        .map_or(f32::INFINITY, convert);
    (minimum, maximum.max(minimum))
}

/// Clamps one column item height by its minimum and keyword maximum.
fn clamp_column_height(item: &Item, height: f32) -> f32 {
    let mut used = height.max(item.minimum);
    if let Some(maximum) = item.max_main {
        used = used.min(maximum);
    }
    used
}

/// Returns the lowest outer main size of one column item.
fn column_floor(item: &Item, styles: &ComputedStyles<'_>, base: f32) -> f32 {
    let outer = vertical_outer(styles.get(item.node), item, base);
    let fixed = outer - item.height;
    clamp_column_height(item, item.minimum) + fixed
}

/// Returns the highest outer main size of one column item.
fn column_ceiling(item: &Item, styles: &ComputedStyles<'_>, base: f32) -> f32 {
    let outer = vertical_outer(styles.get(item.node), item, base);
    let fixed = outer - item.height;
    let ceiling = item.max_main.unwrap_or(f32::INFINITY);
    ceiling.max(item.minimum) + fixed
}

/// Moves an item back to the origin when the block pass resolved an `auto`
/// inline margin against the container width. The flex line places the item
/// and shares the auto margin inside its own line, so the block offset must
/// not count twice.
fn undo_auto_margins(flow: &mut Flow<'_>, item: &Item, origin_x: f32) {
    if !item.auto_left && !item.auto_right {
        return;
    }
    let Some(block) = flow.boxes.get(item.start) else {
        return;
    };
    let dx = block.x - (origin_x + item.metrics.margin_left);
    if dx != 0.0 {
        shift(&mut flow.boxes[item.start..], -dx, 0.0);
        shift_runs(&mut flow.runs[item.run..], -dx, 0.0);
    }
}
