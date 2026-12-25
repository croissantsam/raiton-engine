//! A wrapping row container: the lines, their cross sizes and `align-content`.

use super::items::{
    Item, aspect_height_floor, baseline_in_box, clamp_item_main, outer_height, row_outer,
};
use super::line::{item_end, move_item, relayout_stretched};
use super::rules;
use crate::flex_style::{Align, Lines, align_self, line_share, resolve, rtl, share};
use crate::*;
use zip_dom::Document;
use zip_style::{ComputedStyle, ComputedStyles};

/// Where one line landed on the cross axis.
struct LineInfo {
    /// Cross size of the line, after `align-content` stretched it.
    cross: f32,
    /// Distance from the top of the container content box to the line.
    top: f32,
}

/// Breaks the row items into lines, in order, from their outer main sizes.
fn break_lines(
    items: &[Item],
    styles: &ComputedStyles<'_>,
    base: f32,
    available: f32,
    gap: f32,
) -> Vec<Vec<usize>> {
    let mut groups: Vec<Vec<usize>> = Vec::new();
    let mut used = 0.0f32;
    for (index, item) in items.iter().enumerate() {
        let outer = row_outer(item, styles.get(item.node), base);
        let overflows = match groups.last() {
            Some(group) => !group.is_empty() && used + gap + outer > available + 0.01,
            None => false,
        };
        if overflows {
            groups.push(vec![index]);
            used = outer;
        } else if let Some(group) = groups.last_mut() {
            if !group.is_empty() {
                used += gap;
            }
            group.push(index);
            used += outer;
        } else {
            groups.push(vec![index]);
            used = outer;
        }
    }
    groups
}

/// One candidate division of items into balanced lines, with its cost.
#[derive(Clone)]
struct Balance {
    cost: f64,
    counts: Vec<usize>,
    groups: Vec<Vec<usize>>,
}

/// Splits the items into balanced lines, minimizing the sum of the squared
/// difference between each line's main size and the container's main size.
///
/// The number of lines is the number that ordinary greedy wrapping makes,
/// and lines keep the item order. Every line takes at least one item. A line
/// with more than one item stays within the container; a single item may
/// overflow. Ties prefer more items on earlier lines. A zero-sized item does
/// not start a line when it can stay on the line before it.
fn balance_lines(
    items: &[Item],
    styles: &ComputedStyles<'_>,
    base: f32,
    available: f32,
    gap: f32,
    min_lines: usize,
) -> Vec<Vec<usize>> {
    let count = items.len();
    if count == 0 {
        return Vec::new();
    }
    let outer: Vec<f32> = items
        .iter()
        .map(|item| row_outer(item, styles.get(item.node), base).max(0.0))
        .collect();
    // The line count for balancing floors each item's outer size at zero, so
    // an item with large negative margins cannot share a line it overflows.
    let mut greedy: Vec<Vec<usize>> = Vec::new();
    let mut used = 0.0f32;
    for (index, width) in outer.iter().enumerate() {
        let overflows = match greedy.last() {
            Some(group) => !group.is_empty() && used + gap + width > available + 0.01,
            None => false,
        };
        if overflows {
            greedy.push(vec![index]);
            used = *width;
        } else if let Some(group) = greedy.last_mut() {
            if !group.is_empty() {
                used += gap;
            }
            group.push(index);
            used += width;
        } else {
            greedy.push(vec![index]);
            used = *width;
        }
    }
    let lines = greedy.len().max(min_lines.min(count)).max(1);
    if count > 64 || lines <= 1 {
        return greedy;
    }
    if lines >= count {
        return (0..count).map(|index| vec![index]).collect();
    }
    let line_size = |start: usize, end: usize| -> f32 {
        outer[start..end].iter().sum::<f32>() + gap * (end - start).saturating_sub(1) as f32
    };
    let valid = |start: usize, end: usize| -> bool {
        end > start && (end - start == 1 || line_size(start, end) <= available + 0.001)
    };
    // Partition the items into `lines` groups. Try first with the rule that
    // no line after the first starts with a zero-sized item; if that leaves
    // no partition, allow it.
    let solve = |forbid_zero_start: bool| -> Option<Vec<Vec<usize>>> {
        // best[k][i]: best partition of items[i..] into k lines.
        let mut best: Vec<Vec<Option<Balance>>> = vec![vec![None; count + 1]; lines + 1];
        best[0][count] = Some(Balance {
            cost: 0.0,
            counts: Vec::new(),
            groups: Vec::new(),
        });
        for k in 1..=lines {
            for start in (0..count).rev() {
                if forbid_zero_start && k > 1 && outer[start] <= 0.0 {
                    continue;
                }
                // Remaining lines need at least one item each.
                let max_end = count - (k - 1);
                for end in (start + 1)..=max_end.min(count) {
                    if !valid(start, end) {
                        continue;
                    }
                    let Some(rest) = best[k - 1][end].clone() else {
                        continue;
                    };
                    let error = f64::from(line_size(start, end) - available);
                    let cost = rest.cost + error * error;
                    let mut counts = vec![end - start];
                    counts.extend(rest.counts);
                    let better = match &best[k][start] {
                        None => true,
                        Some(old) => {
                            if (cost - old.cost).abs() > 1e-6 {
                                cost < old.cost
                            } else {
                                counts > old.counts
                            }
                        }
                    };
                    if better {
                        let mut groups = vec![(start..end).collect::<Vec<_>>()];
                        groups.extend(rest.groups);
                        best[k][start] = Some(Balance {
                            cost,
                            counts,
                            groups,
                        });
                    }
                }
            }
        }
        best[lines][0].take().map(|balance| balance.groups)
    };
    solve(true).or_else(|| solve(false)).unwrap_or(greedy)
}

