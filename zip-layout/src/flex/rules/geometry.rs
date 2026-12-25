//! Gap geometry helpers for the flex container rules.

use super::super::items::Item;
use super::{RowLine, RuleAxis};
use crate::flex_style::{GapRule, RuleInset};
use crate::*;
use zip_style::{ComputedStyle, ComputedStyles};

/// The margin box of one item along the gap axis: its two edges.
pub(super) type Span = (f32, f32);

/// Returns one margin of an item, with `auto` counting as zero.
fn margin(style: Option<&ComputedStyle<'_>>, property: PropertyId, base: f32) -> f32 {
    match length(style, property) {
        Some(Length::Auto) | None => 0.0,
        Some(declared) => declared.resolve(base).map_or(0.0, |value| value.max(0.0)),
    }
}

/// Returns the horizontal margin edges of the visible items of one line.
pub(super) fn horizontal_spans(
    flow: &Flow<'_>,
    styles: &ComputedStyles<'_>,
    items: &[Item],
    indices: &[usize],
    base: f32,
) -> Vec<Span> {
    let mut spans: Vec<Span> = indices
        .iter()
        .filter_map(|&index| items.get(index))
        .filter(|item| !item.collapsed)
        .filter_map(|item| {
            let block = flow.boxes.get(item.start)?;
            let style = styles.get(item.node);
            let left = block.x - margin(style, PropertyId::MarginLeft, base);
            let right = block.x + block.width + margin(style, PropertyId::MarginRight, base);
            Some((left, right))
        })
        .collect();
    spans.sort_by(|a, b| a.0.total_cmp(&b.0));
    spans
}

/// Returns the vertical margin edges of the visible items of one line.
pub(super) fn vertical_spans(
    flow: &Flow<'_>,
    styles: &ComputedStyles<'_>,
    items: &[Item],
    indices: &[usize],
    base: f32,
) -> Vec<Span> {
    let mut spans: Vec<Span> = indices
        .iter()
        .filter_map(|&index| items.get(index))
        .filter(|item| !item.collapsed)
        .filter_map(|item| {
            let block = flow.boxes.get(item.start)?;
            let style = styles.get(item.node);
            let top = block.y - margin(style, PropertyId::MarginTop, base);
            let bottom = block.y + block.height + margin(style, PropertyId::MarginBottom, base);
            Some((top, bottom))
        })
        .collect();
    spans.sort_by(|a, b| a.0.total_cmp(&b.0));
    spans
}

/// Resolves a cap inset: a percentage has no perpendicular gap at a cap.
fn cap_inset(inset: RuleInset) -> f32 {
    match inset {
        RuleInset::OverlapJoin => 0.0,
        other => other.resolve(None),
    }
}

/// Resolves a junction inset against the perpendicular gap and rule width.
fn junction_inset(inset: RuleInset, cross_gap: f32, cross_thickness: f32) -> f32 {
    match inset {
        RuleInset::OverlapJoin => -(cross_gap / 2.0 + cross_thickness / 2.0),
        other => other.resolve(Some(cross_gap)),
    }
}

/// Pushes the vertical rules between adjacent spans of one row line.
pub(super) fn column_rules(
    rules: &mut Vec<Rule>,
    rule: &GapRule,
    spans: &[Span],
    line: RowLine,
    next: &mut usize,
) {
    let top_inset = if line.first {
        cap_inset(rule.cap_start)
    } else {
        junction_inset(rule.junction_start, line.cross_gap, line.cross_top)
    };
    let bottom_inset = if line.last {
        cap_inset(rule.cap_end)
    } else {
        junction_inset(rule.junction_end, line.cross_gap, line.cross_bottom)
    };
    let top = line.top + top_inset;
    let bottom = line.top + line.height - bottom_inset;
    let height = (bottom - top).max(0.0);
    let line_gaps = spans.len().saturating_sub(1);
    let base = *next;
    *next += line_gaps;
    for (index, pair) in spans.windows(2).enumerate() {
        let [first, second] = pair else {
            continue;
        };
        let (x, width) = gap(first.1, second.0);
        let placement = if line.reverse {
            line_gaps.saturating_sub(1) - index
        } else {
            index
        };
        let ordinal = base + placement;
        rules.push(Rule {
            x,
            y: top,
            width,
            height,
            horizontal: false,
            line_width: rule.width_for(ordinal, line.total),
            color: rule.color_for(ordinal, line.total),
            style: rule.style,
        });
    }
}

