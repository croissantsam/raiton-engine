//! Builds the line boxes of one block from its tokens.
//!
//! A line breaks at the content width of the block, on a space when there is
//! one, and a word that does not fit breaks between two characters, which is
//! what `overflow-wrap: break-word` asks for. A preserved space or a tab that
//! does not fit hangs at the end of its line: it keeps its place but takes no
//! room.

mod close;
mod punct;
mod space;
mod types;
mod word;

pub(super) use punct::{breaks_between, phrase_break, wide};
pub(super) use types::{Line, Obstacle, Placed};
pub(super) use word::{forbids_atomic_break, zero_width};

use super::collect::Token;
use super::control::Control;
use super::inline_box::InlineBox;
use super::style::{Indent, TextStyle};
use crate::font::FontSet;
use close::finish;

/// Builds the line boxes of one block content width.
///
/// `indent` moves the first line and the lines after it: `text-indent` moves
/// the first one to the right, or to the left when it is negative, and the
/// `hanging` form moves every line but the first. An indent counts in the width
/// that its line may use.
pub(super) fn build(
    tokens: &[Token],
    width: f32,
    indent: Indent,
    strut: f32,
    fonts: &FontSet,
) -> Vec<Line> {
    build_with(tokens, width, indent, strut, true, fonts)
}

/// Builds the line boxes of one control, where a preserved space at the end
/// of the content hangs instead of taking room in the last line.
pub(super) fn build_hanging_last(
    tokens: &[Token],
    width: f32,
    indent: Indent,
    strut: f32,
    fonts: &FontSet,
) -> Vec<Line> {
    build_with(tokens, width, indent, strut, false, fonts)
}

/// Builds balanced line boxes for `text-wrap: balance`.
///
/// A forced break ends a balanced fragment: the lines before a `<br>` or a
/// preserved line feed balance on their own, and the lines after it balance on
/// their own, as CSS asks. A run with no forced break is one fragment.
///
/// Inside a fragment the line count of the normal wrap is kept, and the
/// narrowest width that still gives that many lines is used, so the lines
/// even out. A single line has nothing to balance.
pub(super) fn build_balanced(
    tokens: &[Token],
    width: f32,
    indent: Indent,
    strut: f32,
    fonts: &FontSet,
) -> Vec<Line> {
    if !tokens.iter().any(is_forced_break) {
        return balance_fragment(tokens, width, indent, strut, fonts);
    }
    let mut lines = Vec::new();
    let mut start = 0;
    let mut first_fragment = true;
    for index in 0..=tokens.len() {
        let end = index == tokens.len();
        if !end && !is_forced_break(&tokens[index]) {
            continue;
        }
        // Only the first line of the block takes the first-line indent; a
        // line after a forced break takes the indent of a forced break.
        let mut fragment = indent;
        if !first_fragment {
            fragment.first = indent.after_break;
        }
        let mut piece = balance_fragment(&tokens[start..index], width, fragment, strut, fonts);
        if piece.is_empty() && !end {
            // The forced break still closes a line, even an empty one.
            piece.push(Line {
                width: fragment.first,
                height: strut,
                forced: true,
                ..Line::default()
            });
        }
        if !end && let Some(last) = piece.last_mut() {
            last.forced = true;
        }
        lines.extend(piece);
        start = index + 1;
        first_fragment = false;
    }
    lines
}

/// Reports whether a token ends the lines before it with a forced break.
fn is_forced_break(token: &Token) -> bool {
    matches!(token, Token::Break | Token::BlockBoundary)
}

/// Builds balanced line boxes for one fragment that holds no forced break.
fn balance_fragment(
    tokens: &[Token],
    width: f32,
    indent: Indent,
    strut: f32,
    fonts: &FontSet,
) -> Vec<Line> {
    let initial = build_with(tokens, width, indent, strut, true, fonts);
    let target = initial.len();
    // Balance applies to short blocks only: six lines is the limit browsers
    // use, and a longer block keeps its normal wrap.
    if target <= 1 || target > 6 || width <= 0.0 {
        return initial;
    }
    let mut low = 0.0_f32;
    let mut high = width;
    for _ in 0..32 {
        let middle = (low + high) / 2.0;
        let lines = build_with(tokens, middle, indent, strut, true, fonts);
        if lines.len() <= target {
            high = middle;
        } else {
            low = middle;
        }
    }
    let mut candidate = high;
    for _ in 0..8 {
        let lines = build_with(tokens, candidate, indent, strut, true, fonts);
        if lines.len() <= target {
            return lines;
        }
        candidate += 0.01;
    }
    initial
}

