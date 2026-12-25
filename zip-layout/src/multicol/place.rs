//! Fragment placement of the children of a multi-column container.

use super::flex_frag;
use super::fragments;
use crate::*;

/// Column geometry used to map a fragment index to its offset.
#[derive(Clone, Copy)]
pub(super) struct FragmentGeometry {
    /// Number of columns in one row.
    pub(super) columns_per_row: usize,
    /// Width of one column.
    pub(super) column_width: f32,
    /// Gap between columns.
    pub(super) gap: f32,
    /// Gap between rows of wrapped columns.
    pub(super) row_gap: f32,
    /// Height of one fragment.
    pub(super) fragment_height: f32,
    /// True when the fragments wrap into rows.
    pub(super) wraps: bool,
}

impl FragmentGeometry {
    /// Returns the offset of one fragment from the content origin.
    fn origin(&self, index: usize) -> (f32, f32) {
        if self.wraps {
            let column = index % self.columns_per_row;
            let row = index / self.columns_per_row;
            (
                column as f32 * (self.column_width + self.gap),
                row as f32 * (self.fragment_height + self.row_gap),
            )
        } else {
            (index as f32 * (self.column_width + self.gap), 0.0)
        }
    }
}

/// Places the laid-out children into the fragments and returns the used height
/// and the final fragment count.
#[allow(clippy::too_many_arguments)]
pub(super) fn place_fragments(
    break_rules: bool,
    spans: &[fragments::Span],
    fragments: usize,
    fragment_height: f32,
    row_flex_items: Option<&[BlockBox]>,
    boxes: &[BlockBox],
    runs: &[TextRun],
    rules: &[Rule],
    content: ContentRect,
    geometry: FragmentGeometry,
    extent: f32,
    total_height: f32,
    count: usize,
    auto_fill: bool,
    flow: &mut Flow<'_>,
) -> (f32, usize) {
    let mut fragments = fragments;
    let mut used_height;
    if row_flex_items.is_none() && break_rules {
        let mut count_used = fragments;
        let placements = fragments::place(spans, fragment_height, &mut count_used);
        let count_used = count_used.max(fragments);
        used_height = 0.0f32;
        for slot in &placements {
            for piece in slot {
                used_height = used_height.max(piece.dest + piece.source_end - piece.source_start);
            }
        }
        for index in 0..count_used {
            let (dx, dy) = geometry.origin(index);
            for (slot, span) in spans.iter().enumerate() {
                for piece in placements[slot]
                    .iter()
                    .filter(|piece| piece.fragment == index)
                {
                    let src_top = span.top + piece.source_start;
                    let src_bottom = span.top + piece.source_end;
                    for block in &boxes[span.box_start..span.box_end] {
                        let mut copy = *block;
                        if block.height > 0.0 {
                            let top_clipped = block.y.max(src_top);
                            let bottom_clipped = (block.y + block.height).min(src_bottom);
                            if bottom_clipped - top_clipped <= 0.0 && block.y >= src_bottom - 0.01 {
                                continue;
                            }
                            copy.x += dx;
                            copy.y = content.y + dy + piece.dest + (top_clipped - src_top);
                            copy.height = (bottom_clipped - top_clipped).max(0.0);
                        } else {
                            let local =
                                (block.y - src_top).clamp(0.0, (src_bottom - src_top).max(0.0));
                            copy.x += dx;
                            copy.y = content.y + dy + piece.dest + local;
                        }
                        flow.boxes.push(copy);
                    }
                    for run in &runs[span.run_start..span.run_end] {
                        let top_clipped = run.y.max(src_top);
                        let bottom_clipped = (run.y + run.height).min(src_bottom);
                        if bottom_clipped - top_clipped <= 0.0 {
                            continue;
                        }
                        let mut copy = *run;
                        copy.x += dx;
                        copy.y = content.y + dy + piece.dest + (top_clipped - src_top);
                        copy.height = bottom_clipped - top_clipped;
                        flow.runs.push(copy);
                    }
                    for rule in &rules[span.rule_start..span.rule_end] {
                        let range = if !rule.horizontal
                            && let Some(items) = row_flex_items
                        {
                            flex_frag::clip_rule(rule, items, src_top, src_bottom)
                        } else {
                            Some((rule.y, rule.y + rule.height))
                        };
                        let Some((rule_y, rule_end)) = range else {
                            continue;
                        };
                        let rule_top = rule_y.max(src_top);
                        let rule_bottom = rule_end.min(src_bottom);
                        if rule_bottom - rule_top <= 0.0 {
                            continue;
                        }
                        let mut copy = *rule;
                        copy.x += dx;
                        copy.y = content.y + dy + piece.dest + (rule_top - src_top);
                        copy.height = (rule_bottom - rule_top).max(0.0);
                        flow.rules.push(copy);
                    }
                }
            }
        }
    } else {
        // A leaf box with only a background or a border has no break point
        // inside it. When it does not fit in the space left in a column, it
        // moves whole to the start of the next column, and the content after
        // it follows there. The whole stream after it shifts by the same
        // amount.
        let mut shift = 0.0f32;
        let mut span_shift = vec![0.0f32; spans.len()];
        for (index, span) in spans.iter().enumerate() {
            let leaf = span.box_end == span.box_start + 1
                && !runs[span.run_start..span.run_end]
                    .iter()
                    .any(|run| run.glyph.is_some() || run.color[3] > 0);
            let height = span.height.max(0.0);
            let top = span.top + shift;
            // Only a box with a border must keep its block-start edge whole:
            // a break that leaves just a strip of border is not allowed, so
            // the box moves to the next column instead.
            let bordered = boxes.get(span.box_start).is_some_and(|block| {
                block.border_width > 0.0 || block.border_top.is_some_and(|(width, _)| width > 0.0)
            });
            if leaf
                && bordered
                && !span.monolithic
                && height > 0.0
                && height <= fragment_height + 0.01
                && fragment_height > 0.01
            {
                let offset = (top - content.y).rem_euclid(fragment_height);
                if offset > 0.01 && offset + height > fragment_height + 0.01 {
                    shift += fragment_height - offset;
                }
            }
            span_shift[index] = shift;
        }
        if shift > 0.0 {
            let needed = (((extent + shift) / fragment_height).ceil() as usize).max(1);
            fragments = if auto_fill || geometry.wraps {
                fragments.max(needed)
            } else {
                fragments.max(needed.min(count))
            };
        }
        let mut box_shift = vec![0.0f32; boxes.len()];
        let mut run_shift = vec![0.0f32; runs.len()];
        let mut rule_shift = vec![0.0f32; rules.len()];
        for (span, value) in spans.iter().zip(span_shift.iter()) {
            for slot in &mut box_shift[span.box_start..span.box_end] {
                *slot = *value;
            }
            for slot in &mut run_shift[span.run_start..span.run_end] {
                *slot = *value;
            }
            for slot in &mut rule_shift[span.rule_start..span.rule_end] {
                *slot = *value;
            }
        }
        let stream_height = total_height + shift;
        used_height = if extent + shift > stream_height + 0.5 {
            stream_height
        } else {
            fragment_height.min(stream_height)
        };
        for index in 0..fragments {
            let top = content.y + index as f32 * fragment_height;
            let bottom = top + fragment_height;
            let (dx, dy) = geometry.origin(index);
            for (position, block) in boxes.iter().enumerate() {
                let block_y = block.y + box_shift[position];
                let box_top = block_y.max(top);
                let box_bottom = (block_y + block.height).min(bottom);
                let mut copy = *block;
                if block.height > 0.0 && box_bottom - box_top <= 0.0 {
                    continue;
                }
                copy.x += dx;
                copy.y = content.y + dy + (box_top - top);
                copy.height = (box_bottom - box_top).max(0.0);
                clip_fragment_borders(&mut copy, block, block_y, box_top, box_bottom);
                flow.boxes.push(copy);
            }
            for (position, run) in runs.iter().enumerate() {
                let run_y = run.y + run_shift[position];
                let run_top = run_y.max(top);
                let run_bottom = (run_y + run.height).min(bottom);
                if run_bottom - run_top <= 0.0 {
                    continue;
                }
                let mut copy = *run;
                copy.x += dx;
                copy.y = content.y + dy + (run_top - top);
                copy.height = run_bottom - run_top;
                flow.runs.push(copy);
            }
            for (position, rule) in rules.iter().enumerate() {
                let rule_y_shifted = rule.y + rule_shift[position];
                let range = if !rule.horizontal
                    && let Some(items) = row_flex_items
                {
                    flex_frag::clip_rule(rule, items, top, bottom)
                } else {
                    Some((rule_y_shifted, rule_y_shifted + rule.height))
                };
                let Some((rule_y, rule_end)) = range else {
                    continue;
                };
                let rule_top = rule_y.max(top);
                let rule_bottom = rule_end.min(bottom);
                if rule_bottom - rule_top <= 0.0 {
                    continue;
                }
                let mut copy = *rule;
                let local_top = (rule_top - top).round();
                let local_bottom = (rule_bottom - top).round();
                if local_bottom - local_top <= 0.0 {
                    continue;
                }
                copy.x += dx;
                copy.y = content.y + dy + local_top;
                copy.height = local_bottom - local_top;
                flow.rules.push(copy);
            }
        }
    }

    (used_height, fragments)
}