/// Merges perpendicular gap spans clipped to the rule span.
fn cuts(crosses: &[Span], x: f32, right: f32) -> Vec<Span> {
    let mut cuts: Vec<Span> = crosses
        .iter()
        .filter_map(|&(start, stop)| {
            let start = start.max(x);
            let stop = stop.min(right);
            (stop > start + 0.01).then_some((start, stop))
        })
        .collect();
    cuts.sort_by(|a, b| a.0.total_cmp(&b.0));
    let mut merged: Vec<Span> = Vec::new();
    for (start, stop) in cuts {
        if let Some(last) = merged.last_mut() {
            if start <= last.1 + 0.01 {
                last.1 = last.1.max(stop);
                continue;
            }
        }
        merged.push((start, stop));
    }
    merged
}

/// Builds the rule segments between the perpendicular gaps.
///
/// Each segment carries the width of the gap before it and after it, which
/// is the percentage basis of its junction insets.
fn segments(x: f32, right: f32, cuts: &[Span]) -> Vec<(f32, f32, Option<f32>, Option<f32>)> {
    if cuts.is_empty() {
        return vec![(x, right, None, None)];
    }
    let mut out = Vec::new();
    let first = cuts[0];
    if first.0 > x + 0.01 {
        out.push((x, first.0, None, Some(first.1 - first.0)));
    }
    for pair in cuts.windows(2) {
        let [left, right_cut] = pair else {
            continue;
        };
        if right_cut.0 > left.1 + 0.01 {
            out.push((
                left.1,
                right_cut.0,
                Some(left.1 - left.0),
                Some(right_cut.1 - right_cut.0),
            ));
        }
    }
    let last = cuts[cuts.len() - 1];
    if right > last.1 + 0.01 {
        out.push((last.1, right, Some(last.1 - last.0), None));
    }
    out
}

/// Pushes the horizontal rules of the spaces between lines.
///
/// Returns the next global gap ordinal after the gaps of this call.
pub(super) fn row_rules(
    rules: &mut Vec<Rule>,
    rule: &GapRule,
    gaps: &[Span],
    cross_sets: &[Vec<Span>],
    base: usize,
    axis: RuleAxis,
) -> usize {
    let x = axis.start;
    let width = axis.length;
    let right = x + width;
    let count = gaps.len();
    for (gap_index, &(start, stop)) in gaps.iter().enumerate() {
        let empty = Vec::new();
        let crosses = cross_sets.get(gap_index).unwrap_or(&empty);
        let cuts = if rule.break_intersection && !rule.overlap_join() {
            cuts(crosses, x, right)
        } else {
            Vec::new()
        };
        let pieces = segments(x, right, &cuts);
        let last = pieces.len().saturating_sub(1);
        let (y, height) = gap(start, stop);
        let placement = if axis.reverse {
            count.saturating_sub(1) - gap_index
        } else {
            gap_index
        };
        let ordinal = base + placement;
        let color = rule.color_for(ordinal, axis.total);
        let line_width = rule.width_for(ordinal, axis.total);
        for (index, &(start_pos, stop_pos, left_gap, right_gap)) in pieces.iter().enumerate() {
            let start_inset = if index == 0 {
                cap_inset(rule.cap_start)
            } else {
                rule.junction_start.resolve(left_gap)
            };
            let end_inset = if index == last {
                cap_inset(rule.cap_end)
            } else {
                rule.junction_end.resolve(right_gap)
            };
            let left = start_pos + start_inset;
            let end = stop_pos - end_inset;
            if end <= left + 0.01 {
                continue;
            }
            rules.push(Rule {
                x: left,
                y,
                width: end - left,
                height,
                horizontal: true,
                line_width,
                color,
                style: rule.style,
            });
        }
    }
    base + count
}

/// Returns one gap from the edge of the first box to the edge of the second.
///
/// A gap of zero keeps its middle; an overlap swaps its edges, so the recorded
/// rectangle is always positive and its centre is the point between the boxes.
pub(super) fn gap(first: f32, second: f32) -> (f32, f32) {
    if second >= first {
        (first, second - first)
    } else {
        (second, first - second)
    }
}