fn build_with(
    tokens: &[Token],
    width: f32,
    indent: Indent,
    strut: f32,
    restore_last: bool,
    fonts: &FontSet,
) -> Vec<Line> {
    let mut builder = Builder {
        tokens,
        width,
        indent,
        strut,
        fonts,
        lines: Vec::new(),
        line: Line {
            width: indent.first,
            height: strut,
            ..Line::default()
        },
        // True when the line ends with a space or a tab that hangs: the next
        // token starts a new line, whatever room the hanging one leaves.
        hung: false,
        // True when a zero width space offered a soft wrap, which the word
        // after it may take even when its own white space would not wrap.
        opportunity: false,
        // Index in `line.placed` where the content after the last zero width
        // break opportunity starts; a preserved tab that overflows moves that
        // trailing content to a line of its own.
        break_at: None,
        // True on the token just after a glue space, which forbids a break
        // there.
        glue: false,
        // True when a glue space just before an atomic inline forbids a wrap.
        glue_inline: false,
    };
    builder.run();
    builder.finish_lines(restore_last)
}

/// The mutable state of one line build.
struct Builder<'a> {
    /// The tokens of the block.
    tokens: &'a [Token],
    /// Content width of the block.
    width: f32,
    /// Indents and hanging punctuation of the block.
    indent: Indent,
    /// Height of the strut the block starts each line with.
    strut: f32,
    /// The fonts of the page.
    fonts: &'a FontSet,
    /// Finished line boxes.
    lines: Vec<Line>,
    /// The line box being built.
    line: Line,
    /// True when the line ends with a hanging space or tab.
    hung: bool,
    /// True when a zero width space offered a soft wrap.
    opportunity: bool,
    /// Index in `line.placed` of the last break opportunity.
    break_at: Option<usize>,
    /// True on the token just after a glue space.
    glue: bool,
    /// True when a glue space just before an atomic inline forbids a wrap.
    glue_inline: bool,
}

impl<'a> Builder<'a> {
    /// Closes the current line and starts the next one at the strut height.
    fn close(&mut self) {
        finish(&mut self.lines, &mut self.line, self.fonts);
        self.line.height = self.strut;
    }

    /// Runs the token loop and fills `lines` with the finished line boxes.
    fn run(&mut self) {
        let tokens: &'a [Token] = self.tokens;
        for (index, token) in tokens.iter().enumerate() {
            let after_glue = self.glue;
            self.glue = false;
            let after_glue_inline = self.glue_inline;
            self.glue_inline = false;
            match token {
                Token::Break | Token::BlockBoundary => {
                    self.line.forced = true;
                    self.close();
                    self.line.width = self.indent.after_break;
                    self.hung = false;
                    self.opportunity = false;
                    self.break_at = None;
                }
                Token::Edge { style, width: edge } => {
                    self.edge(*style, *edge);
                }
                Token::Avoid(group) => {
                    self.avoid(group);
                }
                Token::SoftHyphen { style } => {
                    self.soft_hyphen(*style, index);
                }
                Token::ZeroWidth { wraps } => {
                    self.opportunity = *wraps;
                    self.break_at = if *wraps && !self.line.placed.is_empty() {
                        Some(self.line.placed.len())
                    } else {
                        None
                    };
                }
                Token::Space { style, keep, wraps } => {
                    self.space(*style, *keep, *wraps);
                }
                Token::NoBreakSpace { style } => {
                    self.no_break_space(*style);
                }
                Token::GlueSpace { style } => {
                    self.glue_space(*style);
                }
                Token::Tab { style } => {
                    self.tab(*style);
                }
                Token::Control(control) => {
                    self.control(control);
                }
                Token::Inline(inside) => {
                    self.inline(inside, after_glue_inline);
                }
                Token::Absolute(node) => {
                    self.line.absolutes.push((self.line.width, *node));
                }
                Token::BidiControl { character, style } => {
                    self.line.placed.push(Placed {
                        x: self.line.width,
                        width: 0.0,
                        style: *style,
                        glyph: false,
                        character: Some(*character),
                        space: false,
                        keep: false,
                        glue: false,
                        hang: false,
                        control: None,
                        inline: None,
                        dy: 0.0,
                    });
                }
                Token::Word(word) => {
                    self.word(word, index, after_glue);
                }
            }
        }
    }

    /// Appends one inline edge, wrapping before it when it does not fit.
    fn edge(&mut self, style: TextStyle, edge: f32) {
        if !self.line.placed.is_empty() && self.line.width + edge > self.width {
            self.close();
            self.line.width = self.indent.rest;
            self.break_at = None;
        }
        self.hung = false;
        self.line.placed.push(Placed {
            x: self.line.width,
            width: edge,
            style,
            glyph: false,
            character: None,
            space: false,
            keep: false,
            glue: false,
            hang: false,
            control: None,
            inline: None,
            dy: 0.0,
        });
        self.line.width += edge;
        self.line.height = self.line.height.max(style.line_height);
    }