/// Lays out a wrapping row container and returns the container content height.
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
    let available = content.width.max(0.0);
    let groups = if wrap.balanced() {
        let min_lines = crate::flex_style::line_count(box_style).unwrap_or(1);
        balance_lines(items, styles, content.width, available, main_gap, min_lines)
    } else {
        break_lines(items, styles, content.width, available, main_gap)
    };
    let mut infos: Vec<LineInfo> = Vec::with_capacity(groups.len());
    // Extra cross-axis shift of every item from baseline alignment.
    let mut line_extra: Vec<f32> = vec![0.0; items.len()];
    for group in &groups {
        let gaps = main_gap * group.len().saturating_sub(1) as f32;
        let fixed = group
            .iter()
            .map(|&index| row_outer(&items[index], styles.get(items[index].node), content.width))
            .sum::<f32>()
            + gaps;
        let overflow = available - fixed;
        // An overflowing line shrinks its items by `flex-shrink`, weighted by
        // the base size of each item, down to its minimum size.
        if overflow < 0.0 {
            let factors: f32 = group.iter().map(|&index| items[index].shrink).sum();
            // Shrink factors that sum below one take back only that share of
            // the overflow, so the line keeps part of its overflow.
            let taken = if factors < 1.0 {
                overflow * factors
            } else {
                overflow
            };
            let total_shrink: f32 = group
                .iter()
                .map(|&index| items[index].shrink * items[index].main)
                .sum();
            if total_shrink > 0.0 {
                for &index in group {
                    if items[index].shrink <= 0.0 {
                        continue;
                    }
                    let weight = items[index].shrink * items[index].main;
                    items[index].main = (items[index].main + taken * weight / total_shrink)
                        .max(items[index].minimum);
                }
            }
        }
        let free = overflow.max(0.0);
        let infinite_count = group
            .iter()
            .filter(|&&index| {
                items[index].grow.is_infinite() && !items[index].grow.is_sign_negative()
            })
            .count();
        let total_grow: f32 = group
            .iter()
            .map(|&index| items[index].grow)
            .filter(|grow| grow.is_finite())
            .sum();
        let automatic = group
            .iter()
            .filter(|&&index| items[index].automatic)
            .count();
        for &index in group {
            let share = if infinite_count > 0 {
                if items[index].grow.is_infinite() && !items[index].grow.is_sign_negative() {
                    free / infinite_count as f32
                } else {
                    0.0
                }
            } else if total_grow > 0.0 && total_grow < 1.0 {
                free * items[index].grow
            } else if total_grow > 0.0 {
                free * items[index].grow / total_grow
            } else if automatic > 0 {
                free / automatic as f32
            } else {
                0.0
            };
            items[index].main = (items[index].main + share).max(items[index].minimum);
            let style = styles.get(items[index].node);
            let clamped = clamp_item_main(
                &items[index],
                items[index].main,
                style,
                content.width,
                items[index].metrics.horizontal_edges(),
            )
            .max(items[index].minimum);
            items[index].main = clamped;
        }
        let used = group
            .iter()
            .map(|&index| row_outer(&items[index], styles.get(items[index].node), content.width))
            .sum::<f32>()
            + gaps;
        let leftover = (available - used).max(0.0);
        // An `auto` margin on the main axis takes the free space first.
        let autos = group
            .iter()
            .map(|&index| {
                usize::from(items[index].auto_left) + usize::from(items[index].auto_right)
            })
            .sum::<usize>() as f32;
        let packing = resolve(justify, true, rtl(box_style), axis.reversed());
        let (start, between) = if autos > 0.0 {
            (0.0, 0.0)
        } else {
            share(packing, leftover, group.len())
        };
        let each = if autos > 0.0 { leftover / autos } else { 0.0 };
        let mut cursor = start;
        for position in 0..group.len() {
            let reverse_items = axis.reversed() ^ rtl(box_style);
            let index = if reverse_items {
                group[group.len() - 1 - position]
            } else {
                group[position]
            };
            if position > 0 {
                cursor += main_gap + between;
            }
            if items[index].auto_left {
                cursor += each;
            }
            let style = styles.get(items[index].node);
            let parent = ContentRect {
                x: content.x + cursor,
                y: content.y,
                width: items[index].main,
                height: content.height,
            };
            items[index].start = flow.boxes.len();
            items[index].run = flow.runs.len();
            items[index].height = layout_block_sized(
                document,
                items[index].node,
                styles,
                BlockPlace {
                    border_top: content.y,
                    parent,
                    containing,
                },
                Some(items[index].main),
                flow,
            );
            if items[index].auto_left || items[index].auto_right {
                let resolved = horizontal(style, items[index].main, 0.0);
                let dx = items[index].metrics.margin_left - resolved.margin_left;
                if dx != 0.0 {
                    shift(&mut flow.boxes[items[index].start..], dx, 0.0);
                    shift_runs(&mut flow.runs[items[index].run..], dx, 0.0);
                }
            }
            if scheme(style) == Scheme::Relative {
                let offsets = offsets(style, content.width, content.height);
                let (dx, dy) = relative_delta(&offsets);
                shift(&mut flow.boxes[items[index].start..], dx, dy);
                shift_runs(&mut flow.runs[items[index].run..], dx, dy);
            }
            cursor += row_outer(&items[index], style, content.width);
            if items[index].auto_right {
                cursor += each;
            }
        }
        let mut tallest = group
            .iter()
            .map(|&index| outer_height(&items[index], styles.get(items[index].node), content.width))
            .fold(0.0f32, f32::max);
        let mut bases: Vec<(usize, f32)> = Vec::new();
        let mut target = f32::NEG_INFINITY;
        for &index in group {
            let style = styles.get(items[index].node);
            if items[index].collapsed || align_self(style, align) != Align::Baseline {
                continue;
            }
            let end = item_end(flow, items, index);
            let margin_top = vertical_margin(style, PropertyId::MarginTop, content.width);
            let base = margin_top + baseline_in_box(flow, &items[index], end);
            bases.push((index, base));
            target = target.max(base);
        }
        for &(index, base) in &bases {
            let extra = target - base;
            line_extra[index] = extra;
            let style = styles.get(items[index].node);
            let outer = outer_height(&items[index], style, content.width);
            tallest = tallest.max(extra + outer);
        }
        infos.push(LineInfo {
            cross: tallest,
            top: 0.0,
        });
    }

    let count = infos.len();
    let total = infos.iter().map(|line| line.cross).sum::<f32>()
        + cross_gap * count.saturating_sub(1) as f32;
    let container = match max_height {
        Some(height) if aspect_height_floor(box_style) => height.max(total),
        Some(height) => height,
        None => total,
    };
    let free = container - total;
    if content_align == Lines::Stretch && free > 0.0 {
        for line in &mut infos[..] {
            line.cross += free / count as f32;
        }
    }
    let safe_overflow = content_safe && total > container + 0.001;
    let (offset, extra) = if safe_overflow {
        (0.0, 0.0)
    } else {
        line_share(content_align, free, count)
    };
    let mut position = offset;
    for line in &mut infos[..] {
        line.top = if safe_overflow {
            position
        } else if wrap.reversed() {
            container - position - line.cross
        } else {
            position
        };
        position += line.cross + cross_gap + extra;
    }
    for (group, info) in groups.iter().zip(infos.iter()) {
        for &index in group {
            let mut end = item_end(flow, items, index);
            let style = styles.get(items[index].node);
            let outer = outer_height(&items[index], style, content.width);
            let margin_top = vertical_margin(style, PropertyId::MarginTop, content.width);
            let dy = match align_self(style, align) {
                Align::Start => {
                    if wrap.reversed() {
                        info.cross - outer
                    } else {
                        0.0
                    }
                }
                Align::End => {
                    if wrap.reversed() {
                        0.0
                    } else {
                        info.cross - outer
                    }
                }
                Align::Center => (info.cross - outer) / 2.0,
                Align::Baseline => line_extra[index],
                Align::Stretch => {
                    let item = items[index];
                    if matches!(item.declared_height, Some(Length::Auto) | None)
                        && !item.auto_top
                        && !item.auto_bottom
                    {
                        let margins = outer - item.height;
                        let target = (info.cross - margins).max(0.0);
                        if crate::aspect::read(style).is_some() || item.replaced {
                            if let Some(block) = flow.boxes.get_mut(item.start) {
                                block.height = target;
                            }
                            items[index].height = target;
                        } else if target > item.height + 0.001 {
                            relayout_stretched(
                                document, styles, flow, items, index, target, content, containing,
                            );
                            let item = items[index];
                            if let Some(block) = flow.boxes.get_mut(item.start) {
                                let target = item.main + item.metrics.horizontal_edges();
                                if (block.width - target).abs() > 0.5 {
                                    block.width = target;
                                }
                            }
                            end = item_end(flow, items, index);
                        }
                    }
                    0.0
                }
            };
            let item = items[index];
            move_item(flow, &item, end, 0.0, info.top + dy + margin_top);
        }
    }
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
    let reverse_main = axis.reversed() ^ rtl(box_style);
    let mut next_main = 0;
    let min_top = infos
        .iter()
        .map(|info| info.top)
        .fold(f32::INFINITY, f32::min);
    let max_top = infos
        .iter()
        .map(|info| info.top)
        .fold(f32::NEG_INFINITY, f32::max);
    let row_rule = crate::flex_style::rule(box_style, true);
    let cross_total = groups.len().saturating_sub(1);
    let junction_thickness = |top: f32, height: f32, above: bool| -> f32 {
        let Some(rule) = &row_rule else {
            return 0.0;
        };
        for index in 0..cross_total {
            let a = (content.y + infos[index].top, infos[index].cross);
            let b = (content.y + infos[index + 1].top, infos[index + 1].cross);
            let (start, stop) = if a.0 <= b.0 {
                (a.0 + a.1, b.0)
            } else {
                (b.0 + b.1, a.0)
            };
            let y = start.min(stop);
            let end = start.max(stop);
            let edge = if above { top } else { top + height };
            let target = if above { end } else { y };
            if (target - edge).abs() <= 0.01 {
                return rule.width_for(index, cross_total);
            }
        }
        0.0
    };
    let extents: Vec<(f32, f32)> = groups
        .iter()
        .zip(infos.iter())
        .map(|(_, info)| (content.y + info.top, info.cross))
        .collect();
    let column_over_row = box_style.is_some_and(|style| {
        style
            .get(zip_style::PropertyId::RuleOverlap)
            .trim()
            .eq_ignore_ascii_case("column-over-row")
    });
    let line_items = rules::LineItems {
        styles,
        items,
        base: content.width,
    };
    if column_over_row {
        rules::between_rows(
            flow,
            box_style,
            line_items,
            &groups,
            &extents,
            content.x,
            content.width,
        );
    }
    for (group, info) in groups.iter().zip(infos.iter()) {
        let top = content.y + info.top;
        let top_thickness = junction_thickness(top, info.cross, true);
        let bottom_thickness = junction_thickness(top, info.cross, false);
        rules::row_line(
            flow,
            box_style,
            line_items,
            group,
            rules::RowLine {
                top,
                height: info.cross,
                first: (info.top - min_top).abs() <= 0.01,
                last: (info.top - max_top).abs() <= 0.01,
                cross_gap,
                cross_top: top_thickness,
                cross_bottom: bottom_thickness,
                reverse: reverse_main,
                total: total_main,
            },
            &mut next_main,
        );
    }
    if !column_over_row {
        rules::between_rows(
            flow,
            box_style,
            line_items,
            &groups,
            &extents,
            content.x,
            content.width,
        );
    }
    container
}
