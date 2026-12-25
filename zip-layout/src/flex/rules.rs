//! The gap rules of a flex container: their gaps and their geometry.
//!
//! A rule is painted in the gap between two items of one line (a column rule,
//! vertical) or between two lines (a row rule, horizontal). The layout records
//! the rectangle of each gap and the line style; the painter centres the line
//! of the rule inside that rectangle. A gap is measured between the margin
//! boxes of its two neighbours, so a space shared by `justify-content` or
//! `align-content` is part of the gap, as the reference pages expect.
//!
//! `flow.rules` carries one entry per gap that has a rule on its axis. The
//! caller decides the axis: a row line pushes column rules, and the spaces
//! between row lines push row rules. A column container does the reverse.

use super::items::Item;

mod geometry;

use crate::*;
use geometry::{Span, column_rules, gap, horizontal_spans, row_rules, vertical_spans};
use zip_style::{ComputedStyle, ComputedStyles};

/// The styles and items that one gap-rule pass reads.
#[derive(Clone, Copy)]
pub(super) struct LineItems<'a, 'b> {
    /// The computed styles of the page nodes.
    pub(super) styles: &'a ComputedStyles<'b>,
    /// The items of the container.
    pub(super) items: &'a [Item],
    /// Main-axis size that resolves the item margins.
    pub(super) base: f32,
}

/// The cross-axis geometry of one row line whose column rules are built.
#[derive(Clone, Copy)]
pub(super) struct RowLine {
    /// Top edge of the line.
    pub(super) top: f32,
    /// Height of the line.
    pub(super) height: f32,
    /// True for the first line of the container.
    pub(super) first: bool,
    /// True for the last line of the container.
    pub(super) last: bool,
    /// Width of the gap between adjacent lines.
    pub(super) cross_gap: f32,
    /// Thickness of the rule above the line.
    pub(super) cross_top: f32,
    /// Thickness of the rule below the line.
    pub(super) cross_bottom: f32,
    /// True when the cross-axis order is reversed.
    pub(super) reverse: bool,
    /// Number of gaps along the main axis.
    pub(super) total: usize,
}

/// The span and gap ordinal order of one rule-building pass.
pub(super) struct RuleAxis {
    /// Start of the rule span along the line.
    pub(super) start: f32,
    /// Length of the rule span.
    pub(super) length: f32,
    /// True when the gap ordinals run from the end to the start.
    pub(super) reverse: bool,
    /// Number of gaps along the other axis.
    pub(super) total: usize,
}

/// The geometry of one column line whose row rules are built.
pub(super) struct ColumnLine {
    /// Left edge of the line.
    pub(super) start: f32,
    /// Width of the line.
    pub(super) width: f32,
    /// True when the gap ordinals run from the end to the start.
    pub(super) reverse: bool,
    /// Number of gaps along the column axis.
    pub(super) total: usize,
}

/// Pushes the column rules of one row line into the flow.
pub(super) fn row_line(
    flow: &mut Flow<'_>,
    container: Option<&ComputedStyle<'_>>,
    line_items: LineItems<'_, '_>,
    indices: &[usize],
    line: RowLine,
    next: &mut usize,
) {
    let rule = crate::flex_style::rule(container, false);
    let Some(rule) = rule else {
        return;
    };
    let spans = horizontal_spans(
        flow,
        line_items.styles,
        line_items.items,
        indices,
        line_items.base,
    );
    column_rules(flow.rules, &rule, &spans, line, next);
}

/// Pushes the row rules between adjacent row lines into the flow.
pub(super) fn between_rows(
    flow: &mut Flow<'_>,
    container: Option<&ComputedStyle<'_>>,
    line_items: LineItems<'_, '_>,
    groups: &[Vec<usize>],
    lines: &[(f32, f32)],
    x: f32,
    width: f32,
) {
    let rule = crate::flex_style::rule(container, true);
    let Some(rule) = rule else {
        return;
    };
    let entries: Vec<(f32, f32, Vec<Span>)> = lines
        .iter()
        .zip(groups.iter())
        .map(|(&(top, height), group)| {
            let spans = horizontal_spans(
                flow,
                line_items.styles,
                line_items.items,
                group,
                line_items.base,
            );
            let mut gaps = Vec::new();
            for pair in spans.windows(2) {
                let [first, second] = pair else {
                    continue;
                };
                if second.0 > first.1 + 0.01 {
                    gaps.push((first.1, second.0));
                }
            }
            gaps.sort_by(|a, b| a.0.total_cmp(&b.0));
            (top, top + height, gaps)
        })
        .collect();
    let gaps: Vec<Span> = entries
        .windows(2)
        .map(|pair| {
            if pair[0].0 <= pair[1].0 {
                (pair[0].1, pair[1].0)
            } else {
                (pair[1].1, pair[0].0)
            }
        })
        .collect();
    let cross_sets: Vec<Vec<Span>> = entries
        .windows(2)
        .map(|pair| {
            let mut crosses = pair[0].2.clone();
            crosses.extend_from_slice(&pair[1].2);
            crosses.sort_by(|a, b| a.0.total_cmp(&b.0));
            crosses
        })
        .collect();
    let total = gaps.len();
    row_rules(
        flow.rules,
        &rule,
        &gaps,
        &cross_sets,
        0,
        RuleAxis {
            start: x,
            length: width,
            reverse: false,
            total,
        },
    );
}

/// Pushes the row rules of one column line into the flow.
pub(super) fn column_line(
    flow: &mut Flow<'_>,
    container: Option<&ComputedStyle<'_>>,
    line_items: LineItems<'_, '_>,
    indices: &[usize],
    line: ColumnLine,
    next: &mut usize,
) {
    let rule = crate::flex_style::rule(container, true);
    let Some(rule) = rule else {
        return;
    };
    let spans = vertical_spans(
        flow,
        line_items.styles,
        line_items.items,
        indices,
        line_items.base,
    );
    let gaps: Vec<Span> = spans
        .windows(2)
        .map(|pair| (pair[0].1, pair[1].0))
        .collect();
    let base_index = *next;
    *next = row_rules(
        flow.rules,
        &rule,
        &gaps,
        &[],
        base_index,
        RuleAxis {
            start: line.start,
            length: line.width,
            reverse: line.reverse,
            total: line.total,
        },
    );
}

/// Pushes the column rules between adjacent column lines into the flow.
pub(super) fn between_columns(
    flow: &mut Flow<'_>,
    container: Option<&ComputedStyle<'_>>,
    lines: &[(f32, f32)],
    top: f32,
    height: f32,
) {
    let rule = crate::flex_style::rule(container, false);
    let Some(rule) = rule else {
        return;
    };
    let gaps: Vec<Span> = lines
        .windows(2)
        .map(|pair| {
            if pair[0].0 <= pair[1].0 {
                (pair[0].0 + pair[0].1, pair[1].0)
            } else {
                (pair[1].0 + pair[1].1, pair[0].0)
            }
        })
        .collect();
    let total = gaps.len();
    for (index, (start, end)) in gaps.into_iter().enumerate() {
        let (x, width) = gap(start, end);
        flow.rules.push(Rule {
            x,
            y: top,
            width,
            height,
            horizontal: false,
            line_width: rule.width_for(index, total),
            color: rule.color_for(index, total),
            style: rule.style,
        });
    }
}
