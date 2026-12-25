//! Line breaking for a wrapping column container.

use crate::flex::items::{Item, vertical_outer};
use zip_style::ComputedStyles;

/// Breaks the items into lines from their measured heights.
///
/// A line takes an item when its height and the row gap still fit the content
/// height. Without a height there is nothing to break against.
pub(super) fn break_lines(
    items: &[Item],
    styles: &ComputedStyles<'_>,
    base: f32,
    available: Option<f32>,
    gap: f32,
) -> Vec<Vec<usize>> {
    let Some(available) = available else {
        return vec![(0..items.len()).collect()];
    };
    let mut groups: Vec<Vec<usize>> = Vec::new();
    let mut used = 0.0f32;
    for (index, item) in items.iter().enumerate() {
        let outer = vertical_outer(styles.get(item.node), item, base);
        let overflows = match groups.last() {
            Some(group) => !group.is_empty() && used + gap + outer > available + 0.01,
            None => false,
        };
        if let Some(group) = groups.last_mut() {
            if overflows {
                groups.push(vec![index]);
                used = outer;
            } else {
                if !group.is_empty() {
                    used += gap;
                }
                group.push(index);
                used += outer;
            }
        } else {
            groups.push(vec![index]);
            used = outer;
        }
    }
    groups
}

/// Splits the items into the fewest lines with the smallest maximum height.
///
/// `balance` asks the lines to be similar in height rather than packed full.
/// Every candidate line count gets an even split of the items; the first split
/// whose lines fit the content height wins.
pub(super) fn balance_lines(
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
    let height = |index: usize| vertical_outer(styles.get(items[index].node), &items[index], base);
    for lines in min_lines.clamp(1, count)..=count {
        let share = count.div_ceil(lines);
        let mut groups: Vec<Vec<usize>> = Vec::new();
        let mut fits = true;
        for group in (0..count).collect::<Vec<_>>().chunks(share) {
            let used: f32 = group.iter().map(|&index| height(index)).sum::<f32>()
                + gap * group.len().saturating_sub(1) as f32;
            if used > available + 0.01 {
                fits = false;
                break;
            }
            groups.push(group.to_vec());
        }
        if fits {
            return groups;
        }
    }
    vec![(0..count).collect()]
}

/// Splits the items into `lines` columns of similar height when the container
/// height is automatic: the partition minimizes the tallest column, then the
/// total line width, keeping item order.
pub(super) fn auto_balance_lines(
    items: &[Item],
    styles: &ComputedStyles<'_>,
    base: f32,
    gap: f32,
    min_lines: usize,
) -> Vec<Vec<usize>> {
    let count = items.len();
    if count == 0 {
        return Vec::new();
    }
    let lines = min_lines.clamp(1, count);
    if lines >= count || count > 64 {
        return (0..count).map(|index| vec![index]).collect();
    }
    let heights: Vec<f32> = items
        .iter()
        .map(|item| vertical_outer(styles.get(item.node), item, base).max(0.0))
        .collect();
    let widths: Vec<f32> = items
        .iter()
        .map(|item| {
            let style = styles.get(item.node);
            let edges = item.metrics.horizontal_edges();
            let margins = item.metrics.margin_left + crate::flex_style::right_margin(style, base);
            item.metrics.content_width + edges + margins
        })
        .collect();
    let group = |start: usize, end: usize| -> (f32, f32) {
        let height =
            heights[start..end].iter().sum::<f32>() + gap * (end - start).saturating_sub(1) as f32;
        let width = widths[start..end].iter().copied().fold(0.0f32, f32::max);
        (height, width)
    };
    type Choice = (f32, f32, Vec<Vec<usize>>);
    let mut best: Vec<Vec<Option<Choice>>> = vec![vec![None; count + 1]; lines + 1];
    best[0][0] = Some((0.0, 0.0, Vec::new()));
    for k in 1..=lines {
        for end in 1..=count {
            let mut chosen: Option<Choice> = None;
            for (start, slot) in best[k - 1].iter().enumerate().take(end) {
                let Some((previous_height, previous_width, previous_groups)) = slot else {
                    continue;
                };
                if start == end {
                    continue;
                }
                let (height, width) = group(start, end);
                let candidate = (previous_height.max(height), previous_width + width, {
                    let mut groups = previous_groups.clone();
                    groups.push((start..end).collect());
                    groups
                });
                let better = match &chosen {
                    None => true,
                    Some(old) => {
                        if (candidate.0 - old.0).abs() > 0.001 {
                            candidate.0 < old.0
                        } else {
                            candidate.1 < old.1
                        }
                    }
                };
                if better {
                    chosen = Some(candidate);
                }
            }
            best[k][end] = chosen;
        }
    }
    best[lines][count]
        .take()
        .map(|(_, _, groups)| groups)
        .unwrap_or_else(|| (0..count).map(|index| vec![index]).collect())
}
