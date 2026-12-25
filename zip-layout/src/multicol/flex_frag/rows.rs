//! Row fragmenting of a flex container in a multi-column context.

use super::Columns;
use crate::*;

/// A flex line on the cross axis of a row flex container.
struct RowLine {
    top: f32,
    bottom: f32,
    items: Vec<usize>,
}

/// Groups the item boxes of a row flex container into its visual lines.
fn row_lines(items: &[BlockBox]) -> Vec<RowLine> {
    let mut lines: Vec<RowLine> = Vec::new();
    for (index, item) in items.iter().enumerate() {
        let found = lines
            .iter_mut()
            .find(|line| (line.top - item.y).abs() <= 0.6);
        if let Some(line) = found {
            line.bottom = line.bottom.max(item.y + item.height);
            line.items.push(index);
        } else {
            lines.push(RowLine {
                top: item.y,
                bottom: item.y + item.height,
                items: vec![index],
            });
        }
    }
    lines.sort_by(|a, b| a.top.total_cmp(&b.top));
    lines
}

/// Returns the horizontal rule that fills the gap after `line`.
fn gap_rule<'a>(rules: &'a [Rule], line: &RowLine, next: &RowLine) -> Option<&'a Rule> {
    rules.iter().find(|rule| {
        rule.horizontal && rule.y >= line.bottom - 0.6 && rule.y + rule.height <= next.top + 0.6
    })
}

/// Returns the geometric cross gap between two row lines.
fn line_gap(line: &RowLine, next: &RowLine) -> f32 {
    (next.top - line.bottom).max(0.0)
}

/// Packs row lines into fragments, returning the line indices of each fragment.
fn pack_rows(
    lines: &[RowLine],
    limit: f32,
    count: usize,
    fill_auto: bool,
) -> Option<Vec<Vec<usize>>> {
    if lines.is_empty() {
        return None;
    }
    if lines
        .iter()
        .any(|line| line.bottom - line.top > limit + 0.01)
    {
        return None;
    }
    let mut groups: Vec<Vec<usize>> = Vec::new();
    if fill_auto {
        let mut current: Vec<usize> = Vec::new();
        let mut used = 0.0;
        for (index, line) in lines.iter().enumerate() {
            let height = line.bottom - line.top;
            if current.is_empty() {
                used = height;
                current.push(index);
                continue;
            }
            let previous = &lines[*current.last().unwrap_or(&index)];
            let gap = line_gap(previous, line);
            if used + gap + height <= limit + 0.01 {
                used += gap + height;
                current.push(index);
            } else {
                groups.push(std::mem::take(&mut current));
                used = height;
                current.push(index);
            }
        }
        if !current.is_empty() {
            groups.push(current);
        }
    } else {
        let total = lines.len();
        let columns = count.min(total).max(1);
        let base = total / columns;
        let extra = total % columns;
        let mut start = 0;
        for column in 0..columns {
            let size = base + usize::from(column < extra);
            if size == 0 {
                continue;
            }
            let group: Vec<usize> = (start..start + size).collect();
            let mut used = 0.0;
            for (position, &index) in group.iter().enumerate() {
                used += lines[index].bottom - lines[index].top;
                if let Some(&next) = group.get(position + 1) {
                    used += line_gap(&lines[index], &lines[next]);
                }
            }
            if used > limit + 0.01 {
                return None;
            }
            groups.push(group);
            start += size;
        }
    }
    if groups.len() > count || groups.is_empty() {
        None
    } else {
        Some(groups)
    }
}

/// Fragments a row flex container with an automatic height by whole lines.
pub(super) fn layout_row(
    columns: Columns,
    container: &BlockBox,
    items: &[BlockBox],
    rules: &[Rule],
    column_over_row: bool,
    flow: &mut Flow<'_>,
) -> bool {
    let Columns {
        content,
        column_width,
        gap,
        count,
        fill_auto,
    } = columns;
    let border = container.border_width;
    let column_height = content.height.unwrap_or(container.height);
    let limit = (column_height - 2.0 * border).max(1.0);
    let lines = row_lines(items);
    let Some(groups) = pack_rows(&lines, limit, count, fill_auto) else {
        return false;
    };
    for (fragment, group) in groups.iter().enumerate() {
        let dx = fragment as f32 * (column_width + gap);
        let first_top = content.y + if fragment == 0 { border } else { 0.0 };
        let mut cursor = first_top;
        let mut line_tops: Vec<f32> = Vec::with_capacity(group.len());
        for (position, &index) in group.iter().enumerate() {
            let line = &lines[index];
            line_tops.push(cursor);
            cursor += line.bottom - line.top;
            if let Some(&next) = group.get(position + 1) {
                cursor += line_gap(line, &lines[next]);
            }
        }
        let mut box_fragment = *container;
        box_fragment.x += dx;
        box_fragment.y = content.y;
        box_fragment.height = if fragment == 0 {
            (cursor - content.y).max(0.0) + border
        } else {
            (cursor - content.y).max(0.0)
        };
        flow.boxes.push(box_fragment);
        let mut fragment_rules: Vec<Rule> = Vec::new();
        for (position, &index) in group.iter().enumerate() {
            let line = &lines[index];
            let dy = line_tops[position] - line.top;
            for &item in &line.items {
                let mut block = items[item];
                block.x += dx;
                block.y += dy;
                flow.boxes.push(block);
            }
            for rule in rules.iter().filter(|rule| !rule.horizontal) {
                if rule.y < line.bottom - 0.01 && rule.y + rule.height > line.top + 0.01 {
                    let mut copy = *rule;
                    copy.x += dx;
                    copy.y += dy;
                    if position + 1 == group.len() {
                        let new_bottom = line_tops[position] + (line.bottom - line.top);
                        copy.height = (copy.y + copy.height).min(new_bottom) - copy.y;
                    }
                    fragment_rules.push(copy);
                }
            }
            if let Some(&next) = group.get(position + 1) {
                let next_line = &lines[next];
                if let Some(rule) = gap_rule(rules, line, next_line) {
                    let mut copy = *rule;
                    copy.x += dx;
                    copy.y += dy;
                    fragment_rules.push(copy);
                }
            }
        }
        if column_over_row {
            for rule in fragment_rules.iter().filter(|rule| rule.horizontal) {
                flow.rules.push(*rule);
            }
            for rule in fragment_rules.iter().filter(|rule| !rule.horizontal) {
                flow.rules.push(*rule);
            }
        } else {
            flow.rules.extend(fragment_rules);
        }
    }
    true
}
