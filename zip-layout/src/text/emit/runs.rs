//! Clip, run merging and leading helpers of the line emitter.

use super::super::lines::Line;
use crate::TextRun;

/// Meets two clip rectangles, keeping the inner edges of both.
pub(super) fn meet_clip(outer: Option<[f32; 4]>, inner: [f32; 4]) -> [f32; 4] {
    match outer {
        Some([left, top, right, bottom]) => [
            inner[0].max(left),
            inner[1].max(top),
            inner[2].min(right),
            inner[3].min(bottom),
        ],
        None => inner,
    }
}

/// Appends one run, or widens the previous one when the two touch and look the
/// same. A stretch of Ahem glyphs is one rectangle either way.
pub(super) fn append(runs: &mut Vec<TextRun>, run: TextRun) {
    match runs.last_mut() {
        Some(previous)
            if previous.glyph.is_none()
                && run.glyph.is_none()
                && previous.color == run.color
                && previous.decoration == run.decoration
                && previous.paint == run.paint
                && (previous.height - run.height).abs() < 0.5
                && (previous.y - run.y).abs() < 0.5
                && (previous.x + previous.width - run.x).abs() < 0.5 =>
        {
            previous.width += run.width;
        }
        _ => runs.push(run),
    }
}

/// Returns the leading above and below the glyphs of one line, in CSS pixels.
///
/// A line box taller than its text keeps half of the difference above and half
/// below, so the taller it is the more `text-box-trim` takes back. A line with
/// no glyph has no text box to trim.
pub(super) fn leading(line: &Line, height: f32) -> f32 {
    line.placed
        .iter()
        .filter(|placed| placed.glyph)
        .map(|placed| ((height - placed.style.font_size) / 2.0).max(0.0))
        .fold(0.0, f32::max)
}
