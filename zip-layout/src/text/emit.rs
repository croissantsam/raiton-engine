//! Turns the lines of one block into text runs.
//!
//! A run is a rectangle in viewport coordinates, plus its color and its
//! decoration. `justify` fills every line but the last one, and
//! `text-align-last` may place that last line on its own.

mod boxes;
mod frame;
mod runs;
mod vertical;

use super::lines::Line;
use super::style::Alignment;
use crate::font::FontSet;
use crate::{Glyph, TextRun};
use boxes::{emit_control, emit_inline_box};
pub(crate) use frame::{Frame, Sink, VerticalFrame};
use runs::{append, leading};
use zip_dom::Document;
use zip_style::ComputedStyles;

/// Returns the paint of a run with the borders and padding that a line break
/// slices away removed.
///
/// The first fragment of an inline element keeps its inline-start border and
/// padding, the last fragment keeps its inline-end border and padding, and a
/// middle fragment keeps neither.
pub(super) fn sliced_paint(
    style: &super::style::TextStyle,
    line_index: usize,
    owner_lines: &[(u32, usize, usize)],
) -> Option<crate::types::InlinePaint> {
    let mut paint = style.paint?;
    if let Some(&(_, first, last)) = owner_lines.iter().find(|entry| entry.0 == paint.owner) {
        // In a vertical writing mode the inline axis is vertical, so the top
        // and bottom borders are the ones a line break slices.
        let (start_side, end_side) = if style.vertical_mode {
            (0, 2)
        } else if style.rtl {
            (1, 3)
        } else {
            (3, 1)
        };
        if line_index > first {
            paint.border_widths[start_side] = 0.0;
            paint.padding[start_side] = 0.0;
        }
        if line_index < last {
            paint.border_widths[end_side] = 0.0;
            paint.padding[end_side] = 0.0;
        }
    }
    Some(paint)
}

