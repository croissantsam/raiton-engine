//! Multi-column layout of a container whose content is inline only.
//!
//! The inline content is laid out once at the width of one column. Its lines
//! are then placed into the columns, cut between lines and never inside one.
//! Text inside a column keeps its paint order and its inline boxes.

use super::{column_count, column_gap, fill_auto, relative_rule_shift, rule_width};
use crate::*;
use zip_dom::{Document, NodeId};
use zip_style::ComputedStyles;

/// Lays out a multi-column container that has no block-level child.
///
/// The inline content is laid out at one column width. Every line goes whole
/// into a column. The return value is the height of the tallest column.
#[allow(clippy::too_many_arguments)]
pub(super) fn layout_inline_multicol(
    document: &Document,
    parent: NodeId,
    styles: &ComputedStyles<'_>,
    content: ContentRect,
    containing: Containing,
    flow: &mut Flow<'_>,
) -> f32 {
    let style = styles.get(parent);
    let gap = column_gap(style, content.width);
    let count = column_count(style, content.width, gap).max(1);
    let column_width =
        ((content.width - gap * (count.saturating_sub(1)) as f32) / count as f32).max(0.0);
    let inside = Containing {
        x: content.x,
        y: content.y,
        width: column_width,
        height: content.height,
        owner: ContainingBlock::Flow,
    };
    let inline = text::InlineContent {
        document,
        styles,
        node: parent,
        x: content.x,
        y: content.y,
        width: column_width,
        fonts: flow.fonts,
        images: Some(flow.image_sizes),
    };
    let mut boxes = Vec::new();
    let mut runs = Vec::new();
    let mut rules = Vec::new();
    let total_height;
    {
        let mut local = Flow {
            boxes: &mut boxes,
            runs: &mut runs,
            rules: &mut rules,
            side_borders: flow.side_borders,
            defer_absolute: flow.defer_absolute,
            viewport: flow.viewport,
            fonts: flow.fonts,
            image_sizes: flow.image_sizes,
            image_urls: flow.image_urls,
            svg: flow.svg,
            clamp: ClampFlow::default(),
            static_positions: Vec::new(),
        };
        total_height = text::layout_inline_in(
            inline,
            inside,
            &float::Floats::new(),
            &float::Floats::new(),
            None,
            &mut local,
        );
        flow.static_positions
            .extend(local.static_positions.iter().copied());
    }
    if total_height <= 0.0 {
        return 0.0;
    }
    let line_box_height = style.map_or(0.0, |s| {
        let font = font_size_px(s);
        let declared = s.get(zip_style::PropertyId::LineHeight).trim();
        if let Some(px) = declared.strip_suffix("px") {
            px.trim().parse::<f32>().unwrap_or(font * 1.2)
        } else if let Ok(factor) = declared.parse::<f32>() {
            factor * font
        } else {
            font * 1.2
        }
    });
    let edges = line_edges(&runs, &boxes, content.y, total_height, line_box_height);
    if edges.len() < 2 {
        return 0.0;
    }
    let heights: Vec<f32> = edges.windows(2).map(|pair| pair[1] - pair[0]).collect();
    let tallest = heights.iter().copied().fold(0.0f32, f32::max).max(1.0);
    let lines = heights.len();
    let balanced = total_height / count as f32;
    let target = if fill_auto(style) {
        content.height.unwrap_or(total_height).max(tallest)
    } else if content.height.is_some() {
        balanced.max(tallest)
    } else {
        // Balance whole lines: spread the lines evenly over the columns.
        let per_column = lines.div_ceil(count).max(1);
        (per_column as f32 * tallest).max(1.0)
    };
    let mut columns: Vec<(usize, usize)> = Vec::new();
    let mut line = 0usize;
    while line < lines {
        let start = line;
        let mut used = 0.0f32;
        while line < lines {
            let next = heights[line];
            let limit = if count <= 1 {
                1
            } else {
                columns_needed(&heights, target).max(count)
            };
            let last_column = columns.len() + 1 >= limit;
            if line > start && !last_column && used + next > target + 0.5 {
                break;
            }
            used += next;
            line += 1;
        }
        columns.push((start, line));
    }
    if columns.len() == 1 && columns[0].0 == 0 && columns[0].1 == lines {
        flow.boxes.extend(boxes);
        flow.runs.extend(runs);
        flow.rules.extend(rules);
        let height = edges.last().copied().unwrap_or(0.0) - edges[0];
        let used_columns = if fill_auto(style) { 1 } else { count };
        emit_rules(
            style,
            content,
            used_columns,
            column_width,
            gap,
            height,
            flow,
        );
        layout_absolutes(document, parent, styles, content, containing, flow);
        return height;
    }
    let mut used_height: f32 = 0.0;
    for (index, &(start, end)) in columns.iter().enumerate() {
        let src_top = edges[start];
        let src_bottom = edges[end];
        let dx = index as f32 * (column_width + gap);
        let dest = content.y;
        used_height = used_height.max(src_bottom - src_top);
        for block in &boxes {
            let top = block.y.max(src_top);
            let bottom = (block.y + block.height).min(src_bottom);
            if block.height > 0.0 && bottom - top <= 0.0 {
                continue;
            }
            let mut copy = *block;
            copy.x += dx;
            copy.y = dest + (top - src_top);
            copy.height = if block.height > 0.0 {
                (bottom - top).max(0.0)
            } else {
                block.height
            };
            flow.boxes.push(copy);
        }
        for run in &runs {
            let top = run.y.max(src_top);
            let bottom = (run.y + run.height).min(src_bottom);
            if bottom - top <= 0.0 {
                continue;
            }
            let mut copy = *run;
            copy.x += dx;
            copy.y = dest + (top - src_top);
            copy.height = bottom - top;
            flow.runs.push(copy);
        }
        for rule in &rules {
            let top = rule.y.max(src_top);
            let bottom = (rule.y + rule.height).min(src_bottom);
            if bottom - top <= 0.0 {
                continue;
            }
            let mut copy = *rule;
            copy.x += dx;
            copy.y = dest + (top - src_top);
            copy.height = bottom - top;
            flow.rules.push(copy);
        }
    }
    let used_columns = if fill_auto(style) {
        columns.len().max(1)
    } else {
        count
    };
    emit_rules(
        style,
        content,
        used_columns,
        column_width,
        gap,
        used_height.max(total_height.min(used_height)),
        flow,
    );
    layout_absolutes(document, parent, styles, content, containing, flow);
    used_height
}

