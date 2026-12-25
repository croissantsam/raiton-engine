//! Painting of text runs.
//!
//! The page draws Ahem, the test font of WPT: every glyph is a filled square of
//! the font size, and a space is empty. A [`TextRun`] is therefore one
//! rectangle to fill, so this module needs no font file, no shaping and no
//! glyph outline. A real font arrives with a later slice, and it will need a
//! rasterizer that this module does not have.
//!
//! An inline element has no box: its background and its border cover the runs
//! of its text on one line, grown by its padding. Those fragments paint first,
//! under every glyph of the page, so a background never hides the text that
//! sits over it.
//!
//! Runs paint after every box of the page. That order is exact while no later
//! box covers an earlier line of text: a box paints its background before the
//! page paints the text, and a later sibling does not overlap an earlier one in
//! the pages this slice draws. A page with an overlapping later box would paint
//! its text under that box, which is the one case this order gets wrong.

use crate::RgbaImage;
use crate::font;
use crate::rect::{self, Rect};
use zip_layout::{FontSet, TextRun};

/// Paints the inline fragments, then every run, then the decoration lines.
///
/// A run of a zero or negative size paints nothing, so a stretch of spaces or
/// an empty line leaves the canvas alone. A transparent color paints nothing,
/// and a translucent one blends over the pixels below it, as a box background
/// does.
pub(crate) fn paint(image: &mut RgbaImage, runs: &[TextRun], fonts: &FontSet) {
    paint_inline(image, runs);
    let mut cache = font::GlyphCache::default();
    for run in runs {
        if let Some(glyph) = run.glyph {
            let baseline = run.y + fonts.baseline_ratio(glyph.font) * run.height;
            font::paint(
                image,
                fonts,
                font::GlyphPlacement {
                    glyph,
                    x: run.x,
                    baseline,
                    size: run.height,
                    color: run.color,
                    clip: run.clip,
                },
                &mut cache,
            );
            continue;
        }
        let Some(area) = area(run).map(|area| area.clip(run.clip)) else {
            continue;
        };
        if area.is_empty() {
            continue;
        }
        rect::paint(image, area, run.color);
    }
    paint_inline_outlines(image, runs);
    crate::decor::paint(image, runs, fonts);
}

/// Paints the background and the border of every inline fragment.
///
/// Consecutive runs of the same inline element on one line form a fragment:
/// its rectangle runs from the first glyph to the last one, and its padding
/// grows that rectangle. Two neighbours with the same paint and the same
/// padding share one fragment, which draws one frame where CSS would draw two
/// touching frames; the inside edges of that single frame are the difference.
fn paint_inline(image: &mut RgbaImage, runs: &[TextRun]) {
    let mut groups = Vec::new();
    let mut index = 0;
    while index < runs.len() {
        let Some(paint) = runs.get(index).and_then(|run| run.paint) else {
            index += 1;
            continue;
        };
        let mut end = index + 1;
        while let Some(next) = runs.get(end) {
            if next.paint != Some(paint) || !same_line(&runs[index], next) {
                break;
            }
            end += 1;
        }
        groups.push((index, end));
        index = end;
    }
    // An inline element broken by bidi or a wrapping line into several
    // fragments keeps its start padding and border on its leftmost fragment
    // and its end padding and border on its rightmost one.
    for (position, &(start, end)) in groups.iter().enumerate() {
        let paint = runs[start].paint;
        let Some(paint) = paint else {
            continue;
        };
        let mut inner = [false; 2];
        if paint.owner != 0 {
            let (left, right) = group_span(&runs[start..end]);
            for (other, &(other_start, other_end)) in groups.iter().enumerate() {
                if other == position || !same_line(&runs[start], &runs[other_start]) {
                    continue;
                }
                let Some(other_paint) = runs[other_start].paint else {
                    continue;
                };
                if other_paint.owner != paint.owner {
                    continue;
                }
                let (other_left, other_right) = group_span(&runs[other_start..other_end]);
                if other_left < left {
                    inner[0] = true;
                }
                if other_right > right {
                    inner[1] = true;
                }
            }
        }
        paint_fragment(image, &runs[start..end], inner);
    }
}

/// Returns the left and right edges of one fragment.
fn group_span(group: &[TextRun]) -> (f32, f32) {
    let left = group
        .iter()
        .fold(group[0].x, |left: f32, run| left.min(run.x));
    let right = group
        .iter()
        .fold(group[0].x + group[0].width, |right: f32, run| {
            right.max(run.x + run.width)
        });
    (left, right)
}