/// Turns the lines into text runs, appends them and returns their total height.
pub(super) fn emit<'f>(
    lines: &[Line],
    frame: &Frame,
    document: &Document,
    styles: &ComputedStyles<'_>,
    fonts: &FontSet,
    sink: &mut Sink<'_, 'f>,
) -> f32 {
    if let Some(vertical) = frame.vertical.as_ref() {
        return vertical::emit(lines, frame, vertical, document, styles, fonts, sink);
    }
    let y = frame.y;
    let (align, last_align, default_height) = (frame.align, frame.last_align, frame.line_height);
    let rtl = frame.rtl;
    // `text-box-trim` takes back the half-leading of the first and of the last
    // line box, so the glyphs of the first line start at the content edge and
    // the block reports a smaller height.
    let height_of = |line: &Line| {
        if line.height > 0.0 {
            line.height
        } else {
            default_height
        }
    };
    let start_trim = match lines.first() {
        Some(line) if frame.trim_start => leading(line, height_of(line)),
        _ => 0.0,
    };
    let end_trim = match lines.last() {
        Some(line) if frame.trim_end => leading(line, height_of(line)),
        _ => 0.0,
    };
    let mut top = y - start_trim;
    let last = lines.len().saturating_sub(1);
    // Which lines hold each inline element whose borders and padding are
    // sliced at a line break, so the first fragment keeps the start edge and
    // the last fragment keeps the end edge.
    let mut owner_lines: Vec<(u32, usize, usize)> = Vec::new();
    for (line_index, line) in lines.iter().enumerate() {
        for placed in &line.placed {
            let Some(paint) = placed.style.paint else {
                continue;
            };
            if paint.owner == 0 {
                continue;
            }
            if let Some(entry) = owner_lines.iter_mut().find(|entry| entry.0 == paint.owner) {
                entry.1 = entry.1.min(line_index);
                entry.2 = entry.2.max(line_index);
            } else {
                owner_lines.push((paint.owner, line_index, line_index));
            }
        }
    }
    // A percentage `text-decoration-inset` is a share of the decorating box's
    // inline size. An inline box can break across lines, so the width of all
    // the glyphs that carry the same inset is the closest measure of that box.
    use std::collections::HashMap;
    let mut decorating_widths: HashMap<[u32; 4], f32> = HashMap::new();
    for line in lines {
        for placed in &line.placed {
            if placed.style.decoration.is_none()
                || placed.inline.is_some()
                || placed.control.is_some()
            {
                continue;
            }
            let key = inset_key(placed.style.inset);
            *decorating_widths.entry(key).or_insert(0.0) += placed.width;
        }
    }
    // With `box-decoration-break: slice`, only the first and the last fragment
    // carry the outer insets. For each line, subtract the width of the
    // fragments before it from the start inset and the width of the fragments
    // after it from the end inset.
    let mut decorating_insets: Vec<HashMap<[u32; 4], [f32; 2]>> = Vec::with_capacity(lines.len());
    let mut prefix: HashMap<[u32; 4], f32> = HashMap::new();
    for line in lines {
        let mut line_widths: HashMap<[u32; 4], f32> = HashMap::new();
        let mut line_resolved: HashMap<[u32; 4], [f32; 2]> = HashMap::new();
        for placed in &line.placed {
            if placed.style.decoration.is_none()
                || placed.inline.is_some()
                || placed.control.is_some()
            {
                continue;
            }
            let key = inset_key(placed.style.inset);
            *line_widths.entry(key).or_insert(0.0) += placed.width;
            let total = decorating_widths.get(&key).copied().unwrap_or(0.0);
            line_resolved
                .entry(key)
                .or_insert_with(|| placed.style.resolved_inset(total));
        }
        let mut insets: HashMap<[u32; 4], [f32; 2]> = HashMap::new();
        for (key, width) in line_widths {
            let total = decorating_widths.get(&key).copied().unwrap_or(width);
            let before = prefix.get(&key).copied().unwrap_or(0.0);
            let [resolved_start, resolved_end] =
                line_resolved.get(&key).copied().unwrap_or([0.0, 0.0]);
            let start = if before <= 0.0 {
                resolved_start
            } else {
                (resolved_start - before).max(0.0)
            };
            let after = (total - before - width).max(0.0);
            let end = if after <= 0.0 {
                resolved_end
            } else {
                (resolved_end - after).max(0.0)
            };
            insets.insert(key, [start, end]);
            *prefix.entry(key).or_insert(0.0) += width;
        }
        decorating_insets.push(insets);
    }
    for (line_index, line) in lines.iter().enumerate() {
        let height = if line.height > 0.0 {
            line.height
        } else {
            default_height
        };
        let base_height = (height - line.up - line.down).max(0.0);
        // `justify` fills every line but the last one and the lines a forced
        // break ends, which keep the start edge, as CSS says.
        let current = if line_index == last {
            last_align
        } else if line.forced && align == Alignment::Justify {
            Alignment::Start
        } else {
            align
        };
        // Shorten the line box to the room the floats leave on its band. A line
        // that does not fit beside a float shifts down to the next band until
        // it fits, which leaves the bands it skips empty.
        let mut line_top = top;
        let (band_left, band_width) = loop {
            let mut left = 0.0_f32;
            let mut right = frame.width;
            for obstacle in &frame.obstacles {
                let overlaps =
                    obstacle.bottom - line_top > 0.001 && line_top + height - obstacle.top > 0.001;
                if !overlaps {
                    continue;
                }
                if obstacle.from_left {
                    left = left.max((obstacle.right - frame.x).clamp(0.0, frame.width));
                } else {
                    right = right.min((obstacle.left - frame.x).clamp(0.0, frame.width));
                }
            }
            let width = (right.max(left) - left).max(0.0);
            if !line.wraps || width >= frame.width - 0.5 || line.width <= width + 0.5 {
                break (left, width);
            }
            line_top += height;
        };
        top = line_top;
        let (x, width) = (frame.x + band_left, band_width);
        // Under `unicode-bidi: plaintext` each line takes its direction from
        // its own first strong character.
        let rtl = if frame.plaintext {
            super::bidi::line_direction(&line.placed).unwrap_or(rtl)
        } else {
            rtl
        };
        let free = width - line.width;
        // A line wider than its band keeps its start edge at the start of the
        // band, whatever `text-align` says.
        let effective = if line.width > width + 0.001 {
            Alignment::Start
        } else {
            current
        };
        // The offset is measured from the physical left edge. `Start` and `End`
        // follow the direction of the block.
        let offset = match effective {
            Alignment::Start => {
                if rtl {
                    free
                } else {
                    0.0
                }
            }
            Alignment::End => {
                if rtl {
                    0.0
                } else {
                    free
                }
            }
            Alignment::Center => free / 2.0,
            Alignment::Justify => 0.0,
        };
        // `justify` fills every line but the last one, as CSS says, and a line
        // of Ahem spreads its free space over the spaces it holds.
        let spaces = line
            .placed
            .iter()
            .filter(|placed| placed.space && !placed.hang && placed.width > 0.0)
            .count();
        // A preserved tab keeps its tab stop: stretching the spaces of its
        // line would move the stops, so CSS leaves such a line unjustified.
        let tabs = line
            .placed
            .iter()
            .any(|placed| !placed.glyph && !placed.space);
        let extra = if effective == Alignment::Justify && spaces > 0 && !tabs {
            free / spaces as f32
        } else {
            0.0
        };
        let line_left = x + offset;
        for &(along, node) in &line.absolutes {
            sink.record_static(node, line_left + along, top);
        }
        // The first placed item holds the indent gap. A restored trailing
        // hanging space can count in `line.width`; it sits before the glyphs in
        // a right-to-left line and does not move them in a left-to-right line.
        let start_gap = line.placed.first().map_or(0.0, |placed| placed.x);
        let advance: f32 = line
            .placed
            .iter()
            .filter(|placed| !placed.hang)
            .map(|placed| placed.width)
            .sum();
        let trailing = (line.width - start_gap - advance).max(0.0);
        let mut cursor = line_left + if rtl { trailing } else { start_gap };
        // `line.width` can include a restored trailing hanging space; it does
        // not move the glyphs, so the hanging items start after the advance.
        let hang_origin = line_left + start_gap + advance;
        let visual = super::bidi::visual_order(
            &line.placed,
            rtl,
            frame.plaintext,
            frame.base_kind,
            frame.base_rtl,
        );
        let mut hanging = 0.0_f32;
        let last_logical = line.placed.iter().rposition(|placed| placed.glyph);
        let last_visual = visual
            .iter()
            .rev()
            .find(|(index, _)| line.placed.get(*index).is_some_and(|placed| placed.glyph))
            .map(|(index, _)| *index);
        for (step, (index, level_rtl)) in visual.iter().copied().enumerate() {
            let placed = &line.placed[index];
            let mut left_override: Option<f32> = None;

            if placed.hang {
                let left = if rtl {
                    let left = line_left - hanging - placed.width;
                    hanging += placed.width;
                    left
                } else {
                    let left = hang_origin + hanging;
                    hanging += placed.width;
                    left
                };
                if (placed.space || placed.glue)
                    && placed.width > 0.0
                    && placed.style.paint.is_some()
                {
                    let leading = ((base_height - placed.style.font_size) / 2.0).max(0.0);
                    let run = TextRun {
                        node: zip_dom::NodeId::from_raw(placed.style.owner_node),
                        x: left,
                        y: top + line.up - placed.style.vertical + leading,
                        width: placed.width,
                        height: placed.style.font_size,
                        glyph: None,
                        color: [0, 0, 0, 0],
                        decoration: None,
                        clip: frame.clip,
                        paint: if placed.style.visible {
                            sliced_paint(&placed.style, line_index, &owner_lines)
                        } else {
                            None
                        },
                        z_index: frame.z_index,
                        owner: None,
                    };
                    append(sink.runs(), run);
                    continue;
                }
                if !placed.glyph {
                    continue;
                }
                left_override = Some(left);
            }
            if left_override.is_none() && placed.space && placed.width > 0.0 && extra != 0.0 {
                cursor += extra;
            }
            // Letter spacing is not applied across a bidi reordering boundary:
            // a glyph whose visual neighbour belongs to another run gives back
            // the spacing its advance counted. The last visual glyph also gives
            // it back unless the close pass already trimmed it.
            let trim = if placed.glyph {
                let spacing = placed.style.spacing_after();
                if spacing > 0.0 {
                    let next_rtl = visual[step + 1..].iter().find_map(|(next, rtl)| {
                        line.placed
                            .get(*next)
                            .is_some_and(|placed| placed.glyph)
                            .then_some(*rtl)
                    });
                    match next_rtl {
                        Some(next_rtl) if next_rtl != level_rtl => spacing,
                        None if Some(index) != last_logical && Some(index) == last_visual => {
                            spacing
                        }
                        _ => 0.0,
                    }
                } else {
                    0.0
                }
            } else {
                0.0
            };
            let left = left_override.unwrap_or(cursor);
            if left_override.is_none() {
                cursor += placed.width - trim;
            }
            if let Some(control) = &placed.control {
                emit_control(control, left, top, frame, document, styles, fonts, sink);
                continue;
            }
            if let Some(inside) = &placed.inline {
                emit_inline_box(
                    inside, left, top, placed.dy, frame, document, styles, fonts, sink,
                );
                continue;
            }
            if !placed.glyph {
                // A space inside an inline element paints that element's
                // background and border, as a glyph would. A transparent run
                // carries the paint and paints no glyph.
                if (placed.space || placed.glue)
                    && placed.width > 0.0
                    && placed.style.paint.is_some()
                {
                    let leading = ((base_height - placed.style.font_size) / 2.0).max(0.0);
                    let run = TextRun {
                        node: zip_dom::NodeId::from_raw(placed.style.owner_node),
                        x: left,
                        y: top + line.up - placed.style.vertical + leading,
                        width: placed.width,
                        height: placed.style.font_size,
                        glyph: None,
                        color: [0, 0, 0, 0],
                        decoration: None,
                        clip: frame.clip,
                        paint: if placed.style.visible {
                            sliced_paint(&placed.style, line_index, &owner_lines)
                        } else {
                            None
                        },
                        z_index: frame.z_index,
                        owner: None,
                    };
                    append(sink.runs(), run);
                }
                continue;
            }
            let face = placed.style.face_id();
            let character = placed
                .character
                .map(|character| super::bidi::mirror(character, level_rtl));
            let glyph = match (character, face) {
                (Some(character), Some(font)) => Some(Glyph { character, font }),
                _ => None,
            };
            let box_height = match glyph {
                Some(glyph) => fonts.line_height_ratio(glyph.font) * placed.style.font_size,
                None => placed.style.font_size,
            };
            let leading = (base_height - box_height) / 2.0;
            let mut decoration = placed.style.decoration;
            if let Some(decoration) = decoration.as_mut() {
                decoration.inset = if placed.style.decoration_clone {
                    placed.style.resolved_inset(line.width)
                } else {
                    decorating_insets
                        .get(line_index)
                        .and_then(|insets| insets.get(&inset_key(placed.style.inset)))
                        .copied()
                        .unwrap_or_else(|| placed.style.resolved_inset(line.width))
                };
                // A decoration that comes from the line stays on the line's
                // baseline when the text it crosses is raised or lowered, so
                // the paint shifts back by the raise of the run.
                let delta = line.up - placed.style.vertical;
                if decoration.underline && !decoration.overline {
                    decoration.offset -= delta;
                } else if decoration.overline && !decoration.underline {
                    decoration.offset += delta;
                }
            }
            // A glyph of Ahem is a square of the font size: the advance may
            // carry the letter spacing, but the square never widens. A glyph of
            // a real font carries its character and face for the painter.
            let run = TextRun {
                node: zip_dom::NodeId::from_raw(placed.style.owner_node),
                x: left,
                y: top + line.up - placed.style.vertical + leading,
                width: if glyph.is_some() {
                    placed.width
                } else {
                    placed.style.font_size
                },
                height: box_height,
                glyph,
                color: if placed.style.visible {
                    placed.style.color
                } else {
                    [0, 0, 0, 0]
                },
                decoration,
                clip: frame.clip,
                z_index: frame.z_index,
                paint: if placed.style.visible {
                    sliced_paint(&placed.style, line_index, &owner_lines)
                } else {
                    None
                },
                owner: None,
            };
            append(sink.runs(), run);
        }
        top += height;
    }
    (top - y - end_trim).max(0.0)
}

/// Packs a pair of `text-decoration-inset` values into a hash key.
fn inset_key(inset: [super::style::Inset; 2]) -> [u32; 4] {
    let mut key = [0_u32; 4];
    for (index, value) in inset.into_iter().enumerate() {
        match value {
            super::style::Inset::Px(pixels) => {
                key[index * 2] = 0;
                key[index * 2 + 1] = pixels.to_bits();
            }
            super::style::Inset::Percent(share) => {
                key[index * 2] = 1;
                key[index * 2 + 1] = share.to_bits();
            }
        }
    }
    key
}
