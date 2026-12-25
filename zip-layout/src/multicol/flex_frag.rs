//! Fragmentation of a flex container inside a multi-column container.
//!
//! A row flex container with an automatic height packs its whole lines into
//! each fragment. A column flex container cuts its main axis at the fragment
//! boundaries and repacks the visible item pieces of every flex line. A flex
//! container that has a definite height, or a line taller than the fragment,
//! falls back to the plain strip cut of the multi-column pass.

use crate::flex_style::{Axis, Wrap};
use crate::*;
use zip_style::{ComputedStyle, ComputedStyles};

mod rows;

use rows::layout_row;

/// A fragment of one column flex line.
struct ColumnLine {
    x: f32,
}

/// The geometry of the column fragments of one flex container.
#[derive(Clone, Copy)]
pub(super) struct Columns {
    /// The content box of the multi-column container.
    pub(super) content: ContentRect,
    /// Width of one column fragment.
    pub(super) column_width: f32,
    /// Gap between adjacent columns.
    pub(super) gap: f32,
    /// Number of column fragments.
    pub(super) count: usize,
    /// True when the fragments fill the available height.
    pub(super) fill_auto: bool,
}

/// The placement of one column flex line in one fragment.
#[derive(Clone, Copy)]
struct LinePlacement {
    /// Horizontal shift of the fragment.
    x_offset: f32,
    /// Left edge of the line inside the fragment.
    new_x: f32,
    /// Width the stretched line takes, when the container stretches its lines.
    new_width: Option<f32>,
    /// Top edge of the fragment.
    top: f32,
    /// Bottom edge of the fragment.
    bottom: f32,
    /// Top cursor of the first item in the fragment.
    cursor_start: f32,
}

/// Reports whether the flex container declares a used height.
fn definite_height(style: Option<&ComputedStyle<'_>>) -> bool {
    !matches!(length(style, PropertyId::Height), Some(Length::Auto) | None)
}

/// Finds the item on the right of a vertical rule for row-rule clipping.
fn right_item<'a>(items: &'a [BlockBox], rule: &Rule) -> Option<&'a BlockBox> {
    let edge = rule.x + rule.width;
    items
        .iter()
        .filter(|item| {
            item.x >= edge - 0.6
                && item.y < rule.y + rule.height - 0.01
                && item.y + item.height > rule.y + 0.01
        })
        .min_by(|a, b| a.x.total_cmp(&b.x))
}

/// Keeps a vertical rule of a row flex container only when the item to its
/// right has a piece inside the fragment `[top, bottom]`.
fn clip_vertical(rule: &Rule, items: &[BlockBox], top: f32, bottom: f32) -> Option<(f32, f32)> {
    let item = right_item(items, rule)?;
    if item.y + item.height <= top + 0.01 || item.y >= bottom - 0.01 {
        return None;
    }
    Some((rule.y, rule.y + rule.height))
}

/// Lays out one line of a column flex container in one fragment.
fn layout_column_line(
    line: &ColumnLine,
    group: &[usize],
    items: &[BlockBox],
    rules: &[Rule],
    placement: LinePlacement,
    flow: &mut Flow<'_>,
) {
    let LinePlacement {
        x_offset,
        new_x,
        new_width,
        top,
        bottom,
        cursor_start,
    } = placement;
    let mut cursor = cursor_start;
    let mut previous_end: Option<f32> = None;
    for &index in group {
        let item = &items[index];
        let start = item.y.max(top);
        let end = (item.y + item.height).min(bottom);
        if end - start <= 0.01 {
            continue;
        }
        if let Some(previous) = previous_end {
            let gap = (item.y - previous).max(0.0);
            if gap > 0.01 {
                if let Some(rule) = rules.iter().find(|rule| {
                    rule.horizontal
                        && (rule.x - line.x).abs() <= 0.6
                        && rule.y >= previous - 0.6
                        && rule.y + rule.height <= item.y + 0.6
                        && rule.y >= top - 0.6
                        && rule.y + rule.height <= bottom + 0.6
                }) {
                    let mut copy = *rule;
                    copy.x = x_offset + new_x;
                    if let Some(width) = new_width {
                        let right = (copy.x + width).round();
                        copy.width = (right - copy.x.round()).max(0.0);
                    }
                    copy.y = cursor;
                    flow.rules.push(copy);
                }
                cursor += gap;
            }
        }
        let mut block = *item;
        block.x += x_offset;
        block.y = cursor;
        block.height = end - start;
        flow.boxes.push(block);
        cursor += end - start;
        previous_end = Some(item.y + item.height);
    }
}

