//! The intrinsic widths of inline content.
//!
//! `preferred_width` is the max-content width: the content on one line without
//! wrapping, with preserved trailing spaces included. `min_content_width` is
//! the preferred minimum width: the widest piece that cannot break without
//! wrapping a word. A preserved space under `pre-wrap` can hang at the end of
//! a line and adds nothing to that minimum, while under `break-spaces` the
//! space after a glyph stays in the same piece.

use super::collect::Token;
use super::lines;
use super::style::{Indent, WhiteSpace};
use crate::font::FontSet;

/// The preferred width of the inline content, in CSS pixels.
pub(super) fn preferred_width(tokens: &[Token], fonts: &FontSet) -> f32 {
    lines::build(tokens, f32::MAX, Indent::none(), 0.0, fonts)
        .iter()
        .map(|line| line.width)
        .fold(0.0, f32::max)
}

/// The preferred width of inline content with hanging punctuation removed at
/// the hanging ends of its lines.
pub(super) fn hanging_width(
    tokens: &[Token],
    hang_first: bool,
    hang_last: bool,
    fonts: &FontSet,
) -> f32 {
    let indent = Indent {
        first: 0.0,
        rest: 0.0,
        after_break: 0.0,
        hang_first,
        hang_last,
        allow_end: false,
    };
    lines::build(tokens, f32::MAX, indent, 0.0, fonts)
        .iter()
        .map(|line| line.width)
        .fold(0.0, f32::max)
        .max(0.0)
}

/// The preferred minimum width of the inline content, in CSS pixels.
pub(super) fn min_content_width(tokens: &[Token], fonts: &FontSet) -> f32 {
    let mut widest = 0.0f32;
    let mut current = 0.0f32;
    for token in tokens {
        match token {
            Token::Word(word) => {
                let wraps = word
                    .first()
                    .is_some_and(|(_, style)| style.white_space.wraps());
                for (position, (character, style)) in word.iter().enumerate() {
                    if lines::zero_width(*character) {
                        continue;
                    }
                    let previous = word[..position]
                        .iter()
                        .rev()
                        .find(|(character, _)| !lines::zero_width(*character))
                        .map(|(character, _)| *character);
                    let joined = position > 0 && lines::zero_width(word[position - 1].0);
                    let may_break = !joined
                        && previous.is_some_and(|before| {
                            style.breaks_min_content || style.breaks_between(before, *character)
                        });
                    if wraps && may_break {
                        widest = widest.max(current);
                        current = 0.0;
                    }
                    current += style.glyph_width(*character, fonts);
                }
            }
            Token::Space { style, wraps, .. } => {
                let advance = style.space_width(fonts);
                if !*wraps {
                    current += advance;
                } else if style.white_space == WhiteSpace::BreakSpaces {
                    // A break may follow each preserved space, so the space
                    // ends the piece the glyphs before it started.
                    current += advance;
                    widest = widest.max(current);
                    current = 0.0;
                } else {
                    // A collapsed or preserving space can end a line without
                    // taking room in its width.
                    widest = widest.max(current);
                    current = 0.0;
                }
            }
            Token::NoBreakSpace { style } | Token::GlueSpace { style } => {
                current += style.space_width(fonts);
            }
            Token::Tab { style } => {
                if !style.white_space.wraps() {
                    current += style.tab_advance(current, fonts);
                } else if style.white_space == WhiteSpace::BreakSpaces {
                    current += style.tab_advance(current, fonts);
                    widest = widest.max(current);
                    current = 0.0;
                } else {
                    widest = widest.max(current);
                    current = 0.0;
                }
            }
            Token::Break | Token::BlockBoundary => {
                widest = widest.max(current);
                current = 0.0;
            }
            Token::ZeroWidth { wraps } => {
                if *wraps {
                    widest = widest.max(current);
                    current = 0.0;
                }
            }
            Token::SoftHyphen { style } => {
                if style.hyphenate {
                    widest = widest.max(current + style.glyph_width('-', fonts));
                }
                current = 0.0;
            }
            Token::BidiControl { .. } | Token::Absolute(_) => {}
            Token::Edge { width, .. } => {
                current = (current + width).max(0.0);
            }
            Token::Avoid(group) => {
                current += preferred_width(group, fonts);
            }
            Token::Control(control) => current += control.outer_width(),
            Token::Inline(inside) => {
                let advance = inside.outer_width(fonts);
                widest = widest.max(current).max(current + advance);
                current += advance;
            }
        }
    }
    widest.max(current).max(0.0)
}
