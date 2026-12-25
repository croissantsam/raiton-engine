//! The `vertical-align` of an inline box.

use zip_style::{ComputedStyle, PropertyId};

/// The `vertical-align` of an inline box, as far as the slice reads it.
///
/// `baseline`, `top` and `text-top` keep the top of the box at the top of the
/// line box, which is where a box stands today; the true baseline of the
/// glyphs is not separated from the top yet.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum Vertical {
    /// The top of the box at the top of the line box.
    Top,
    /// The bottom of the box at the bottom of the line box.
    Bottom,
    /// The box centred in the line box.
    Middle,
    /// Raised by a length in CSS pixels; a negative value lowers the box.
    Raise(f32),
}

impl Vertical {
    /// Ahem ascent share of one em: the baseline sits `0.8em` below the top.
    const ASCENT: f32 = 0.8;

    /// Ahem descent share of one em.
    const DESCENT: f32 = 0.2;

    /// Reads `vertical-align` and `alignment-baseline`.
    ///
    /// A percentage is a share of the line height. `alignment-baseline` moves
    /// the baseline to the same named baseline of the parent: `text-top`
    /// lines up the ascenders, `text-bottom` the descenders. A length
    /// `vertical-align` adds its shift on top of that move.
    pub(crate) fn read(
        style: Option<&ComputedStyle<'_>>,
        line_height: f32,
        font_size: f32,
        parent_font_size: f32,
    ) -> Self {
        let Some(style) = style else {
            return Self::Top;
        };
        let alignment = alignment_shift(
            super::super::style::effective_alignment(style).trim(),
            font_size,
            parent_font_size,
        );
        let text = style.get(PropertyId::VerticalAlign).trim();
        if text.eq_ignore_ascii_case("bottom") || text.eq_ignore_ascii_case("text-bottom") {
            Self::Bottom
        } else if text.eq_ignore_ascii_case("middle") {
            Self::Middle
        } else if let Some(percent) = text.strip_suffix('%') {
            match percent.trim().parse::<f32>() {
                Ok(value) => Self::Raise(line_height * value / 100.0 + alignment),
                Err(_) => Self::Raise(alignment),
            }
        } else if let Some(value) = length(text, font_size) {
            Self::Raise(value + alignment)
        } else if alignment != 0.0 {
            Self::Raise(alignment)
        } else {
            Self::Top
        }
    }

    /// Offset of the top of a box of height `outer` in a line box of `line`.
    ///
    /// The offset stays inside the line box. A box that is raised past the top
    /// would make the line box grow upward, which this slice does not do, so
    /// the raise stops at the top edge.
    pub(crate) fn offset(self, line: f32, outer: f32) -> f32 {
        let room = (line - outer).max(0.0);
        match self {
            Self::Top => 0.0,
            Self::Bottom => room,
            Self::Middle => room / 2.0,
            Self::Raise(value) => (-value).clamp(0.0, room),
        }
    }
}

/// Parses a vertical-align length in pixels, em or rem.
fn length(text: &str, font_size: f32) -> Option<f32> {
    for (suffix, unit) in [("px", 1.0), ("rem", 16.0), ("em", font_size)] {
        if let Some(number) = text.strip_suffix(suffix) {
            return number.trim().parse::<f32>().ok().map(|value| value * unit);
        }
    }
    None
}

/// The raise in CSS pixels that `alignment-baseline` asks for.
///
/// `text-top` and the other over-edge names line up the ascenders of the
/// element and its parent; `text-bottom` and the under-edge names line up the
/// descenders. A name that stands for the alphabetic baseline asks for no
/// raise.
fn alignment_shift(text: &str, font_size: f32, parent_font_size: f32) -> f32 {
    if text.is_empty() || text.eq_ignore_ascii_case("auto") {
        return 0.0;
    }
    if text.eq_ignore_ascii_case("text-top")
        || text.eq_ignore_ascii_case("text-before-edge")
        || text.eq_ignore_ascii_case("text-over")
    {
        return Vertical::ASCENT * (parent_font_size - font_size);
    }
    if text.eq_ignore_ascii_case("text-bottom")
        || text.eq_ignore_ascii_case("text-after-edge")
        || text.eq_ignore_ascii_case("text-under")
    {
        return Vertical::DESCENT * (font_size - parent_font_size);
    }
    0.0
}