    /// Places one `wrap-inside: avoid` group, wrapping before it if needed.
    fn avoid(&mut self, group: &[Token]) {
        let single = build(group, f32::MAX, Indent::none(), self.strut, self.fonts);
        let group_width = single.first().map_or(0.0, |line| line.width);
        if !self.line.placed.is_empty() && self.line.width + group_width > self.width {
            self.close();
            self.line.width = self.indent.rest;
        }
        if group_width <= self.width {
            if let Some(first) = single.into_iter().next() {
                let offset = self.line.width;
                for mut placed in first.placed {
                    placed.x += offset;
                    self.line.placed.push(placed);
                }
                self.line.width = offset + first.width;
                self.line.height = self.line.height.max(first.height);
            }
        } else {
            let nested_indent = Indent {
                first: self.line.width,
                rest: self.indent.rest,
                after_break: self.indent.after_break,
                hang_first: false,
                hang_last: false,
                allow_end: false,
            };
            let mut nested = build(group, self.width, nested_indent, self.strut, self.fonts);
            if let Some(last) = nested.pop() {
                self.lines.extend(nested);
                self.line = last;
            }
        }
        self.hung = false;
        self.break_at = None;
    }

    /// Places a soft hyphen, which shows only when the line breaks there.
    fn soft_hyphen(&mut self, style: TextStyle, index: usize) {
        if !style.hyphenate {
            return;
        }
        let advance = style.glyph_width('-', self.fonts);
        let next = self.tokens[index + 1..]
            .iter()
            .find(|token| !matches!(token, Token::Absolute(_)));
        let next_total = match next {
            Some(Token::Word(word)) => {
                word.iter()
                    .filter(|(character, _)| !zero_width(*character))
                    .map(|(character, style)| style.glyph_width(*character, self.fonts))
                    .sum::<f32>()
                    - word
                        .iter()
                        .rev()
                        .find(|(character, _)| !zero_width(*character))
                        .map_or(0.0, |(_, style)| style.spacing_after())
            }
            _ => 0.0,
        };
        if style.white_space.wraps()
            && !self.line.placed.is_empty()
            && self.line.width + advance + next_total > self.width
        {
            let x = self.line.width;
            self.line.placed.push(Placed {
                x,
                width: advance,
                style,
                glyph: true,
                character: Some('-'),
                space: false,
                keep: false,
                glue: false,
                hang: false,
                control: None,
                inline: None,
                dy: 0.0,
            });
            self.line.width += advance;
            self.line.height = self.line.height.max(style.line_height);
            self.close();
            self.line.width = self.indent.rest;
            self.hung = false;
            self.break_at = None;
        }
    }

    /// Places one `textarea` control box in its line.
    fn control(&mut self, control: &Control) {
        // A control is an inline-level box: it takes its room in the line it
        // stands in, and it starts a new line only when it does not fit. The
        // box is taller than the text, so the line grows to its height.
        let advance = control.outer_width();
        if !self.line.placed.is_empty() && self.line.width + advance > self.width {
            self.close();
            self.line.width = self.indent.rest;
            self.break_at = None;
        }
        self.hung = false;
        let x = self.line.width;
        let height = control.outer_height();
        self.line.placed.push(Placed {
            x,
            width: advance,
            style: control.style,
            glyph: false,
            character: None,
            space: false,
            keep: false,
            glue: false,
            hang: false,
            control: Some(Box::new(control.clone())),
            inline: None,
            dy: 0.0,
        });
        self.line.width += advance;
        self.line.height = self.line.height.max(height);
    }

    /// Places one inline-block box in its line.
    fn inline(&mut self, inside: &InlineBox, after_glue_inline: bool) {
        // An inline-block box takes its room in the line it stands in, and
        // it starts a new line only when it does not fit. In a vertical
        // writing mode the inline axis runs down the page, so the box advances
        // by its height and its width grows the line box across the page.
        let vertical = inside.style.vertical_mode;
        let advance = if vertical {
            inside.outer_height(self.fonts)
        } else {
            inside.outer_width(self.fonts)
        };
        // A non-breaking glue character right before the box forbids a wrap
        // there. A no-break space allows one next to an atomic inline.
        let blocked = after_glue_inline
            || self
                .line
                .placed
                .last()
                .is_some_and(|placed| placed.character.is_some_and(forbids_atomic_break));
        if !blocked && !self.line.placed.is_empty() && self.line.width + advance > self.width {
            self.close();
            self.line.width = self.indent.rest;
            self.break_at = None;
        }
        self.hung = false;
        let x = self.line.width;
        let height = if vertical {
            inside.outer_width(self.fonts)
        } else {
            inside.outer_height(self.fonts)
        };
        self.line.placed.push(Placed {
            x,
            width: advance,
            style: inside.style,
            glyph: false,
            character: None,
            space: false,
            keep: false,
            glue: false,
            hang: false,
            control: None,
            inline: Some(Box::new(inside.clone())),
            dy: 0.0,
        });
        self.line.width += advance;
        self.line.height = self.line.height.max(height);
    }
}