/// Fragments a column flex container with a definite height, repacking items.
fn layout_column(
    columns: Columns,
    container: &BlockBox,
    items: &[BlockBox],
    rules: &[Rule],
    stretch: bool,
    cross_gap: f32,
    flow: &mut Flow<'_>,
) -> bool {
    let Columns {
        content,
        column_width,
        gap,
        count,
        fill_auto,
    } = columns;
    let total_height = container.height.max(1.0);
    let column_height = content.height.unwrap_or(total_height);
    let fragment_height = if fill_auto {
        column_height.max(1.0)
    } else {
        column_height.min((total_height / count as f32).max(1.0))
    };
    let fragments = ((total_height / fragment_height).ceil() as usize).clamp(1, count);
    let mut xs: Vec<f32> = Vec::new();
    for item in items {
        if !xs.iter().any(|x| (x - item.x).abs() <= 0.6) {
            xs.push(item.x);
        }
    }
    xs.sort_by(|a, b| a.total_cmp(b));
    let lines: Vec<ColumnLine> = xs.iter().map(|&x| ColumnLine { x }).collect();
    let inner = (container.width - 2.0 * container.border_width).max(0.0);
    let line_width = if stretch && lines.len() > 1 {
        ((inner - cross_gap * (lines.len().saturating_sub(1)) as f32) / lines.len() as f32).max(0.0)
    } else {
        inner
    };
    let mut verticals: Vec<Rule> = rules
        .iter()
        .copied()
        .filter(|rule| !rule.horizontal)
        .collect();
    verticals.sort_by(|a, b| a.x.total_cmp(&b.x));
    let bottom = container.y + total_height;
    for index in 0..fragments {
        let top = content.y + index as f32 * fragment_height;
        let bottom = (top + fragment_height).min(bottom);
        let dx = index as f32 * (column_width + gap);
        let mut box_fragment = *container;
        box_fragment.x += dx;
        box_fragment.y = content.y;
        box_fragment.height = (bottom - top).max(0.0);
        flow.boxes.push(box_fragment);
        for (position, rule) in verticals.iter().enumerate() {
            let start = rule.y.max(top);
            let end = (rule.y + rule.height).min(bottom);
            if end - start <= 0.01 {
                continue;
            }
            let mut copy = *rule;
            if stretch && lines.len() > 1 {
                copy.x = dx
                    + content.x
                    + container.border_width
                    + position as f32 * (line_width + cross_gap)
                    + line_width;
            } else {
                copy.x += dx;
            }
            copy.y = start - top;
            copy.height = end - start;
            flow.rules.push(copy);
        }
        for (line_index, line) in lines.iter().enumerate() {
            let group: Vec<usize> = items
                .iter()
                .enumerate()
                .filter(|(_, item)| {
                    (item.x - line.x).abs() <= 0.6
                        && item.y + item.height > top + 0.01
                        && item.y < bottom - 0.01
                })
                .map(|(position, _)| position)
                .collect();
            if group.is_empty() {
                continue;
            }
            let mut ordered = group;
            ordered.sort_by(|&a, &b| items[a].y.total_cmp(&items[b].y));
            let line_rules: Vec<Rule> = rules
                .iter()
                .copied()
                .filter(|rule| rule.horizontal && (rule.x - line.x).abs() <= 0.6)
                .collect();
            let cursor = if index == 0 {
                content.y + container.border_width
            } else {
                content.y
            };
            let new_x = if stretch && lines.len() > 1 {
                content.x + container.border_width + line_index as f32 * (line_width + cross_gap)
            } else {
                line.x
            };
            layout_column_line(
                line,
                &ordered,
                items,
                &line_rules,
                LinePlacement {
                    x_offset: dx,
                    new_x,
                    new_width: (stretch && lines.len() > 1).then_some(line_width),
                    top,
                    bottom,
                    cursor_start: cursor,
                },
                flow,
            );
        }
    }
    true
}

