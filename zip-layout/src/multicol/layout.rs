//! Laying out the block children of a multi-column container.

use super::config::{column_count, column_gap, fill_auto, handles_inline};
use super::flex_frag;
use super::fragments;
use super::inline;
use super::place::{FragmentGeometry, place_fragments};
use super::rules::draw_rules;
use super::spanner;
use super::spans::{break_avoid_pack_height, layout_spanners};
use crate::*;
use zip_dom::{Document, NodeId};
use zip_style::ComputedStyles;

/// Lays out the block children of a multi-column container.
pub(crate) fn layout_multicol(
    document: &Document,
    parent: NodeId,
    styles: &ComputedStyles<'_>,
    content: ContentRect,
    containing: Containing,
    flow: &mut Flow<'_>,
) -> f32 {
    let style = styles.get(parent);
    let gap = column_gap(style, content.width);
    let count = column_count(style, content.width, gap);
    let column_width =
        ((content.width - gap * (count.saturating_sub(1)) as f32) / count as f32).max(0.0);
    let children: Vec<NodeId> = crate::flow::inline_blocks::children(document, styles, parent)
        .into_iter()
        .filter(|child| {
            let child_style = styles.get(*child);
            scheme(child_style) != Scheme::Absolute
                && (is_block_child(document, *child, styles)
                    || flex::is_flex(child_style)
                    || grid::is_grid(child_style))
        })
        .collect();
    if children.is_empty() {
        if handles_inline(document, parent, styles) {
            return inline::layout_inline_multicol(
                document, parent, styles, content, containing, flow,
            );
        }
        return 0.0;
    }
    let wrapper_filters: Vec<[FilterOp; 4]> = children
        .iter()
        .map(|child| spanner::wrapper_filter(document, styles, parent, *child))
        .collect();
    let has_wrapper_filter = wrapper_filters
        .iter()
        .any(|filters| filters.iter().any(|op| !matches!(op, FilterOp::None)));
    // A filtered inline wrapper around a spanner keeps the spanner in the
    // column flow and filters its pixels, instead of spanning the columns.
    if !has_wrapper_filter && let Some(spanners) = spanner::flatten(document, styles, &children) {
        return layout_spanners(
            document, styles, parent, &spanners, content, containing, flow,
        );
    }
    let column = ContentRect {
        x: content.x,
        y: content.y,
        width: column_width,
        height: content.height,
    };
    let mut boxes = Vec::new();
    let mut runs = Vec::new();
    let mut rules = Vec::new();
    let mut spans: Vec<fragments::Span> = Vec::new();
    let mut break_rules = false;
    let mut laid: Vec<NodeId> = Vec::new();
    let mut top = content.y;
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
        for (child_index, &child) in children.iter().enumerate() {
            let child_style = styles.get(child);
            if scheme(child_style) == Scheme::Absolute {
                continue;
            }
            let margin_top = outer_top_margin(document, child, styles, column_width);
            laid.push(child);
            let box_start = local.boxes.len();
            let run_start = local.runs.len();
            let rule_start = local.rules.len();
            let border_top = top + margin_top;
            let height = layout_block(
                document,
                child,
                styles,
                BlockPlace {
                    border_top,
                    parent: column,
                    containing,
                },
                &mut local,
            );
            if let Some(filters) = wrapper_filters.get(child_index) {
                for op in *filters {
                    if matches!(op, FilterOp::None) {
                        continue;
                    }
                    if let Some(block) = local.boxes.get_mut(box_start)
                        && let Some(slot) = block
                            .filter
                            .iter_mut()
                            .find(|slot| matches!(slot, FilterOp::None))
                    {
                        *slot = op;
                    }
                }
            }
            let margin_bottom =
                vertical_margin(child_style, PropertyId::MarginBottom, column_width);
            let (before, after, avoid_inside, monolithic) = fragments::span_breaks(styles, child);
            break_rules |=
                float::side(child_style).is_none() && fragments::constrained(styles, child);
            let inner = local.boxes[box_start..]
                .iter()
                .filter(|block| block.y > border_top + 0.5 && block.y < border_top + height - 0.5)
                .count();
            let splittable = local.runs[run_start..]
                .iter()
                .any(|run| run.glyph.is_some() || run.color[3] > 0)
                || inner >= 2;
            spans.push(fragments::Span {
                box_start,
                box_end: local.boxes.len(),
                run_start,
                run_end: local.runs.len(),
                rule_start,
                rule_end: local.rules.len(),
                top: border_top,
                height,
                before,
                after,
                avoid_inside,
                monolithic,
                splittable,
            });
            top = border_top + height + margin_bottom;
        }
        total_height = top - content.y;
        flow.static_positions
            .extend(local.static_positions.iter().copied());
    }
    if total_height <= 0.0 {
        return 0.0;
    }
    let column_height = content.height.unwrap_or(total_height);
    // A break-avoid group or a child that avoids a break inside it cannot be
    // split across columns, so balancing cannot make a column shorter than
    // that group. Without this floor an auto-height container shrinks below
    // its unbreakable content and leaves a gap.
    let mut floor = 0.0f32;
    if break_rules {
        let mut group = 0.0f32;
        let mut joined = 0usize;
        for (index, span) in spans.iter().enumerate() {
            let joins = index > 0
                && (span.before == fragments::Break::Avoid
                    || spans[index - 1].after == fragments::Break::Avoid);
            if joins {
                group += span.height;
                joined += 1;
            } else {
                if joined > 0 {
                    floor = floor.max(group);
                }
                group = span.height;
                joined = 0;
            }
            if span.avoid_inside || span.monolithic {
                floor = floor.max(span.height);
            }
        }
        if joined > 0 {
            floor = floor.max(group);
        }
        // A break-before or break-after avoid joins children into groups that
        // no column may split. Balance above the height needed to pack those
        // groups into the columns in order.
        if count > 1 && !spans.is_empty() {
            floor = floor.max(break_avoid_pack_height(&spans, count));
        }
        // An unbreakable child can only hold a fragmentainer back up to the
        // block size that the parent makes available; inside a shorter outer
        // column its `avoid` becomes best-effort and balancing still splits it.
        let available = document
            .node(parent)
            .and_then(|node| node.parent())
            .and_then(|grand| styles.get(grand))
            .and_then(|style| match length(Some(style), PropertyId::Height) {
                Some(Length::Px(value)) => Some(value),
                Some(declared) => declared.resolve(0.0),
                None => None,
            })
            .filter(|value| *value > 0.0);
        if let Some(limit) = available {
            floor = floor.min(limit);
        }
    }
    let wraps = style.is_some_and(|style| {
        style
            .get(PropertyId::ColumnWrap)
            .trim()
            .eq_ignore_ascii_case("wrap")
    });
    let declared_height = length(style, PropertyId::ColumnHeight)
        .and_then(|declared| declared.resolve(content.height.unwrap_or(0.0)))
        .filter(|height| *height > 0.0);
    let row_gap = flex_style::gap(
        style,
        false,
        content.width,
        Some(content.height.unwrap_or(0.0)),
    );
    let balanced = column_height.min((total_height / count as f32).max(floor).max(1.0));
    // A child that avoids a break inside it, is monolithic, or lays out its
    // own flex, grid or table tracks cannot balance below its needed height,
    // so a constrained container keeps its full column height for the break
    // to be honoured.
    let rigid = spans.iter().zip(laid.iter()).any(|(span, child)| {
        if span.avoid_inside || span.monolithic {
            return true;
        }
        let display = styles.get(*child).map_or(String::new(), |style| {
            style.get(PropertyId::Display).trim().to_ascii_lowercase()
        });
        matches!(
            display.as_str(),
            "flex" | "inline-flex" | "grid" | "inline-grid" | "table" | "inline-table"
        )
    });
    // An unconstrained-height container with `column-fill: auto` still
    // balances the columns before a column-spanning child, so the content
    // before the spanner does not stretch into columns past the container.
    let has_spanner = children
        .iter()
        .any(|child| spanner::is_spanner(styles.get(*child)));
    let balance_before_spanner = has_spanner && content.height.is_none();
    let auto_fill = fill_auto(style) && !balance_before_spanner;
    let base_height = declared_height.unwrap_or(column_height);
    let fragment_height =
        if declared_height.is_some() || auto_fill || (content.height.is_some() && rigid) {
            base_height.max(1.0)
        } else {
            balanced.max(1.0)
        };
    let in_flow_fragments = if wraps {
        ((total_height / fragment_height).ceil() as usize).max(1)
    } else {
        ((total_height / fragment_height).ceil() as usize).clamp(1, count)
    };
    // Out-of-flow children do not give the container height, but their pieces
    // still go to the fragmentainers their offsets name. With `column-fill:
    // auto` the fragmentainers they need are added in the inline direction,
    // even past the declared count.
    let mut extent = total_height;
    for block in &boxes {
        extent = extent.max(block.y + block.height - content.y);
    }
    for run in &runs {
        extent = extent.max(run.y + run.height - content.y);
    }
    let needed = ((extent / fragment_height).ceil() as usize).max(1);
    let fragments = if auto_fill || wraps {
        needed.max(in_flow_fragments)
    } else {
        in_flow_fragments.max(needed.min(count))
    };
    let columns_per_row = count.max(1);
    let flow_children: Vec<NodeId> = children
        .iter()
        .copied()
        .filter(|child| scheme(styles.get(*child)) != Scheme::Absolute)
        .collect();
    let flex_child = (flow_children.len() == 1).then_some(flow_children[0]);
    let stretch_lines = flex_child.is_some_and(|child| {
        document.node(child).is_some_and(|node| {
            node.children().iter().any(|item| {
                scheme(styles.get(*item)) != Scheme::Absolute
                    && matches!(
                        length(styles.get(*item), PropertyId::Width),
                        Some(Length::Auto) | None
                    )
            })
        })
    });
    if let Some(child) = flex_child
        && flex_frag::fragment(
            styles,
            child,
            flex_frag::Columns {
                content,
                column_width,
                gap,
                count,
                fill_auto: fill_auto(style),
            },
            stretch_lines,
            &boxes,
            &rules,
            flow,
        )
    {
        if let Some(node) = document.node(parent) {
            for child in node.children() {
                if scheme(styles.get(*child)) == Scheme::Absolute {
                    layout_absolute(
                        document, *child, parent, styles, content.y, content, containing, flow,
                    );
                }
            }
        }
        return total_height;
    }
    for (span, child) in spans.iter().zip(laid.iter()) {
        let style = styles.get(*child);
        if flex::is_flex(style)
            && flex_style::Axis::read(style).is_row()
            && flex_style::Wrap::read(style).wraps()
            && span.box_end > span.box_start + 1
        {
            flex_frag::truncate_row_gaps(
                &mut boxes[span.box_start + 1..span.box_end],
                content.y,
                fragment_height,
            );
        }
    }
    let row_flex_items: Option<Vec<BlockBox>> = flex_child.and_then(|child| {
        let style = styles.get(child);
        if flex::is_flex(style) && flex_style::Axis::read(style).is_row() && !boxes.is_empty() {
            Some(boxes[1..].to_vec())
        } else {
            None
        }
    });
    let (mut used_height, fragments) = place_fragments(
        break_rules,
        &spans,
        fragments,
        fragment_height,
        row_flex_items.as_deref(),
        &boxes,
        &runs,
        &rules,
        content,
        FragmentGeometry {
            columns_per_row,
            column_width,
            gap,
            row_gap,
            fragment_height,
            wraps,
        },
        extent,
        total_height,
        count,
        auto_fill,
        flow,
    );
    if let Some(node) = document.node(parent) {
        for child in node.children() {
            if scheme(styles.get(*child)) == Scheme::Absolute {
                layout_absolute(
                    document, *child, parent, styles, content.y, content, containing, flow,
                );
            }
        }
    }
    if wraps {
        let rows = fragments.div_ceil(columns_per_row).max(1) as f32;
        used_height = used_height.max(rows * fragment_height + (rows - 1.0).max(0.0) * row_gap);
    }
    draw_rules(
        style,
        content,
        wraps,
        fragments,
        columns_per_row,
        count,
        column_width,
        gap,
        row_gap,
        fragment_height,
        used_height,
        total_height,
        flow,
    );
    used_height.min(total_height).max(0.0)
}