/// Lays out the absolutely positioned children of the multi-column box.
fn layout_absolutes(
    document: &Document,
    parent: NodeId,
    styles: &ComputedStyles<'_>,
    content: ContentRect,
    containing: Containing,
    flow: &mut Flow<'_>,
) {
    let Some(node) = document.node(parent) else {
        return;
    };
    for child in node.children() {
        if scheme(styles.get(*child)) == Scheme::Absolute {
            layout_absolute(
                document, *child, parent, styles, content.y, content, containing, flow,
            );
        }
    }
}

/// Pushes the column rules between `count` columns of a multi-column box.
#[allow(clippy::too_many_arguments)]
fn emit_rules(
    style: Option<&ComputedStyle<'_>>,
    content: ContentRect,
    count: usize,
    column_width: f32,
    gap: f32,
    used_height: f32,
    flow: &mut Flow<'_>,
) {
    let Some(rule) = flex_style::rule(style, false) else {
        return;
    };
    let rule_height = content.height.unwrap_or(used_height);
    for index in 0..count.saturating_sub(1) {
        let (rx, ry) = relative_rule_shift(style, content);
        let left = content.x + (index + 1) as f32 * column_width + index as f32 * gap;
        let thickness = rule_width(style, &rule, index, count);
        let width = gap.max(thickness);
        flow.rules.push(Rule {
            x: left + (gap - width) / 2.0 + rx,
            y: content.y + ry,
            width,
            height: rule_height,
            horizontal: false,
            line_width: thickness,
            color: rule.color_for(index, count - 1),
            style: rule.style,
        });
    }
}

/// Number of columns that the whole set of lines needs.
fn columns_needed(heights: &[f32], target: f32) -> usize {
    let mut needed = 1usize;
    let mut used = 0.0f32;
    for &height in heights {
        if used > 0.0 && used + height > target + 0.5 {
            needed += 1;
            used = 0.0;
        }
        used += height;
    }
    needed
}

/// Returns the edges between lines, from the top of the first to the bottom of
/// the last.
fn line_edges(
    runs: &[TextRun],
    boxes: &[BlockBox],
    top: f32,
    height: f32,
    line_box_height: f32,
) -> Vec<f32> {
    let mut edges: Vec<f32> = vec![top, top + height];
    let mut has_positive = false;
    for run in runs {
        if run.height <= 0.0 {
            continue;
        }
        has_positive = true;
        edges.push(run.y);
        edges.push(run.y + run.height);
    }
    for block in boxes {
        if block.height > 0.0 {
            has_positive = true;
            edges.push(block.y);
            edges.push(block.y + block.height);
        }
    }
    // Empty lines, from `<br>` alone, make no positive-height run or box;
    // their edges come from the line height of the container.
    if !has_positive && line_box_height > 0.0 {
        let mut y = top + line_box_height;
        while y < top + height - 0.5 {
            edges.push(y);
            y += line_box_height;
        }
    }
    edges.retain(|edge| *edge >= top - 0.01 && *edge <= top + height + 0.01);
    edges.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let mut merged: Vec<f32> = Vec::new();
    for edge in edges {
        let rounded = (edge * 2.0).round() / 2.0;
        if merged
            .last()
            .is_none_or(|last| (rounded - last).abs() > 0.6)
        {
            merged.push(rounded);
        }
    }
    merged
}