/// Paints one fragment: its background, then its border frame.
fn paint_fragment(image: &mut RgbaImage, group: &[TextRun], inner: [bool; 2]) {
    let (Some(first), Some(last)) = (group.first(), group.last()) else {
        return;
    };
    let Some(paint) = first.paint else {
        return;
    };
    let left = group.iter().fold(first.x, |left: f32, run| left.min(run.x));
    let right = group.iter().fold(last.x + last.width, |right: f32, run| {
        right.max(run.x + run.width)
    });
    let top = group.iter().fold(first.y, |top: f32, run| top.min(run.y));
    let bottom = group
        .iter()
        .fold(first.y + first.height, |bottom: f32, run| {
            bottom.max(run.y + run.height)
        });
    let [up, across_end, down, across_start] = paint.padding;
    let [border_up, border_right, border_down, border_left] = paint.border_widths;
    let across_start = if inner[0] {
        0.0
    } else {
        across_start + border_left.max(0.0)
    };
    let across_end = if inner[1] {
        0.0
    } else {
        across_end + border_right.max(0.0)
    };
    let up = up + border_up.max(0.0);
    let down = down + border_down.max(0.0);
    let area = Rect {
        x: (left - across_start).round() as i32,
        y: (top - up).round() as i32,
        width: (right - left + across_start + across_end).max(0.0).round() as u32,
        height: (bottom - top + up + down).max(0.0).round() as u32,
    }
    .clip(first.clip);
    if area.is_empty() {
        return;
    }
    if let Some(color) = paint.background {
        rect::fill(image, area, area, color, 0.0);
    }
    let band = |width: f32| {
        if width.is_finite() && width > 0.0 {
            (width.floor() as u32).max(1)
        } else {
            0
        }
    };
    let mut widths = paint.border_widths.map(band);
    if inner[0] {
        widths[3] = 0;
    }
    if inner[1] {
        widths[1] = 0;
    }
    // The top and bottom bands own the corners, so the side bands stop at
    // them. Otherwise a translucent border paints each corner square twice.
    let middle_top = widths[0].min(area.height);
    let middle_height = area
        .height
        .saturating_sub(widths[0])
        .saturating_sub(widths[2]);
    let rects = [
        Rect {
            x: area.x,
            y: area.y,
            width: area.width,
            height: middle_top,
        },
        Rect {
            x: area.x + area.width.saturating_sub(widths[1]) as i32,
            y: area.y + middle_top as i32,
            width: widths[1].min(area.width),
            height: middle_height,
        },
        Rect {
            x: area.x,
            y: area.y + area.height.saturating_sub(widths[2]) as i32,
            width: area.width,
            height: widths[2].min(area.height),
        },
        Rect {
            x: area.x,
            y: area.y + middle_top as i32,
            width: widths[3].min(area.width),
            height: middle_height,
        },
    ];
    for side in 0..4 {
        let Some(color) = paint.border_colors[side] else {
            continue;
        };
        let style = paint.border_styles[side];
        let width = widths[side];
        if width == 0 || style == zip_layout::BorderStyle::None || color[3] == 0 {
            continue;
        }
        let side_area = rects[side];
        if side_area.is_empty() {
            continue;
        }
        if style == zip_layout::BorderStyle::Solid {
            // A solid side fills its band once. Drawing it as a frame would
            // paint the corner squares a second time, which a translucent
            // border shows as a darker corner.
            rect::fill(image, side_area, side_area, color, 0.0);
            continue;
        }
        crate::border::frame(
            image,
            side_area,
            width.min(side_area.width).min(side_area.height),
            color,
            style,
        );
    }
}

/// Paints the outlines of inline fragments over their text.
fn paint_inline_outlines(image: &mut RgbaImage, runs: &[TextRun]) {
    let mut index = 0;
    while index < runs.len() {
        let Some(paint) = runs.get(index).and_then(|run| run.paint) else {
            index += 1;
            continue;
        };
        let mut end = index + 1;
        while let Some(next) = runs.get(end) {
            if next.paint != Some(paint) || !same_line(&runs[index], next) {
                break;
            }
            end += 1;
        }
        let group = &runs[index..end];
        if let Some(outline) = paint.outline
            && let (Some(first), Some(last)) = (group.first(), group.last())
        {
            let left = group.iter().fold(first.x, |left: f32, run| left.min(run.x));
            let right = group.iter().fold(last.x + last.width, |right: f32, run| {
                right.max(run.x + run.width)
            });
            let top = group.iter().fold(first.y, |top: f32, run| top.min(run.y));
            let bottom = group
                .iter()
                .fold(first.y + first.height, |bottom: f32, run| {
                    bottom.max(run.y + run.height)
                });
            let [up, across_end, down, across_start] = paint.padding;
            let area = Rect {
                x: (left - across_start).round() as i32,
                y: (top - up).round() as i32,
                width: (right - left + across_start + across_end).max(0.0).round() as u32,
                height: (bottom - top + up + down).max(0.0).round() as u32,
            }
            .clip(first.clip);
            if !area.is_empty() {
                crate::outline::paint(image, area, &outline);
            }
        }
        index = end;
    }
}

/// Reports whether two runs share the top and the size of their line box.
fn same_line(first: &TextRun, second: &TextRun) -> bool {
    (first.y - second.y).abs() < 0.5 && (first.height - second.height).abs() < 0.5
}

/// Reads the rectangle of one run, rounded to whole pixels.
///
/// A NaN or an infinite coordinate has no place on the canvas and returns
/// `None`, so a broken run paints nothing instead of a guess. The rounding is
/// the same one a box uses, so text and its box land on the same pixel grid.
fn area(run: &TextRun) -> Option<Rect> {
    if !run.x.is_finite() || !run.y.is_finite() {
        return None;
    }
    if !run.width.is_finite() || !run.height.is_finite() {
        return None;
    }
    if run.color[3] == 0 {
        return None;
    }
    let area = Rect {
        x: run.x.round() as i32,
        y: run.y.round() as i32,
        width: run.width.max(0.0).round() as u32,
        height: run.height.max(0.0).round() as u32,
    };
    (!area.is_empty()).then_some(area)
}