/// Drops the borders of a block that the fragment boundary cuts away.
///
/// A fragment keeps its block-start border only when it holds the original
/// start edge, and its block-end border only when it holds the original end
/// edge. A uniform border becomes per-side bands so each fragment paints the
/// sides it owns. Rounded corners stay on whole boxes only.
fn clip_fragment_borders(
    copy: &mut BlockBox,
    block: &BlockBox,
    block_y: f32,
    box_top: f32,
    box_bottom: f32,
) {
    let start_cut = box_top > block_y + 0.5;
    let end_cut = box_bottom < block_y + block.height - 0.5;
    if !start_cut && !end_cut {
        return;
    }
    let plain = copy.border_radius == 0.0
        && copy
            .border_radii
            .iter()
            .all(|radii| radii[0] == 0.0 && radii[1] == 0.0);
    if plain
        && copy.border_left.is_none()
        && copy.border_right.is_none()
        && let (Some(color), true) = (copy.border_color, copy.border_width > 0.0)
    {
        let width = copy.border_width;
        copy.border_width = 0.0;
        copy.border_color = None;
        copy.border_style = BorderStyle::None;
        copy.border_left = Some((width, color));
        copy.border_right = Some((width, color));
        copy.border_top = (!start_cut).then_some((width, color));
        copy.border_bottom = (!end_cut).then_some((width, color));
        return;
    }
    if start_cut {
        copy.border_top = None;
    }
    if end_cut {
        copy.border_bottom = None;
    }
}
