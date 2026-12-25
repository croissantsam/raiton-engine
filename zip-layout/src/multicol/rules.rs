//! Column and row rule painting of a multi-column container.

use super::config::{relative_rule_shift, rule_width};
use crate::*;
use zip_style::ComputedStyle;

/// Emits the column and row rules of a multi-column container.
#[allow(clippy::too_many_arguments)]
pub(super) fn draw_rules(
    style: Option<&ComputedStyle<'_>>,
    content: ContentRect,
    wraps: bool,
    fragments: usize,
    columns_per_row: usize,
    count: usize,
    column_width: f32,
    gap: f32,
    row_gap: f32,
    fragment_height: f32,
    used_height: f32,
    total_height: f32,
    flow: &mut Flow<'_>,
) {
    let (rx, ry) = relative_rule_shift(style, content);
    if let Some(rule) = flex_style::rule(style, false) {
        if wraps {
            let rows = fragments.div_ceil(columns_per_row).max(1);
            let cap_top = rule.cap_start.resolve(Some(row_gap));
            let cap_bottom = rule.cap_end.resolve(Some(row_gap));
            let join_top = rule.junction_start.resolve(Some(row_gap));
            let join_bottom = rule.junction_end.resolve(Some(row_gap));
            for row in 0..rows {
                let row_start = row * columns_per_row;
                let cols = fragments.saturating_sub(row_start).min(columns_per_row);
                let top = content.y + row as f32 * (fragment_height + row_gap) + ry;
                let inset_top = if row == 0 { cap_top } else { join_top };
                let inset_bottom = if row + 1 == rows {
                    cap_bottom
                } else {
                    join_bottom
                };
                let height = fragment_height - inset_top - inset_bottom;
                if height <= 0.0 {
                    continue;
                }
                for index in 0..cols.saturating_sub(1) {
                    let left = content.x + (index + 1) as f32 * column_width + index as f32 * gap;
                    let thickness = rule_width(style, &rule, index, cols);
                    if thickness <= 0.0 {
                        continue;
                    }
                    let width = gap.max(thickness);
                    flow.rules.push(Rule {
                        x: left + (gap - width) / 2.0 + rx,
                        y: top + inset_top,
                        width,
                        height,
                        horizontal: false,
                        line_width: thickness,
                        color: rule.color_for(index, cols.saturating_sub(1)),
                        style: rule.style,
                    });
                }
            }
        } else {
            let rule_height = content.height.unwrap_or(used_height.min(total_height));
            let inset_top = rule.cap_start.resolve(None);
            let inset_bottom = rule.cap_end.resolve(None);
            let height = rule_height - inset_top - inset_bottom;
            for index in 0..count.saturating_sub(1) {
                let left = content.x + (index + 1) as f32 * column_width + index as f32 * gap;
                let thickness = rule_width(style, &rule, index, count);
                if thickness <= 0.0 || height <= 0.0 {
                    continue;
                }
                let width = gap.max(thickness);
                flow.rules.push(Rule {
                    x: left + (gap - width) / 2.0 + rx,
                    y: content.y + ry + inset_top,
                    width,
                    height,
                    horizontal: false,
                    line_width: thickness,
                    color: rule.color_for(index, count - 1),
                    style: rule.style,
                });
            }
        }
    }
    if wraps && let Some(rule) = flex_style::rule(style, true) {
        let rows = fragments.div_ceil(columns_per_row).max(1);
        for index in 0..rows.saturating_sub(1) {
            let thickness = rule.width_for(index, rows.saturating_sub(1));
            if thickness <= 0.0 {
                continue;
            }
            let row_start = (index + 1) * columns_per_row;
            let below = fragments.saturating_sub(row_start).min(columns_per_row);
            let span = columns_per_row.min(below).max(1);
            let span_width = span as f32 * column_width + span.saturating_sub(1) as f32 * gap;
            let height = row_gap.max(thickness);
            let inset_left = rule.cap_start.resolve(Some(gap));
            let inset_right = rule.cap_end.resolve(Some(gap));
            let width = span_width - inset_left - inset_right;
            if width <= 0.0 {
                continue;
            }
            let top = content.y
                + (index + 1) as f32 * fragment_height
                + index as f32 * row_gap
                + (row_gap - height) / 2.0
                + ry;
            flow.rules.push(Rule {
                x: content.x + rx + inset_left,
                y: top,
                width,
                height,
                horizontal: true,
                line_width: thickness,
                color: rule.color_for(index, rows.saturating_sub(1)),
                style: rule.style,
            });
        }
    }
}