/// Fragments a single flex child of a multi-column container when possible.
pub(super) fn fragment(
    styles: &ComputedStyles<'_>,
    node: zip_dom::NodeId,
    columns: Columns,
    stretch: bool,
    boxes: &[BlockBox],
    rules: &[Rule],
    flow: &mut Flow<'_>,
) -> bool {
    let flex_style = styles.get(node);
    if !flex::is_flex(flex_style) {
        return false;
    }
    let Some(container) = boxes.first() else {
        return false;
    };
    let items = &boxes[1..];
    if items.is_empty() {
        return false;
    }
    let axis = Axis::read(flex_style);
    if !Wrap::read(flex_style).wraps() {
        return false;
    }
    if axis.is_row() {
        if definite_height(flex_style) {
            return false;
        }
        let column_over_row = flex_style.is_some_and(|style| {
            style
                .get(PropertyId::RuleOverlap)
                .trim()
                .eq_ignore_ascii_case("column-over-row")
        });
        layout_row(columns, container, items, rules, column_over_row, flow)
    } else {
        if axis.reversed() {
            return false;
        }
        let cross_gap = crate::flex_style::gap(flex_style, true, columns.column_width, None);
        layout_column(columns, container, items, rules, stretch, cross_gap, flow)
    }
}

/// Truncates the cross-axis gaps of a row flex container at fragmentainer
/// boundaries.
///
/// `items` are the flex item boxes in document order. A gap between two row
/// lines that crosses a fragment boundary does not push the next line into a
/// later fragment: the next line moves to the start of the fragment after the
/// previous line.
pub(super) fn truncate_row_gaps(items: &mut [BlockBox], content_y: f32, fragment_height: f32) {
    if fragment_height <= 0.0 || items.len() < 2 {
        return;
    }
    let mut lines: Vec<(f32, f32)> = Vec::new();
    for item in items.iter() {
        if let Some(line) = lines.iter_mut().find(|line| (line.0 - item.y).abs() <= 0.5) {
            line.1 = line.1.max(item.y + item.height);
        } else {
            lines.push((item.y, item.y + item.height));
        }
    }
    lines.sort_by(|a, b| a.0.total_cmp(&b.0));
    let mut shift = 0.0f32;
    let mut changes: Vec<(f32, f32)> = Vec::new();
    for pair in lines.windows(2) {
        let previous_bottom = pair[0].1 + shift;
        let original_top = pair[1].0;
        let mut top = original_top + shift;
        let previous_rel = previous_bottom - content_y;
        let top_rel = top - content_y;
        let previous_fragment = (previous_rel / fragment_height).floor();
        let next_fragment = ((top_rel - 0.01) / fragment_height).floor();
        if next_fragment > previous_fragment {
            // The gap crosses a fragmentainer break: cut it away, so the next
            // line starts right after the previous line.
            let delta = previous_bottom - top;
            shift += delta;
            top = previous_bottom;
            changes.push((original_top, top - original_top));
        } else if (top - original_top).abs() > 0.01 {
            changes.push((original_top, top - original_top));
        }
    }
    for item in items.iter_mut() {
        if let Some(&(_, delta)) = changes
            .iter()
            .find(|&&(original, _)| (item.y - original).abs() <= 0.5)
        {
            item.y += delta;
        }
    }
}

/// Exposes the clipping helper to the generic strip pass.
pub(super) fn clip_rule(
    rule: &Rule,
    items: &[BlockBox],
    top: f32,
    bottom: f32,
) -> Option<(f32, f32)> {
    clip_vertical(rule, items, top, bottom)
}
