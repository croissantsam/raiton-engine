//! The alignment of the lines of a block: `text-align` and `text-align-last`.

use zip_style::{ComputedStyle, PropertyId};

/// How a line is placed in the content box of its block.
///
/// The start and the end follow the direction of the text: the start edge is
/// the left one of a left to right block and the right one of a right to left
/// block. The emitter mirrors the glyphs of a right to left line, so the
/// offsets below are always measured from the start edge.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Alignment {
    /// Lines start at the start edge.
    Start,
    /// Lines are centred.
    Center,
    /// Lines end at the end edge.
    End,
    /// Lines fill the content box, except the last one.
    Justify,
}

impl Alignment {
    /// Reads an alignment keyword; an unknown one starts at the start edge.
    ///
    /// `left` and `right` name a physical edge, so they swap in a right to
    /// left block, while `start` and `end` name the logical one.
    fn read(text: &str, rtl: bool) -> Self {
        let text = text.trim();
        if text.eq_ignore_ascii_case("center") {
            Self::Center
        } else if text.eq_ignore_ascii_case("justify") || text.eq_ignore_ascii_case("justify-all") {
            Self::Justify
        } else if text.eq_ignore_ascii_case("start") {
            Self::Start
        } else if text.eq_ignore_ascii_case("end") {
            Self::End
        } else if text.eq_ignore_ascii_case("left") {
            if rtl { Self::End } else { Self::Start }
        } else if text.eq_ignore_ascii_case("right") {
            if rtl { Self::Start } else { Self::End }
        } else {
            Self::Start
        }
    }
}

/// Reads `text-align` with the direction of the block.
pub(crate) fn alignment(style: Option<&ComputedStyle<'_>>, rtl: bool) -> Alignment {
    match style {
        Some(style) => Alignment::read(style.get(PropertyId::TextAlign), rtl),
        None => Alignment::Start,
    }
}

/// Resolves `text-align: match-parent` against an ancestor's alignment.
///
/// The ancestor's `start` and `end` use the ancestor's direction, while the
/// result names the start and the end of the child block.
pub(crate) fn match_parent(text: &str, parent_rtl: bool, rtl: bool) -> Alignment {
    let parent = Alignment::read(text, parent_rtl);
    match parent {
        Alignment::Center => Alignment::Center,
        Alignment::Justify => Alignment::Justify,
        Alignment::Start => {
            // The parent's start edge is the right edge when it is RTL.
            if parent_rtl == rtl {
                Alignment::Start
            } else {
                Alignment::End
            }
        }
        Alignment::End => {
            if parent_rtl == rtl {
                Alignment::End
            } else {
                Alignment::Start
            }
        }
    }
}

/// Reads `text-align-last`, when it names an alignment of its own.
///
/// `auto` and a value the reader does not know keep the alignment of the other
/// lines, which is what `auto` means.
pub(crate) fn last_alignment(style: Option<&ComputedStyle<'_>>, rtl: bool) -> Option<Alignment> {
    let style = style?;
    let text = style.get(PropertyId::TextAlignLast);
    if text.eq_ignore_ascii_case("auto") {
        return None;
    }
    Some(Alignment::read(text, rtl))
}

/// Reports whether `text-align: justify-all` asks for the last line to fill
/// its width too.
///
/// `justify` leaves the last line at the start edge; `justify-all` justifies
/// it like the others, which is the only difference between the two values.
pub(crate) fn justifies_all(style: Option<&ComputedStyle<'_>>) -> bool {
    style.is_some_and(|style| {
        style
            .get(PropertyId::TextAlign)
            .trim()
            .eq_ignore_ascii_case("justify-all")
    })
}
