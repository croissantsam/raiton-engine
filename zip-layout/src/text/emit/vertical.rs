//! Turns the lines of a vertical writing mode block into text runs.
//!
//! In a vertical writing mode the inline axis runs down the page and the lines
//! stack across it, so each line is a column. `vertical-rl` stacks its columns
//! right to left, `vertical-lr` left to right. The glyphs of one column follow
//! the line's inline positions from the top, and each glyph is centred across
//! the column thickness, as a horizontal glyph is centred in its line box.

use super::super::bidi;
use super::super::lines::Line;
use super::super::style::{Alignment, TextStyle, VerticalAlign};
use super::frame::{Frame, Sink, VerticalFrame};
use super::runs::append;
use super::sliced_paint;
use crate::font::FontSet;
use crate::{Glyph, TextRun};
use zip_dom::Document;
use zip_style::ComputedStyles;

/// Left edge of the content area of one text run in its column, on the cross
/// axis.
///
/// `baseline` keeps the run centred in the column box the baseline leaves.
/// `top` aligns the line-height box of the run with the right edge of the
/// line box, `bottom` with its left edge, and `text-top` and `text-bottom`
/// align the content area with the content area of the parent text. The
/// mapping follows the line-relative rules of vertical writing modes, where
/// the over side of the line is the physical right edge.
fn content_left(
    style: &TextStyle,
    column: f32,
    thickness: f32,
    line_up: f32,
    line_down: f32,
    box_height: f32,
) -> f32 {
    match style.vertical_keyword {
        VerticalAlign::Top => {
            column + thickness - style.line_height + (style.line_height - box_height) / 2.0
        }
        VerticalAlign::Bottom => column + (style.line_height - box_height) / 2.0,
        VerticalAlign::TextTop => column + (thickness - style.parent_font_size) / 2.0,
        VerticalAlign::TextBottom => {
            column + (thickness + style.parent_font_size) / 2.0 - box_height
        }
        VerticalAlign::Baseline | VerticalAlign::Middle => {
            let base_height = (thickness - line_up - line_down).max(0.0);
            column + line_up - style.vertical + (base_height - box_height) / 2.0
        }
    }
}

/// Turns the lines of a vertical block into text runs and returns the height
/// the inline content takes, which an automatic block height uses.
pub(super) fn emit<'f>(
    lines: &[Line],
    frame: &Frame,
    vertical: &VerticalFrame,
    _document: &Document,
    _styles: &ComputedStyles<'_>,
    fonts: &FontSet,
    sink: &mut Sink<'_, 'f>,
) -> f32 {
    // Which columns hold each inline element whose borders and padding are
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
    let mut edge = if vertical.right_to_left {
        frame.x + frame.width
    } else {
        frame.x
    };
    let last = lines.len().saturating_sub(1);
    for (line_index, line) in lines.iter().enumerate() {
        let thickness = if line.height > 0.0 {
            line.height
        } else {
            frame.line_height
        };
        let column = if vertical.right_to_left {
            edge -= thickness;
            edge
        } else {
            let column = edge;
            edge += thickness;
            column
        };
        let base_height = (thickness - line.up - line.down).max(0.0);
        let rtl = frame.rtl;
        let free = vertical.inline_size - line.width;
        let current = if line_index == last {
            frame.last_align
        } else if line.forced && frame.align == Alignment::Justify {
            Alignment::Start
        } else {
            frame.align
        };
        let effective = if line.width > vertical.inline_size + 0.001 {
            Alignment::Start
        } else {
            current
        };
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
        let spaces = line
            .placed
            .iter()
            .filter(|placed| placed.space && !placed.hang && placed.width > 0.0)
            .count();
        let tabs = line
            .placed
            .iter()
            .any(|placed| !placed.glyph && !placed.space);
        let extra = if effective == Alignment::Justify && spaces > 0 && !tabs {
            free / spaces as f32
        } else {
            0.0
        };
        for &(along, node) in &line.absolutes {
            sink.record_static(node, column, frame.y + offset + along);
        }
        let start_gap = line.placed.first().map_or(0.0, |placed| placed.x);
        let advance: f32 = line
            .placed
            .iter()
            .filter(|placed| !placed.hang)
            .map(|placed| placed.width)
            .sum();
        let trailing = (line.width - start_gap - advance).max(0.0);
        let mut cursor = frame.y + offset + if rtl { trailing } else { start_gap };
        let visual = bidi::visual_order(
            &line.placed,
            rtl,
            frame.plaintext,
            frame.base_kind,
            frame.base_rtl,
        );
        let last_logical = line.placed.iter().rposition(|placed| placed.glyph);
        let last_visual = visual
            .iter()
            .rev()
            .find(|(index, _)| line.placed.get(*index).is_some_and(|placed| placed.glyph))
            .map(|(index, _)| *index);
        for (step, (index, level_rtl)) in visual.iter().copied().enumerate() {
            let placed = &line.placed[index];
            if placed.hang {
                continue;
            }
            if placed.space && placed.width > 0.0 && extra != 0.0 {
                cursor += extra;
            }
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
            let along = cursor;
            cursor += placed.width - trim;
            if let Some(inside) = &placed.inline {
                let width = inside.outer_width(fonts);
                let leading = ((base_height - width) / 2.0).max(0.0);
                let cross = column + line.up - placed.style.vertical + leading;
                super::emit_inline_box(
                    inside,
                    cross - inside.margin_left(),
                    along - inside.margin_top(),
                    0.0,
                    frame,
                    _document,
                    _styles,
                    fonts,
                    sink,
                );
                continue;
            }
            if placed.control.is_some() {
                continue;
            }
            let face = placed.style.face_id();
            let character = placed
                .character
                .map(|character| bidi::mirror(character, level_rtl));
            let glyph = match (character, face) {
                (Some(character), Some(font)) => Some(Glyph { character, font }),
                _ => None,
            };
            if !placed.glyph {
                // A space inside an inline element carries its paint, as a
                // glyph does. A transparent run paints no glyph.
                if (placed.space || placed.glue)
                    && placed.width > 0.0
                    && placed.style.paint.is_some()
                {
                    let x = content_left(
                        &placed.style,
                        column,
                        thickness,
                        line.up,
                        line.down,
                        placed.style.font_size,
                    );
                    let run = TextRun {
                        node: zip_dom::NodeId::from_raw(placed.style.owner_node),
                        x,
                        y: along,
                        width: placed.style.font_size,
                        height: placed.width,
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
            let box_height = match glyph {
                Some(glyph) => fonts.line_height_ratio(glyph.font) * placed.style.font_size,
                None => placed.style.font_size,
            };
            let x = content_left(
                &placed.style,
                column,
                thickness,
                line.up,
                line.down,
                box_height,
            );
            let run = TextRun {
                node: zip_dom::NodeId::from_raw(placed.style.owner_node),
                x,
                y: along,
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
                decoration: placed.style.decoration,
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
    }
    vertical.inline_size
}
